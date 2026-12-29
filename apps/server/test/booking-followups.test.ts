// Runs against workerd + local D1 through Miniflare (test/harness.ts).
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import type { Order } from "../src/orders";
import { arkansasAt, runTimeline } from "../src/rental-timeline";
import type { TimelineEnv } from "../src/rental-timeline";
import { customer, future, startWorker, HOOK_TIMEOUT_MS } from "./harness";

const alex = customer("u-alex");
const sam = customer("u-sam");

let worker: Awaited<ReturnType<typeof startWorker>>;
const realFetch = globalThis.fetch;

const book = async (
  user = alex,
  over: Record<string, unknown> = {}
): Promise<Order> => {
  const { body, status } = await worker.request(
    user,
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: "100 Demo Lane, Searcy",
      deliveryWindow: "10-12",
      kit: "2br",
      startDate: future(3),
      weeks: 2,
      ...over,
    },
    { "Idempotency-Key": crypto.randomUUID() }
  );
  expect(status).toBe(201);
  return body as Order;
};

const totesFree = async (start: string) => {
  const { body } = await worker.request(
    alex,
    "GET",
    `/api/availability?start=${start}&weeks=1`
  );
  return (body as { availableTotes: number }).availableTotes;
};

beforeAll(async () => {
  worker = await startWorker({ photos: false });
}, HOOK_TIMEOUT_MS);
beforeEach(async () => {
  await worker.reset();
}, HOOK_TIMEOUT_MS);
afterEach(() => {
  globalThis.fetch = realFetch;
});
afterAll(async () => {
  await worker?.dispose();
}, HOOK_TIMEOUT_MS);

describe("booking follow-ups", () => {
  test("an extension past 30 days still holds its totes", async () => {
    const order = await book(alex, { kit: "4br" });
    const later = future(45);
    expect(await totesFree(later)).toBe(100);
    // An extension moves only the pickup date, so the rental now runs past 30 days.
    await worker.db
      .prepare("UPDATE rental_orders SET end_date=?2 WHERE id=?1")
      .bind(order.id, future(60))
      .run();
    expect(await totesFree(later)).toBe(100 - order.totes);
    // Another booking that would need those totes is refused.
    const full = await worker.request(
      sam,
      "POST",
      "/api/orders",
      {
        city: "Searcy",
        contactPhone: "501-555-0101",
        deliveryAddress: "200 Second St, Searcy",
        deliveryWindow: "10-12",
        kit: "4br",
        startDate: later,
        weeks: 1,
      },
      { "Idempotency-Key": crypto.randomUUID() }
    );
    expect(full.status).toBe(409);
  });

  test("a failing email retries, then stops after 6 tries", async () => {
    const order = await book();
    let sends = 0;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://api.resend.com")) {
        sends += 1;
        return Promise.resolve(new Response("down", { status: 503 }));
      }
      return realFetch(input, init);
    }) as typeof fetch;
    const env = {
      DB: worker.db,
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test",
      ORIGIN: "http://localhost:3001",
    } as unknown as TimelineEnv;
    // The reminder is due at 9 AM the day before delivery.
    const due = arkansasAt(future(2), 9);
    const nexts: (number | null)[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      // oxlint-disable-next-line no-await-in-loop
      nexts.push(await runTimeline(env, order.id, due + attempt, "test"));
    }
    expect(sends).toBe(6);
    // Retries are scheduled until it gives up; then nothing is pending.
    expect(nexts.slice(0, 5).every((at) => at !== null)).toBe(true);
    expect(nexts.slice(5)).toEqual([null, null, null]);
    const failed = await worker.db
      .prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE entity_id=?1 AND action='email.delivery_reminder.failed'"
      )
      .bind(order.id)
      .first<{ n: number }>();
    expect(failed?.n).toBe(6);
  });
});
