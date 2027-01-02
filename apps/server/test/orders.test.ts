// Runs with `bun test test/` against workerd + local D1 through Miniflare (test/harness.ts).
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { fingerprint } from "../src/order-ops";
import { orderInput, today } from "../src/order-policy";
import type { AuditEvent, Issue, Order } from "../src/orders";
import orderWorker from "./fixtures/worker";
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
  return `test-key-${keyCount}-${crypto.randomUUID()}`;
};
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

const booking = (over: Record<string, unknown> = {}) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Demo Lane, Searcy",
  deliveryWindow: "10-12",
  kit: "2br",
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
  const { status } = await book(...args);
  return status;
};
const bookOrder = async (user = alex, over: Record<string, unknown> = {}) => {
  const { body } = await book(user, over);
  return body as Order;
};
const advance = (id: string, expectedStatus: string, extra = {}) =>
  call(admin, "PATCH", `/api/orders/${id}`, {
    action: "advance",
    expectedStatus,
    ...extra,
  });
const advanceStatus = async (...args: Parameters<typeof advance>) => {
  const { status } = await advance(...args);
  return status;
};
const advanceBody = async (...args: Parameters<typeof advance>) => {
  const { body } = await advance(...args);
  return body;
};
const totesFree = async (start: string, weeks = 1) => {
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
  await worker?.dispose();
}, HOOK_TIMEOUT_MS);

describe("orders", () => {
  test("rejects calls without a user", async () => {
    expect(await statusOf(undefined, "GET", "/api/orders")).toBe(401);
  });

  test.each(["production", "staging", undefined])(
    "rejects direct unpaid rentals for customers and admins on stage %s",
    async (stage) => {
      const results = await Promise.all(
        [alex, admin].map((user) =>
          orderWorker.fetch(
            new Request("http://localhost/api/orders", {
              body: JSON.stringify(booking()),
              headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": newKey(),
                "x-test-user": JSON.stringify(user),
              },
              method: "POST",
            }),
            {
              ARKBINS_STAGE: stage,
              DB: worker.db,
              ORIGIN: "http://localhost",
            }
          )
        )
      );
      expect(results.map(({ status }) => status)).toEqual([403, 403]);
      const orders = await worker.db
        .prepare("SELECT COUNT(*) AS count FROM rental_orders")
        .first("count");
      expect(orders).toBe(0);
    }
  );

  test("quotes carry no local tax: Stripe Tax calculates it at checkout", async () => {
    expect(
      await bodyOf(alex, "POST", "/api/quote", {
        city: "Searcy",
        kit: "2br",
        weeks: 2,
      })
    ).toMatchObject({
      subtotalCents: 19_900,
      taxCents: null,
      totalCents: null,
      totes: 20,
    });
    expect(
      await bodyOf(alex, "POST", "/api/quote", {
        city: "Conway",
        kit: "1br",
        weeks: 1,
      })
    ).toMatchObject({ subtotalCents: 8000, taxCents: null, totalCents: null });
  });

  test("1 to 4 week package prices match the homepage matrix", async () => {
    const catalog = await bodyOf<{
      kits: Record<
        string,
        { name: string; priceCents: Record<1 | 2 | 3 | 4, number> }
      >;
    }>(alex, "GET", "/api/catalog");
    expect(catalog.kits["1br"]).toMatchObject({
      name: "Mini Move",
      priceCents: { 1: 8000, 2: 12_999, 3: 17_998, 4: 22_997 },
    });
    expect(catalog.kits["2br"]).toMatchObject({
      name: "Apartment Move",
      priceCents: { 1: 14_899, 2: 19_900, 3: 24_899, 4: 29_898 },
    });
    expect(catalog.kits["3br"]).toMatchObject({
      name: "Small Home Move",
      priceCents: { 1: 29_899, 2: 34_900, 3: 39_899, 4: 44_898 },
    });
    expect(catalog.kits["4br"]).toMatchObject({
      name: "Large Home Move",
      priceCents: { 1: 44_899, 2: 49_900, 3: 54_899, 4: 59_898 },
    });
  });

  test("only the owner can save and reload rooms and helpers", async () => {
    const response = await book();
    const order = response.body as Order;
    const path = `/api/orders/${order.id}/setup`;
    const setup = {
      rooms: ["Kitchen"],
      members: [
        { name: "Alex", id: "owner", initials: "A", accent: "#103F36" },
      ],
    };
    expect(await statusOf(sam, "PUT", path, setup)).toBe(404);
    expect(await statusOf(alex, "PUT", path, setup)).toBe(200);
    expect(await bodyOf(alex, "GET", path)).toEqual({ setup });
    expect(await statusOf(sam, "GET", path)).toBe(404);
  });
  test("books, scopes by owner, and enforces shared tote capacity", async () => {
    const created = await book();
    expect(created.status).toBe(201);
    const order = created.body as Order;
    expect(order).toMatchObject({ endDate: future(17), status: "booked" });
    // 20 + 80 = 100 of 100 totes; another 20 overlapping must fail.
    expect(await bookStatus(sam, { kit: "4br" })).toBe(201);
    const full = await book(sam, { deliveryAddress: "200 Second St, Searcy" });
    expect(full.status).toBe(409);
    expect(full.body).toMatchObject({
      availableTotes: 0,
      code: "insufficient_totes",
    });
    expect(await bookStatus(sam, { startDate: future(30) })).toBe(201);
    expect(await bodyOf<Order[]>(alex, "GET", "/api/orders")).toHaveLength(1);
    expect(await bodyOf<Order[]>(admin, "GET", "/api/orders")).toHaveLength(3);
    expect(
      await bodyOf<Order[]>(admin, "GET", "/api/orders?limit=2")
    ).toHaveLength(2);
    expect(await statusOf(sam, "GET", `/api/orders/${order.id}`)).toBe(404);
    expect(
      await bodyOf(alex, "GET", `/api/availability?start=${future(3)}&weeks=1`)
    ).toEqual({
      availableDollies: 2,
      availableDonationTotes: null,
      availableTotes: 0,
    });
  });

  test("stores Packing & Loading Help on a booking and returns it everywhere", async () => {
    const plain = await bookOrder(alex, {
      startDate: future(13),
      deliveryAddress: "54 Plain Lane, Searcy",
    });
    expect(plain.helpers).toBeNull();
    expect(plain.laborCents).toBe(0);

    const created = await book(alex, {
      startDate: future(11),
      deliveryAddress: "55 Helper Way, Searcy",
      helpers: {
        crew: 3,
        hours: 4,
        dayMode: "other",
        date: future(12),
        window: "14-16",
      },
    });
    expect(created.status).toBe(201);
    const order = created.body as Order;
    expect(order.helpers).toEqual({
      crew: 3,
      hours: 4,
      dayMode: "other",
      date: future(12),
      window: "14-16",
    });
    expect(order.laborCents).toBe(66_000);
    expect(order.subtotalCents).toBe(19_900 + 66_000);
    // Stripe Tax calculates destination tax at checkout, so direct orders carry no tax total.
    expect(order.taxRateBps).toBeNull();
    expect(order.taxCents).toBeNull();
    expect(order.totalCents).toBeNull();

    const fetched = await bodyOf<Order>(alex, "GET", `/api/orders/${order.id}`);
    expect(fetched).toMatchObject({
      helpers: order.helpers,
      laborCents: 66_000,
      subtotalCents: 85_900,
    });
    const list = await bodyOf<Order[]>(alex, "GET", "/api/orders");
    const listed = list.find((row) => row.id === order.id);
    expect(listed).toMatchObject({
      helpers: order.helpers,
      laborCents: 66_000,
    });
    const cancelled = await bodyOf<Order>(
      admin,
      "PATCH",
      `/api/orders/${order.id}`,
      { action: "cancel", reason: "helper test" }
    );
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.helpers).toEqual(order.helpers);
    expect(cancelled.laborCents).toBe(66_000);

    const sameDay = await bookOrder(sam, {
      startDate: future(20),
      deliveryAddress: "56 Helper Way, Searcy",
      helpers: { crew: 2, hours: 3, dayMode: "same" },
    });
    expect(sameDay.helpers).toEqual({
      crew: 2,
      hours: 3,
      dayMode: "same",
      date: future(20),
      window: "10-12",
    });
    expect(sameDay.laborCents).toBe(33_000);
  });

  test("rejects invalid helper selections and helper days before drop-off", async () => {
    for (const helpers of [
      { crew: 0, hours: 2, dayMode: "same" },
      { crew: 5, hours: 2, dayMode: "same" },
      { crew: 1, hours: 1, dayMode: "same" },
      { crew: 4, hours: 3, dayMode: "same" },
      { crew: 2, hours: 7, dayMode: "same" },
      { crew: 2, hours: 3, dayMode: "other" },
      { crew: 2, hours: 3, dayMode: "other", date: future(12) },
      {
        crew: 2,
        hours: 3,
        dayMode: "other",
        date: future(12),
        window: "99-00",
      },
      { crew: 2, hours: 3, dayMode: "later" },
      { crew: 2, hours: 3, dayMode: "same", extra: true },
    ]) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await bookStatus(alex, { helpers })).toBe(400);
    }
    const before = await book(alex, {
      startDate: future(10),
      deliveryAddress: "57 Helper Way, Searcy",
      helpers: {
        crew: 2,
        hours: 3,
        dayMode: "other",
        date: future(9),
        window: "10-12",
      },
    });
    expect(before.status).toBe(400);
    expect(before.body).toMatchObject({
      error: "Helper day must be on or after your drop-off date",
    });
  });

  test("concurrent bookings never oversell the last totes", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => book(customer(`u-burst-${i}`)))
    );
    // Apartment Move = 20 totes: five fit in 100, a sixth would need 120.
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(15);
    expect(await totesFree(future(3), 2)).toBe(0);
  });

  test("dollies are a shared limit too", async () => {
    await call(admin, "PATCH", "/api/admin/inventory/dolly", { total: 2 });
    expect(await bookStatus(alex, { kit: "1br" })).toBe(201);
    expect(await bookStatus(sam, { kit: "1br" })).toBe(201);
    const third = await book(customer("u-3"), { kit: "1br" });
    expect(third.status).toBe(409);
    expect(third.body).toMatchObject({ code: "insufficient_dollies" });
  });

  test("validates input", async () => {
    const bad = [
      { startDate: "2020-01-01" },
      { weeks: 5 },
      { weeks: 0 },
      { weeks: undefined, days: 29 },
      { weeks: undefined, days: 31 },
      { weeks: 2, days: 30 },
      { weeks: 3, days: 28 },
      { extra: 1 },
      { deliveryWindow: "07-09" },
      { city: "" },
      { city: "x".repeat(81) },
      { city: "<script>" },
      { city: "Searcy, Arkansas, USA" },
      { city: 42 },
    ];
    for (const over of bad) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await bookStatus(alex, over)).toBe(400);
    }
  });
});

const freeTotesFrom = async (start: string) => {
  const body = await bodyOf<{ availableTotes: number }>(
    alex,
    "GET",
    `/api/availability?start=${start}&days=7`
  );
  return body.availableTotes;
};

describe("4-week and 30-day rentals", () => {
  const S = 400;
  const free = freeTotesFrom;

  test("30 days holds stock through day 29 and frees it on pickup day 30", async () => {
    const order = await bookOrder(alex, {
      kit: "4br",
      weeks: undefined,
      days: 30,
      startDate: future(S),
    });
    expect(order).toMatchObject({
      days: 30,
      weeks: 4,
      endDate: future(S + 30),
      subtotalCents: 59_898,
    });
    // The capacity lookback must reach an order that started 29 days earlier.
    expect(await free(future(S + 29))).toBe(20);
    expect(await free(future(S + 30))).toBe(100);
    expect(
      await bookStatus(sam, { kit: "4br", startDate: future(S + 29) })
    ).toBe(409);
    expect(
      await bookStatus(sam, { kit: "4br", startDate: future(S + 30) })
    ).toBe(201);
  });

  test("4 weeks is 28 days at the same price as 30 days", async () => {
    const order = await bookOrder(alex, {
      kit: "4br",
      weeks: 4,
      startDate: future(S),
    });
    expect(order).toMatchObject({
      days: 28,
      weeks: 4,
      endDate: future(S + 28),
      subtotalCents: 59_898,
    });
    expect(await free(future(S + 27))).toBe(20);
    expect(await free(future(S + 28))).toBe(100);
    expect(
      await bodyOf(alex, "POST", "/api/quote", {
        kit: "4br",
        days: 30,
        city: "Searcy",
      })
    ).toMatchObject({ days: 30, weeks: 4, subtotalCents: 59_898 });
  });

  test("availability over a 30-day window counts every overlapping day", async () => {
    await bookOrder(alex, { kit: "4br", startDate: future(S + 29), weeks: 1 });
    const body = await bodyOf<{ availableTotes: number }>(
      sam,
      "GET",
      `/api/availability?start=${future(S)}&days=30`
    );
    expect(body.availableTotes).toBe(20);
    const after = await bodyOf<{ availableTotes: number }>(
      sam,
      "GET",
      `/api/availability?start=${future(S)}&days=28`
    );
    expect(after.availableTotes).toBe(100);
    expect(
      await statusOf(sam, "GET", `/api/availability?start=${future(S)}&days=31`)
    ).toBe(400);
  });
});

describe("free-text cities", () => {
  test("any US city books; only verified cities get a tax rate", async () => {
    const memphis = await bookOrder(alex, { city: "  Memphis  " });
    expect(memphis).toMatchObject({
      city: "Memphis",
      taxCents: null,
      taxRateBps: null,
      totalCents: null,
    });
    const quirky = await bookOrder(sam, { city: "Coeur d'Alene" });
    expect(quirky.city).toBe("Coeur d'Alene");
    const proto = await bookOrder(customer("u-proto"), {
      city: "constructor",
    });
    expect(proto.taxRateBps).toBeNull();
  });

  test("service cities in any case keep their canonical name, with no stored rate", async () => {
    const order = await bookOrder(alex, { city: "  little   ROCK " });
    expect(order.city).toBe("Little Rock");
    const searcy = await bookOrder(sam, { city: "searcy" });
    expect(searcy).toMatchObject({ city: "Searcy", taxRateBps: null });
    const suffixed = await bookOrder(customer("u-suffix"), {
      city: "Searcy, AR",
    });
    expect(suffixed).toMatchObject({ city: "Searcy", taxRateBps: null });
    const spaced = await bookOrder(customer("u-spaced"), { city: "Searcy AR" });
    expect(spaced).toMatchObject({ city: "Searcy", taxRateBps: null });
    const memphis = await bookOrder(customer("u-tn"), { city: "Memphis, TN" });
    expect(memphis).toMatchObject({ city: "Memphis", taxRateBps: null });
  });
});

describe("idempotent retries", () => {
  test("Idempotency-Key is required and well formed on create", async () => {
    expect(await statusOf(alex, "POST", "/api/orders", booking())).toBe(400);
    expect(await bookStatus(alex, {}, "short")).toBe(400);
    expect(await bookStatus(alex, {}, "has space in it")).toBe(400);
  });

  test("same key replays, different body conflicts", async () => {
    const key = newKey();
    const first = await book(alex, {}, key);
    const again = await book(alex, {}, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect((again.body as Order).id).toBe((first.body as Order).id);
    expect(await bookStatus(alex, { kit: "1br" }, key)).toBe(422);
    // Keys are per customer: Sam may reuse the same string.
    expect(await bookStatus(sam, {}, key)).toBe(201);
  });

  test("a retry replays an order whose delivery date has since passed", async () => {
    const key = newKey();
    const first = await book(alex, {}, key);
    expect(first.status).toBe(201);
    // Simulate the clock moving on: the order and its stored request now name yesterday.
    const stale = booking({ startDate: chicagoDay(-1) });
    await worker.db
      .prepare(
        "UPDATE rental_orders SET start_date=?2,request_hash=?3 WHERE id=?1"
      )
      .bind(
        (first.body as Order).id,
        chicagoDay(-1),
        await fingerprint(orderInput.parse(stale))
      )
      .run();
    const retry = await call(alex, "POST", "/api/orders", stale, {
      "Idempotency-Key": key,
    });
    expect(retry.status).toBe(200);
    expect(retry.headers.get("Idempotent-Replayed")).toBe("true");
    expect((retry.body as Order).id).toBe((first.body as Order).id);
    // A new order for the same elapsed date is still refused.
    const fresh = await book(alex, { startDate: chicagoDay(-1) });
    expect(fresh.status).toBe(400);
    expect(fresh.body).toEqual({ error: "Start date must be today or later" });
  });

  test("parallel duplicates of one request create one order", async () => {
    const key = newKey();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => book(alex, {}, key))
    );
    const ids = new Set(results.map((r) => (r.body as Order).id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await bodyOf<Order[]>(alex, "GET", "/api/orders")).toHaveLength(1);
  });

  test("duplicates that take the last totes replay instead of 409", async () => {
    // Large Home holds 80 of 100 totes, so only one Apartment Move (20) fits: every copy must replay it.
    await bookOrder(sam, { kit: "4br" });
    const key = newKey();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => book(alex, { kit: "2br" }, key))
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 200)).toHaveLength(9);
    expect(await bookStatus(alex, { kit: "1br" })).toBe(409);
  });

  test("orders report whether Stripe checkout paid for them", async () => {
    const { id } = await bookOrder(alex);
    expect(
      await bodyOf<Order>(admin, "GET", `/api/orders/${id}`)
    ).toMatchObject({ payment: "unpaid" });
    await worker.db
      .prepare("UPDATE rental_orders SET pending_order_id=?2 WHERE id=?1")
      .bind(id, `po_${id}`)
      .run();
    expect(
      await bodyOf<Order>(admin, "GET", `/api/orders/${id}`)
    ).toMatchObject({ payment: "paid" });
    const mine = await bodyOf<Order[]>(alex, "GET", "/api/orders");
    expect(mine.find((o) => o.id === id)?.payment).toBe("paid");
  });

  test("the database refuses impossible stock values", async () => {
    const { id } = await bookOrder(alex);
    const overReturn = worker.db
      .prepare("UPDATE rental_orders SET returned_totes=totes+1 WHERE id=?1")
      .bind(id)
      .run();
    await expect(overReturn).rejects.toThrow(/CHECK constraint/u);
    const untracked = worker.db
      .prepare("UPDATE inventory SET total=NULL WHERE sku='tote'")
      .run();
    await expect(untracked).rejects.toThrow(/CHECK constraint/u);
  });

  test("lost replies and outages retry to exactly one order", async () => {
    // Every write commits but its reply is lost: the internal retry finds the order by key.
    const after = await call(alex, "POST", "/api/orders", booking(), {
      "Idempotency-Key": newKey(),
      "x-fault-mode": "after",
      "x-fault-rate": "1",
    });
    expect(after.status).toBe(200);
    expect(after.headers.get("Idempotent-Replayed")).toBe("true");
    expect(after.headers.get("x-faults-injected")).toBe("1");
    // D1 down for every attempt: 503 with Retry-After, then a client retry succeeds.
    const outageKey = newKey();
    const later = { startDate: future(4) };
    const down = await call(alex, "POST", "/api/orders", booking(later), {
      "Idempotency-Key": outageKey,
      "x-fault-mode": "before",
      "x-fault-rate": "1",
    });
    expect(down.status).toBe(503);
    expect(down.headers.get("Retry-After")).toBe("1");
    expect(down.headers.get("x-faults-injected")).toBe("3");
    expect(down.body).toMatchObject({ retryable: true });
    expect(await bookStatus(alex, later, outageKey)).toBe(201);
    expect(await bodyOf<Order[]>(alex, "GET", "/api/orders")).toHaveLength(2);
  });
});

// SQLite date('now') is UTC. Late-pickup math uses the server's America/Chicago business date.
const chicagoDay = (offsetDays: number) =>
  new Date(Date.parse(`${today()}T12:00:00Z`) + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);

// The API refuses past start dates, so tests that need a started order move it back in the database.
const startedToday = (id: string) =>
  worker.db
    .prepare("UPDATE rental_orders SET start_date=?2 WHERE id=?1")
    .bind(id, chicagoDay(-1))
    .run();

describe("duplicate bookings", () => {
  test("a second booking for the same start date and address is refused", async () => {
    const first = await bookOrder(alex);
    // New key, same booking: a reload or a second tab.
    const again = await book(alex);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({
      code: "duplicate_booking",
      error: `You already have a booking for this address starting ${future(3)}. Cancel it from your orders while it is still booked, or contact ArkBins to change it.`,
      orderId: first.id,
    });
    // Case and spacing don't make it a different address; another kit doesn't either.
    expect(
      await bookStatus(alex, {
        deliveryAddress: "  100 demo lane, SEARCY ",
        kit: "1br",
      })
    ).toBe(409);
    // Other customers, dates and addresses are fine.
    expect(await bookStatus(sam)).toBe(201);
    expect(await bookStatus(alex, { startDate: future(40) })).toBe(201);
    expect(
      await bookStatus(alex, {
        deliveryAddress: "9 Other Rd, Searcy",
        kit: "1br",
      })
    ).toBe(201);
    // After a cancel the slot is free to book again.
    await call(alex, "PATCH", `/api/orders/${first.id}`, { action: "cancel" });
    expect(await bookStatus(alex)).toBe(201);
  });

  test("parallel submits with different keys create one order", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => book(alex, { kit: "1br" }))
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    expect(await bodyOf<Order[]>(alex, "GET", "/api/orders")).toHaveLength(1);
  });
});

// Moves a delivered order's return date back so its pickup is late.
const overdueBy = (id: string, days: number) =>
  worker.db
    .prepare("UPDATE rental_orders SET start_date=?2,end_date=?3 WHERE id=?1")
    .bind(id, chicagoDay(-30), chicagoDay(-days))
    .run();

const deliveredLate = async (days: number, over = {}) => {
  const { id } = await bookOrder(alex, { weeks: 1, ...over });
  await startedToday(id);
  await advance(id, "booked");
  await overdueBy(id, days);
  return id;
};

describe("late pickups", () => {
  test("a late pickup must say who caused it", async () => {
    const id = await deliveredLate(3);
    const blocked = await advance(id, "delivered");
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({
      code: "late_reason_required",
      lateDays: 3,
    });
    expect(
      await bodyOf<Order>(admin, "GET", `/api/orders/${id}`)
    ).toMatchObject({ status: "delivered" });
  });

  test("customer not ready: the extra-week price per started week, no local tax", async () => {
    // 8 days late = 2 started weeks x $49.99 extra week. No stored rate, so no tax is added here.
    const id = await deliveredLate(8);
    const done = await advanceBody(id, "delivered", { lateReason: "customer" });
    expect(done).toMatchObject({
      lateDays: 8,
      lateFeeCents: 9998,
      lateReason: "customer",
      status: "picked_up",
      subtotalCents: 14_899 + 9998,
      taxCents: null,
      totalCents: null,
    });
  });

  test("the fee is the published $49.99 week: 2-week 2br pays one week", async () => {
    // Apartment Move: one late week costs $49.99 plus Searcy tax.
    const id = await deliveredLate(5, { weeks: 2 });
    expect(
      await advanceBody(id, "delivered", { lateReason: "customer" })
    ).toMatchObject({ lateFeeCents: 4999, subtotalCents: 19_900 + 4999 });
    const audit = await bodyOf<AuditEvent[]>(
      admin,
      "GET",
      `/api/admin/audit?entity=order&entityId=${id}`
    );
    expect(audit.find((e) => e.action === "late_pickup")?.detail).toEqual({
      lateDays: 5,
      lateFeeCents: 4999,
      lateReason: "customer",
    });
  });

  test("our delay records the lateness without a fee", async () => {
    const id = await deliveredLate(2);
    expect(
      await advanceBody(id, "delivered", { lateReason: "arkbins" })
    ).toMatchObject({
      lateDays: 2,
      lateFeeCents: 0,
      lateReason: "arkbins",
      totalCents: null,
    });
  });

  test("cities without a known tax rate get the fee untaxed", async () => {
    const id = await deliveredLate(1, { city: "Conway" });
    expect(
      await advanceBody(id, "delivered", { lateReason: "customer" })
    ).toMatchObject({
      lateFeeCents: 4999,
      subtotalCents: 14_899 + 4999,
      taxCents: null,
      totalCents: null,
    });
  });

  test("Stripe Tax orders add the late fee to total_cents without local tax", async () => {
    const id = await deliveredLate(1, { weeks: 2 });
    await worker.db
      .prepare(
        "UPDATE rental_orders SET tax_rate_bps=NULL,tax_cents=1716,total_cents=21616 WHERE id=?1"
      )
      .bind(id)
      .run();
    const done = await advanceBody(id, "delivered", { lateReason: "customer" });
    expect(done).toMatchObject({
      lateDays: 1,
      lateFeeCents: 4999,
      lateReason: "customer",
      status: "picked_up",
      subtotalCents: 19_900 + 4999,
      taxCents: 1716,
      totalCents: 21_616 + 4999,
    });
  });

  test("Stripe Tax orders leave totals unchanged when ArkBins was late", async () => {
    const id = await deliveredLate(1, { weeks: 2 });
    await worker.db
      .prepare(
        "UPDATE rental_orders SET tax_rate_bps=NULL,tax_cents=1716,total_cents=21616 WHERE id=?1"
      )
      .bind(id)
      .run();
    const done = await advanceBody(id, "delivered", { lateReason: "arkbins" });
    expect(done).toMatchObject({
      lateDays: 1,
      lateFeeCents: 0,
      lateReason: "arkbins",
      status: "picked_up",
      subtotalCents: 19_900,
      taxCents: 1716,
      totalCents: 21_616,
    });
  });

  test("legacy orders with a stored tax rate add late fee and local tax to total_cents", async () => {
    const id = await deliveredLate(1, { weeks: 2 });
    await worker.db
      .prepare(
        "UPDATE rental_orders SET tax_rate_bps=1125,tax_cents=2239,total_cents=22139 WHERE id=?1"
      )
      .bind(id)
      .run();
    const done = await advanceBody(id, "delivered", { lateReason: "customer" });
    expect(done).toMatchObject({
      lateDays: 1,
      lateFeeCents: 4999,
      lateReason: "customer",
      status: "picked_up",
      subtotalCents: 19_900 + 4999,
      taxCents: 2239 + 562,
      totalCents: 22_139 + 4999 + 562,
    });
  });

  test("on-time pickups take no late reason", async () => {
    const { id } = await bookOrder(alex, { weeks: 1 });
    await startedToday(id);
    await advance(id, "booked");
    expect(
      await advanceStatus(id, "delivered", { lateReason: "customer" })
    ).toBe(400);
    expect(await advanceBody(id, "delivered")).toMatchObject({
      lateDays: null,
      lateFeeCents: 0,
      status: "picked_up",
    });
  });
});

describe("fulfillment and cancellation", () => {
  test("delivery is blocked until the start date, with a clear message", async () => {
    const { id, startDate } = await bookOrder(alex, { startDate: future(2) });
    const blocked = await advanceBody(id, "booked");
    expect(blocked).toEqual({
      error: `Can't mark delivered before the start date (${startDate}).`,
    });
    expect(await advanceStatus(id, "booked")).toBe(409);
    expect(
      await bodyOf<Order>(admin, "GET", `/api/orders/${id}`)
    ).toMatchObject({ status: "booked" });
    await startedToday(id);
    expect(await advanceBody(id, "booked")).toMatchObject({
      status: "delivered",
    });
  });

  test("delivered totes stay out until picked up, even when overdue", async () => {
    const { id } = await bookOrder(alex, { weeks: 1 });
    await startedToday(id);
    const later = future(20);
    expect(await totesFree(later)).toBe(100);
    await advance(id, "booked");
    expect(await totesFree(later)).toBe(80);
    await advance(id, "delivered");
    expect(await totesFree(later)).toBe(100);
  });

  test("transitions are admin-only, guarded and safe to retry", async () => {
    const { id } = await bookOrder();
    const path = `/api/orders/${id}`;
    expect(
      await statusOf(alex, "PATCH", path, {
        action: "advance",
        expectedStatus: "booked",
      })
    ).toBe(403);
    expect(await advanceStatus(id, "delivered")).toBe(409);
    await startedToday(id);
    expect(await advanceStatus(id, "booked", { returnedTotes: 3 })).toBe(400);
    expect(await advanceBody(id, "booked")).toMatchObject({
      status: "delivered",
    });
    const retry = await advance(id, "booked");
    expect(retry.status).toBe(200);
    expect(retry.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await statusOf(alex, "PATCH", path, { action: "cancel" })).toBe(409);
    expect(await advanceStatus(id, "delivered", { returnedTotes: 99 })).toBe(
      400
    );
    expect(await advanceBody(id, "delivered")).toMatchObject({
      returnedDollies: 2,
      returnedTotes: 20,
      status: "picked_up",
    });
  });

  test("customers cancel their own booked orders with a reason", async () => {
    const { id } = await bookOrder();
    const path = `/api/orders/${id}`;
    expect(await statusOf(sam, "PATCH", path, { action: "cancel" })).toBe(404);
    const done = await call(alex, "PATCH", path, {
      action: "cancel",
      reason: "Move date changed",
    });
    expect(done.body).toMatchObject({
      cancelReason: "Move date changed",
      status: "cancelled",
    });
    expect((done.body as Order).cancelledAt).toBeString();
    const again = await call(alex, "PATCH", path, { action: "cancel" });
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await totesFree(future(3))).toBe(100);
  });

  test("a short return opens an issue and holds the missing totes", async () => {
    const { id } = await bookOrder(alex, { weeks: 1 });
    await startedToday(id);
    await advance(id, "booked");
    const picked = await advance(id, "delivered", {
      returnedDollies: 2,
      returnedTotes: 15,
    });
    expect(picked.body).toMatchObject({
      returnedTotes: 15,
      status: "picked_up",
    });
    const [issue] = await bodyOf<Issue[]>(
      admin,
      "GET",
      `/api/orders/${id}/issues`
    );
    expect(issue).toMatchObject({
      category: "missing_tote",
      reporterId: "system",
      status: "open",
    });
    expect(await totesFree(future(40))).toBe(95);
    // A retried pickup and a reconcile run do not duplicate the issue.
    await advance(id, "delivered", { returnedTotes: 15 });
    const run = await bodyOf<{ repairedShortfallIssues: number }>(
      admin,
      "POST",
      "/api/admin/reconcile"
    );
    expect(run.repairedShortfallIssues).toBe(0);
    expect(
      await bodyOf<Issue[]>(admin, "GET", `/api/orders/${id}/issues`)
    ).toHaveLength(1);
    await call(admin, "PATCH", `/api/issues/${issue?.id}`, {
      action: "resolve",
      resolution: "Customer returned 5 totes",
    });
    expect(await totesFree(future(40))).toBe(100);
  });

  test("every short return gets its own issue", async () => {
    const orders = [
      await bookOrder(alex, { weeks: 1 }),
      await bookOrder(sam, { weeks: 1 }),
    ];
    for (const { id } of orders) {
      // oxlint-disable-next-line no-await-in-loop
      await startedToday(id);
      // oxlint-disable-next-line no-await-in-loop
      await advance(id, "booked");
      // oxlint-disable-next-line no-await-in-loop
      await advance(id, "delivered", { returnedTotes: 18 });
    }
    const open = await bodyOf<Issue[]>(admin, "GET", "/api/issues?status=open");
    expect(open.map((i) => i.orderId).toSorted()).toEqual(
      orders.map((o) => o.id).toSorted()
    );
    expect(await totesFree(future(40))).toBe(96);
  });
});

describe("issues", () => {
  test("report, list, resolve, reopen", async () => {
    const { id } = await bookOrder();
    const issueKey = newKey();
    const reportBody = {
      binCode: "BIN-042",
      category: "damaged_tote",
      description: "Lid cracked on delivery",
    };
    const report = await call(
      alex,
      "POST",
      `/api/orders/${id}/issues`,
      reportBody,
      { "Idempotency-Key": issueKey }
    );
    expect(report.status).toBe(201);
    const issue = report.body as Issue;
    const replay = await call(
      alex,
      "POST",
      `/api/orders/${id}/issues`,
      reportBody,
      { "Idempotency-Key": issueKey }
    );
    expect(replay.status).toBe(200);
    expect((replay.body as Issue).id).toBe(issue.id);
    expect(
      await statusOf(sam, "POST", `/api/orders/${id}/issues`, {
        category: "other",
        description: "not mine",
      })
    ).toBe(404);
    expect(
      await statusOf(alex, "POST", `/api/orders/${id}/issues`, {
        binCode: "BOX-1",
        category: "other",
        description: "bad code",
      })
    ).toBe(400);
    expect(await bodyOf<Issue[]>(sam, "GET", "/api/issues")).toHaveLength(0);
    expect(
      await bodyOf<Issue[]>(alex, "GET", `/api/orders/${id}/issues`)
    ).toHaveLength(1);
    const path = `/api/issues/${issue.id}`;
    const resolve = { action: "resolve", resolution: "Swapped tote" };
    expect(await statusOf(alex, "PATCH", path, resolve)).toBe(403);
    expect(await bodyOf(admin, "PATCH", path, resolve)).toMatchObject({
      resolution: "Swapped tote",
      resolvedBy: "u-admin",
      status: "resolved",
    });
    const twice = await call(admin, "PATCH", path, resolve);
    expect(twice.status).toBe(200);
    expect(twice.headers.get("Idempotent-Replayed")).toBe("true");
    expect(
      await bodyOf(admin, "PATCH", path, { action: "reopen" })
    ).toMatchObject({ status: "open" });
    expect(
      await bodyOf<Issue[]>(
        admin,
        "GET",
        "/api/issues?status=open&category=damaged_tote"
      )
    ).toHaveLength(1);
    expect(
      await statusOf(admin, "PATCH", "/api/issues/nope", { action: "reopen" })
    ).toBe(404);
  });
});

describe("admin", () => {
  test("customers cannot reach admin routes", async () => {
    for (const [method, path] of [
      ["GET", "/api/admin/inventory"],
      ["PATCH", "/api/admin/inventory/tote"],
      ["GET", "/api/admin/audit"],
      ["GET", "/api/admin/health"],
      ["POST", "/api/admin/reconcile"],
    ] as const) {
      const body = method === "GET" ? undefined : { total: 1 };
      // oxlint-disable-next-line no-await-in-loop
      expect(await statusOf(alex, method, path, body)).toBe(403);
    }
  });

  test("inventory changes are validated and flag overbooking", async () => {
    expect(await bodyOf(admin, "GET", "/api/admin/inventory")).toMatchObject({
      items: [
        { sku: "dolly", total: 12 },
        { sku: "donation_tote", total: null },
        { sku: "tote", total: 100 },
      ],
    });
    expect(
      await statusOf(admin, "PATCH", "/api/admin/inventory/crate", { total: 1 })
    ).toBe(404);
    expect(
      await statusOf(admin, "PATCH", "/api/admin/inventory/tote", {
        total: null,
      })
    ).toBe(400);
    await bookOrder(alex, { kit: "4br" });
    const shrink = await bodyOf<{ overbookedDays: number }>(
      admin,
      "PATCH",
      "/api/admin/inventory/tote",
      { total: 50 }
    );
    expect(shrink.overbookedDays).toBe(14);
    const report = await bodyOf<{
      status: string;
      alerts: { check: string }[];
    }>(admin, "GET", "/api/admin/health");
    expect(report.status).toBe("critical");
    expect(report.alerts.map((a) => a.check)).toContain("overbooked_days");
    expect(await bookStatus(sam, { kit: "1br" })).toBe(409);
  });

  test("audit trail records each change without contact details", async () => {
    const { id } = await bookOrder();
    await startedToday(id);
    await advance(id, "booked");
    await advance(id, "delivered", { returnedTotes: 19 });
    await call(admin, "PATCH", "/api/admin/inventory/tote", { total: 99 });
    const events = await bodyOf<AuditEvent[]>(
      admin,
      "GET",
      `/api/admin/audit?entity=order&entityId=${id}`
    );
    // startedToday moves the start date, which the audit trail records as a reschedule.
    expect(events.map((e) => e.action)).toEqual([
      "picked_up",
      "delivered",
      "rescheduled",
      "created",
    ]);
    expect(events[0]).toMatchObject({
      actorId: "u-admin",
      detail: { from: "delivered", returnedTotes: 19, to: "picked_up" },
    });
    expect(events[0]?.requestId).toBeString();
    const all = await bodyOf<AuditEvent[]>(admin, "GET", "/api/admin/audit");
    expect(all.map((e) => `${e.entity}:${e.action}`)).toContain(
      "inventory:adjusted"
    );
    expect(all.map((e) => `${e.entity}:${e.action}`)).toContain("issue:opened");
    const text = JSON.stringify(all);
    for (const secret of ["example.test", "501-555", "Demo Lane"]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("admin order and issue queues", () => {
  test("order search matches email or order ID, and pages by cursor", async () => {
    const first = await bookOrder(sam);
    // Spread the dates so three 20-tote kits fit the 100-tote fleet.
    const second = await bookOrder(alex, { startDate: future(40) });
    const third = await bookOrder(sam, { startDate: future(41) });
    const byEmail = await bodyOf<Order[]>(admin, "GET", "/api/orders?q=U-SAM");
    expect(byEmail.map((o) => o.id)).toEqual([third.id, first.id]);
    const byId = await bodyOf<Order[]>(
      admin,
      "GET",
      `/api/orders?q=${second.id.slice(0, 8).toUpperCase()}`
    );
    expect(byId.map((o) => o.id)).toEqual([second.id]);
    expect(
      await bodyOf<Order[]>(admin, "GET", "/api/orders?q=nobody-here")
    ).toEqual([]);
    const page1 = await bodyOf<Order[]>(admin, "GET", "/api/orders?limit=2");
    expect(page1.map((o) => o.id)).toEqual([third.id, second.id]);
    const page2 = await bodyOf<Order[]>(
      admin,
      "GET",
      `/api/orders?limit=2&before=${encodeURIComponent(page1[1]?.createdAt ?? "")}`
    );
    expect(page2.map((o) => o.id)).toEqual([first.id]);
  });

  test("issues carry the order's email, start date and status for the queue", async () => {
    const { id } = await bookOrder(sam);
    await call(sam, "POST", `/api/orders/${id}/issues`, {
      category: "other",
      description: "Gate code does not work",
    });
    const [issue] = await bodyOf<
      (Issue & { orderEmail: string; orderStatus: string })[]
    >(admin, "GET", "/api/issues?status=open&category=other");
    expect(issue).toMatchObject({
      orderEmail: "u-sam@example.test",
      orderId: id,
      orderStatus: "booked",
    });
  });
});
