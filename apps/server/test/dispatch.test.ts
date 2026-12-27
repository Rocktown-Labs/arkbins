// Dispatch, fleet and saved profile (src/dispatch.ts, migration 013) on workerd + local D1.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import type {
  CustomerProfile,
  Dispatch,
  FleetSummary,
  FleetUnit,
  OrderProgress,
  StaffMember,
} from "../src/dispatch";
import type { Order } from "../src/orders";
import {
  admin,
  customer,
  future,
  startWorker,
  HOOK_TIMEOUT_MS,
} from "./harness";

const owner = customer("u-owner");
const stranger = customer("u-stranger");
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);

let worker: Awaited<ReturnType<typeof startWorker>>;
const call = (...args: Parameters<typeof worker.request>) =>
  worker.request(...args);
const body = async <T>(...args: Parameters<typeof worker.request>) => {
  const res = await call(...args);
  return res.body as T;
};
const statusOf = async (pending: Promise<{ status: number }>) => {
  const res = await pending;
  return res.status;
};

// Booking needs lead time, so a "due" order is booked ahead and its start moved to today.
const book = async (due = true, kit = "1br") => {
  const { body: order, status } = await call(
    owner,
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: `${crypto.randomUUID().slice(0, 6)} Demo Lane, Searcy`,
      deliveryWindow: "16-18",
      kit,
      startDate: future(3),
      weeks: 2,
    },
    { "Idempotency-Key": `k-${crypto.randomUUID()}` }
  );
  expect(status).toBe(201);
  const booked = order as Order;
  if (due) {
    await worker.db
      .prepare("UPDATE rental_orders SET start_date=? WHERE id=?")
      .bind(future(0), booked.id)
      .run();
  }
  return booked;
};
const codes = (n: number, prefix = "BIN", pad = 3) =>
  Array.from(
    { length: n },
    (_, i) => `${prefix}-${String(i + 1).padStart(pad, "0")}`
  );
const step = (id: string, s: string, extra: object = {}) =>
  call(admin, "POST", `/api/admin/orders/${id}/dispatch`, {
    step: s,
    ...extra,
  });
const loadFully = async (order: Order) => {
  const add = await call(admin, "POST", `/api/orders/${order.id}/bins`, {
    codes: [...codes(order.totes), ...codes(order.donationTotes, "DON", 2)],
  });
  expect(add.status).toBe(200);
  const loaded = await step(order.id, "loaded", {
    dolliesLoaded: order.dollies,
  });
  expect(loaded.status).toBe(200);
};

beforeAll(async () => {
  worker = await startWorker();
}, HOOK_TIMEOUT_MS);
beforeEach(async () => {
  await worker.reset();
}, HOOK_TIMEOUT_MS);
afterAll(async () => {
  await worker.dispose();
}, HOOK_TIMEOUT_MS);

describe("admin only", () => {
  test("customers cannot reach roster, dispatch or fleet", async () => {
    const order = await book();
    for (const [method, path, payload] of [
      ["GET", "/api/admin/staff"],
      ["POST", "/api/admin/staff", { name: "X" }],
      ["GET", "/api/admin/dispatch"],
      ["PUT", `/api/admin/orders/${order.id}/driver`, { driverId: null }],
      ["POST", `/api/admin/orders/${order.id}/dispatch`, { step: "loaded" }],
      ["GET", "/api/admin/fleet"],
      ["POST", "/api/admin/fleet", { from: 1, kind: "tote", to: 2 }],
      ["GET", "/api/admin/fleet/BIN-001"],
    ] as const) {
      // Sequential on purpose: one worker, and a failure names the route.
      // oxlint-disable-next-line no-await-in-loop
      const res = await call(owner, method, path, payload);
      expect(res.status).toBe(403);
    }
  });
});

describe("drivers", () => {
  test("roster add, assign, deactivate", async () => {
    const order = await book();
    const { member } = await body<{ member: StaffMember }>(
      admin,
      "POST",
      "/api/admin/staff",
      { name: "Sam Driver", phone: "501-555-0101", vehicle: "Van 1" }
    );
    expect(member).toMatchObject({
      active: true,
      name: "Sam Driver",
      role: "driver",
    });
    const assigned = await body<{ dispatch: Dispatch }>(
      admin,
      "PUT",
      `/api/admin/orders/${order.id}/driver`,
      { driverId: member.id }
    );
    expect(assigned.dispatch.driverId).toBe(member.id);
    const list = await body<{ dispatch: Dispatch[] }>(
      admin,
      "GET",
      "/api/admin/dispatch"
    );
    expect(list.dispatch.map((d) => d.driverId)).toEqual([member.id]);
    await call(admin, "PATCH", `/api/admin/staff/${member.id}`, {
      active: false,
    });
    const again = await call(
      admin,
      "PUT",
      `/api/admin/orders/${order.id}/driver`,
      {
        driverId: member.id,
      }
    );
    expect(again.status).toBe(400);
    const audit = await worker.db
      .prepare(
        "SELECT action FROM audit_events WHERE entity_id=? AND action='driver_assigned'"
      )
      .bind(order.id)
      .all();
    expect(audit.results).toHaveLength(1);
  });
});

describe("pick & load and drop-off", () => {
  test("loading needs every tote scanned and dollies confirmed", async () => {
    const order = await book();
    expect(
      await statusOf(step(order.id, "loaded", { dolliesLoaded: order.dollies }))
    ).toBe(409);
    await call(admin, "POST", `/api/orders/${order.id}/bins`, {
      codes: codes(order.totes),
    });
    expect(await statusOf(step(order.id, "loaded", { dolliesLoaded: 0 }))).toBe(
      409
    );
    expect(await statusOf(step(order.id, "en_route"))).toBe(409);
    await loadFully(order);
    const d = await body<{ dispatch: Dispatch }>(
      admin,
      "GET",
      `/api/admin/orders/${order.id}/dispatch`
    );
    expect(d.dispatch.loadedAt).not.toBeNull();
  });

  test("steps run in order and drop-off marks the order delivered with proof", async () => {
    const order = await book();
    await loadFully(order);
    expect(await statusOf(step(order.id, "arrived"))).toBe(409);
    expect(await statusOf(step(order.id, "en_route"))).toBe(200);
    expect(await statusOf(step(order.id, "unloaded"))).toBe(409);
    const drop = (payload: object) =>
      call(admin, "POST", `/api/admin/orders/${order.id}/dropoff`, payload);
    expect(
      await statusOf(
        drop({ handoff: "handed", verifiedCodes: ["BIN-001", "BIN-002"] })
      )
    ).toBe(409);
    expect(await statusOf(step(order.id, "arrived"))).toBe(200);
    expect(
      await statusOf(drop({ handoff: "handed", verifiedCodes: ["BIN-001"] }))
    ).toBe(400);
    expect(
      await statusOf(
        drop({ handoff: "handed", verifiedCodes: ["BIN-001", "BIN-099"] })
      )
    ).toBe(400);
    // Contactless needs a photo first.
    expect(
      await statusOf(
        drop({
          handoff: "contactless",
          verifiedCodes: ["bin1", "BIN-002"],
        })
      )
    ).toBe(400);
    const photo = await worker.upload(
      admin,
      "POST",
      `/api/admin/orders/${order.id}/dropoff/photo`,
      jpeg,
      {
        "Content-Type": "image/jpeg",
      }
    );
    expect(photo.status).toBe(201);
    const done = await drop({
      handoff: "contactless",
      note: "Covered porch",
      verifiedCodes: ["bin1", "BIN-002"],
    });
    expect(done.status).toBe(200);
    expect((done.body as { dispatch: Dispatch }).dispatch).toMatchObject({
      handoff: "contactless",
      hasProofPhoto: true,
      proofNote: "Covered porch",
      verifiedCodes: ["BIN-001", "BIN-002"],
    });
    const after = await body<Order>(admin, "GET", `/api/orders/${order.id}`);
    expect(after.status).toBe("delivered");
    expect(
      await statusOf(
        drop({ handoff: "handed", verifiedCodes: ["BIN-001", "BIN-002"] })
      )
    ).toBe(409);
    const view = await worker.upload(
      admin,
      "GET",
      `/api/admin/orders/${order.id}/dropoff/photo`
    );
    expect(new Uint8Array(await view.arrayBuffer())).toEqual(jpeg);
  });

  test("drop-off keeps the start-date rule", async () => {
    const order = await book(false);
    await loadFully(order);
    await step(order.id, "en_route");
    await step(order.id, "arrived");
    const res = await call(
      admin,
      "POST",
      `/api/admin/orders/${order.id}/dropoff`,
      {
        handoff: "handed",
        verifiedCodes: ["BIN-001", "BIN-002"],
      }
    );
    expect(res.status).toBe(409);
  });
});

describe("fleet", () => {
  test("intake, out with a move, wash bay after pickup, then back on the shelf", async () => {
    const intake = await call(admin, "POST", "/api/admin/fleet", {
      from: 1,
      kind: "tote",
      receiptRef: "HD-1",
      to: 12,
    });
    expect(intake.status).toBe(201);
    expect((intake.body as { added: string[] }).added).toHaveLength(12);
    const dup = await body<{ alreadyRegistered: string[] }>(
      admin,
      "POST",
      "/api/admin/fleet",
      {
        from: 12,
        kind: "tote",
        to: 13,
      }
    );
    expect(dup.alreadyRegistered).toEqual(["BIN-012"]);

    const order = await book();
    // Scanned but not loaded: still on the shelf in both the card and the filtered list.
    const staged = await call(admin, "POST", `/api/orders/${order.id}/bins`, {
      codes: codes(order.totes),
    });
    expect(staged.status).toBe(200);
    const shelf = await body<{ summary: FleetSummary; units: FleetUnit[] }>(
      admin,
      "GET",
      "/api/admin/fleet?status=available"
    );
    expect(shelf.units).toHaveLength(shelf.summary.inWarehouse);
    expect(shelf.summary.inWarehouse).toBe(13);
    const out = await body<{ units: FleetUnit[] }>(
      admin,
      "GET",
      "/api/admin/fleet?status=out"
    );
    expect(out.units).toEqual([]);
    await loadFully(order);
    let fleet = await body<{ summary: FleetSummary; units: FleetUnit[] }>(
      admin,
      "GET",
      "/api/admin/fleet"
    );
    expect(fleet.summary).toMatchObject({
      inWarehouse: 3,
      onTruck: 10,
      registered: 13,
    });
    const cards = await body<{ summary: FleetSummary; units: FleetUnit[] }>(
      admin,
      "GET",
      "/api/admin/fleet?view=summary"
    );
    expect(cards.units).toEqual([]);
    expect(cards.summary).toEqual(fleet.summary);

    await worker.db
      .prepare("UPDATE rental_orders SET status='delivered' WHERE id=?")
      .bind(order.id)
      .run();
    fleet = await body(admin, "GET", "/api/admin/fleet");
    expect(fleet.summary).toMatchObject({ onTruck: 0, withCustomers: 10 });

    const pickup = await call(admin, "PATCH", `/api/orders/${order.id}`, {
      action: "advance",
      expectedStatus: "delivered",
    });
    expect(pickup.status).toBe(200);
    fleet = await body(admin, "GET", "/api/admin/fleet?status=sanitizing");
    expect(fleet.units.map((u) => u.code)).toEqual(codes(10));
    expect(fleet.units[0]?.turns).toBe(1);

    // A tote in the wash bay cannot go out on the next move.
    const next = await book();
    const blocked = await body<{ unavailable: string[] }>(
      admin,
      "POST",
      `/api/orders/${next.id}/bins`,
      {
        codes: ["BIN-001"],
      }
    );
    expect(blocked.unavailable).toEqual(["BIN-001"]);

    const cleaned = await body<{ cleaned: string[] }>(
      admin,
      "POST",
      "/api/admin/fleet/cleaned",
      {}
    );
    expect(cleaned.cleaned).toHaveLength(10);
    const detail = await body<{ events: { type: string }[] }>(
      admin,
      "GET",
      "/api/admin/fleet/bin1"
    );
    expect(detail.events.map((e) => e.type)).toEqual([
      "status",
      "status",
      "return",
      "dispatch",
      "intake",
    ]);
  });

  test("status, warranty record, notes and sticker reprints", async () => {
    await call(admin, "POST", "/api/admin/fleet", {
      from: 5,
      kind: "donation",
      to: 5,
    });
    const patched = await body<{ unit: FleetUnit }>(
      admin,
      "PATCH",
      "/api/admin/fleet/DON-05",
      {
        note: "Cracked lid",
        purchasedOn: "2026-11-01",
        receiptRef: "HD-77",
        status: "warranty",
      }
    );
    expect(patched.unit).toMatchObject({
      kind: "donation",
      note: "Cracked lid",
      receiptRef: "HD-77",
      status: "warranty",
    });
    const stale = await call(admin, "PATCH", "/api/admin/fleet/DON-05", {
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      status: "available",
    });
    expect(stale.status).toBe(409);
    const reprint = await body<{ unit: FleetUnit }>(
      admin,
      "POST",
      "/api/admin/fleet/DON-05/reprint",
      {
        reason: "Sticker peeled",
      }
    );
    expect(reprint.unit.stickerRevision).toBe(2);
    expect(
      await statusOf(
        call(admin, "PATCH", "/api/admin/fleet/BIN-404", {
          status: "retired",
        })
      )
    ).toBe(404);
    const unregistered = await body<{ unit: null }>(
      admin,
      "GET",
      "/api/admin/fleet/BIN-404"
    );
    expect(unregistered.unit).toBeNull();
  });

  test("intake ranges are capped", async () => {
    expect(
      await statusOf(
        call(admin, "POST", "/api/admin/fleet", {
          from: 1,
          kind: "tote",
          to: 201,
        })
      )
    ).toBe(400);
    expect(
      await statusOf(
        call(admin, "POST", "/api/admin/fleet", {
          from: 90,
          kind: "donation",
          to: 100,
        })
      )
    ).toBe(400);
  });
});

describe("customer profile and progress", () => {
  test("each customer reads and saves only their own address", async () => {
    const empty = await body<{ profile: CustomerProfile }>(
      owner,
      "GET",
      "/api/me/profile"
    );
    expect(empty.profile.street).toBeNull();
    const saved = await call(owner, "PUT", "/api/me/profile", {
      city: "Searcy",
      phone: "501-555-0100",
      street: "1 Demo Lane",
      unit: "",
      zip: "72143",
    });
    expect(saved.status).toBe(200);
    expect(
      await statusOf(call(owner, "PUT", "/api/me/profile", { zip: "12" }))
    ).toBe(400);
    const mine = await body<{ profile: CustomerProfile }>(
      owner,
      "GET",
      "/api/me/profile"
    );
    expect(mine.profile).toMatchObject({
      street: "1 Demo Lane",
      unit: null,
      zip: "72143",
    });
    const theirs = await body<{ profile: CustomerProfile }>(
      stranger,
      "GET",
      "/api/me/profile"
    );
    expect(theirs.profile.street).toBeNull();
  });

  test("progress counts packed totes on the caller's own open orders", async () => {
    const order = await book();
    await worker.db
      .prepare("UPDATE rental_orders SET status='delivered' WHERE id=?")
      .bind(order.id)
      .run();
    await call(owner, "POST", `/api/orders/${order.id}/bins`, {
      codes: codes(3),
    });
    await call(owner, "PATCH", `/api/orders/${order.id}/bins`, {
      codes: ["BIN-001", "BIN-002"],
      status: "packed",
    });
    const { progress } = await body<{ progress: OrderProgress[] }>(
      owner,
      "GET",
      "/api/me/progress"
    );
    expect(progress).toEqual([
      { orderId: order.id, packed: 2, scanned: 3, totes: order.totes },
    ]);
    const other = await body<{ progress: OrderProgress[] }>(
      stranger,
      "GET",
      "/api/me/progress"
    );
    expect(other.progress).toEqual([]);
  });
});
