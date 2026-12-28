// QR bin tracking and helper invitations (src/moves.ts, migration 010) on workerd + local D1.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { canonicalBinCode } from "../src/bin-code";
import type { Bin, Helper, Move } from "../src/moves";
import type { AuditEvent, Order } from "../src/orders";
import {
  admin,
  customer,
  future,
  startWorker,
  HOOK_TIMEOUT_MS,
} from "./harness";

const owner = customer("u-owner");
const kim = customer("u-kim");
const lee = customer("u-lee");
const stranger = customer("u-stranger");

let worker: Awaited<ReturnType<typeof startWorker>>;
const call = (...args: Parameters<typeof worker.request>) =>
  worker.request(...args);
const statusOf = async (...args: Parameters<typeof worker.request>) => {
  const { status } = await call(...args);
  return status;
};
const bodyOf = async <T>(...args: Parameters<typeof worker.request>) => {
  const { body } = await call(...args);
  return body as T;
};

const book = async (user = owner, kit = "1br") => {
  const { body, status } = await call(
    user,
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: `${crypto.randomUUID().slice(0, 6)} Demo Lane, Searcy`,
      deliveryWindow: "10-12",
      kit,
      startDate: future(3),
      weeks: 2,
    },
    { "Idempotency-Key": `k-${crypto.randomUUID()}` }
  );
  expect(status).toBe(201);
  return (body as Order).id;
};
const setStatus = (id: string, status: string) =>
  worker.db
    .prepare("UPDATE rental_orders SET status=? WHERE id=?")
    .bind(status, id)
    .run();
const delivered = async (user = owner) => {
  const id = await book(user);
  await setStatus(id, "delivered");
  return id;
};
const invite = async (id: string, name = "Kim", user = owner) => {
  const res = await call(user, "POST", `/api/orders/${id}/helpers`, {
    contact: "kim@example.test",
    name,
  });
  return res as {
    status: number;
    body: { helper: Helper; inviteUrl: string; sent: boolean; error?: string };
  };
};
const tokenOf = (url: string) => new URL(url).hash.replace("#t=", "");
const join = async (id: string, user = kim) => {
  const { body } = await invite(id);
  return call(user, "POST", "/api/invites/accept", {
    token: tokenOf(body.inviteUrl),
  });
};
const addBins = (id: string, codes: string[], user = owner) =>
  call(user, "POST", `/api/orders/${id}/bins`, { codes });

beforeAll(async () => {
  worker = await startWorker();
}, HOOK_TIMEOUT_MS);
beforeEach(async () => {
  await worker.reset();
}, HOOK_TIMEOUT_MS);
afterAll(async () => {
  await worker.dispose();
}, HOOK_TIMEOUT_MS);

describe("bin codes", () => {
  test("canonicalizes printed codes, scanned URLs and sloppy typing", () => {
    expect(canonicalBinCode("BIN-004")).toBe("BIN-004");
    expect(canonicalBinCode(" bin4 ")).toBe("BIN-004");
    expect(canonicalBinCode("https://arkbins.com/q/BIN-019")).toBe("BIN-019");
    expect(canonicalBinCode("https://arkbins.com/q/BIN-020?ref=qr#top")).toBe(
      "BIN-020"
    );
    expect(canonicalBinCode("don-3")).toBe("DON-03");
    for (const bad of ["BIN-000", "DON-100", "BOX-001", "", "BIN-1234"]) {
      expect(canonicalBinCode(bad)).toBeNull();
    }
  });
});

describe("bins on a move", () => {
  test("customers add bins once delivered, up to the kit's totes", async () => {
    const id = await book();
    const early = await addBins(id, ["BIN-001"]);
    expect(early.status).toBe(409);
    await setStatus(id, "delivered");
    // 1br: 10 totes and 1 donation tote.
    const codes = [
      ...Array.from({ length: 11 }, (_, i) => `bin-${i + 1}`),
      "DON-01",
      "DON-02",
    ];
    const res = await addBins(id, codes);
    expect(res.status).toBe(200);
    const body = res.body as {
      added: string[];
      overLimit: string[];
      inUse: string[];
      bins: Bin[];
    };
    expect(body.added).toHaveLength(11);
    expect(body.added).toContain("DON-01");
    expect(body.overLimit).toEqual(["BIN-011", "DON-02"]);
    expect(body.bins).toHaveLength(11);
    expect(body.bins.find((b) => b.code === "DON-01")?.kind).toBe("donation");
    const again = await addBins(id, ["BIN-001"]);
    expect(again.body).toMatchObject({
      added: [],
      alreadyOnOrder: ["BIN-001"],
    });
  });

  test("a sticker is live on one move at a time and is released at pickup", async () => {
    const first = await delivered();
    const second = await delivered(lee);
    await addBins(first, ["BIN-007"]);
    const taken = await addBins(second, ["BIN-007"], lee);
    expect(taken.body).toMatchObject({ added: [], inUse: ["BIN-007"] });
    // Scanning someone else's bin reveals nothing about their move.
    const scan = await call(lee, "GET", "/api/bins/BIN-007");
    expect(scan.status).toBe(404);
    expect(scan.body).toMatchObject({ claimable: [], code: "BIN-007" });
    expect(JSON.stringify(scan.body)).not.toContain(first);

    await setStatus(first, "picked_up");
    const reused = await addBins(second, ["BIN-007"], lee);
    expect(reused.body).toMatchObject({ added: ["BIN-007"] });
    // The first move keeps its history but no live bins.
    const old = await bodyOf<Move>(owner, "GET", `/api/orders/${first}/move`);
    expect(old.bins).toEqual([]);
  });

  test("scanning a new sticker offers the caller's delivered moves", async () => {
    const id = await delivered();
    const res = await call(owner, "GET", "/api/bins/bin-12");
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      claimable: [{ id }],
      code: "BIN-012",
    });
    await addBins(id, ["BIN-012"]);
    const found = await call(owner, "GET", "/api/bins/BIN-012");
    expect(found.body).toMatchObject({
      bin: { code: "BIN-012", status: "empty" },
      orderId: id,
      role: "owner",
    });
    expect(await statusOf(owner, "GET", "/api/bins/nope")).toBe(400);
  });

  test("packing: room, packer, status and items, with stale-write protection", async () => {
    const id = await delivered();
    await addBins(id, ["BIN-001", "BIN-002", "BIN-003"]);
    const patched = await call(owner, "PATCH", `/api/orders/${id}/bins/bin-1`, {
      assigneeId: "m-kim",
      items: [{ id: "i1", name: "Mugs", quantity: 6 }],
      label: "Kitchen 1",
      room: "Kitchen",
      status: "packing",
    });
    expect(patched.status).toBe(200);
    const bin = patched.body as Bin;
    expect(bin).toMatchObject({
      assigneeId: "m-kim",
      items: [{ name: "Mugs", quantity: 6 }],
      room: "Kitchen",
      status: "packing",
    });
    const stale = await call(owner, "PATCH", `/api/orders/${id}/bins/BIN-001`, {
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      status: "packed",
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ bin: { status: "packing" } });
    const fresh = await call(owner, "PATCH", `/api/orders/${id}/bins/BIN-001`, {
      expectedUpdatedAt: bin.updatedAt,
      status: "packed",
    });
    expect(fresh.body).toMatchObject({ status: "packed" });

    const bulk = await call(owner, "PATCH", `/api/orders/${id}/bins`, {
      codes: ["BIN-002", "BIN-003", "BIN-099"],
      room: "Garage",
      status: "packing",
    });
    expect(bulk.body).toMatchObject({ updated: 2 });
    const noted = await call(owner, "PATCH", `/api/orders/${id}/bins/BIN-002`, {
      items: [
        { care: "fragile", id: "i2", name: "Wine glasses", quantity: 4 },
        {
          id: "i3",
          name: "Knives",
          photoId: "p1",
          quantity: 1,
          source: "photo",
        },
        { id: "i4", name: "Towels", quantity: 3, source: "spoken" },
      ],
    });
    expect(noted.status).toBe(200);
    expect((noted.body as Bin).items).toMatchObject([
      { care: "fragile", name: "Wine glasses" },
      { name: "Knives", photoId: "p1", source: "photo" },
      { name: "Towels", source: "spoken" },
    ]);
    const invalid = [
      { items: [{ care: "heavy", id: "x", name: "Rock", quantity: 1 }] },
      { items: [{ id: "x", name: "Rock", quantity: 1, source: "ai" }] },
      { status: "lost" },
      {},
      { items: [{ id: "x", name: "", quantity: 1 }] },
      { room: "x".repeat(101) },
    ];
    for (const body of invalid) {
      // oxlint-disable-next-line no-await-in-loop
      const res = await call(
        owner,
        "PATCH",
        `/api/orders/${id}/bins/BIN-002`,
        body
      );
      expect(res.status).toBe(400);
    }
  });

  test("only the owner or an admin removes bins; strangers see nothing", async () => {
    const id = await delivered();
    await addBins(id, ["BIN-001", "BIN-002"]);
    await join(id);
    expect(
      await statusOf(kim, "DELETE", `/api/orders/${id}/bins/BIN-001`)
    ).toBe(403);
    expect(
      await statusOf(stranger, "DELETE", `/api/orders/${id}/bins/BIN-001`)
    ).toBe(404);
    expect(await statusOf(stranger, "GET", `/api/orders/${id}/move`)).toBe(404);
    expect(
      await statusOf(stranger, "PATCH", `/api/orders/${id}/bins/BIN-001`, {
        status: "packed",
      })
    ).toBe(404);
    expect(
      await statusOf(owner, "DELETE", `/api/orders/${id}/bins/BIN-001`)
    ).toBe(200);
    expect(
      await statusOf(admin, "DELETE", `/api/orders/${id}/bins/BIN-002`)
    ).toBe(200);
    const audits = await bodyOf<AuditEvent[]>(
      admin,
      "GET",
      `/api/admin/audit?entity=order&entityId=${id}`
    );
    const actions = audits.map((a) => a.action);
    expect(actions.filter((a) => a === "bin_added")).toHaveLength(2);
    expect(actions.filter((a) => a === "bin_removed")).toHaveLength(2);
  });

  test("admins can pre-assign bins at dispatch, before delivery", async () => {
    const id = await book();
    const res = await addBins(id, ["BIN-050"], admin);
    expect(res.body).toMatchObject({ added: ["BIN-050"] });
    const move = await bodyOf<Move>(admin, "GET", `/api/orders/${id}/move`);
    expect(move.role).toBe("admin");
  });
});

describe("helper invites", () => {
  test("the owner creates a link; nothing is sent and only a hash is stored", async () => {
    const id = await delivered();
    const res = await invite(id);
    expect(res.status).toBe(201);
    expect(res.body.sent).toBe(false);
    expect(res.body.inviteUrl).toMatch(
      /^http:\/\/localhost:3001\/join#t=[\w-]{43}$/u
    );
    expect(res.body.helper).toMatchObject({ name: "Kim", state: "invited" });
    const token = tokenOf(res.body.inviteUrl);
    const stored = await worker.db
      .prepare("SELECT token_hash FROM order_helpers WHERE id=?")
      .bind(res.body.helper.id)
      .first<{ token_hash: string }>();
    expect(stored?.token_hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(stored?.token_hash).not.toContain(token);
    const list = await bodyOf<Helper[]>(
      owner,
      "GET",
      `/api/orders/${id}/helpers`
    );
    expect(JSON.stringify(list)).not.toContain(token);
  });

  test("only the owner invites, on an active move, up to the cap", async () => {
    const id = await delivered();
    const byStranger = await invite(id, "X", stranger);
    expect(byStranger.status).toBe(404);
    const byAdmin = await invite(id, "X", admin);
    expect(byAdmin.status).toBe(403);
    expect(
      await statusOf(owner, "POST", `/api/orders/${id}/helpers`, { name: " " })
    ).toBe(400);
    await Promise.all(
      Array.from({ length: 22 }, (_, i) => invite(id, `Helper ${i}`))
    );
    const list = await bodyOf<Helper[]>(
      owner,
      "GET",
      `/api/orders/${id}/helpers`
    );
    expect(list).toHaveLength(20);
    const done = await book();
    await setStatus(done, "cancelled");
    const closedInvite = await invite(done);
    expect(closedInvite.status).toBe(409);
  });

  test("accepting makes a single-use link and scoped helper access", async () => {
    const id = await delivered();
    await addBins(id, ["BIN-001"]);
    await call(owner, "PUT", `/api/orders/${id}/setup`, {
      members: [
        {
          accent: "#123456",
          contact: "555-0100",
          id: "m-me",
          initials: "ME",
          name: "Me",
        },
        {
          accent: "#654321",
          contact: "kim@example.test",
          id: "m-kim",
          initials: "K",
          name: "Kim",
        },
      ],
      rooms: ["Kitchen"],
    });
    const { body } = await invite(id);
    const token = tokenOf(body.inviteUrl);
    const ok = await call(kim, "POST", "/api/invites/accept", { token });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      alreadyJoined: false,
      name: "Kim",
      orderId: id,
    });
    // The same link cannot be used again, by anyone.
    expect(await statusOf(lee, "POST", "/api/invites/accept", { token })).toBe(
      410
    );
    expect(await statusOf(kim, "POST", "/api/invites/accept", { token })).toBe(
      410
    );
    expect(
      await statusOf(kim, "POST", "/api/invites/accept", { token: "short" })
    ).toBe(400);

    const move = await bodyOf<Move>(kim, "GET", `/api/orders/${id}/move`);
    expect(move.role).toBe("helper");
    expect(move.me?.name).toBe("Kim");
    expect(move.helpers).toBeNull();
    expect(move.rooms).toEqual(["Kitchen"]);
    expect(JSON.stringify(move.members)).not.toContain("555-0100");
    expect(JSON.stringify(move)).not.toContain("Demo Lane");
    // Helpers pack but do not read the order itself, its setup or its helpers.
    expect(await statusOf(kim, "GET", `/api/orders/${id}`)).toBe(404);
    expect(await statusOf(kim, "GET", `/api/orders/${id}/setup`)).toBe(404);
    expect(await statusOf(kim, "GET", `/api/orders/${id}/helpers`)).toBe(404);
    expect(
      await bodyOf(kim, "PATCH", `/api/orders/${id}/bins/BIN-001`, {
        status: "packing",
      })
    ).toMatchObject({ status: "packing" });
    const helperAdd = await addBins(id, ["BIN-002"], kim);
    expect(helperAdd.body).toMatchObject({
      added: ["BIN-002"],
    });
    expect(await bodyOf(kim, "GET", "/api/helping")).toMatchObject([
      { helperName: "Kim", id },
    ]);
    const scan = await bodyOf(kim, "GET", "/api/bins/BIN-001");
    expect(scan).toMatchObject({ orderId: id, role: "helper" });

    const ownerView = await bodyOf<Move>(
      owner,
      "GET",
      `/api/orders/${id}/move`
    );
    expect(ownerView.helpers).toMatchObject([{ name: "Kim", state: "joined" }]);
    expect(JSON.stringify(ownerView.members)).toContain("555-0100");
  });

  test("helper access ends when the move ends or the owner revokes it", async () => {
    const id = await delivered();
    await join(id);
    const helpers = await bodyOf<Helper[]>(
      owner,
      "GET",
      `/api/orders/${id}/helpers`
    );
    const [helper] = helpers;
    expect(await statusOf(kim, "GET", `/api/orders/${id}/move`)).toBe(200);
    const revoked = await call(
      owner,
      "DELETE",
      `/api/orders/${id}/helpers/${helper?.id}`
    );
    expect(revoked.body).toMatchObject({ state: "revoked" });
    expect(await statusOf(kim, "GET", `/api/orders/${id}/move`)).toBe(404);
    expect(await bodyOf(kim, "GET", "/api/helping")).toEqual([]);

    const other = await delivered();
    await join(other);
    await setStatus(other, "picked_up");
    expect(await statusOf(kim, "GET", `/api/orders/${other}/move`)).toBe(404);
    expect(await statusOf(owner, "GET", `/api/orders/${other}/move`)).toBe(200);
  });

  test("expired, revoked, rotated and own-order links are refused", async () => {
    const id = await delivered();
    const first = await invite(id);
    await worker.db
      .prepare(
        "UPDATE order_helpers SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?"
      )
      .bind(first.body.helper.id)
      .run();
    const expiredToken = tokenOf(first.body.inviteUrl);
    expect(
      await statusOf(kim, "POST", "/api/invites/accept", {
        token: expiredToken,
      })
    ).toBe(410);
    const listed = await bodyOf<Helper[]>(
      owner,
      "GET",
      `/api/orders/${id}/helpers`
    );
    expect(listed[0]?.state).toBe("expired");

    const rotated = await call(
      owner,
      "POST",
      `/api/orders/${id}/helpers/${first.body.helper.id}/link`
    );
    expect(rotated.status).toBe(200);
    const newUrl = (rotated.body as { inviteUrl: string }).inviteUrl;
    expect(newUrl).not.toBe(first.body.inviteUrl);
    expect(
      await statusOf(owner, "POST", "/api/invites/accept", {
        token: tokenOf(newUrl),
      })
    ).toBe(409);
    expect(
      await statusOf(kim, "POST", "/api/invites/accept", {
        token: tokenOf(newUrl),
      })
    ).toBe(200);

    const second = await invite(id, "Lee");
    await call(
      owner,
      "DELETE",
      `/api/orders/${id}/helpers/${second.body.helper.id}`
    );
    expect(
      await statusOf(lee, "POST", "/api/invites/accept", {
        token: tokenOf(second.body.inviteUrl),
      })
    ).toBe(410);

    const audits = await bodyOf<AuditEvent[]>(
      admin,
      "GET",
      `/api/admin/audit?entity=order&entityId=${id}`
    );
    const actions = audits.map((a) => a.action);
    expect(actions.filter((a) => a === "helper_invited")).toHaveLength(2);
    expect(actions.filter((a) => a === "helper_joined")).toHaveLength(1);
    expect(actions.filter((a) => a === "helper_revoked")).toHaveLength(1);
  });

  test("two parallel accepts of one link: exactly one wins", async () => {
    const id = await delivered();
    const { body } = await invite(id);
    const token = tokenOf(body.inviteUrl);
    const results = await Promise.all(
      [kim, lee, stranger].map((u) =>
        call(u, "POST", "/api/invites/accept", { token })
      )
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 410)).toHaveLength(2);
  });
});
