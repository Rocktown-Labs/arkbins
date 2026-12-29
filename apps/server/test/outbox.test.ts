// Test-stage email outbox (src/email.ts keepCopy, src/outbox.ts, migration 022).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { D1Database } from "@cloudflare/workers-types";

import { isOutboxStage, sendEmail } from "../src/email";
import type { OutboxEmail } from "../src/outbox";
import { admin, customer, startWorker, HOOK_TIMEOUT_MS } from "./harness";

const message = {
  to: "guest@example.test",
  subject: "Your ArkBins order",
  text: "Totes arrive Friday.",
};

// Records inserts the way D1 receives them, or throws to prove a failed copy is harmless.
const fakeDb = (fail = false) => {
  const rows: unknown[][] = [];
  const db = {
    prepare: () => ({
      bind: (...values: unknown[]) => ({
        run: () => {
          if (fail) {
            return Promise.reject(new Error("D1 down"));
          }
          rows.push(values);
          return Promise.resolve({});
        },
      }),
    }),
  } as unknown as D1Database;
  return { db, rows };
};

describe("outbox capture", () => {
  test("only local and pr-* stages keep a copy", () => {
    expect(isOutboxStage("local")).toBe(true);
    expect(isOutboxStage("pr-46")).toBe(true);
    expect(isOutboxStage("production")).toBe(false);
    expect(isOutboxStage("pr-0")).toBe(false);
    expect(isOutboxStage(undefined)).toBe(false);
  });

  test("a test stage stores the email with its provider and delivery result", async () => {
    const { db, rows } = fakeDb();
    const result = await sendEmail({ ARKBINS_STAGE: "pr-46", DB: db }, message);
    expect(result).toEqual({ delivered: false, provider: "log" });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.slice(1)).toEqual([
      message.to,
      message.subject,
      message.text,
      "log",
      0,
    ]);
  });

  test("production never stores email", async () => {
    const { db, rows } = fakeDb();
    await sendEmail({ ARKBINS_STAGE: "production", DB: db }, message);
    expect(rows).toHaveLength(0);
  });

  test("a failed copy does not fail the send", async () => {
    const { db } = fakeDb(true);
    const result = await sendEmail({ ARKBINS_STAGE: "local", DB: db }, message);
    expect(result.provider).toBe("log");
  });
});

describe("GET /api/admin/outbox", () => {
  let worker: Awaited<ReturnType<typeof startWorker>>;
  beforeAll(async () => {
    worker = await startWorker({ photos: false });
    const insert = worker.db.prepare(
      "INSERT INTO email_outbox(id,to_address,subject,body_text,provider,delivered,created_at) VALUES(?,?,?,?,?,?,?)"
    );
    await worker.db.batch([
      insert.bind(
        "e1",
        "a@example.test",
        "First",
        "one",
        "log",
        0,
        "2026-12-01T10:00:00.000Z"
      ),
      insert.bind(
        "e2",
        "b@example.test",
        "Second",
        "two",
        "log",
        0,
        "2026-12-01T11:00:00.000Z"
      ),
      insert.bind(
        "e3",
        "A@example.test",
        "Third",
        "three",
        "cloudflare",
        1,
        "2026-12-01T12:00:00.000Z"
      ),
    ]);
  }, HOOK_TIMEOUT_MS);
  afterAll(() => worker.dispose(), HOOK_TIMEOUT_MS);

  test("admins read the newest first, filtered by recipient", async () => {
    const all = await worker.request(admin, "GET", "/api/admin/outbox");
    expect(all.status).toBe(200);
    const { emails } = all.body as { emails: OutboxEmail[] };
    expect(emails.map((e) => e.id)).toEqual(["e3", "e2", "e1"]);
    expect(emails[0]?.delivered).toBe(true);
    const mine = await worker.request(
      admin,
      "GET",
      "/api/admin/outbox?to=a@example.test&limit=1"
    );
    expect(
      (mine.body as { emails: OutboxEmail[] }).emails.map((e) => e.id)
    ).toEqual(["e3"]);
  });

  test("customers are refused", async () => {
    const res = await worker.request(
      customer("u-x"),
      "GET",
      "/api/admin/outbox"
    );
    expect(res.status).toBe(403);
  });
});
