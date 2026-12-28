import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import type { D1Database } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { Stripe } from "stripe";

import {
  chargeInput,
  createCharge,
  openChargeCheckout,
  startExtension,
} from "../src/billing";
import type { BillingBindings } from "../src/billing";
import { app } from "../src/index";
import type { OrderQueueEvent } from "../src/queue-events";
import { linkToken } from "../src/signed-link";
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
const SECRET = "billing-test-secret-value-that-is-long-enough";
const WEBHOOK_SECRET = "whsec_billing_test_secret";
const STRIPE_KEY = "sk_test_billing_secret_key";

const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
const future = (days: number) => {
  const start = Date.parse(`${chicagoToday()}T12:00:00Z`) + days * 86_400_000;
  return new Date(start).toISOString().slice(0, 10);
};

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
const bindings = () => ({ ...env, DB: db }) as unknown as BillingBindings;

const request = (path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return app.request(path, { ...init, headers }, { ...env, DB: db });
};

const webhook = async (event: Record<string, unknown>) => {
  const payload = JSON.stringify({ object: "event", ...event });
  const stripe = new Stripe(STRIPE_KEY);
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return request("/api/auth/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });
};

interface Created {
  metadata?: Record<string, string>;
  line_items?: { quantity: number; price_data: { unit_amount: number } }[];
  success_url?: string;
}
// `earlier` is what Stripe says about the page from a previous visit.
const fakeStripe = (
  id: string,
  created: Created[] = [],
  earlier: "open" | "complete" = "open",
  expired: string[] = []
) =>
  ({
    checkout: {
      sessions: {
        create: (params: Created) => {
          created.push(params);
          return Promise.resolve({
            id,
            url: `https://checkout.stripe.test/${id}`,
          });
        },
        expire: (sessionId: string) => {
          if (earlier === "complete") {
            return Promise.reject(new Error("Session is complete"));
          }
          expired.push(sessionId);
          return Promise.resolve({ id: sessionId, status: "expired" });
        },
        retrieve: (sessionId: string) =>
          Promise.resolve({ id: sessionId, status: earlier }),
      },
    },
  }) as unknown as Stripe;

const customer = { id: "", email: "", name: "Bill Customer", role: "customer" };
const staff = {
  id: "staff-1",
  email: "staff@example.test",
  name: "Staff",
  role: "admin",
};

const seedOrder = async (
  id: string,
  options: {
    status?: string;
    start?: string;
    end?: string;
    totes?: number;
    dollies?: number;
  } = {}
) => {
  const userId = `user-${id}`;
  await db
    .prepare(
      `INSERT INTO "user"(id,name,email,"emailVerified",image,"createdAt","updatedAt")
 VALUES (?1,'Bill Customer',?2,1,NULL,'2026-12-20T00:00:00.000Z','2026-12-20T00:00:00.000Z')`
    )
    .bind(userId, `${id}@example.test`)
    .run();
  await db
    .prepare(
      `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,contact_phone,subtotal_cents,tax_cents,total_cents,status,lifecycle_status,simulated)
 VALUES (?1,?2,?3,'1br',1,?7,?8,1,'Searcy',?4,?5,'10-12','100 Bill Lane, Searcy','501-555-0100',
 12999,1072,14071,?6,'confirmed',1)`
    )
    .bind(
      id,
      userId,
      `${id}@example.test`,
      options.start ?? future(2),
      options.end ?? future(9),
      options.status ?? "booked",
      options.totes ?? 10,
      options.dollies ?? 1
    )
    .run();
  return { ...customer, id: userId, email: `${id}@example.test` };
};

const orderRow = (id: string) =>
  db
    .prepare(
      `SELECT end_date AS endDate,weeks,subtotal_cents AS subtotalCents,tax_cents AS taxCents,
 total_cents AS totalCents,status,lifecycle_status AS lifecycleStatus FROM rental_orders WHERE id=?1`
    )
    .bind(id)
    .first<{
      endDate: string;
      weeks: number;
      subtotalCents: number;
      taxCents: number;
      totalCents: number;
      status: string;
      lifecycleStatus: string;
    }>();

const field = async (id: string, key: "endDate" | "status") => {
  const row = await orderRow(id);
  return row?.[key];
};
const hookStatus = async (event: Record<string, unknown>) => {
  const response = await webhook(event);
  return response.status;
};

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      bindings: { ORIGIN },
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-billing-${crypto.randomUUID()}` },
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

describe("add a week", () => {
  test("opens a $49.99 a week checkout without changing the order", async () => {
    const user = await seedOrder("ext-start");
    const created: Created[] = [];
    const result = await startExtension({
      env: bindings(),
      stripe: fakeStripe("cs_test_ext_start", created),
      user,
      orderId: "ext-start",
      weeks: 2,
    });
    expect(result).toMatchObject({
      ok: true,
      checkoutUrl: "https://checkout.stripe.test/cs_test_ext_start",
      newEndDate: future(23),
      amountCents: 9998,
    });
    expect(created[0]?.metadata).toMatchObject({
      kind: "extension",
      rentalOrderId: "ext-start",
      extraWeeks: "2",
    });
    expect(created[0]?.line_items?.[0]).toMatchObject({
      quantity: 2,
      price_data: { unit_amount: 4999 },
    });
    expect(created[0]?.success_url).toContain("extended=1");
    expect(await field("ext-start", "endDate")).toBe(future(9));
  });

  test("refuses someone else's order and a finished rental", async () => {
    await seedOrder("ext-other");
    const stranger = { ...customer, id: "someone-else" };
    const hidden = await startExtension({
      env: bindings(),
      stripe: fakeStripe("cs_never"),
      user: stranger,
      orderId: "ext-other",
      weeks: 1,
    });
    expect(hidden).toMatchObject({ ok: false, status: 404 });

    const user = await seedOrder("ext-done", { status: "picked_up" });
    const done = await startExtension({
      env: bindings(),
      stripe: fakeStripe("cs_never"),
      user,
      orderId: "ext-done",
      weeks: 1,
    });
    expect(done).toMatchObject({ ok: false, status: 409 });
  });

  test("a delivered rental using every tote can still add a week", async () => {
    const stock = await db
      .prepare(
        `SELECT (SELECT total FROM inventory WHERE sku='tote')
 + COALESCE((SELECT outstanding FROM tote_plan WHERE id=1),0) AS totes,
 (SELECT total FROM inventory WHERE sku='dolly') AS dollies`
      )
      .first<{ totes: number; dollies: number }>();
    const user = await seedOrder("ext-full", {
      status: "delivered",
      start: future(200),
      end: future(207),
      totes: stock?.totes,
      dollies: stock?.dollies,
    });
    const result = await startExtension({
      env: bindings(),
      stripe: fakeStripe("cs_test_ext_full"),
      user,
      orderId: "ext-full",
      weeks: 1,
    });
    expect(result).toMatchObject({ ok: true, newEndDate: future(214) });
  });

  test("the paid webhook moves pickup a week once and carries the fee", async () => {
    await seedOrder("ext-paid");
    sent.length = 0;
    const event = {
      id: "evt_ext_paid",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_ext_paid",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          payment_intent: "pi_ext_paid",
          amount_subtotal: 4999,
          amount_total: 5411,
          total_details: { amount_tax: 412 },
          metadata: {
            kind: "extension",
            rentalOrderId: "ext-paid",
            extraWeeks: "1",
          },
          customer_email: "ext-paid@example.test",
        },
      },
    };
    expect(await hookStatus(event)).toBe(200);
    expect(await orderRow("ext-paid")).toMatchObject({
      endDate: future(16),
      weeks: 2,
      subtotalCents: 12_999 + 4999,
      taxCents: 1072 + 412,
      totalCents: 14_071 + 5411,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: "order.extended",
      orderId: "ext-paid",
      extension: {
        weeks: 1,
        subtotalCents: 4999,
        taxCents: 412,
        totalCents: 5411,
      },
    });

    // Stripe can send the same session again under a new event id.
    expect(await hookStatus({ ...event, id: "evt_ext_paid_again" })).toBe(200);
    expect(await field("ext-paid", "endDate")).toBe(future(16));
    expect(sent).toHaveLength(1);
  });

  test("an unpaid session changes nothing", async () => {
    await seedOrder("ext-unpaid");
    sent.length = 0;
    const response = await webhook({
      id: "evt_ext_unpaid",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_ext_unpaid",
          object: "checkout.session",
          mode: "payment",
          payment_status: "unpaid",
          metadata: {
            kind: "extension",
            rentalOrderId: "ext-unpaid",
            extraWeeks: "1",
          },
        },
      },
    });
    expect(response.status).toBe(200);
    expect(await field("ext-unpaid", "endDate")).toBe(future(9));
    expect(sent).toHaveLength(0);
  });

  test("refunding the extra week does not cancel the rental", async () => {
    sent.length = 0;
    const response = await webhook({
      id: "evt_ext_refund",
      type: "charge.refunded",
      data: {
        object: {
          id: "ch_ext_refund",
          object: "charge",
          payment_intent: "pi_ext_paid",
          metadata: {},
        },
      },
    });
    expect(response.status).toBe(200);
    expect(await orderRow("ext-paid")).toMatchObject({
      status: "booked",
      lifecycleStatus: "confirmed",
    });
    expect(sent).toHaveLength(0);
  });
});

describe("charge input", () => {
  test("null, empty and missing bin codes all mean no bin", () => {
    const base = { kind: "missing", description: "Lost", amountCents: 2500 };
    for (const binCode of [null, "", "  ", undefined]) {
      const parsed = chargeInput.safeParse({ ...base, binCode });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.binCode).toBeNull();
    }
    expect(chargeInput.parse({ ...base, binCode: " BIN-019 " }).binCode).toBe(
      "BIN-019"
    );
  });
});

describe("damage charges", () => {
  test("staff raise a charge and the webhook marks it paid once", async () => {
    await seedOrder("chg-1", {
      status: "picked_up",
      start: future(-10),
      end: future(-3),
    });
    const result = await createCharge({
      env: bindings(),
      user: staff,
      requestId: "req-chg-1",
      orderId: "chg-1",
      input: {
        kind: "damage",
        binCode: "AB-0142",
        description: "Cracked lid",
        amountCents: 2500,
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.charge).toMatchObject({
      orderId: "chg-1",
      status: "open",
      amountCents: 2500,
    });
    // Simulated orders email nobody.
    expect(result.emailed).toBe(false);
    const chargeId = result.charge.id;

    const created: Created[] = [];
    const opened = await openChargeCheckout({
      env: bindings(),
      stripe: fakeStripe("cs_test_chg_1", created),
      chargeId,
    });
    expect(opened).toMatchObject({
      ok: true,
      checkoutUrl: "https://checkout.stripe.test/cs_test_chg_1",
    });
    expect(created[0]?.metadata).toMatchObject({ kind: "charge", chargeId });

    // A second visit closes the first page before it opens a new one.
    const expired: string[] = [];
    const again = await openChargeCheckout({
      env: bindings(),
      stripe: fakeStripe("cs_test_chg_1b", [], "open", expired),
      chargeId,
    });
    expect(again).toMatchObject({ ok: true });
    expect(expired).toEqual(["cs_test_chg_1"]);

    // If the page from the last visit was already paid, no new page opens.
    const pending: Created[] = [];
    const paidEarlier = await openChargeCheckout({
      env: bindings(),
      stripe: fakeStripe("cs_never", pending, "complete"),
      chargeId,
    });
    expect("settled" in paidEarlier && paidEarlier.settled).toContain(
      "/dashboard?tab=rentals&order=chg-1"
    );
    expect(pending).toHaveLength(0);

    const paid = {
      id: "evt_chg_paid",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_chg_1",
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          payment_intent: "pi_chg_1",
          amount_total: 2706,
          total_details: { amount_tax: 206 },
          metadata: { kind: "charge", chargeId, rentalOrderId: "chg-1" },
        },
      },
    };
    expect(await hookStatus(paid)).toBe(200);
    const row = await db
      .prepare(
        "SELECT status,total_cents AS totalCents,stripe_payment_intent_id AS pi FROM order_charges WHERE id=?1"
      )
      .bind(chargeId)
      .first();
    expect(row).toMatchObject({
      status: "paid",
      totalCents: 2706,
      pi: "pi_chg_1",
    });

    // Opening the pay link again after payment goes back to the dashboard.
    const settled = await openChargeCheckout({
      env: bindings(),
      stripe: fakeStripe("cs_never"),
      chargeId,
    });
    expect(settled).toMatchObject({ ok: true });
    expect("settled" in settled && settled.settled).toContain(
      "/dashboard?tab=rentals&order=chg-1"
    );

    // Refunding the charge leaves the finished rental alone.
    sent.length = 0;
    const refund = await webhook({
      id: "evt_chg_refund",
      type: "charge.refunded",
      data: {
        object: {
          id: "ch_chg_refund",
          object: "charge",
          payment_intent: "pi_chg_1",
          metadata: { kind: "charge", chargeId },
        },
      },
    });
    expect(refund.status).toBe(200);
    expect(await field("chg-1", "status")).toBe("picked_up");
    expect(sent).toHaveLength(0);
  });

  test("an unpaid charge session is not marked paid, and booked orders take no charge", async () => {
    await seedOrder("chg-unpaid", {
      status: "picked_up",
      start: future(-10),
      end: future(-3),
    });
    const result = await createCharge({
      env: bindings(),
      user: staff,
      requestId: "req-chg-unpaid",
      orderId: "chg-unpaid",
      input: {
        kind: "missing",
        binCode: null,
        description: "Did not come back",
        amountCents: 3000,
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const chargeId = result.charge.id;
    const status = await hookStatus({
      id: "evt_chg_unpaid",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_chg_unpaid",
          object: "checkout.session",
          mode: "payment",
          payment_status: "unpaid",
          metadata: { kind: "charge", chargeId, rentalOrderId: "chg-unpaid" },
        },
      },
    });
    expect(status).toBe(200);
    const row = await db
      .prepare("SELECT status FROM order_charges WHERE id=?1")
      .bind(chargeId)
      .first<string>("status");
    expect(row).toBe("open");

    const booked = await createCharge({
      env: bindings(),
      user: staff,
      requestId: "req-chg-booked",
      orderId: "ext-start",
      input: {
        kind: "damage",
        binCode: null,
        description: "Nothing yet",
        amountCents: 3000,
      },
    });
    expect(booked).toMatchObject({ ok: false, status: 409 });
  });

  test("a pay link with a wrong token is refused", async () => {
    const response = await request("/api/charges/pay/some-charge?t=deadbeef");
    expect(response.status).toBe(404);
  });

  test("the customer cannot see charges without signing in", async () => {
    const response = await request("/api/orders/chg-1/charges");
    expect(response.status).toBe(401);
  });
});

describe("review link", () => {
  test("a signed link opens the review and saves stars", async () => {
    await seedOrder("rev-1", {
      status: "picked_up",
      start: future(-10),
      end: future(-3),
    });
    const t = await linkToken(SECRET, "review", "rev-1");
    const opened = await request(`/api/reviews?order=rev-1&t=${t}`);
    expect(opened.status).toBe(200);
    expect(await opened.json()).toMatchObject({
      orderId: "rev-1",
      open: true,
      review: null,
    });

    const saved = await request("/api/reviews", {
      method: "POST",
      headers: { origin: ORIGIN },
      body: JSON.stringify({
        orderId: "rev-1",
        token: t,
        rating: 5,
        comment: "Great totes",
      }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      orderId: "rev-1",
      rating: 5,
      comment: "Great totes",
    });

    // Changing your mind updates the same review.
    const changed = await request("/api/reviews", {
      method: "POST",
      headers: { origin: ORIGIN },
      body: JSON.stringify({ orderId: "rev-1", token: t, rating: 4 }),
    });
    expect(changed.status).toBe(200);
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM order_reviews WHERE order_id=?1")
      .bind("rev-1")
      .first<number>("n");
    expect(count).toBe(1);
  });

  test("a wrong token or an unfinished rental is refused", async () => {
    const wrong = await request("/api/reviews?order=rev-1&t=nottherighttoken");
    expect(wrong.status).toBe(404);

    // A review token for one order does not open another.
    const t = await linkToken(SECRET, "review", "rev-1");
    const swapped = await request(`/api/reviews?order=ext-start&t=${t}`);
    expect(swapped.status).toBe(404);

    const early = await linkToken(SECRET, "review", "ext-start");
    const saved = await request("/api/reviews", {
      method: "POST",
      headers: { origin: ORIGIN },
      body: JSON.stringify({ orderId: "ext-start", token: early, rating: 5 }),
    });
    expect(saved.status).toBe(409);
  });

  test("a charge token cannot be used as a review token", async () => {
    const t = await linkToken(SECRET, "charge", "rev-1");
    const response = await request(`/api/reviews?order=rev-1&t=${t}`);
    expect(response.status).toBe(404);
  });
});
