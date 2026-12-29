// Phone pushes: token registration, the Expo send, and the push that rides with a timeline email.
// Runs against workerd + local D1 through Miniflare (test/harness.ts). Expo is never called:
// globalThis.fetch is replaced for the in-process sends.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { dayText, EXPO_PUSH_URL, sendPush, windowText } from "../src/push";
import { arkansasAt, runTimeline } from "../src/rental-timeline";
import { customer, future, HOOK_TIMEOUT_MS, startWorker } from "./harness";

let worker: Awaited<ReturnType<typeof startWorker>>;
const realFetch = globalThis.fetch;
const pushes: { url: string; body: unknown }[] = [];
let tickets: unknown[] = [];

const token = (n: number) => `ExponentPushToken[test-token-${n}-abcdef]`;
const addUser = (id: string) =>
  worker.db
    .prepare(
      `INSERT OR IGNORE INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt")
 VALUES (?1,?1,?1||'@example.invalid',1,datetime('now'),datetime('now'))`
    )
    .bind(id)
    .run();
const tokensOf = async (id: string) => {
  const rows = await worker.db
    .prepare("SELECT token FROM push_tokens WHERE user_id=?1 ORDER BY token")
    .bind(id)
    .all<{ token: string }>();
  return rows.results.map((row) => row.token);
};

beforeAll(async () => {
  worker = await startWorker({ photos: false });
}, HOOK_TIMEOUT_MS);
afterAll(() => worker.dispose());
beforeEach(async () => {
  await worker.reset();
  await worker.db.prepare("DELETE FROM push_tokens").run();
  pushes.length = 0;
  tickets = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url !== EXPO_PUSH_URL) {
      return realFetch(input, init);
    }
    pushes.push({ url, body: JSON.parse(String(init?.body)) });
    return Promise.resolve(Response.json({ data: tickets }));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("push tokens", () => {
  test("a signed-in phone registers, moves accounts and signs out", async () => {
    await addUser("u-push-a");
    await addUser("u-push-b");
    const a = customer("u-push-a");
    const b = customer("u-push-b");
    const saved = await worker.request(a, "POST", "/api/push-tokens", {
      token: token(1),
      platform: "ios",
    });
    expect(saved.status).toBe(200);
    expect(await tokensOf("u-push-a")).toEqual([token(1)]);

    await worker.request(b, "POST", "/api/push-tokens", {
      token: token(1),
      platform: "ios",
    });
    expect(await tokensOf("u-push-a")).toEqual([]);
    expect(await tokensOf("u-push-b")).toEqual([token(1)]);

    // Someone else cannot remove it.
    await worker.request(a, "DELETE", "/api/push-tokens", { token: token(1) });
    expect(await tokensOf("u-push-b")).toEqual([token(1)]);
    await worker.request(b, "DELETE", "/api/push-tokens", { token: token(1) });
    expect(await tokensOf("u-push-b")).toEqual([]);
  });

  test("anything that is not an Expo token is refused", async () => {
    await addUser("u-push-c");
    const { status } = await worker.request(
      customer("u-push-c"),
      "POST",
      "/api/push-tokens",
      {
        token: "not-a-token",
        platform: "ios",
      }
    );
    expect(status).toBe(400);
  });
});

describe("sending", () => {
  test("one push per phone, and a phone Expo no longer knows is dropped", async () => {
    await addUser("u-push-d");
    const d = customer("u-push-d");
    await worker.request(d, "POST", "/api/push-tokens", {
      token: token(2),
      platform: "ios",
    });
    await worker.request(d, "POST", "/api/push-tokens", {
      token: token(3),
      platform: "android",
    });
    tickets = [
      { status: "ok" },
      { status: "error", details: { error: "DeviceNotRegistered" } },
    ];
    const result = await sendPush({ DB: worker.db }, "u-push-d", {
      title: "Hi",
      body: "There",
    });
    expect(result.sent).toBe(1);
    expect(pushes).toHaveLength(1);
    const sent = pushes[0]?.body as { to: string; title: string }[];
    expect(sent.map((m) => m.to)).toEqual([token(2), token(3)]);
    expect(await tokensOf("u-push-d")).toEqual([token(2)]);
  });

  test("no phones means no call to Expo, and a failure never throws", async () => {
    const none1 = await sendPush({ DB: worker.db }, "u-nobody", {
      title: "x",
      body: "y",
    });
    expect(none1.sent).toBe(0);
    expect(pushes).toHaveLength(0);
    globalThis.fetch = (() =>
      Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await addUser("u-push-e");
    await worker.db
      .prepare(
        "INSERT INTO push_tokens(token,user_id,platform) VALUES (?1,'u-push-e','ios')"
      )
      .bind(token(4))
      .run();
    const none2 = await sendPush({ DB: worker.db }, "u-push-e", {
      title: "x",
      body: "y",
    });
    expect(none2.sent).toBe(0);
  });

  test("the delivery reminder email also goes to the phone", async () => {
    await addUser("u-push-f");
    const f = customer("u-push-f");
    const booked = await worker.request(
      f,
      "POST",
      "/api/orders",
      {
        city: "Searcy",
        contactPhone: "501-555-0100",
        deliveryAddress: "1 Push Lane, Searcy",
        deliveryWindow: "10-12",
        kit: "2br",
        startDate: future(2),
        days: 7,
      },
      { "Idempotency-Key": `push-${crypto.randomUUID()}` }
    );
    expect(booked.status).toBe(201);
    const { id } = booked.body as { id: string };
    await worker.request(f, "POST", "/api/push-tokens", {
      token: token(5),
      platform: "ios",
    });
    tickets = [{ status: "ok" }];
    await runTimeline(
      { DB: worker.db },
      id,
      arkansasAt(future(1), 9),
      "req-push"
    );
    const sent = pushes.at(-1)?.body as {
      title: string;
      body: string;
      data: { orderId: string };
    }[];
    expect(sent[0]?.title).toBe("Your totes arrive tomorrow");
    expect(sent[0]?.body).toBe(
      "Your ArkBins crew comes between 10 AM and noon."
    );
    expect(sent[0]?.data.orderId).toBe(id);
  });

  test("windows and days read like people talk", () => {
    expect(windowText("12-14")).toBe("noon and 2 PM");
    expect(dayText("2027-01-09")).toBe("Saturday, January 9");
  });
});
