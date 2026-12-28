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
  PickupState,
  Receiving,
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
    expect(await statusOf(drop({ handoff: "handed", verifiedCodes: [] }))).toBe(
      400
    );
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

const drop = (id: string, payload: object) =>
  call(admin, "POST", `/api/admin/orders/${id}/dropoff`, payload);
const choose = (id: string, method: string, who = owner) =>
  call(who, "PUT", `/api/orders/${id}/receiving`, { method });
const arrive = async (order: Order) => {
  await loadFully(order);
  expect(await statusOf(step(order.id, "en_route"))).toBe(200);
  expect(await statusOf(step(order.id, "arrived"))).toBe(200);
};

describe("receiving choice and per-tote pickup", () => {
  test("only the owner sets it, and the code shows only to them", async () => {
    const order = await book();
    expect(await statusOf(choose(order.id, "code", stranger))).toBe(404);
    expect(await statusOf(choose(order.id, "fax"))).toBe(400);
    const set = await choose(order.id, "code");
    expect(set.status).toBe(200);
    const { receiving } = set.body as { receiving: Receiving };
    expect(receiving.method).toBe("code");
    expect(receiving.code).toMatch(/^\d{4}$/u);
    // Switching away and back keeps the same code.
    await choose(order.id, "scan");
    const again = await body<{ receiving: Receiving }>(
      owner,
      "PUT",
      `/api/orders/${order.id}/receiving`,
      { method: "code" }
    );
    expect(again.receiving.code).toBe(receiving.code);
    const crew = await body<{ dispatch: Dispatch }>(
      admin,
      "GET",
      `/api/admin/orders/${order.id}/dispatch`
    );
    expect(crew.dispatch.receiveMethod).toBe("code");
  });

  test("a code handoff needs the customer's code, and one scan drops the batch", async () => {
    const order = await book();
    const { receiving } = await body<{ receiving: Receiving }>(
      owner,
      "PUT",
      `/api/orders/${order.id}/receiving`,
      { method: "code" }
    );
    await arrive(order);
    // Locked once the crew is at the door.
    expect(await statusOf(choose(order.id, "contactless"))).toBe(409);
    const wrong = receiving.code === "0000" ? "1111" : "0000";
    expect(
      await statusOf(
        drop(order.id, {
          handoff: "contactless",
          verifiedCodes: ["BIN-001"],
          code: receiving.code,
        })
      )
    ).toBe(400);
    expect(
      await statusOf(
        drop(order.id, {
          handoff: "handed",
          verifiedCodes: ["BIN-001"],
          code: wrong,
        })
      )
    ).toBe(400);
    const done = await drop(order.id, {
      handoff: "handed",
      verifiedCodes: ["BIN-001"],
      code: receiving.code,
    });
    expect(done.status).toBe(200);
    expect((done.body as { dispatch: Dispatch }).dispatch).toMatchObject({
      handoffProof: "code",
      verifiedCodes: ["BIN-001"],
    });
  });

  test("the crew can check the customer's code before sliding", async () => {
    const order = await book();
    const check = (code: string, who = admin) =>
      call(who, "POST", `/api/admin/orders/${order.id}/dropoff/code`, {
        code,
      });
    expect(await statusOf(check("1234"))).toBe(409);
    const { receiving } = await body<{ receiving: Receiving }>(
      owner,
      "PUT",
      `/api/orders/${order.id}/receiving`,
      { method: "code" }
    );
    expect(await statusOf(check("12a4"))).toBe(400);
    expect(await statusOf(check(receiving.code ?? "", owner))).toBe(403);
    const wrong = receiving.code === "0000" ? "1111" : "0000";
    const miss = await check(wrong);
    expect(miss.status).toBe(400);
    expect(miss.body).toMatchObject({ match: false });
    const hit = await check(receiving.code ?? "");
    expect(hit.status).toBe(200);
    expect(hit.body).toEqual({ match: true });
  });

  test("a scan handoff needs the pass on the crew's phone, then a tote", async () => {
    const order = await book();
    await choose(order.id, "scan");
    const scan = (json: { pass: string; code?: string }) =>
      call(owner, "POST", `/api/orders/${order.id}/receiving/scan`, json);
    await loadFully(order);
    await step(order.id, "en_route");
    expect(await statusOf(scan({ pass: "X", code: "BIN-001" }))).toBe(409);
    const arrived = await step(order.id, "arrived");
    const { doorPass } = (arrived.body as { dispatch: Dispatch }).dispatch;
    expect(doorPass).toMatch(/^[2-9A-HJKMNP-Z]{12}$/u);
    // The crew finishes with no door scan of their own: the customer's tote stands in.
    const payload = { handoff: "handed", verifiedCodes: [] };
    expect(await statusOf(drop(order.id, payload))).toBe(409);
    expect(await statusOf(scan({ pass: "WRONG", code: "BIN-001" }))).toBe(400);
    const pass = `ARKBINS-DOOR:${doorPass}`;
    const crewView = () =>
      body<{ dispatch: Dispatch }>(
        admin,
        "GET",
        `/api/admin/orders/${order.id}/dispatch`
      );
    const before = await crewView();
    expect(before.dispatch.doorPassScannedAt).toBeNull();
    const checked = await scan({ pass });
    expect(checked.status).toBe(200);
    // The crew screen folds "they scan your code" once the pass is read.
    const after = await crewView();
    expect(after.dispatch.doorPassScannedAt).toBeTruthy();
    expect(
      (checked.body as { receiving: Receiving }).receiving.customerReceivedAt
    ).toBeNull();
    expect(await statusOf(scan({ pass, code: "BIN-099" }))).toBe(400);
    const scanned = await scan({ pass, code: "bin2" });
    expect(scanned.status).toBe(200);
    expect(
      (scanned.body as { receiving: Receiving }).receiving.customerReceivedAt
    ).toBeTruthy();
    const done = await drop(order.id, payload);
    expect(done.status).toBe(200);
    expect((done.body as { dispatch: Dispatch }).dispatch).toMatchObject({
      handoffProof: "customer_scan",
      verifiedCodes: ["BIN-002"],
    });
  });

  test("only a scan handoff exposes the door pass", async () => {
    const order = await book();
    await choose(order.id, "code");
    await loadFully(order);
    await step(order.id, "en_route");
    const arrived = await step(order.id, "arrived");
    expect(
      (arrived.body as { dispatch: Dispatch }).dispatch.doorPass
    ).toBeNull();
  });

  test("contactless needs the photo, and the customer can see it after", async () => {
    const order = await book();
    await choose(order.id, "contactless");
    await arrive(order);
    expect(
      await statusOf(
        drop(order.id, { handoff: "handed", verifiedCodes: ["BIN-001"] })
      )
    ).toBe(400);
    expect(
      await statusOf(
        drop(order.id, { handoff: "contactless", verifiedCodes: ["BIN-001"] })
      )
    ).toBe(400);
    await worker.upload(
      admin,
      "POST",
      `/api/admin/orders/${order.id}/dropoff/photo`,
      jpeg,
      { "Content-Type": "image/jpeg" }
    );
    const before = await worker.upload(
      owner,
      "GET",
      `/api/orders/${order.id}/dropoff/photo`
    );
    expect(before.status).toBe(404);
    const done = await drop(order.id, {
      handoff: "contactless",
      verifiedCodes: ["BIN-001"],
    });
    expect((done.body as { dispatch: Dispatch }).dispatch.handoffProof).toBe(
      "photo"
    );
    const view = await worker.upload(
      owner,
      "GET",
      `/api/orders/${order.id}/dropoff/photo`
    );
    expect(new Uint8Array(await view.arrayBuffer())).toEqual(jpeg);
    const other = await worker.upload(
      stranger,
      "GET",
      `/api/orders/${order.id}/dropoff/photo`
    );
    expect(other.status).toBe(404);
  });

  test("arrival accepts a location when the address can't be geocoded", async () => {
    const order = await book();
    await loadFully(order);
    await step(order.id, "en_route");
    const res = await step(order.id, "arrived", {
      at: { lat: 35.25, lng: -91.73, accuracy: 12 },
    });
    expect(res.status).toBe(200);
    // No Radar key in tests, so the distance is recorded as unchecked.
    expect(
      (res.body as { dispatch: Dispatch }).dispatch.arriveDistanceM
    ).toBeNull();
    expect(
      await statusOf(step(order.id, "arrived", { at: { lat: 91, lng: 0 } }))
    ).toBe(400);
  });

  test("pickup counts only scanned totes", async () => {
    const order = await book();
    await arrive(order);
    await drop(order.id, { handoff: "handed", verifiedCodes: ["BIN-001"] });
    const scan = (list: string[]) =>
      call(admin, "POST", `/api/admin/orders/${order.id}/pickup/scan`, {
        codes: list,
      });
    const first = await scan(["bin1", "BIN-002", "BIN-099"]);
    expect(first.status).toBe(200);
    const result = first.body as { pickup: PickupState; stray: string[] };
    expect(result.stray).toEqual(["BIN-099"]);
    expect(result.pickup.scannedTotes).toBe(2);
    expect(await statusOf(scan(["BIN-001"]))).toBe(200);
    const advance = (returnedTotes?: number) =>
      call(admin, "PATCH", `/api/orders/${order.id}`, {
        action: "advance",
        expectedStatus: "delivered",
        returnedDollies: order.dollies,
        ...(returnedTotes === undefined ? {} : { returnedTotes }),
      });
    // Claiming every tote with only two scanned is refused.
    const short = await advance();
    expect(short.status).toBe(409);
    expect((short.body as { code: string }).code).toBe("pickup_scan_short");
    const done = await advance(2);
    expect(done.status).toBe(200);
    expect((done.body as Order).returnedTotes).toBe(2);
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
