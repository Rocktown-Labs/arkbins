// Planned new-tote supply: bookings may use totes that are ordered but not yet received.
// Runs with `bun test test/` against workerd + local D1 through Miniflare (test/harness.ts).
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { today } from "../src/order-policy";
import type { Order } from "../src/orders";
import {
  admin,
  customer,
  future,
  startWorker,
  HOOK_TIMEOUT_MS,
} from "./harness";

const alex = customer("u-alex");
const sam = customer("u-sam");

let worker: Awaited<ReturnType<typeof startWorker>>;
let keyCount = 0;
const newKey = () => {
  keyCount += 1;
  return `tote-key-${keyCount}-${crypto.randomUUID()}`;
};
const call = (...args: Parameters<typeof worker.request>) =>
  worker.request(...args);
const statusOf = async (...args: Parameters<typeof worker.request>) => {
  const response = await call(...args);
  return response.status;
};
const bodyOf = async <T>(...args: Parameters<typeof worker.request>) => {
  const response = await call(...args);
  return response.body as T;
};

const booking = (over: Record<string, unknown> = {}) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Demo Lane, Searcy",
  deliveryWindow: "10-12",
  kit: "1br",
  startDate: future(3),
  weeks: 2,
  ...over,
});
const book = (
  user = alex,
  over: Record<string, unknown> = {},
  key = newKey()
) =>
  call(user, "POST", "/api/orders", booking(over), { "Idempotency-Key": key });
const bookStatus = async (...args: Parameters<typeof book>) => {
  const response = await book(...args);
  return response.status;
};
const bookOrder = async (user = alex, over: Record<string, unknown> = {}) => {
  const response = await book(user, over);
  return response.body as Order;
};
const advance = (id: string, expectedStatus: string, extra = {}) =>
  call(admin, "PATCH", `/api/orders/${id}`, {
    action: "advance",
    expectedStatus,
    ...extra,
  });

const setPlan = (outstanding: number) =>
  call(admin, "PATCH", "/api/admin/totes/plan", { outstanding });
const receive = (totes: number, id = crypto.randomUUID()) =>
  call(admin, "POST", "/api/admin/totes/receipts", { id, totes });

interface Flow {
  physical: number;
  planned: number;
  received: number;
  peak: number;
  shortfall: number;
  coveredByPlanned: number;
  uncovered: number;
}
const ledger = async () => {
  const body = await bodyOf<{ totes: Flow }>(
    admin,
    "GET",
    "/api/admin/inventory"
  );
  return body.totes;
};
const freeTotes = async (start: string, weeks = 1) => {
  const body = await bodyOf<{ availableTotes: number }>(
    alex,
    "GET",
    `/api/availability?start=${start}&weeks=${weeks}`
  );
  return body.availableTotes;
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

describe("planned tote supply", () => {
  test("planned totes cover a shortage, and only up to the plan", async () => {
    // 80 + 20 = 100 physical totes; a ten-tote kit on top needs ten planned totes.
    expect(await bookStatus(alex, { kit: "4br" })).toBe(201);
    expect(await bookStatus(sam, { kit: "2br" })).toBe(201);
    const short = await book(customer("u-3"), { kit: "1br" });
    expect(short.status).toBe(409);
    expect(short.body).toMatchObject({ error: "Insufficient totes" });

    const plan = await setPlan(10);
    expect(plan.status).toBe(200);
    expect(await bookStatus(customer("u-4"), { kit: "1br" })).toBe(201);
    expect(await bookStatus(customer("u-5"), { kit: "1br" })).toBe(409);
    expect(await freeTotes(future(3))).toBe(0);
  });

  test("the ledger splits physical, planned and the exact shortfall", async () => {
    await setPlan(10);
    expect(await bookStatus(alex, { kit: "4br" })).toBe(201);
    expect(await bookStatus(sam, { kit: "2br" })).toBe(201);
    expect(await bookStatus(customer("u-3"), { kit: "1br" })).toBe(201);
    expect(await ledger()).toEqual({
      physical: 100,
      planned: 10,
      received: 0,
      peak: 110,
      shortfall: 10,
      coveredByPlanned: 10,
      uncovered: 0,
    });
  });

  test("parallel bookings never exceed physical plus planned totes", async () => {
    await setPlan(30);
    // Dollies are physical only: lift them so the tote ceiling is what's tested.
    await call(admin, "PATCH", "/api/admin/inventory/dolly", { total: 50 });
    // 100 physical + 30 planned = 130 totes; ten-tote kits fit exactly 13 times.
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => book(customer(`u-par-${i}`)))
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(13);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    expect(await freeTotes(future(3))).toBe(0);
    expect(await ledger()).toMatchObject({
      peak: 130,
      shortfall: 30,
      uncovered: 0,
    });
  });

  test("a receipt moves totes from planned to physical without changing capacity", async () => {
    await setPlan(30);
    expect(await bookStatus(alex, { kit: "4br" })).toBe(201);
    expect(await bookStatus(sam, { kit: "2br" })).toBe(201);
    expect(await bookStatus(customer("u-3"), { kit: "1br" })).toBe(201);
    // 100 physical + 30 planned - 110 peak = 20 free, before and after the receipt.
    expect(await freeTotes(future(3))).toBe(20);

    const first = crypto.randomUUID();
    const received = await receive(20, first);
    expect(received.status).toBe(201);
    expect(await freeTotes(future(3))).toBe(20);
    expect(await ledger()).toEqual({
      physical: 120,
      planned: 10,
      received: 20,
      peak: 110,
      shortfall: 0,
      coveredByPlanned: 0,
      uncovered: 0,
    });

    // A retried receipt is a no-op and says so.
    const retry = await receive(20, first);
    expect(retry.status).toBe(200);
    expect(retry.headers.get("Idempotent-Replayed")).toBe("true");
    const after = await ledger();
    expect(after.received).toBe(20);
  });

  test("duplicate receipts sent in parallel count once", async () => {
    await setPlan(30);
    const id = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => receive(5, id))
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(4);
    expect(await ledger()).toMatchObject({
      physical: 105,
      planned: 25,
      received: 5,
    });
  });

  test("returned totes free capacity again, with no planned supply", async () => {
    const startDate = future(3);
    const order = await bookOrder(alex, { kit: "4br", startDate });
    expect(order.status).toBe("booked");
    expect(await bookStatus(sam, { kit: "2br", startDate })).toBe(201);
    expect(await freeTotes(startDate)).toBe(0);

    // Simulate the delivery date arriving without relying on the same-day booking window.
    await worker.db
      .prepare("UPDATE rental_orders SET start_date=? WHERE id=?")
      .bind(today(), order.id)
      .run();
    const booked = await advance(order.id, "booked");
    expect(booked.status).toBe(200);
    const back = await advance(order.id, "delivered", { returnedTotes: 80 });
    expect(back.status).toBe(200);
    expect(await freeTotes(startDate)).toBe(80);
    const reuse = await bookStatus(customer("u-back"), {
      kit: "4br",
      startDate,
    });
    expect(reuse).toBe(201);
  });

  test("dollies never come from planned supply", async () => {
    await setPlan(50);
    const dolly = await call(admin, "PATCH", "/api/admin/inventory/dolly", {
      total: 2,
    });
    expect(dolly.status).toBe(200);
    expect(await bookStatus(alex, { kit: "1br" })).toBe(201);
    expect(await bookStatus(sam, { kit: "1br" })).toBe(201);
    const third = await book(customer("u-3"), { kit: "1br" });
    expect(third.status).toBe(409);
    expect(third.body).toMatchObject({ error: "Insufficient dollies" });
  });

  test("plan and receipts are admin-only and validated", async () => {
    expect(
      await statusOf(alex, "PATCH", "/api/admin/totes/plan", { outstanding: 5 })
    ).toBe(403);
    expect(
      await statusOf(alex, "POST", "/api/admin/totes/receipts", {
        id: crypto.randomUUID(),
        totes: 5,
      })
    ).toBe(403);
    expect(
      await statusOf(admin, "PATCH", "/api/admin/totes/plan", {
        outstanding: -1,
      })
    ).toBe(400);
    expect(
      await statusOf(admin, "PATCH", "/api/admin/totes/plan", {
        outstanding: 5,
        extra: 1,
      })
    ).toBe(400);
    expect(
      await statusOf(admin, "POST", "/api/admin/totes/receipts", {
        id: "not-a-uuid",
        totes: 5,
      })
    ).toBe(400);
    expect(
      await statusOf(admin, "POST", "/api/admin/totes/receipts", {
        id: crypto.randomUUID(),
        totes: 0,
      })
    ).toBe(400);
    expect(await ledger()).toMatchObject({
      physical: 100,
      planned: 0,
      received: 0,
    });
  });
});
