// Money after the booking: a customer adding a week, staff charging for a
// damaged or missing tote, and the review a customer leaves after the return.
// Mounted by index.ts under /api. Payment runs on Stripe Checkout; the webhook
// (stripe-webhook.ts) applies the result.
import type {
  D1Database,
  DurableObjectNamespace,
} from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { Stripe } from "stripe";
import { z } from "zod";

import { closeStripeSession } from "./checkout";
import { sendDamageChargeEmail, skipsEmail } from "./email";
import type { EmailEnv } from "./email";
import { capacitySql } from "./order-ops";
import type { Capacity } from "./order-ops";
import { EXTRA_WEEK_CENTS, can, today } from "./order-policy";
import type { Role } from "./order-policy";
import { addDays, syncRentalTimeline } from "./rental-timeline";
import { linkToken, linkTokenValid } from "./signed-link";
import {
  createStripeClient,
  paymentsMode,
  stripeConfigured,
} from "./stripe-client";
import type { StripeEnv } from "./stripe-client";
import { parse } from "./validation";

export interface BillingBindings extends EmailEnv, StripeEnv {
  DB: D1Database;
  ORIGIN: string;
  // The API's own origin. Pay links in emails point here.
  AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  RENTAL_TIMELINE?: DurableObjectNamespace;
}

export interface BillingEnv {
  Bindings: BillingBindings;
  Variables: {
    user: { id: string; email: string; name: string; role: Role };
    requestId: string;
  };
}

const WEEK_DAYS = 7;
const MAX_EXTRA_WEEKS = 4;
const STRIPE_TAX_CODE = "txcd_99999999";
// Checkout pages for an extension or a charge close after an hour, so a held
// page cannot book stock that someone else took meanwhile.
const CHECKOUT_TTL_SECONDS = 60 * 60;
const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export const extendInput = z.object({
  weeks: z.number().int().min(1).max(MAX_EXTRA_WEEKS).default(1),
});

export const chargeInput = z.object({
  kind: z.enum(["damage", "missing"]),
  // The app sends null when no bin is named, so null, empty and missing all mean no bin.
  binCode: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((value) => value || null),
  description: z.string().trim().min(1).max(500),
  amountCents: z.number().int().min(100).max(100_000),
});

export const reviewInput = z.object({
  orderId: z.string().min(1).max(100),
  token: z.string().min(1).max(100),
  rating: z.number().int().min(1).max(5),
  comment: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((value) => value || null),
});

interface BillingOrder {
  id: string;
  userId: string;
  email: string;
  name: string | null;
  status: "booked" | "delivered" | "picked_up" | "cancelled";
  startDate: string;
  endDate: string;
  weeks: number;
  totes: number;
  dollies: number;
  donationTotes: number;
  simulated: number;
}

export interface Charge {
  id: string;
  orderId: string;
  kind: "damage" | "missing";
  binCode: string | null;
  description: string;
  amountCents: number;
  status: "open" | "paid" | "waived";
  taxCents: number | null;
  totalCents: number | null;
  createdAt: string;
  paidAt: string | null;
}

export interface Review {
  orderId: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

const chargeColumns = `id,order_id AS orderId,kind,bin_code AS binCode,description,amount_cents AS amountCents,
status,tax_cents AS taxCents,total_cents AS totalCents,created_at AS createdAt,paid_at AS paidAt`;

const loadOrder = (db: D1Database, orderId: string) =>
  db
    .prepare(
      `SELECT o.id,o.user_id AS userId,o.email,u.name,o.status,o.start_date AS startDate,o.end_date AS endDate,
 o.weeks,o.totes,o.dollies,o.donation_totes AS donationTotes,o.simulated
 FROM rental_orders o LEFT JOIN "user" u ON u.id=o.user_id WHERE o.id=?1`
    )
    .bind(orderId)
    .first<BillingOrder>();

const testPrefix = (env: StripeEnv) =>
  paymentsMode(env) === "test" ? "TEST ORDER · " : "";

interface Failure {
  ok: false;
  status: 400 | 404 | 409 | 503;
  error: string;
}
const fail = (status: Failure["status"], error: string): Failure => ({
  ok: false,
  status,
  error,
});

const canSee = (order: BillingOrder, user: BillingEnv["Variables"]["user"]) =>
  order.userId === user.id || can(user.role, { order: ["readAny"] });

// A booked order holds stock only until end_date, so the extra days need room
// for its totes. A delivered order is already counted on every day until it is
// picked up, so the extra days only need to not be overbooked.
const hasRoom = (free: Capacity | null, order: BillingOrder) => {
  const need = order.status === "delivered" ? 0 : 1;
  return (
    (free?.freeTotes ?? 0) >= need * order.totes &&
    (free?.freeDollies ?? 0) >= need * order.dollies &&
    (free?.freeDonationTotes === null ||
      (free?.freeDonationTotes ?? 0) >= need * order.donationTotes)
  );
};

const logStripeError = (event: string, error: unknown, id: string) => {
  console.error(
    JSON.stringify({
      event,
      id,
      message: error instanceof Error ? error.message : String(error),
    })
  );
};

// Self-serve "add a week". Opens a Stripe Checkout page for the extra weeks;
// nothing about the order changes until Stripe says the payment went through.
export const startExtension = async (options: {
  env: BillingBindings;
  stripe: Stripe;
  user: BillingEnv["Variables"]["user"];
  orderId: string;
  weeks: number;
}): Promise<
  | Failure
  | {
      ok: true;
      checkoutUrl: string;
      sessionId: string;
      newEndDate: string;
      amountCents: number;
    }
> => {
  const { env, user } = options;
  const order = await loadOrder(env.DB, options.orderId);
  if (!(order && canSee(order, user))) {
    return fail(404, "Not found");
  }
  if (order.status !== "booked" && order.status !== "delivered") {
    return fail(409, "Only an active rental can be extended");
  }
  const days = options.weeks * WEEK_DAYS;
  const newEndDate = addDays(order.endDate, days);
  if (newEndDate < today()) {
    return fail(409, "That would still end before today. Call us instead.");
  }
  const free = await env.DB.prepare(capacitySql)
    .bind(order.endDate, days)
    .first<Capacity>();
  if (!hasRoom(free, order)) {
    return fail(409, "We are fully booked for those dates");
  }
  const amountCents = options.weeks * EXTRA_WEEK_CENTS;
  try {
    const session = await options.stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: order.email,
      metadata: {
        kind: "extension",
        rentalOrderId: order.id,
        extraWeeks: String(options.weeks),
        newEndDate,
        ...(order.simulated ? { simulated: "true" } : {}),
      },
      payment_intent_data: {
        metadata: { kind: "extension", rentalOrderId: order.id },
      },
      success_url: `${env.ORIGIN}/dashboard?tab=rentals&order=${order.id}&extended=1`,
      cancel_url: `${env.ORIGIN}/dashboard?tab=rentals&order=${order.id}`,
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_SECONDS,
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      line_items: [
        {
          quantity: options.weeks,
          price_data: {
            currency: "usd",
            unit_amount: EXTRA_WEEK_CENTS,
            tax_behavior: "exclusive",
            product_data: {
              name: `${testPrefix(env)}Extra week`,
              description: `Order #${order.id.slice(0, 8)} · new pickup ${newEndDate}`,
              tax_code: STRIPE_TAX_CODE,
            },
          },
        },
      ],
    });
    if (!session.url) {
      return fail(503, "Payments are unavailable right now");
    }
    return {
      ok: true,
      checkoutUrl: session.url,
      sessionId: session.id,
      newEndDate,
      amountCents,
    };
  } catch (error) {
    logStripeError("extension.checkout_failed", error, order.id);
    return fail(503, "Payments are unavailable right now");
  }
};

export interface ExtensionApplied {
  orderId: string;
  email: string;
  weeks: number;
  newEndDate: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  simulated: boolean;
}

// Applies a paid extension once per Checkout session. The audit row is the
// guard: both statements run in one batch and both skip when it exists, so a
// replayed webhook changes nothing.
export const applyExtension = async (
  db: D1Database,
  session: Stripe.Checkout.Session
): Promise<{ applied: boolean; extension: ExtensionApplied | null }> => {
  const orderId = session.metadata?.rentalOrderId;
  const weeks = Number(session.metadata?.extraWeeks);
  if (!(orderId && Number.isInteger(weeks) && weeks > 0)) {
    return { applied: false, extension: null };
  }
  const subtotalCents = session.amount_subtotal ?? weeks * EXTRA_WEEK_CENTS;
  const taxCents = session.total_details?.amount_tax ?? 0;
  const totalCents = session.amount_total ?? subtotalCents + taxCents;
  const paymentIntent =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);
  const guard = `NOT EXISTS (SELECT 1 FROM audit_events WHERE entity='order' AND entity_id=?1
 AND action='order.extension_paid' AND request_id=?2)`;
  // weeks is the priced length and tops out at 4, as for 30-day rentals
  // (migration 015). The real length is always end_date minus start_date.
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE rental_orders SET end_date=date(end_date, '+' || ?3 || ' days'),
 weeks=MIN(4, weeks + ?4), subtotal_cents=subtotal_cents + ?5,
 tax_cents=COALESCE(tax_cents,0) + ?6, total_cents=COALESCE(total_cents,0) + ?7, updated_at=${now}
 WHERE id=?1 AND status IN ('booked','delivered') AND ${guard}`
      )
      .bind(
        orderId,
        session.id,
        weeks * WEEK_DAYS,
        weeks,
        subtotalCents,
        taxCents,
        totalCents
      ),
    db
      .prepare(
        `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 SELECT 'order',?1,'order.extension_paid',NULL,?2,?3 WHERE ${guard}
 AND EXISTS (SELECT 1 FROM rental_orders WHERE id=?1 AND status IN ('booked','delivered'))`
      )
      .bind(
        orderId,
        session.id,
        JSON.stringify({
          weeks,
          subtotalCents,
          taxCents,
          totalCents,
          paymentIntent,
        })
      ),
  ]);
  const order = await loadOrder(db, orderId);
  if (!order) {
    return { applied: false, extension: null };
  }
  const applied = Boolean(update?.meta.changes);
  const replay =
    !applied &&
    Boolean(
      await db
        .prepare(
          `SELECT 1 FROM audit_events WHERE entity='order' AND entity_id=?1
 AND action='order.extension_paid' AND request_id=?2`
        )
        .bind(orderId, session.id)
        .first()
    );
  if (
    !(applied || replay) &&
    order.status !== "booked" &&
    order.status !== "delivered"
  ) {
    // Paid after the rental ended or was cancelled: nothing to extend, so a
    // person has to refund it.
    console.error(
      JSON.stringify({
        event: "extension.paid_on_inactive_order",
        orderId,
        sessionId: session.id,
        paymentIntent,
      })
    );
  }
  return {
    applied,
    extension: {
      orderId,
      email: order.email,
      weeks,
      newEndDate: order.endDate,
      subtotalCents,
      taxCents,
      totalCents,
      simulated: Boolean(order.simulated),
    },
  };
};

const payUrl = async (env: BillingBindings, chargeId: string) =>
  `${env.AUTH_URL.replace(/\/+$/u, "")}/api/charges/pay/${chargeId}?t=${await linkToken(env.BETTER_AUTH_SECRET, "charge", chargeId)}`;

const customerName = (order: BillingOrder) =>
  order.name?.trim() || order.email.split("@")[0] || "ArkBins Customer";

// Staff raise a charge after checking in a return, and the customer gets the
// damage charge email with a pay link.
export const createCharge = async (options: {
  env: BillingBindings;
  user: BillingEnv["Variables"]["user"];
  requestId: string;
  orderId: string;
  input: z.infer<typeof chargeInput>;
}): Promise<Failure | { ok: true; charge: Charge; emailed: boolean }> => {
  const { env, input } = options;
  const order = await loadOrder(env.DB, options.orderId);
  if (!order) {
    return fail(404, "Not found");
  }
  if (order.status !== "delivered" && order.status !== "picked_up") {
    return fail(409, "Charges are for totes that were delivered");
  }
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO order_charges(id,order_id,kind,bin_code,description,amount_cents,created_by)
 VALUES (?1,?2,?3,?4,?5,?6,?7)`
    ).bind(
      id,
      order.id,
      input.kind,
      input.binCode,
      input.description,
      input.amountCents,
      options.user.id
    ),
    env.DB.prepare(
      `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 VALUES ('order',?1,'charge.created',?2,?3,?4)`
    ).bind(
      order.id,
      options.user.id,
      options.requestId,
      JSON.stringify({
        chargeId: id,
        kind: input.kind,
        amountCents: input.amountCents,
      })
    ),
  ]);
  const charge = await env.DB.prepare(
    `SELECT ${chargeColumns} FROM order_charges WHERE id=?1`
  )
    .bind(id)
    .first<Charge>();
  // Simulated (sandbox) orders email nobody outside a test copy, like every other order email.
  const sent = skipsEmail(env, order.simulated)
    ? null
    : await sendDamageChargeEmail(env, {
        email: order.email,
        customerName: customerName(order),
        orderId: order.id,
        kind: input.kind,
        binCode: input.binCode,
        description: input.description,
        amountCents: input.amountCents,
        payUrl: await payUrl(env, id),
      });
  // The review ask waits while this charge is open.
  await syncRentalTimeline(env, order.id);
  return {
    ok: true,
    charge: charge as Charge,
    emailed: Boolean(sent?.delivered),
  };
};

const chargeOrder = (db: D1Database, chargeId: string) =>
  db
    .prepare(
      `SELECT c.id,c.order_id AS orderId,c.kind,c.bin_code AS binCode,c.description,
 c.amount_cents AS amountCents,c.status,c.stripe_checkout_session_id AS sessionId,o.email,o.simulated
 FROM order_charges c JOIN rental_orders o ON o.id=c.order_id WHERE c.id=?1`
    )
    .bind(chargeId)
    .first<{
      id: string;
      orderId: string;
      kind: "damage" | "missing";
      binCode: string | null;
      description: string;
      amountCents: number;
      status: Charge["status"];
      sessionId: string | null;
      email: string;
      simulated: number;
    }>();

const chargeLineName = (kind: "damage" | "missing", binCode: string | null) => {
  const item = binCode ? `tote ${binCode}` : "tote";
  return kind === "missing" ? `Missing ${item}` : `Damaged ${item}`;
};

// A fresh Checkout page each time the pay link is opened, because Stripe
// closes a page after a while and the email link has to keep working.
export const openChargeCheckout = async (options: {
  env: BillingBindings;
  stripe: Stripe;
  chargeId: string;
}): Promise<
  Failure | { ok: true; checkoutUrl: string } | { ok: true; settled: string }
> => {
  const { env } = options;
  const charge = await chargeOrder(env.DB, options.chargeId);
  if (!charge) {
    return fail(404, "Not found");
  }
  const back = `${env.ORIGIN}/dashboard?tab=rentals&order=${charge.orderId}`;
  if (charge.status !== "open") {
    return { ok: true, settled: back };
  }
  // Close the page from the last visit so only one can ever be paid.
  if (charge.sessionId) {
    const closed = await closeStripeSession(
      options.stripe,
      charge.sessionId
    ).catch((error: unknown) => {
      logStripeError("charge.checkout_close_failed", error, charge.id);
      return "unavailable" as const;
    });
    if (closed === "unavailable") {
      return fail(503, "Payments are unavailable right now");
    }
    if (closed === "paid") {
      // Paid on the last page; the webhook is on its way.
      return { ok: true, settled: back };
    }
  }
  try {
    const session = await options.stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: charge.email,
      metadata: {
        kind: "charge",
        chargeId: charge.id,
        rentalOrderId: charge.orderId,
        ...(charge.simulated ? { simulated: "true" } : {}),
      },
      payment_intent_data: {
        metadata: { kind: "charge", chargeId: charge.id },
      },
      success_url: `${back}&charge=paid`,
      cancel_url: back,
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_SECONDS,
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: charge.amountCents,
            tax_behavior: "exclusive",
            product_data: {
              name: `${testPrefix(env)}${chargeLineName(charge.kind, charge.binCode)}`,
              description: charge.description.slice(0, 200),
              tax_code: STRIPE_TAX_CODE,
            },
          },
        },
      ],
    });
    if (!session.url) {
      return fail(503, "Payments are unavailable right now");
    }
    // Claim the row only if nobody swapped the page since we read it.
    const claimed = await env.DB.prepare(
      `UPDATE order_charges SET stripe_checkout_session_id=?1,checkout_url=?2
 WHERE id=?3 AND status='open' AND stripe_checkout_session_id IS ?4`
    )
      .bind(session.id, session.url, charge.id, charge.sessionId)
      .run();
    if (!claimed.meta.changes) {
      // Another open won the race: close ours and send them to the winner.
      await options.stripe.checkout.sessions
        .expire(session.id)
        .catch((error: unknown) => {
          logStripeError("charge.checkout_close_failed", error, charge.id);
        });
      const winner = await env.DB.prepare(
        "SELECT status,checkout_url AS url FROM order_charges WHERE id=?1"
      )
        .bind(charge.id)
        .first<{ status: string; url: string | null }>();
      return winner?.status === "open" && winner.url
        ? { ok: true, checkoutUrl: winner.url }
        : { ok: true, settled: back };
    }
    return { ok: true, checkoutUrl: session.url };
  } catch (error) {
    logStripeError("charge.checkout_failed", error, charge.id);
    return fail(503, "Payments are unavailable right now");
  }
};

// Webhook side: marks a charge paid once. Returns the order id when it changed.
export const markChargePaid = async (
  db: D1Database,
  session: Stripe.Checkout.Session
) => {
  const chargeId = session.metadata?.chargeId;
  if (!chargeId) {
    return null;
  }
  const paymentIntent =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);
  const updated = await db
    .prepare(
      `UPDATE order_charges SET status='paid',paid_at=${now},stripe_checkout_session_id=?2,
 stripe_payment_intent_id=?3,tax_cents=?4,total_cents=?5 WHERE id=?1 AND status='open'
 RETURNING order_id AS orderId`
    )
    .bind(
      chargeId,
      session.id,
      paymentIntent,
      session.total_details?.amount_tax ?? 0,
      session.amount_total ?? null
    )
    .first<{ orderId: string }>();
  if (!updated) {
    const prior = await db
      .prepare(
        "SELECT status,stripe_checkout_session_id AS sessionId FROM order_charges WHERE id=?1"
      )
      .bind(chargeId)
      .first<{ status: string; sessionId: string | null }>();
    // A replay of the session that paid it is fine. Anything else (a second
    // page, or paying after a waive) took money a person has to refund.
    if (
      prior &&
      (prior.status === "waived" || prior.sessionId !== session.id)
    ) {
      console.error(
        JSON.stringify({
          event: "charge.paid_again",
          chargeId,
          status: prior.status,
          sessionId: session.id,
          paymentIntent,
        })
      );
    }
  }
  return updated?.orderId ?? null;
};

// True when a refund belongs to an extension or a charge, not the booking.
// Those refunds must never cancel the rental.
export const isAddOnPayment = async (
  db: D1Database,
  paymentIntent: string | null
) => {
  if (!paymentIntent) {
    return false;
  }
  const row = await db
    .prepare(
      `SELECT 1 FROM order_charges WHERE stripe_payment_intent_id=?1
 UNION ALL SELECT 1 FROM audit_events WHERE action='order.extension_paid'
 AND json_extract(detail,'$.paymentIntent')=?1 LIMIT 1`
    )
    .bind(paymentIntent)
    .first();
  return Boolean(row);
};

const readReview = (db: D1Database, orderId: string) =>
  db
    .prepare(
      `SELECT order_id AS orderId,rating,comment,created_at AS createdAt,updated_at AS updatedAt
 FROM order_reviews WHERE order_id=?1`
    )
    .bind(orderId)
    .first<Review>();

const reviewOrder = async (
  env: BillingBindings,
  orderId: string,
  token: string
) => {
  const secret = env.BETTER_AUTH_SECRET?.trim();
  if (!(secret && (await linkTokenValid(secret, "review", orderId, token)))) {
    return null;
  }
  return loadOrder(env.DB, orderId);
};

export const saveReview = async (
  env: BillingBindings,
  input: z.infer<typeof reviewInput>
): Promise<Failure | { ok: true; review: Review }> => {
  const order = await reviewOrder(env, input.orderId, input.token);
  if (!order) {
    return fail(404, "This review link is not valid");
  }
  if (order.status !== "picked_up") {
    return fail(409, "Reviews open after your totes are picked up");
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO order_reviews(order_id,rating,comment) VALUES (?1,?2,?3)
 ON CONFLICT(order_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,updated_at=${now}`
    ).bind(order.id, input.rating, input.comment),
    env.DB.prepare(
      `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 VALUES ('order',?1,'review.saved',NULL,NULL,?2)`
    ).bind(order.id, JSON.stringify({ rating: input.rating })),
  ]);
  const review = await readReview(env.DB, order.id);
  return { ok: true, review: review as Review };
};

const stripeFor = (env: BillingBindings) =>
  stripeConfigured(env) ? createStripeClient(env) : null;

const reviewQuery = z.object({
  order: z.string().min(1).max(100),
  t: z.string().min(1).max(100),
});

const chargeAction = z.object({ action: z.literal("waive") });

export const billing = new Hono<BillingEnv>()
  .post(
    "/orders/:id/extend",
    validator("json", parse(extendInput, "Invalid extension")),
    async (c) => {
      const stripe = stripeFor(c.env);
      if (!stripe) {
        return c.json({ error: "Payments are unavailable right now" }, 503);
      }
      const result = await startExtension({
        env: c.env,
        stripe,
        user: c.var.user,
        orderId: c.req.param("id"),
        weeks: c.req.valid("json").weeks,
      });
      if (!result.ok) {
        return c.json({ error: result.error }, result.status);
      }
      const { ok: _ok, ...body } = result;
      return c.json(body, 201);
    }
  )
  .get("/orders/:id/charges", async (c) => {
    const { user } = c.var;
    const order = await loadOrder(c.env.DB, c.req.param("id"));
    if (!(order && canSee(order, user))) {
      return c.json({ error: "Not found" }, 404);
    }
    const rows = await c.env.DB.prepare(
      `SELECT ${chargeColumns} FROM order_charges WHERE order_id=?1 ORDER BY created_at DESC`
    )
      .bind(order.id)
      .all<Charge>();
    const charges = await Promise.all(
      rows.results.map(async (charge) => ({
        ...charge,
        payUrl:
          charge.status === "open" ? await payUrl(c.env, charge.id) : null,
      }))
    );
    return c.json(charges, 200);
  })
  .post(
    "/admin/orders/:id/charges",
    validator("json", parse(chargeInput, "Invalid charge")),
    async (c) => {
      if (!can(c.var.user.role, { order: ["fulfill"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const result = await createCharge({
        env: c.env,
        user: c.var.user,
        requestId: c.var.requestId,
        orderId: c.req.param("id"),
        input: c.req.valid("json"),
      });
      if (!result.ok) {
        return c.json({ error: result.error }, result.status);
      }
      return c.json({ ...result.charge, emailed: result.emailed }, 201);
    }
  )
  .patch(
    "/admin/charges/:id",
    validator("json", parse(chargeAction, "Invalid charge action")),
    async (c) => {
      if (!can(c.var.user.role, { order: ["fulfill"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const waived = await c.env.DB.prepare(
        `UPDATE order_charges SET status='waived',paid_at=${now} WHERE id=?1 AND status='open'
 RETURNING order_id AS orderId, stripe_checkout_session_id AS sessionId`
      )
        .bind(c.req.param("id"))
        .first<{ orderId: string; sessionId: string | null }>();
      if (!waived) {
        return c.json({ error: "No open charge with that id" }, 409);
      }
      // Close the pay page so the customer cannot pay a waived charge. If it
      // was already paid, the webhook logs charge.paid_again for a refund.
      const stripe = waived.sessionId ? stripeFor(c.env) : null;
      if (stripe && waived.sessionId) {
        await closeStripeSession(stripe, waived.sessionId).catch(
          (error: unknown) => {
            logStripeError(
              "charge.waive_close_failed",
              error,
              c.req.param("id")
            );
          }
        );
      }
      await c.env.DB.prepare(
        `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 VALUES ('order',?1,'charge.waived',?2,?3,?4)`
      )
        .bind(
          waived.orderId,
          c.var.user.id,
          c.var.requestId,
          JSON.stringify({ chargeId: c.req.param("id") })
        )
        .run();
      await syncRentalTimeline(c.env, waived.orderId);
      return c.json({ id: c.req.param("id"), status: "waived" }, 200);
    }
  )
  .get("/admin/reviews", async (c) => {
    if (!can(c.var.user.role, { order: ["readAny"] })) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const rows = await c.env.DB.prepare(
      `SELECT r.order_id AS orderId,r.rating,r.comment,r.created_at AS createdAt,r.updated_at AS updatedAt,
 o.email FROM order_reviews r JOIN rental_orders o ON o.id=r.order_id ORDER BY r.updated_at DESC LIMIT 100`
    ).all<Review & { email: string }>();
    return c.json(rows.results, 200);
  });

// Public (no session): the signed token in the link stands in for sign-in.
// Mounted before the orders router, whose sign-in check covers all of /api.
export const billingPublic = new Hono<BillingEnv>()
  .get("/charges/pay/:id", async (c) => {
    const id = c.req.param("id");
    const token = c.req.query("t") ?? "";
    const secret = c.env.BETTER_AUTH_SECRET?.trim();
    if (!(secret && (await linkTokenValid(secret, "charge", id, token)))) {
      return c.json({ error: "This pay link is not valid" }, 404);
    }
    const stripe = stripeFor(c.env);
    if (!stripe) {
      return c.json({ error: "Payments are unavailable right now" }, 503);
    }
    const result = await openChargeCheckout({
      env: c.env,
      stripe,
      chargeId: id,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }
    return c.redirect(
      "checkoutUrl" in result ? result.checkoutUrl : result.settled,
      303
    );
  })
  .get(
    "/reviews",
    validator("query", parse(reviewQuery, "Invalid review link")),
    async (c) => {
      const query = c.req.valid("query");
      const order = await reviewOrder(c.env, query.order, query.t);
      if (!order) {
        return c.json({ error: "This review link is not valid" }, 404);
      }
      const review = await readReview(c.env.DB, order.id);
      return c.json(
        {
          orderId: order.id,
          ref: order.id.slice(0, 8),
          open: order.status === "picked_up",
          review,
        },
        200
      );
    }
  )
  .post(
    "/reviews",
    validator("json", parse(reviewInput, "Invalid review")),
    async (c) => {
      const result = await saveReview(c.env, c.req.valid("json"));
      if (!result.ok) {
        return c.json({ error: result.error }, result.status);
      }
      return c.json(result.review, 200);
    }
  );

export const isPublicBillingPath = (path: string) =>
  path === "/api/reviews" || path.startsWith("/api/charges/pay/");
