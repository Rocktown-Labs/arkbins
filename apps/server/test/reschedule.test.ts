// Reschedules, the calendar's full-day feed and the crew role, on workerd + local D1.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { skipsEmail } from "../src/email";
import type { Order } from "../src/orders";
import {
  admin,
  customer,
  future,
  startWorker,
  HOOK_TIMEOUT_MS,
} from "./harness";
import type { User } from "./harness";

const alex = customer("u-alex");
const sam = customer("u-sam");
const crew: User = {
  email: "driver@example.test",
  id: "u-crew",
  name: "Driver",
  role: "crew" as User["role"],
};

let worker: Awaited<ReturnType<typeof startWorker>>;
const book = (user: User, over: Record<string, unknown> = {}) =>
  worker.request(
    user,
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: `${crypto.randomUUID().slice(0, 4)} Demo Lane, Searcy`,
      deliveryWindow: "10-12",
      kit: "2br",
      startDate: future(5),
      weeks: 2,
      ...over,
    },
    { "Idempotency-Key": `key-${crypto.randomUUID()}` }
  );
const bookOrder = async (user: User, over: Record<string, unknown> = {}) => {
  const res = await book(user, over);
  expect([res.status, res.body]).toMatchObject([201, {}]);
  return res.body as Order;
};
const move = (user: User, id: string, startDate: string, window = "10-12") =>
  worker.request(user, "PATCH", `/api/orders/${id}`, {
    action: "reschedule",
    deliveryWindow: window,
    startDate,
  });

// Awaits a request and returns just its HTTP status.
const statusOf = async (pending: Promise<{ status: number }>) => {
  const { status } = await pending;
  return status;
};

beforeAll(async () => {
  worker = await startWorker({ photos: false });
}, HOOK_TIMEOUT_MS);
beforeEach(async () => {
  await worker.reset();
}, HOOK_TIMEOUT_MS);
afterAll(async () => {
  await worker?.dispose();
}, HOOK_TIMEOUT_MS);

describe("reschedule", () => {
  test("the owner moves delivery; pickup moves with it and the audit trail says so", async () => {
    const order = await bookOrder(alex);
    const res = await move(alex, order.id, future(9), "14-16");
    expect(res.status).toBe(200);
    const moved = res.body as Order;
    expect(moved).toMatchObject({
      deliveryWindow: "14-16",
      endDate: future(9 + order.days),
      startDate: future(9),
      status: "booked",
      totalCents: order.totalCents,
    });
    const audit = await worker.request(
      admin,
      "GET",
      `/api/admin/audit?entity=order&entityId=${order.id}`
    );
    const events = audit.body as {
      action: string;
      detail: Record<string, string>;
    }[];
    expect(events.find((e) => e.action === "rescheduled")?.detail).toEqual({
      fromDate: future(5),
      fromWindow: "10-12",
      toDate: future(9),
      toWindow: "14-16",
    });
    // Sending the same move again is a harmless replay.
    const again = await move(alex, order.id, future(9), "14-16");
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
  });

  test("strangers can't move an order; a booking near delivery needs staff", async () => {
    const order = await bookOrder(alex, { startDate: future(1) });
    expect(await statusOf(move(sam, order.id, future(6)))).toBe(404);
    const late = await move(alex, order.id, future(6));
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: "reschedule_too_late" });
    expect(await statusOf(move(admin, order.id, future(6)))).toBe(200);
  });

  test("a full day is refused with the same friendly shortage as checkout", async () => {
    // 100 totes: a 4br kit (80) plus a 2br (20) fill the day.
    await bookOrder(sam, { kit: "4br", startDate: future(12) });
    const order = await bookOrder(alex, { startDate: future(30) });
    await bookOrder(customer("u-3"), { startDate: future(12) });
    const res = await move(alex, order.id, future(12));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      availableTotes: 0,
      code: "insufficient_totes",
    });
    // Its own totes don't count against it: moving within its own dates fits.
    expect(await statusOf(move(alex, order.id, future(31)))).toBe(200);
  });

  test("past dates and delivered orders can't be moved", async () => {
    const order = await bookOrder(alex);
    expect(await statusOf(move(alex, order.id, future(-1)))).toBe(400);
    await worker.db
      .prepare("UPDATE rental_orders SET status='delivered' WHERE id=?1")
      .bind(order.id)
      .run();
    expect(await statusOf(move(admin, order.id, future(8)))).toBe(409);
  });
});

describe("calendar days", () => {
  test("full days are closed with a reason; open days list their windows", async () => {
    await bookOrder(sam, { kit: "4br", startDate: future(20) });
    await bookOrder(alex, { startDate: future(20) });
    const res = await worker.request(
      undefined,
      "GET",
      `/api/availability/days?from=${future(-1)}&weeks=2&kit=1br&count=30`
    );
    expect(res.status).toBe(200);
    const { days } = res.body as {
      days: {
        date: string;
        open: boolean;
        reason: string | null;
        windows: string[];
      }[];
    };
    expect(days).toHaveLength(30);
    expect(days[0]).toMatchObject({ open: false, reason: "past" });
    // A 2-week rental starting up to 13 days before day 20 overlaps the full day.
    expect(days.find((d) => d.date === future(20))).toMatchObject({
      open: false,
      reason: "totes",
    });
    expect(days.find((d) => d.date === future(7))).toMatchObject({
      open: false,
    });
    // Starting on day 6, a 2-week rental is back before the full day.
    const open = days.find((d) => d.date === future(6));
    expect(open?.open).toBe(true);
    expect(open?.windows.length).toBeGreaterThan(0);
  });

  test("bad queries are refused", async () => {
    const res = await worker.request(
      undefined,
      "GET",
      `/api/availability/days?from=${future(1)}&weeks=2&kit=castle`
    );
    expect(res.status).toBe(400);
  });
});

describe("crew role", () => {
  test("crew reach the route and the field screens, not money or stock", async () => {
    const order = await bookOrder(alex);
    expect(
      await statusOf(worker.request(crew, "GET", "/api/admin/dispatch"))
    ).toBe(200);
    for (const [method, path] of [
      ["GET", "/api/admin/inventory"],
      ["GET", "/api/admin/health"],
      ["GET", "/api/admin/orders"],
      ["PATCH", "/api/admin/inventory/tote"],
      ["PATCH", "/api/admin/crew-plan"],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      const { status } = await worker.request(
        crew,
        method,
        path,
        method === "GET" ? undefined : { crews: 3 }
      );
      expect([path, status]).toEqual([path, 403]);
    }
    // Crew can read the order they deliver but can't cancel or move it.
    expect(
      await statusOf(worker.request(crew, "GET", `/api/orders/${order.id}`))
    ).toBe(200);
    expect(
      await statusOf(
        worker.request(crew, "PATCH", `/api/orders/${order.id}`, {
          action: "cancel",
        })
      )
    ).toBe(403);
    expect(await statusOf(move(crew, order.id, future(8)))).toBe(403);
  });
});

describe("test-copy email", () => {
  test("simulated orders email only on stages with a test inbox", () => {
    expect(skipsEmail({ ARKBINS_STAGE: "production" }, 1)).toBe(true);
    expect(skipsEmail({ ARKBINS_STAGE: "pr-46" }, 1)).toBe(false);
    expect(skipsEmail({ ARKBINS_STAGE: "production" }, 0)).toBe(false);
  });
});
