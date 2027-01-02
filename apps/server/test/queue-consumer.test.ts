import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import type { D1Database, MessageBatch } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import {
  handleEventsBatch,
  processOrderQueueEvent,
} from "../src/queue-consumer";
import type { OrderQueueEvent } from "../src/queue-events";
import { statements, HOOK_TIMEOUT_MS } from "./harness";

const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();

const ORIGIN = "http://localhost:3001";
const AUTH_URL = "http://localhost:3000";
const SECRET = "queue-test-secret-value-that-is-long-enough";

let mf: Miniflare | undefined;
let db: D1Database;

const applyMigrations = async (database: D1Database) => {
  for (const file of MIGRATIONS) {
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
    for (const statement of statements(sql)) {
      // oxlint-disable-next-line no-await-in-loop
      await database.prepare(statement).run();
    }
  }
};

const env = () => ({
  DB: db,
  ORIGIN,
  AUTH_URL,
  BETTER_AUTH_SECRET: SECRET,
});

const insertPaidOrder = async (orderId: string, email: string) => {
  await db
    .prepare(
      `INSERT INTO "user"(id,name,email,"emailVerified",image,"createdAt","updatedAt")
 VALUES (?1,'Queue User',?2,1,NULL,'2026-12-20T00:00:00.000Z','2026-12-20T00:00:00.000Z')`
    )
    .bind(`user-${orderId}`, email)
    .run();
  await db
    .prepare(
      `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,contact_phone,subtotal_cents,status,lifecycle_status)
 VALUES (?1,?2,?3,'2br',2,20,2,1,'Searcy','2026-12-22','2027-01-05','10-12',
 '100 Queue Lane, Searcy','501-555-0100',19900,'booked','confirmed')`
    )
    .bind(orderId, `user-${orderId}`, email)
    .run();
};

interface TrackedMessage {
  id: string;
  timestamp: Date;
  body: unknown;
  attempts: number;
  acked: boolean;
  retried: boolean;
  ack: () => void;
  retry: () => void;
}

const tracked = (body: unknown, id = crypto.randomUUID()): TrackedMessage => {
  const message: TrackedMessage = {
    id,
    timestamp: new Date(),
    body,
    attempts: 1,
    acked: false,
    retried: false,
    ack: () => {
      message.acked = true;
    },
    retry: () => {
      message.retried = true;
    },
  };
  return message;
};

const batchOf = (
  messages: TrackedMessage[],
  queue = "arkbins-events-pr-10"
): MessageBatch<unknown> =>
  ({
    messages,
    queue,
    metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } },
    ackAll: () => {
      for (const message of messages) {
        message.ack();
      }
    },
    retryAll: () => {
      for (const message of messages) {
        message.retry();
      }
    },
  }) as unknown as MessageBatch<unknown>;

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-queue-${crypto.randomUUID()}` },
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
    })
  );
  await mf.ready;
  db = await mf.getD1Database("DB");
  await applyMigrations(db);
}, HOOK_TIMEOUT_MS);
afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("queue consumer", () => {
  test("processes a confirmed batch, sends mail hooks, and acks", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    const email = `confirm-${orderId}@example.test`;
    await insertPaidOrder(orderId, email);
    const event: OrderQueueEvent = {
      type: "order.confirmed",
      eventId: "evt_confirm",
      pendingOrderId: "pending-confirm",
      orderId,
      userId: `user-${orderId}`,
      email,
      customerName: "Queue User",
    };
    const message = tracked(event);
    await handleEventsBatch(batchOf([message]), env());
    expect(message.acked).toBe(true);
    expect(message.retried).toBe(false);
    const handled = await db
      .prepare(
        `SELECT action FROM audit_events WHERE entity='order' AND entity_id=? AND action=?`
      )
      .bind(orderId, "queue.order.confirmed")
      .first<string>("action");
    expect(handled).toBe("queue.order.confirmed");
    const links = await db
      .prepare("SELECT COUNT(*) AS n FROM verification")
      .first<number>("n");
    expect(links ?? 0).toBeGreaterThan(0);
  });

  test("simulated sandbox orders send no sign-in or confirmation email", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    const email = `sim-${orderId}@example.test`;
    const pendingId = `pending-${orderId}`;
    await insertPaidOrder(orderId, email);
    await db
      .prepare(
        `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,contact_phone,subtotal_cents,amount_cents,status,simulated)
 VALUES (?1,?2,'2br',2,20,2,1,'Searcy','2026-12-22','2027-01-05','10-12',
 '100 Queue Lane, Searcy','501-555-0100',19900,19900,'paid',1)`
      )
      .bind(pendingId, email)
      .run();
    const before =
      (await db
        .prepare("SELECT COUNT(*) AS n FROM verification")
        .first<number>("n")) ?? 0;
    await processOrderQueueEvent(env(), {
      type: "order.confirmed",
      eventId: "evt_simulated",
      pendingOrderId: pendingId,
      orderId,
      userId: `user-${orderId}`,
      email,
      customerName: "Queue User",
    });
    const after =
      (await db
        .prepare("SELECT COUNT(*) AS n FROM verification")
        .first<number>("n")) ?? 0;
    expect(after).toBe(before);
  });

  test("simulated sandbox orders send confirmation and extension emails on test-copy stages", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    const email = `sim-preview-${orderId}@example.invalid`;
    const pendingId = `pending-${orderId}`;
    const previewEnv = { ...env(), ARKBINS_STAGE: "pr-50" };
    await insertPaidOrder(orderId, email);
    await db
      .prepare("UPDATE rental_orders SET simulated=1 WHERE id=?1")
      .bind(orderId)
      .run();
    await db
      .prepare(
        `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,contact_phone,subtotal_cents,amount_cents,status,simulated)
 VALUES (?1,?2,'2br',2,20,2,1,'Searcy','2026-12-22','2027-01-05','10-12',
 '100 Queue Lane, Searcy','501-555-0100',19900,19900,'paid',1)`
      )
      .bind(pendingId, email)
      .run();
    const beforeLinks =
      (await db
        .prepare("SELECT COUNT(*) AS n FROM verification")
        .first<number>("n")) ?? 0;
    await processOrderQueueEvent(previewEnv, {
      type: "order.confirmed",
      eventId: `evt_sim_preview_${orderId}`,
      pendingOrderId: pendingId,
      orderId,
      userId: `user-${orderId}`,
      email,
      customerName: "Queue User",
    });
    const afterLinks =
      (await db
        .prepare("SELECT COUNT(*) AS n FROM verification")
        .first<number>("n")) ?? 0;
    expect(afterLinks).toBeGreaterThan(beforeLinks);
    const afterConfirm = await db
      .prepare(
        "SELECT subject FROM email_outbox WHERE lower(to_address)=?1 ORDER BY created_at ASC"
      )
      .bind(email.toLowerCase())
      .all<{ subject: string }>();
    const confirmSubjects = afterConfirm.results.map((row) => row.subject);
    expect(confirmSubjects.some((s) => /confirmed/iu.test(s))).toBe(true);

    await processOrderQueueEvent(previewEnv, {
      type: "order.extended",
      eventId: `evt_sim_ext_preview_${orderId}`,
      pendingOrderId: null,
      orderId,
      email,
      extraWeeks: 1,
      extension: {
        weeks: 1,
        weekCents: 4999,
        subtotalCents: 4999,
        taxCents: 0,
        totalCents: 4999,
      },
    });
    const afterExtend = await db
      .prepare(
        "SELECT subject FROM email_outbox WHERE lower(to_address)=?1 ORDER BY created_at ASC"
      )
      .bind(email.toLowerCase())
      .all<{ subject: string }>();
    expect(afterExtend.results.length).toBe(afterConfirm.results.length + 1);
  });

  test("replays are idempotent and still ack", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    const email = `replay-${orderId}@example.test`;
    await insertPaidOrder(orderId, email);
    const event: OrderQueueEvent = {
      type: "order.extended",
      eventId: "evt_extend",
      pendingOrderId: null,
      orderId,
      email,
      extraWeeks: 1,
    };
    await processOrderQueueEvent(env(), event);
    await processOrderQueueEvent(env(), event);
    const count = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM audit_events WHERE entity='order' AND entity_id=? AND action=?`
      )
      .bind(orderId, "queue.order.extended.evt_extend")
      .first<number>("n");
    expect(count).toBe(1);

    // A second paid extension on the same rental is its own event and is handled.
    await processOrderQueueEvent(env(), { ...event, eventId: "evt_extend_2" });
    const both = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM audit_events WHERE entity='order' AND entity_id=? AND action LIKE 'queue.order.extended.%'`
      )
      .bind(orderId)
      .first<number>("n");
    expect(both).toBe(2);
  });

  test("refunded events are processed and acked", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    const email = `refund-${orderId}@example.test`;
    await insertPaidOrder(orderId, email);
    const event: OrderQueueEvent = {
      type: "order.refunded",
      eventId: "evt_refund",
      pendingOrderId: null,
      orderId,
      email,
    };
    const message = tracked(event);
    await handleEventsBatch(batchOf([message]), env());
    expect(message.acked).toBe(true);
  });

  test("invalid payloads are acked and failures retry the message", async () => {
    const invalid = tracked({ type: "order.unknown" });
    await handleEventsBatch(batchOf([invalid]), env());
    expect(invalid.acked).toBe(true);
    expect(invalid.retried).toBe(false);

    const broken = tracked({
      type: "order.confirmed",
      eventId: "evt_fail",
      pendingOrderId: "missing",
      orderId: "missing-order",
      userId: "missing-user",
      email: "missing@example.test",
      customerName: "Missing",
    });
    const failingEnv = {
      ...env(),
      DB: {
        prepare: () => {
          throw new Error("D1_ERROR: Network connection lost.");
        },
      } as unknown as D1Database,
    };
    await handleEventsBatch(batchOf([broken]), failingEnv);
    expect(broken.retried).toBe(true);
    expect(broken.acked).toBe(false);
  });

  test("dead-letter batches are logged and acked without retry", async () => {
    const message = tracked({ type: "order.confirmed", orderId: "dlq-order" });
    await handleEventsBatch(
      batchOf([message], "arkbins-events-dlq-pr-10"),
      env()
    );
    expect(message.acked).toBe(true);
    expect(message.retried).toBe(false);
  });
});
