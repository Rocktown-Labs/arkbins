import { afterAll, beforeAll, describe, expect, test } from "bun:test";
// Guest checkout, Stripe webhook, magic-link allowlist, and Google account linking.
import { readdirSync, readFileSync } from "node:fs";

import type { D1Database } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { Stripe } from "stripe";

import { AUTH_ALLOWLIST, canCreateUser, createAuth } from "../src/auth";
import {
  cancelPendingCheckout,
  checkoutInput,
  checkoutStatus,
  createPendingCheckout,
  expireCheckoutSession,
  fulfillCheckoutSession,
  verifyStripeEvent,
} from "../src/checkout";
import { app } from "../src/index";
import { capacitySql } from "../src/order-ops";
import { syncActiveTimelines } from "../src/rental-timeline";
import { paymentsMode, stripeConfigured } from "../src/stripe-client";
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
const SECRET = "checkout-test-secret-value-that-is-long-enough";
const WEBHOOK_SECRET = "whsec_checkout_test_secret";
const STRIPE_KEY = "sk_test_checkout_secret_key";

const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
const future = (days: number) => {
  const start = Date.parse(`${chicagoToday()}T12:00:00Z`) + days * 86_400_000;
  return new Date(start).toISOString().slice(0, 10);
};

const booking = (over: Record<string, unknown> = {}) => ({
  agreement: {
    name: "Guest Renter",
    signature: "Guest Renter",
    pickup: "Morning",
    accepted: true,
  },
  email: "Guest.Renter@Gmail.com",
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Demo Lane, Searcy",
  deliveryWindow: "10-12",
  kit: "2br",
  startDate: future(3),
  weeks: 2,
  ...over,
});
// Parsed like the route parses a request body, so the rental length is normalized.
const parsedBooking = (over: Record<string, unknown> = {}) =>
  checkoutInput.parse(booking(over));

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

const env = {
  ORIGIN,
  AUTH_URL,
  ARKBINS_STAGE: "local",
  BETTER_AUTH_SECRET: SECRET,
  STRIPE_SECRET_KEY: STRIPE_KEY,
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
};

beforeAll(async () => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      bindings: { ORIGIN },
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-checkout-${crypto.randomUUID()}` },
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
    })
  );
  mf = runtime;
  await runtime.ready;
  db = await runtime.getD1Database("DB");
  await applyMigrations(db);
}, HOOK_TIMEOUT_MS);

const request = (
  path: string,
  init: RequestInit & { origin?: string | null } = {}
) => {
  const headers = new Headers(init.headers);
  if (init.origin !== null) {
    headers.set("origin", init.origin ?? ORIGIN);
  }
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return app.request(path, { ...init, headers }, { ...env, DB: db });
};

afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("preview boot without optional secrets", () => {
  test("server root responds and payments stay off until Stripe is configured", async () => {
    const res = await request("/");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      service: "arkbins-server",
      payments: true,
    });
    expect(stripeConfigured({})).toBe(false);
    const boot = await app.request(
      "/",
      {},
      {
        DB: db,
        ORIGIN,
        AUTH_URL,
        BETTER_AUTH_SECRET: SECRET,
      }
    );
    expect(boot.status).toBe(200);
    expect(await boot.json()).toMatchObject({ payments: false });
    const pending = await createPendingCheckout({
      db,
      env: { ORIGIN },
      input: parsedBooking({
        email: "preview@example.com",
        deliveryAddress: "500 Preview Road, Searcy",
      }),
    });
    expect(pending.ok).toBe(false);
    if (pending.ok) {
      return;
    }
    expect(pending.status).toBe(503);
    const rows = await db
      .prepare("SELECT COUNT(*) AS n FROM pending_orders WHERE email=?")
      .bind("preview@example.com")
      .first<number>("n");
    expect(rows ?? 0).toBe(0);
    const retry = await createPendingCheckout({
      db,
      env: { ORIGIN },
      input: parsedBooking({
        email: "preview@example.com",
        deliveryAddress: "500 Preview Road, Searcy",
      }),
    });
    expect(retry.ok).toBe(false);
    if (!retry.ok) {
      expect(retry.status).toBe(503);
    }
  });
});

describe("unauthenticated guest checkout", () => {
  test("public catalog and quote work without a session", async () => {
    const catalog = await request("/api/catalog", { method: "GET" });
    expect(catalog.status).toBe(200);
    const quote = await request("/api/quote", {
      method: "POST",
      body: JSON.stringify({ kit: "1br", weeks: 2, city: "Searcy" }),
    });
    expect(quote.status).toBe(200);
    expect(await quote.json()).toMatchObject({ subtotalCents: 12_999 });
  });

  test("saves a pending order and keeps ArkBins booking rules", async () => {
    const unsigned = await request("/api/checkout", {
      method: "POST",
      body: JSON.stringify(booking({ agreement: undefined })),
    });
    expect(unsigned.status).toBe(400);
    const past = await request("/api/checkout", {
      method: "POST",
      body: JSON.stringify(booking({ startDate: "2020-01-01" })),
    });
    expect(past.status).toBe(400);

    const invalid = await request("/api/checkout", {
      method: "POST",
      body: JSON.stringify(booking({ kit: "studio" })),
    });
    expect(invalid.status).toBe(400);

    const created = await createPendingCheckout({
      db,
      env: {
        ORIGIN,
        STRIPE_SECRET_KEY: STRIPE_KEY,
      },
      input: parsedBooking({
        email: "Guest.Renter@Gmail.com",
        extras: {
          stacks: 0,
          dollies: 1,
          blankets: 0,
          donations: 1,
          travel: false,
        },
      }),
      stripe: {
        checkout: {
          sessions: {
            create: (params: Stripe.Checkout.SessionCreateParams) => {
              expect(params.mode).toBe("payment");
              expect(params.line_items).toEqual([
                expect.objectContaining({
                  price_data: expect.objectContaining({
                    unit_amount: 21_400,
                    tax_behavior: "exclusive",
                  }),
                }),
              ]);
              expect(params.customer_email).toBe("guest.renter@gmail.com");
              expect(params.customer_creation).toBe("always");
              expect(params.client_reference_id).toBeTruthy();
              expect(params.metadata?.orderId).toBe(params.client_reference_id);
              expect(params.success_url).toContain("/book/success");
              expect(params.cancel_url).toContain("/book/cancel");
              return {
                id: "cs_test_guest",
                url: "https://checkout.stripe.test/cs_test_guest",
              };
            },
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.body.checkoutUrl).toContain("checkout.stripe.test");
    const pending = await db
      .prepare(
        "SELECT email,status,amount_cents AS amountCents,kit,weeks FROM pending_orders WHERE id=?"
      )
      .bind(created.body.orderId)
      .first<{
        email: string;
        status: string;
        amountCents: number;
        kit: string;
        weeks: number;
      }>();
    expect(pending).toMatchObject({
      email: "guest.renter@gmail.com",
      status: "pending",
      kit: "2br",
      weeks: 2,
      amountCents: 21_400,
    });
  });

  test("sends the price before tax with Stripe Tax on the Checkout session", async () => {
    let params = {} as Stripe.Checkout.SessionCreateParams;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      idempotencyKey: "stripe-tax-session-key",
      input: parsedBooking({
        email: "stripe-tax-session@example.invalid",
        startDate: future(46),
      }),
      stripe: {
        checkout: {
          sessions: {
            create: (p: Stripe.Checkout.SessionCreateParams) => {
              params = p;
              return Promise.resolve({
                id: "cs_test_stripe_tax",
                url: "https://checkout.stripe.test/cs_test_stripe_tax",
              });
            },
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    expect(params.automatic_tax).toEqual({ enabled: true });
    expect(params.billing_address_collection).toBe("required");
    expect(params.line_items[0].price_data.tax_behavior).toBe("exclusive");
    expect(params.line_items[0].price_data.unit_amount).toBe(19_900);
  });

  test("adds Packing & Loading Help as a separate Stripe line and persists it", async () => {
    const startDate = future(500);
    const email = "helper.renter@example.invalid";
    const deliveryAddress = "77 Helper Lane, Searcy";
    let params = {} as Stripe.Checkout.SessionCreateParams;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      idempotencyKey: "helper-checkout-key",
      input: parsedBooking({
        email,
        startDate,
        deliveryAddress,
        helpers: { crew: 2, hours: 3, dayMode: "same" },
      }),
      stripe: {
        checkout: {
          sessions: {
            create: (p: Stripe.Checkout.SessionCreateParams) => {
              params = p;
              return Promise.resolve({
                id: "cs_test_helpers",
                url: "https://checkout.stripe.test/cs_test_helpers",
              });
            },
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    // Apartment 2-week base $199 + 2 helpers × 3 hours × $55 = $529 before tax.
    expect(created.body.amountCents).toBe(19_900 + 33_000);
    expect(created.body.laborCents).toBe(33_000);
    expect(created.body.helpers).toEqual({
      crew: 2,
      hours: 3,
      dayMode: "same",
      date: startDate,
      window: "10-12",
    });

    expect(params.automatic_tax).toEqual({ enabled: true });
    expect(params.billing_address_collection).toBe("required");
    expect(params.line_items).toHaveLength(2);
    expect(params.line_items?.[0]?.price_data).toMatchObject({
      currency: "usd",
      unit_amount: 19_900,
      tax_behavior: "exclusive",
      product_data: { tax_code: "txcd_99999999" },
    });
    expect(params.line_items?.[1]?.price_data).toMatchObject({
      currency: "usd",
      unit_amount: 33_000,
      tax_behavior: "exclusive",
      product_data: {
        name: "TEST ORDER · Packing & Loading Help",
        description: "2 helpers × 3 hrs @ $55/hr · Labor only, no truck",
        tax_code: "txcd_20030000",
      },
    });

    const pending = await db
      .prepare(
        `SELECT helpers,labor_cents AS laborCents,subtotal_cents AS subtotalCents,
 amount_cents AS amountCents,tax_cents AS taxCents,total_cents AS totalCents
 FROM pending_orders WHERE id=?`
      )
      .bind(created.body.orderId)
      .first<{
        helpers: string;
        laborCents: number;
        subtotalCents: number;
        amountCents: number;
        taxCents: number | null;
        totalCents: number | null;
      }>();
    expect(pending).toEqual({
      helpers: JSON.stringify({
        crew: 2,
        hours: 3,
        dayMode: "same",
        date: startDate,
        window: "10-12",
      }),
      laborCents: 33_000,
      subtotalCents: 52_900,
      amountCents: 52_900,
      taxCents: null,
      totalCents: null,
    });

    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    const fulfilled = await fulfillCheckoutSession({
      db,
      auth,
      origin: ORIGIN,
      session: {
        id: "cs_test_helpers",
        mode: "payment",
        payment_status: "paid",
        client_reference_id: created.body.orderId,
        metadata: { orderId: created.body.orderId },
        customer: "cus_helpers",
        customer_email: email,
        customer_details: { email, name: "Helper Renter" },
        amount_total: 52_900,
        total_details: { amount_tax: 0 },
      } as unknown as Stripe.Checkout.Session,
      sideEffects: false,
    });
    expect(fulfilled.handled).toBe(true);
    const order = await db
      .prepare(
        `SELECT helpers,labor_cents AS laborCents,subtotal_cents AS subtotalCents,
 total_cents AS totalCents,tax_cents AS taxCents FROM rental_orders WHERE pending_order_id=?`
      )
      .bind(created.body.orderId)
      .first<{
        helpers: string;
        laborCents: number;
        subtotalCents: number;
        totalCents: number;
        taxCents: number;
      }>();
    expect(order).toEqual({
      helpers: JSON.stringify({
        crew: 2,
        hours: 3,
        dayMode: "same",
        date: startDate,
        window: "10-12",
      }),
      laborCents: 33_000,
      subtotalCents: 52_900,
      totalCents: 52_900,
      taxCents: 0,
    });
  });

  test("rejects invalid helper crews, hours and helper days", async () => {
    const invalidBodies = [
      booking({ helpers: { crew: 0, hours: 2, dayMode: "same" } }),
      booking({ helpers: { crew: 5, hours: 2, dayMode: "same" } }),
      booking({ helpers: { crew: 1, hours: 1, dayMode: "same" } }),
      booking({ helpers: { crew: 3, hours: 2, dayMode: "same" } }),
      booking({ helpers: { crew: 2, hours: 7, dayMode: "same" } }),
      booking({ helpers: { crew: 2, hours: 3, dayMode: "other" } }),
      booking({
        helpers: {
          crew: 2,
          hours: 3,
          dayMode: "other",
          date: future(8),
        },
      }),
      booking({
        helpers: { crew: 2, hours: 3, dayMode: "other", window: "10-12" },
      }),
      booking({
        helpers: {
          crew: 2,
          hours: 3,
          dayMode: "same",
          date: future(8),
          window: "10-12",
        },
      }),
      booking({
        helpers: {
          crew: 2,
          hours: 3,
          dayMode: "same",
          unexpected: true,
        },
      }),
    ];
    for (const body of invalidBodies) {
      // oxlint-disable-next-line no-await-in-loop
      const response = await request("/api/checkout", {
        method: "POST",
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
    expect(
      checkoutInput.safeParse(
        booking({
          helpers: { crew: 2, hours: 3, dayMode: "other" },
        })
      ).success
    ).toBe(false);

    const stripe = mockStripe("cs_test_bad_helper_day");
    const beforeStart = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "helper-before@example.invalid",
        startDate: future(521),
        deliveryAddress: "78 Helper Lane, Searcy",
        helpers: {
          crew: 2,
          hours: 3,
          dayMode: "other",
          date: future(520),
          window: "10-12",
        },
      }),
      stripe,
    });
    expect(beforeStart).toMatchObject({
      ok: false,
      status: 400,
      body: { error: "Helper day must be on or after your drop-off date" },
    });

    const otherDay = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "helper-other@example.invalid",
        startDate: future(522),
        deliveryAddress: "79 Helper Lane, Searcy",
        helpers: {
          crew: 1,
          hours: 2,
          dayMode: "other",
          date: future(524),
          window: "14-16",
        },
      }),
      stripe,
    });
    expect(otherDay.ok).toBe(true);
    if (!otherDay.ok) {
      return;
    }
    expect(otherDay.body.helpers).toEqual({
      crew: 1,
      hours: 2,
      dayMode: "other",
      date: future(524),
      window: "14-16",
    });
    expect(otherDay.body.laborCents).toBe(11_000);
    expect(otherDay.body.amountCents).toBe(19_900 + 11_000);
  });

  test("duplicate address and start date is rejected", async () => {
    const first = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "dup@example.com",
        deliveryAddress: "200 Duplicate Ave, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: "cs_test_dup",
                url: "https://checkout.stripe.test/dup",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(first.ok).toBe(true);
    const second = await request("/api/checkout", {
      method: "POST",
      body: JSON.stringify(
        booking({
          email: "dup@example.com",
          deliveryAddress: "200 Duplicate Ave, Searcy",
        })
      ),
    });
    expect(second.status).toBe(409);
  });
});

describe("checkout.session.completed webhook", () => {
  test("rejects missing webhook configuration and bad signatures", async () => {
    const missing = await verifyStripeEvent({
      env: {},
      payload: "{}",
      signature: "t=1,v1=nope",
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(503);
    }

    const bad = await request("/api/auth/stripe/webhook", {
      method: "POST",
      origin: null,
      headers: { "stripe-signature": "t=1,v1=nope" },
      body: "{}",
    });
    expect(bad.status).toBe(400);
  });

  test.each([
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
  ])("fulfills signed %s only once", async (eventType) => {
    const tag = eventType.endsWith("completed") ? "paid" : "delayed";
    const email = `${tag}.renter@gmail.com`;
    // A live-mode order, so fulfillment sends the sign-in link.
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY, PAYMENTS_MODE: "live" },
      input: parsedBooking({
        email,
        startDate: future(tag === "paid" ? 3 : 60),
        deliveryAddress: `300 ${tag} Lane, Searcy`,
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: `cs_test_${tag}`,
                url: "https://checkout.stripe.test/paid",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    if (tag === "delayed") {
      await db
        .prepare("UPDATE pending_orders SET status='expired' WHERE id=?")
        .bind(created.body.orderId)
        .run();
    }
    const payload = JSON.stringify({
      id: `evt_test_${tag}`,
      object: "event",
      type: eventType,
      data: {
        object: {
          id: `cs_test_${tag}`,
          object: "checkout.session",
          mode: "payment",
          payment_status: "paid",
          client_reference_id: created.body.orderId,
          metadata: { orderId: created.body.orderId },
          customer: `cus_test_${tag}`,
          customer_email: email,
          customer_details: {
            email,
            name: "Paid Renter",
          },
        },
      },
    });
    const stripe = new Stripe(STRIPE_KEY);
    const signature = await stripe.webhooks.generateTestHeaderStringAsync({
      payload,
      secret: WEBHOOK_SECRET,
    });
    const first = await request("/api/auth/stripe/webhook", {
      method: "POST",
      origin: null,
      headers: { "stripe-signature": signature },
      body: payload,
    });
    expect(first.status).toBe(200);

    const user = await db
      .prepare(
        `SELECT id,email,"emailVerified","stripeCustomerId" FROM "user" WHERE email=?`
      )
      .bind(email)
      .first<{
        id: string;
        email: string;
        emailVerified: number;
        stripeCustomerId: string;
      }>();
    expect(user).toMatchObject({
      email,
      emailVerified: 1,
      stripeCustomerId: `cus_test_${tag}`,
    });
    expect(
      canCreateUser({ email: user?.email ?? "", emailVerified: true })
    ).toBe(true);

    const pending = await db
      .prepare(
        "SELECT status,user_id AS userId,rental_order_id AS rentalOrderId FROM pending_orders WHERE id=?"
      )
      .bind(created.body.orderId)
      .first<{ status: string; userId: string; rentalOrderId: string }>();
    expect(pending?.status).toBe("paid");
    expect(pending?.userId).toBe(user?.id);
    const order = await db
      .prepare(
        "SELECT user_id AS userId,email,status,kit FROM rental_orders WHERE id=?"
      )
      .bind(pending?.rentalOrderId)
      .first<{ userId: string; email: string; status: string; kit: string }>();
    expect(order).toMatchObject({
      userId: user?.id,
      email,
      status: "booked",
      kit: "2br",
    });

    const links = await db
      .prepare("SELECT COUNT(*) AS n FROM verification")
      .first<number>("n");
    expect(links ?? 0).toBeGreaterThan(0);

    const replay = await request("/api/auth/stripe/webhook", {
      method: "POST",
      origin: null,
      headers: { "stripe-signature": signature },
      body: payload,
    });
    expect(replay.status).toBe(200);
    const orders = await db
      .prepare("SELECT COUNT(*) AS n FROM rental_orders WHERE email=?")
      .bind(email)
      .first<number>("n");
    expect(orders).toBe(1);
  });
});

describe("auth allowlist, origin exemption, and Google linking", () => {
  test("allowlists magic-link, webhook, and billing-portal routes", async () => {
    for (const path of [
      "sign-in/magic-link",
      "magic-link/verify",
      "stripe/webhook",
      "subscription/billing-portal",
    ]) {
      expect(AUTH_ALLOWLIST).toContain(path);
    }
    const blocked = await request("/api/auth/not-a-route", { method: "POST" });
    expect(blocked.status).toBe(404);
    const magic = await request("/api/auth/sign-in/magic-link", {
      method: "POST",
      body: JSON.stringify({
        email: "magic@example.com",
        callbackURL: `${ORIGIN}/dashboard`,
      }),
    });
    expect(magic.status).not.toBe(404);
  });

  test("webhook POST is exempt from the Origin 403 check", async () => {
    const rejected = await request("/api/checkout", {
      method: "POST",
      origin: "https://evil.example",
      body: JSON.stringify(booking()),
    });
    expect(rejected.status).toBe(403);
    const webhook = await request("/api/auth/stripe/webhook", {
      method: "POST",
      origin: null,
      body: "{}",
    });
    expect(webhook.status).not.toBe(403);
  });

  test("test password endpoints are available only on explicit preview stages", async () => {
    const bindings = { ...env, DB: db, ARKBINS_STAGE: "production" };
    const root = await app.request("/", {}, bindings);
    expect(await root.json()).toMatchObject({ testAccountSignIn: false });
    const req = {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: "{}",
    };
    const [prodSignup, prodSignin, previewSignup, previewSignin] =
      await Promise.all([
        app.request("/api/auth/sign-up/email", req, bindings),
        app.request("/api/auth/sign-in/email", req, bindings),
        request("/api/auth/sign-up/email", req),
        request("/api/auth/sign-in/email", req),
      ]);
    expect(prodSignup.status).toBe(404);
    expect(prodSignin.status).toBe(404);
    expect(previewSignup.status).not.toBe(404);
    expect(previewSignin.status).not.toBe(404);
    expect(createAuth(bindings).options.emailAndPassword?.enabled).toBe(false);
    expect(
      canCreateUser({ email: "preview@example.invalid", emailVerified: true })
    ).toBe(false);
  });

  test("enables Google account linking for verified checkout users", () => {
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    expect(auth.options.account?.accountLinking).toMatchObject({
      enabled: true,
      trustedProviders: ["google"],
    });
    expect(
      canCreateUser({
        email: "paid.renter@gmail.com",
        emailVerified: true,
      })
    ).toBe(true);
    expect(
      canCreateUser({
        email: "unverified@gmail.com",
        emailVerified: false,
      })
    ).toBe(false);
  });
});

describe("direct fulfillment helper", () => {
  test("looks up users by lowercased email", async () => {
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "Case.User@Gmail.com",
        deliveryAddress: "400 Case Street, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id: "cs_test_case",
                url: "https://checkout.stripe.test/case",
              }),
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const result = await fulfillCheckoutSession({
      db,
      auth,
      origin: ORIGIN,
      session: {
        id: "cs_test_case",
        mode: "payment",
        payment_status: "paid",
        client_reference_id: created.body.orderId,
        metadata: { orderId: created.body.orderId },
        customer: "cus_case",
        customer_email: "Case.User@Gmail.com",
        customer_details: { email: "Case.User@Gmail.com", name: "Case User" },
      } as unknown as Stripe.Checkout.Session,
    });
    expect(result.handled).toBe(true);
    const user = await db
      .prepare(`SELECT email FROM "user" WHERE email=?`)
      .bind("case.user@gmail.com")
      .first<string>("email");
    expect(user).toBe("case.user@gmail.com");
  });
});

const mockStripe = (id: string) =>
  ({
    checkout: {
      sessions: {
        create: () =>
          Promise.resolve({
            id,
            url: `https://checkout.stripe.test/${id}`,
          }),
      },
    },
  }) as unknown as Stripe;

describe("rental lengths in days", () => {
  test.each([
    [{ weeks: 1 }, 7, 1, 14_899, "Apartment Move · 1 week"],
    [{ weeks: undefined, days: 14 }, 14, 2, 19_900, "Apartment Move · 2 weeks"],
    [{ weeks: 4 }, 28, 4, 29_898, "Apartment Move · 4 weeks"],
    [{ weeks: undefined, days: 30 }, 30, 4, 29_898, "Apartment Move · 30 days"],
    [{ weeks: 4, days: 30 }, 30, 4, 29_898, "Apartment Move · 30 days"],
  ] as const)(
    "%o books %i days billed as %i weeks",
    async (length, days, weeks, subtotalCents, product) => {
      const names: string[] = [];
      const startDate = future(300 + days);
      const created = await createPendingCheckout({
        db,
        env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
        input: parsedBooking({
          ...length,
          email: `len-${days}-${weeks}-${length.days ?? 0}@example.invalid`,
          startDate,
          deliveryAddress: `${days}${length.weeks ?? 0} Length Ave, Searcy`,
        }),
        stripe: {
          checkout: {
            sessions: {
              create: (params: Stripe.Checkout.SessionCreateParams) => {
                names.push(
                  params.line_items?.[0]?.price_data?.product_data?.name ?? ""
                );
                return Promise.resolve({
                  id: `cs_test_len_${days}_${length.weeks ?? 0}`,
                  url: "https://checkout.stripe.test/len",
                });
              },
            },
          },
        } as unknown as Stripe,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) {
        return;
      }
      const row = await db
        .prepare(
          "SELECT weeks,subtotal_cents AS subtotalCents,julianday(end_date)-julianday(start_date) AS days FROM pending_orders WHERE id=?"
        )
        .bind(created.body.orderId)
        .first();
      expect(row).toEqual({ weeks, subtotalCents, days });
      expect(names).toEqual([`TEST ORDER · ${product}`]);
    }
  );

  test("rejects lengths that are not offered or do not agree", () => {
    for (const length of [
      { weeks: 5 },
      { weeks: undefined, days: 29 },
      { weeks: undefined, days: 31 },
      { weeks: 3, days: 28 },
      { weeks: 2, days: 30 },
    ]) {
      expect(checkoutInput.safeParse(booking(length)).success).toBe(false);
    }
  });
});

describe("checkout expiry, payment guards, and retries", () => {
  test("reopens a pending session that has no stored tax, since Stripe Tax calculates it", async () => {
    const options = {
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      idempotencyKey: "legacy-tax-checkout",
      input: parsedBooking({
        email: "legacy-tax@example.invalid",
        startDate: future(45),
      }),
      stripe: mockStripe("cs_test_legacy_tax"),
    };
    const created = await createPendingCheckout(options);
    expect(created.ok).toBe(true);
    await db
      .prepare(
        "UPDATE pending_orders SET tax_rate_bps=NULL, tax_cents=NULL, total_cents=NULL WHERE idempotency_key=?"
      )
      .bind(options.idempotencyKey)
      .run();
    expect(await createPendingCheckout(options)).toMatchObject({
      ok: true,
      status: 200,
    });
  });

  test("a confirmed expiry or an abandoned session setup allows rebooking", async () => {
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "expire@example.com",
        deliveryAddress: "600 Expire Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_expire"),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    await expireCheckoutSession(db, {
      id: "cs_test_expire",
      client_reference_id: created.body.orderId,
      metadata: { orderId: created.body.orderId },
    } as unknown as Stripe.Checkout.Session);
    const again = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "expire@example.com",
        deliveryAddress: "600 Expire Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_expire_retry"),
    });
    expect(again.ok).toBe(true);

    const stale = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "stale@example.com",
        startDate: future(120),
        deliveryAddress: "700 Stale Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_stale"),
    });
    expect(stale.ok).toBe(true);
    if (!stale.ok) {
      return;
    }
    await db
      .prepare(
        "UPDATE pending_orders SET expires_at='2000-01-01T00:00:00.000Z', stripe_checkout_session_id=NULL, checkout_url=NULL WHERE id=?"
      )
      .bind(stale.body.orderId)
      .run();
    const restale = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "stale@example.com",
        startDate: future(120),
        deliveryAddress: "700 Stale Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_stale_retry"),
    });
    expect(restale.ok).toBe(true);
  });

  test("simultaneous checkouts can open only one session for scarce stock", async () => {
    const startDate = future(180);
    const free = () =>
      db.prepare(capacitySql).bind(startDate, 7).first<number>("freeTotes");
    const startingStock = await free();
    const create = (label: string) =>
      createPendingCheckout({
        db,
        env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
        input: parsedBooking({
          email: `${label}@example.com`,
          startDate,
          kit: "4br",
          weeks: 1,
        }),
        stripe: mockStripe(`cs_test_${label}`),
      });

    const results = await Promise.all([create("race-a"), create("race-b")]);
    expect(results.map((result) => result.status).toSorted()).toEqual([
      201, 409,
    ]);
    const winner = results.find((result) => result.ok);
    if (!winner?.ok) {
      throw new Error("Expected one checkout to win");
    }
    const heldStock = (startingStock ?? 0) - 80;
    expect(await free()).toBe(heldStock);
    await db
      .prepare(
        "UPDATE pending_orders SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?"
      )
      .bind(winner.body.orderId)
      .run();
    const status = await checkoutStatus(db, winner.body.sessionId);
    expect(status.status).toBe("pending");
    expect(await free()).toBe(heldStock);

    await expireCheckoutSession(db, {
      id: winner.body.sessionId,
      client_reference_id: winner.body.orderId,
    } as Stripe.Checkout.Session);
    expect(await free()).toBe(startingStock);
    const replacement = await create("race-replacement");
    expect(replacement.status).toBe(201);
  });

  test("unpaid checkout.session.completed is not fulfilled", async () => {
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "unpaid@example.com",
        startDate: future(140),
        deliveryAddress: "800 Unpaid Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_unpaid"),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    const result = await fulfillCheckoutSession({
      db,
      auth,
      origin: ORIGIN,
      session: {
        id: "cs_test_unpaid",
        mode: "payment",
        payment_status: "unpaid",
        client_reference_id: created.body.orderId,
        metadata: { orderId: created.body.orderId },
        customer_email: "unpaid@example.com",
        startDate: future(140),
      } as unknown as Stripe.Checkout.Session,
    });
    expect(result.handled).toBe(false);
    const pending = await db
      .prepare("SELECT status FROM pending_orders WHERE id=?")
      .bind(created.body.orderId)
      .first<string>("status");
    expect(pending).toBe("pending");
  });

  test("payment on a cancelled checkout still records the paid order", async () => {
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "cancelpay@example.com",
        deliveryAddress: "950 Cancel Pay Ave, Searcy",
        // Own week so this paid order does not use stock other tests expect.
        startDate: future(90),
      }),
      stripe: mockStripe("cs_test_cancelpay"),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    await db
      .prepare("UPDATE pending_orders SET status='cancelled' WHERE id=?")
      .bind(created.body.orderId)
      .run();
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    // A legacy cancelled row may still have a payable Stripe session, so a customer can
    // still pay. Money taken must always produce a visible paid order.
    const result = await fulfillCheckoutSession({
      db,
      auth,
      origin: ORIGIN,
      session: {
        id: "cs_test_cancelpay",
        mode: "payment",
        payment_status: "paid",
        client_reference_id: created.body.orderId,
        metadata: { orderId: created.body.orderId },
        customer_email: "cancelpay@example.com",
        customer_details: { email: "cancelpay@example.com", name: "Pay" },
      } as unknown as Stripe.Checkout.Session,
    });
    expect(result.handled).toBe(true);
    const status = await checkoutStatus(db, "cs_test_cancelpay");
    expect(status.status).toBe("paid");
    expect(status.orderId).toBe(result.handled ? result.orderId : "");
  });

  test("cancel closes the Stripe page, and refuses once Stripe has the payment", async () => {
    const expired: string[] = [];
    const stripeWith = (id: string, completed: boolean) =>
      ({
        checkout: {
          sessions: {
            create: () =>
              Promise.resolve({
                id,
                url: `https://checkout.stripe.test/${id}`,
              }),
            expire: (sid: string) => {
              if (completed) {
                return Promise.reject(new Error("session is complete"));
              }
              expired.push(sid);
              return Promise.resolve({ id: sid, status: "expired" });
            },
            retrieve: (sid: string) =>
              Promise.resolve({
                id: sid,
                status: completed ? "complete" : "expired",
              }),
          },
        },
      }) as unknown as Stripe;
    const statusOf = (orderId: string) =>
      db
        .prepare("SELECT status FROM pending_orders WHERE id=?")
        .bind(orderId)
        .first<string>("status");

    const open = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "close@example.com",
        deliveryAddress: "960 Close Ave, Searcy",
        startDate: future(97),
      }),
      stripe: stripeWith("cs_test_close", false),
    });
    expect(open.ok).toBe(true);
    if (!open.ok) {
      return;
    }
    const cancelled = await cancelPendingCheckout(
      db,
      open.body.orderId,
      stripeWith("cs_test_close", false)
    );
    expect(cancelled.ok).toBe(true);
    expect(expired).toEqual(["cs_test_close"]);
    expect(await statusOf(open.body.orderId)).toBe("cancelled");

    const paid = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "late@example.com",
        deliveryAddress: "970 Late Ave, Searcy",
        startDate: future(104),
      }),
      stripe: stripeWith("cs_test_late", true),
    });
    expect(paid.ok).toBe(true);
    if (!paid.ok) {
      return;
    }
    const refused = await cancelPendingCheckout(
      db,
      paid.body.orderId,
      stripeWith("cs_test_late", true)
    );
    expect(refused.ok).toBe(false);
    expect(refused.status).toBe(409);
    expect(await statusOf(paid.body.orderId)).toBe("pending");
  });

  test("concurrent paid webhooks insert one rental order", async () => {
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email: "race@example.com",
        startDate: future(200),
        deliveryAddress: "900 Race Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_race"),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    const session = {
      id: "cs_test_race",
      mode: "payment",
      payment_status: "paid",
      client_reference_id: created.body.orderId,
      metadata: { orderId: created.body.orderId },
      customer: "cus_race",
      customer_email: "race@example.com",
      startDate: future(200),
      customer_details: {
        email: "race@example.com",
        startDate: future(200),
        name: "Race",
      },
    } as unknown as Stripe.Checkout.Session;
    await Promise.all([
      fulfillCheckoutSession({ db, auth, origin: ORIGIN, session }),
      fulfillCheckoutSession({ db, auth, origin: ORIGIN, session }),
    ]);
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM rental_orders WHERE pending_order_id=?"
      )
      .bind(created.body.orderId)
      .first<number>("n");
    expect(count).toBe(1);
  });

  test("retries the magic-link email after a failed send", async () => {
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY, PAYMENTS_MODE: "live" },
      input: parsedBooking({
        email: "retrymail@example.com",
        startDate: future(220),
        deliveryAddress: "910 Mail Ave, Searcy",
      }),
      stripe: mockStripe("cs_test_mail"),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
      RESEND_API_KEY: "re_test_key",
    });
    const originalFetch = globalThis.fetch;
    let attempts = 0;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.resend.com")) {
        attempts += 1;
        if (attempts === 1) {
          return Promise.resolve(new Response("nope", { status: 500 }));
        }
        return Promise.resolve(Response.json({ id: "email_ok" }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const session = {
      id: "cs_test_mail",
      mode: "payment",
      payment_status: "paid",
      client_reference_id: created.body.orderId,
      metadata: { orderId: created.body.orderId },
      customer: "cus_mail",
      customer_email: "retrymail@example.com",
      startDate: future(220),
      customer_details: {
        email: "retrymail@example.com",
        startDate: future(220),
        name: "Mail",
      },
    } as unknown as Stripe.Checkout.Session;
    try {
      await fulfillCheckoutSession({ db, auth, origin: ORIGIN, session });
    } catch {
      // First send fails so Stripe can retry the webhook.
    }
    const afterFail = await db
      .prepare(
        "SELECT status, magic_link_sent_at AS sent FROM pending_orders WHERE id=?"
      )
      .bind(created.body.orderId)
      .first<{ status: string; sent: string | null }>();
    expect(afterFail?.status).toBe("paid");
    expect(afterFail?.sent).toBeNull();
    await fulfillCheckoutSession({ db, auth, origin: ORIGIN, session });
    const afterRetry = await db
      .prepare(
        "SELECT magic_link_sent_at AS sent FROM pending_orders WHERE id=?"
      )
      .bind(created.body.orderId)
      .first<string>("sent");
    expect(afterRetry).toBeTruthy();
    globalThis.fetch = originalFetch;
  });

  test("checkout status verifies the Stripe session id", async () => {
    const missing = await request("/api/checkout/status?session_id=cs_missing");
    expect(missing.status).toBe(200);
    expect(await missing.json()).toMatchObject({ status: "not_found" });
  });

  test("checkout accepts an Idempotency-Key header", async () => {
    const res = await request("/api/checkout", {
      method: "POST",
      headers: { "Idempotency-Key": "checkout-key-1" },
      body: JSON.stringify(
        booking({
          email: "idem@example.com",
          startDate: future(240),
          deliveryAddress: "920 Idem Ave, Searcy",
        })
      ),
    });
    expect([201, 503]).toContain(res.status);
  });
});

describe("sandbox checkout on a live site", () => {
  test("only an explicit live setting takes real money, and keys must match the mode", () => {
    expect(paymentsMode({})).toBe("test");
    expect(paymentsMode({ PAYMENTS_MODE: "LIVE" })).toBe("test");
    expect(paymentsMode({ PAYMENTS_MODE: " live " })).toBe("live");
    const liveShaped = ["sk", "live", "notarealkey"].join("_");
    expect(stripeConfigured({ STRIPE_SECRET_KEY: STRIPE_KEY })).toBe(true);
    expect(stripeConfigured({ STRIPE_SECRET_KEY: liveShaped })).toBe(false);
    expect(
      stripeConfigured({ STRIPE_SECRET_KEY: STRIPE_KEY, PAYMENTS_MODE: "live" })
    ).toBe(false);
    expect(
      stripeConfigured({ STRIPE_SECRET_KEY: liveShaped, PAYMENTS_MODE: "live" })
    ).toBe(true);
  });

  test("a live key in test mode turns checkout off instead of charging", async () => {
    const result = await createPendingCheckout({
      db,
      env: {
        ORIGIN,
        STRIPE_SECRET_KEY: ["rk", "live", "notarealkey"].join("_"),
      },
      input: parsedBooking({
        email: "live-key@example.invalid",
        deliveryAddress: "1 Live Key Way, Searcy",
      }),
    });
    expect(result.status).toBe(503);
    expect(
      await db
        .prepare("SELECT COUNT(*) AS n FROM pending_orders WHERE email=?")
        .bind("live-key@example.invalid")
        .first("n")
    ).toBe(0);
  });

  test("a test checkout is flagged, labelled at Stripe, and emails nobody", async () => {
    const email = "sandbox.renter@example.invalid";
    const editedEmail = "edited.renter@example.invalid";
    let sent: Stripe.Checkout.SessionCreateParams | undefined;
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email,
        startDate: future(240),
        deliveryAddress: "42 Sandbox Street, Searcy",
      }),
      stripe: {
        checkout: {
          sessions: {
            create: (params: Stripe.Checkout.SessionCreateParams) => {
              sent = params;
              return Promise.resolve({
                id: "cs_test_sandbox",
                url: "https://checkout.stripe.com/c/pay/cs_test_sandbox",
              });
            },
          },
        },
      } as unknown as Stripe,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(sent?.metadata).toMatchObject({ simulated: "true" });
    expect(sent?.line_items?.[0]?.price_data?.product_data?.name).toStartWith(
      "TEST ORDER · "
    );
    const emailed: string[] = [];
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
      RESEND_API_KEY: "re_test_key",
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.resend.com")) {
        emailed.push(url);
        return Promise.resolve(Response.json({ id: "email_ok" }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    try {
      await fulfillCheckoutSession({
        db,
        auth,
        origin: ORIGIN,
        emailEnv: { RESEND_API_KEY: "re_test_key", EMAIL_PROVIDER: "resend" },
        session: {
          id: "cs_test_sandbox",
          mode: "payment",
          payment_status: "paid",
          livemode: false,
          client_reference_id: created.body.orderId,
          metadata: { orderId: created.body.orderId, simulated: "true" },
          customer: "cus_sandbox",
          // The renter changed the email on Stripe's page.
          customer_email: editedEmail,
          customer_details: { email: editedEmail, name: "Sandbox Renter" },
        } as unknown as Stripe.Checkout.Session,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(emailed).toEqual([]);
    const pending = await db
      .prepare(
        "SELECT status,simulated,magic_link_sent_at AS sent,rental_order_id AS orderId FROM pending_orders WHERE id=?"
      )
      .bind(created.body.orderId)
      .first<{
        status: string;
        simulated: number;
        sent: string | null;
        orderId: string;
      }>();
    expect(pending).toMatchObject({ status: "paid", simulated: 1, sent: null });
    expect(
      await db
        .prepare("SELECT simulated FROM rental_orders WHERE id=?")
        .bind(pending?.orderId)
        .first("simulated")
    ).toBe(1);
    const paidStatus = await checkoutStatus(db, "cs_test_sandbox");
    expect(paidStatus).toMatchObject({
      status: "paid",
      simulated: true,
      // The page names the account the sign-in link goes to.
      email: editedEmail,
      // A test checkout emails nobody, so the page offers a fresh link.
      signInEmailSent: false,
    });
    if (paidStatus.status !== "paid") {
      throw new Error("Expected a paid status");
    }
    expect(paidStatus.summary).toMatchObject({
      kitName: expect.any(String),
      rentalLength: expect.stringMatching(/week|days/u),
      totes: expect.any(Number),
      deliveryAddress: expect.any(String),
      pickupAddress: expect.any(String),
      totalCents: expect.any(Number),
    });
  });

  test("delivery reminders skip test orders", async () => {
    const email = "sandbox.renter@example.invalid";
    await db
      .prepare(
        "UPDATE rental_orders SET start_date=?1 WHERE email=?2 AND simulated=1"
      )
      .bind(future(1), email)
      .run();
    const recipients: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("api.resend.com")) {
        recipients.push(String(init?.body ?? ""));
        return Promise.resolve(Response.json({ id: "email_ok" }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    try {
      await syncActiveTimelines(
        { DB: db, RESEND_API_KEY: "re_test_key", EMAIL_PROVIDER: "resend" },
        "sandbox-reminders"
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(recipients.some((body) => body.includes(email))).toBe(false);
  });

  test("a test deployment refuses live Stripe events, even with a valid signature", async () => {
    const payload = JSON.stringify({
      id: "evt_live_misrouted",
      object: "event",
      livemode: true,
      type: "checkout.session.completed",
      data: { object: { id: "cs_live_misrouted", object: "checkout.session" } },
    });
    const signature = await new Stripe(
      STRIPE_KEY
    ).webhooks.generateTestHeaderStringAsync({
      payload,
      secret: WEBHOOK_SECRET,
    });
    const refused = await request("/api/auth/stripe/webhook", {
      method: "POST",
      origin: null,
      headers: { "stripe-signature": signature },
      body: payload,
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: "Stripe event mode does not match this deployment",
    });
    const live = await verifyStripeEvent({
      env: { STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, PAYMENTS_MODE: "live" },
      payload: payload.replace('"livemode":true', '"livemode":false'),
      signature: await new Stripe(
        STRIPE_KEY
      ).webhooks.generateTestHeaderStringAsync({
        payload: payload.replace('"livemode":true', '"livemode":false'),
        secret: WEBHOOK_SECRET,
      }),
    });
    expect(live.ok).toBe(false);
  });

  test("reports testInbox only for simulated orders on outbox stages", async () => {
    const sessionId = "cs_test_inbox_flag";
    const email = "inbox.flag@example.invalid";
    const created = await createPendingCheckout({
      db,
      env: { ORIGIN, STRIPE_SECRET_KEY: STRIPE_KEY },
      input: parsedBooking({
        email,
        kit: "1br",
        startDate: future(360),
        deliveryAddress: "77 Test Inbox Rd, Searcy",
      }),
      stripe: mockStripe(sessionId),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const auth = createAuth({
      DB: db,
      ORIGIN,
      AUTH_URL,
      BETTER_AUTH_SECRET: SECRET,
    });
    await fulfillCheckoutSession({
      db,
      auth,
      origin: ORIGIN,
      session: {
        id: sessionId,
        mode: "payment",
        payment_status: "paid",
        livemode: false,
        client_reference_id: created.body.orderId,
        metadata: { orderId: created.body.orderId, simulated: "true" },
        customer_email: email,
        customer_details: { email, name: "Inbox Flag" },
      } as unknown as Stripe.Checkout.Session,
    });
    expect(
      await checkoutStatus(db, sessionId, { ARKBINS_STAGE: "pr-50" })
    ).toMatchObject({ status: "paid", simulated: true, testInbox: true });
    expect(
      await checkoutStatus(db, sessionId, { ARKBINS_STAGE: "local" })
    ).toMatchObject({ status: "paid", simulated: true, testInbox: true });
    expect(
      await checkoutStatus(db, sessionId, { ARKBINS_STAGE: "production" })
    ).toMatchObject({ status: "paid", simulated: true, testInbox: false });
    expect(await checkoutStatus(db, sessionId)).toMatchObject({
      status: "paid",
      simulated: true,
      testInbox: false,
    });
    await db
      .prepare(
        "UPDATE pending_orders SET simulated=0 WHERE stripe_checkout_session_id=?1"
      )
      .bind(sessionId)
      .run();
    expect(
      await checkoutStatus(db, sessionId, { ARKBINS_STAGE: "pr-50" })
    ).toMatchObject({ status: "paid", simulated: false, testInbox: false });
  });

  test("the server reports its payment mode for the web app", async () => {
    const res = await request("/");
    expect(await res.json()).toMatchObject({ paymentsMode: "test" });
  });
});
