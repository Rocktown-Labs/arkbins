import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import type { D1Database } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { Stripe } from "stripe";

import { checkoutInput, createPendingCheckout } from "../src/checkout";
import { app } from "../src/index";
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
const SECRET = "webhook-test-secret-value-that-is-long-enough";
const WEBHOOK_SECRET = "whsec_webhook_test_secret";
const STRIPE_KEY = "sk_test_webhook_secret_key";

const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
const future = (days: number) => {
  const start = Date.parse(`${chicagoToday()}T12:00:00Z`) + days * 86_400_000;
  return new Date(start).toISOString().slice(0, 10);
};

const booking = (over: Record<string, unknown> = {}) =>
  checkoutInput.parse({
    email: "Queue.Renter@Gmail.com",
    city: "Searcy",
    contactPhone: "501-555-0100",
    deliveryAddress: "100 Queue Lane, Searcy",
    deliveryWindow: "10-12",
    kit: "2br",
    startDate: future(4),
    weeks: 2,
    ...over,
  });

let mf: Miniflare | undefined;
let db: D1Database;
const sent: OrderQueueEvent[] = [];

const applyMigrations = async (database: D1Database) => {
  for (const file of MIGRATIONS) {
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
    for (const statement of statements(sql)) {
      // oxlint-disable-next-line no-await-in-loop
      await database.prepare(statement).run();
    }
  }
};

const env = {
  ORIGIN,
  AUTH_URL,
  BETTER_AUTH_SECRET: SECRET,
  STRIPE_SECRET_KEY: STRIPE_KEY,
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  ARKBINS_EVENTS_QUEUE: {
    send: (message: OrderQueueEvent) => {
      sent.push(message);
      return Promise.resolve();
    },
  },
};

const request = (path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return app.request(path, { ...init, headers }, { ...env, DB: db });
};

const signed = async (payload: string) => {
  const stripe = new Stripe(STRIPE_KEY);
  return await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: WEBHOOK_SECRET,
  });
};

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      bindings: { ORIGIN },
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-webhook-${crypto.randomUUID()}` },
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

describe("stripe webhook dedupe and queue enqueue", () => {
  test("confirms payment, writes D1 state, and enqueues order.confirmed", async () => {
    sent.length = 0;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: booking({
        email: "confirm.queue@example.com",
        deliveryAddress: "200 Confirm Lane, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: "cs_test_confirm_queue",
                url: "https://checkout.stripe.test/confirm",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const payload = JSON.stringify({
      id: "evt_confirm_queue",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_confirm_queue",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          client_reference_id: created.body.orderId,
          metadata: { orderId: created.body.orderId },
          customer: "cus_confirm_queue",
          customer_email: "confirm.queue@example.com",
          customer_details: {
            email: "confirm.queue@example.com",
            name: "Confirm Queue",
          },
        },
      },
    });
    const first = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(payload) },
      body: payload,
    });
    expect(first.status).toBe(200);
    const pending = await db
      .prepare(
        `SELECT status, lifecycle_status AS lifecycleStatus, rental_order_id AS rentalOrderId
 FROM pending_orders WHERE id=?`
      )
      .bind(created.body.orderId)
      .first<{
        status: string;
        lifecycleStatus: string;
        rentalOrderId: string;
      }>();
    expect(pending).toMatchObject({
      status: "paid",
      lifecycleStatus: "confirmed",
    });
    const rental = await db
      .prepare(
        `SELECT status, lifecycle_status AS lifecycleStatus FROM rental_orders WHERE id=?`
      )
      .bind(pending?.rentalOrderId)
      .first<{ status: string; lifecycleStatus: string }>();
    expect(rental).toMatchObject({
      status: "booked",
      lifecycleStatus: "confirmed",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: "order.confirmed",
      eventId: "evt_confirm_queue",
      pendingOrderId: created.body.orderId,
      orderId: pending?.rentalOrderId,
    });
    const webhook = await db
      .prepare(`SELECT status FROM stripe_webhook_events WHERE event_id=?`)
      .bind("evt_confirm_queue")
      .first<string>("status");
    expect(webhook).toBe("processed");

    const replay = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(payload) },
      body: payload,
    });
    expect(replay.status).toBe(200);
    expect(sent).toHaveLength(1);
    const orders = await db
      .prepare("SELECT COUNT(*) AS n FROM rental_orders WHERE email=?")
      .bind("confirm.queue@example.com")
      .first<number>("n");
    expect(orders).toBe(1);
  });

  test("enqueues order.extended for extension checkout sessions", async () => {
    sent.length = 0;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: booking({
        email: "extend.queue@example.com",
        deliveryAddress: "300 Extend Lane, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: "cs_test_extend_base",
                url: "https://checkout.stripe.test/extend-base",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const confirmPayload = JSON.stringify({
      id: "evt_extend_base",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_extend_base",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          client_reference_id: created.body.orderId,
          metadata: { orderId: created.body.orderId },
          customer: "cus_extend_queue",
          customer_email: "extend.queue@example.com",
          customer_details: {
            email: "extend.queue@example.com",
            name: "Extend Queue",
          },
        },
      },
    });
    const confirmed = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(confirmPayload) },
      body: confirmPayload,
    });
    expect(confirmed.status).toBe(200);
    const rentalOrderId = await db
      .prepare("SELECT rental_order_id FROM pending_orders WHERE id=?")
      .bind(created.body.orderId)
      .first<string>("rental_order_id");
    sent.length = 0;
    const payload = JSON.stringify({
      id: "evt_extend_queue",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_extend_queue",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          metadata: {
            kind: "extension",
            orderId: created.body.orderId,
            rentalOrderId,
            extraWeeks: "1",
          },
          customer: "cus_extend_queue",
          customer_email: "extend.queue@example.com",
        },
      },
    });
    const extended = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(payload) },
      body: payload,
    });
    expect(extended.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: "order.extended",
      eventId: "evt_extend_queue",
      orderId: rentalOrderId,
    });
  });

  test("refunds enqueue order.refunded and move lifecycle to refunded", async () => {
    sent.length = 0;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: booking({
        email: "refund.queue@example.com",
        deliveryAddress: "400 Refund Lane, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: "cs_test_refund_queue",
                url: "https://checkout.stripe.test/refund",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const confirmPayload = JSON.stringify({
      id: "evt_refund_base",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_refund_queue",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          client_reference_id: created.body.orderId,
          metadata: { orderId: created.body.orderId },
          customer: "cus_refund_queue",
          customer_email: "refund.queue@example.com",
          customer_details: {
            email: "refund.queue@example.com",
            name: "Refund Queue",
          },
        },
      },
    });
    const confirmed = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(confirmPayload) },
      body: confirmPayload,
    });
    expect(confirmed.status).toBe(200);
    sent.length = 0;
    const payload = JSON.stringify({
      id: "evt_refund_queue",
      object: "event",
      type: "charge.refunded",
      data: {
        object: {
          id: "ch_refund_queue",
          object: "charge",
          customer: "cus_refund_queue",
          metadata: { orderId: created.body.orderId },
        },
      },
    });
    const refunded = await request("/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": await signed(payload) },
      body: payload,
    });
    expect(refunded.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: "order.refunded",
      eventId: "evt_refund_queue",
      pendingOrderId: created.body.orderId,
    });
    const pending = await db
      .prepare(
        `SELECT lifecycle_status AS lifecycleStatus FROM pending_orders WHERE id=?`
      )
      .bind(created.body.orderId)
      .first<string>("lifecycleStatus");
    expect(pending).toBe("refunded");
  });
});
