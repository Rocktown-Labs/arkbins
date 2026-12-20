import type { D1Database } from "@cloudflare/workers-types";
import type { Stripe } from "stripe";
import { z } from "zod";

import type { AuthInstance } from "./auth";
import { sendOrderConfirmationEmail } from "./email";
import type { EmailEnv } from "./email";
import { capacitySql } from "./order-ops";
import type { Capacity } from "./order-ops";
import type { cities, windows } from "./order-policy";
import { kits, orderInput, quote, today } from "./order-policy";
import {
  createStripeClient,
  stripeConfigured,
  webhookConfigured,
} from "./stripe-client";
import type { StripeEnv } from "./stripe-client";

export const checkoutInput = orderInput.extend({
  email: z.email(),
  turnstileToken: z.string().max(2048).optional(),
  "cf-turnstile-response": z.string().max(2048).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutInput>;

export interface PendingOrder {
  id: string;
  email: string;
  kit: keyof typeof kits;
  weeks: 1 | 2 | 3;
  totes: number;
  dollies: number;
  donationTotes: number;
  city: (typeof cities)[number];
  startDate: string;
  endDate: string;
  deliveryWindow: (typeof windows)[number];
  deliveryAddress: string;
  pickupAddress: string | null;
  contactPhone: string;
  notes: string | null;
  subtotalCents: number;
  taxRateBps: number | null;
  taxCents: number | null;
  totalCents: number | null;
  amountCents: number;
  status: "pending" | "paid" | "cancelled";
  stripeCheckoutSessionId: string | null;
  stripeCustomerId: string | null;
  userId: string | null;
  rentalOrderId: string | null;
}

const pendingColumns = `id,email,kit,weeks,totes,dollies,donation_totes AS donationTotes,city,
start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,delivery_address AS deliveryAddress,
pickup_address AS pickupAddress,contact_phone AS contactPhone,notes,subtotal_cents AS subtotalCents,
tax_rate_bps AS taxRateBps,tax_cents AS taxCents,total_cents AS totalCents,amount_cents AS amountCents,status,
stripe_checkout_session_id AS stripeCheckoutSessionId,stripe_customer_id AS stripeCustomerId,user_id AS userId,
rental_order_id AS rentalOrderId`;

const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const addDays = (start: string, days: number) => {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const chargeCents = (quoted: ReturnType<typeof quote>) =>
  quoted.totalCents ?? quoted.subtotalCents;

const capacity = (db: D1Database, start: string, days: number) =>
  db.prepare(capacitySql).bind(start, days).first<Capacity>();

const shortage = (
  free: Capacity | null,
  need: { totes: number; dollies: number }
) => {
  if ((free?.freeTotes ?? 0) < need.totes) {
    return "Insufficient totes";
  }
  if ((free?.freeDollies ?? 0) < need.dollies) {
    return "Insufficient dollies";
  }
  return "Insufficient donation totes";
};

const duplicatePending = (
  db: D1Database,
  email: string,
  startDate: string,
  address: string
) =>
  db
    .prepare(
      `SELECT id FROM pending_orders WHERE lower(email)=?1 AND start_date=?2
 AND status IN ('pending','paid') AND lower(trim(delivery_address))=lower(trim(?3))`
    )
    .bind(email, startDate, address)
    .first<string>("id");

const bookingConflict = async (
  db: D1Database,
  email: string,
  input: CheckoutInput,
  quoted: ReturnType<typeof quote>
) => {
  const duplicate =
    (await duplicatePending(
      db,
      email,
      input.startDate,
      input.deliveryAddress
    )) ??
    (await duplicateBooked(db, email, input.startDate, input.deliveryAddress));
  if (duplicate) {
    return {
      ok: false as const,
      status: 409 as const,
      body: {
        error: `You already have a booking for this address starting ${input.startDate}.`,
        code: "duplicate_booking",
        orderId: duplicate,
      },
    };
  }
  const free = await capacity(db, input.startDate, input.weeks * 7);
  const donationShort =
    free?.freeDonationTotes !== null &&
    free?.freeDonationTotes !== undefined &&
    free.freeDonationTotes < 1;
  if (
    (free?.freeTotes ?? 0) < quoted.totes ||
    (free?.freeDollies ?? 0) < quoted.dollies ||
    donationShort
  ) {
    return {
      ok: false as const,
      status: 409 as const,
      body: {
        error: shortage(free, quoted),
        availableTotes: Math.max(free?.freeTotes ?? 0, 0),
        availableDollies: Math.max(free?.freeDollies ?? 0, 0),
      },
    };
  }
  return null;
};

const duplicateBooked = (
  db: D1Database,
  email: string,
  startDate: string,
  address: string
) =>
  db
    .prepare(
      `SELECT id FROM rental_orders WHERE lower(email)=?1 AND start_date=?2
 AND status IN ('booked','delivered') AND lower(trim(delivery_address))=lower(trim(?3))`
    )
    .bind(email, startDate, address)
    .first<string>("id");

export const createPendingCheckout = async (options: {
  db: D1Database;
  env: StripeEnv & { ORIGIN: string };
  input: CheckoutInput;
  stripe?: Stripe;
}) => {
  const email = options.input.email.trim().toLowerCase();
  if (
    options.input.startDate < today() ||
    options.input.startDate > "9999-12-01"
  ) {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: "Start date must be today or later" },
    };
  }
  const quoted = quote(options.input);
  const blocked = await bookingConflict(
    options.db,
    email,
    options.input,
    quoted
  );
  if (blocked) {
    return blocked;
  }
  const id = crypto.randomUUID();
  const amountCents = chargeCents(quoted);
  await options.db
    .prepare(
      `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,
 total_cents,amount_cents,status)
 VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,'pending')`
    )
    .bind(
      id,
      email,
      options.input.kit,
      options.input.weeks,
      quoted.totes,
      quoted.dollies,
      options.input.city,
      options.input.startDate,
      addDays(options.input.startDate, options.input.weeks * 7),
      options.input.deliveryWindow,
      options.input.deliveryAddress,
      options.input.pickupAddress ?? null,
      options.input.contactPhone,
      options.input.notes ?? null,
      quoted.subtotalCents,
      quoted.taxRateBps,
      quoted.taxCents,
      quoted.totalCents,
      amountCents
    )
    .run();

  if (!stripeConfigured(options.env)) {
    return {
      ok: false as const,
      status: 503 as const,
      body: {
        error: "Payments are not configured yet",
        orderId: id,
        pending: true,
      },
    };
  }

  const stripe = options.stripe ?? createStripeClient(options.env);
  const kit = kits[options.input.kit];
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: email,
    customer_creation: "always",
    client_reference_id: id,
    metadata: { orderId: id, kit: options.input.kit },
    success_url: `${options.env.ORIGIN}/book/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${options.env.ORIGIN}/book/cancel?order_id=${id}`,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: {
            name: `${kit.name} · ${options.input.weeks} week${options.input.weeks === 1 ? "" : "s"}`,
          },
        },
      },
    ],
  });
  await options.db
    .prepare(
      `UPDATE pending_orders SET stripe_checkout_session_id=?1,updated_at=${now} WHERE id=?2`
    )
    .bind(session.id, id)
    .run();
  return {
    ok: true as const,
    status: 201 as const,
    body: {
      orderId: id,
      checkoutUrl: session.url,
      sessionId: session.id,
      amountCents,
    },
  };
};

const findUserByEmail = (db: D1Database, email: string) =>
  db
    .prepare(
      `SELECT id,email,name,"emailVerified","stripeCustomerId" FROM "user" WHERE lower(email)=?1`
    )
    .bind(email)
    .first<{
      id: string;
      email: string;
      name: string;
      emailVerified: number;
      stripeCustomerId: string | null;
    }>();

const ensureVerifiedUser = async (
  db: D1Database,
  email: string,
  name: string
) => {
  const existing = await findUserByEmail(db, email);
  if (existing) {
    if (!existing.emailVerified) {
      await db
        .prepare(
          `UPDATE "user" SET "emailVerified"=1,"updatedAt"=${now} WHERE id=?1`
        )
        .bind(existing.id)
        .run();
    }
    return existing.id;
  }
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO "user"(id,name,email,"emailVerified",image,"createdAt","updatedAt")
 VALUES (?1,?2,?3,1,NULL,${now},${now})`
    )
    .bind(id, name, email)
    .run();
  return id;
};

const attachPaidOrder = async (
  db: D1Database,
  pending: PendingOrder,
  userId: string
) => {
  if (pending.rentalOrderId) {
    return pending.rentalOrderId;
  }
  // Payment already succeeded, so persist the booked rental even if fleet
  // capacity changed after Checkout started. Checkout itself still enforces
  // the same capacity and duplicate-booking rules as POST /api/orders.
  const orderId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents,status)
 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,'booked')`
    )
    .bind(
      orderId,
      userId,
      pending.email,
      pending.kit,
      pending.weeks,
      pending.totes,
      pending.dollies,
      pending.donationTotes,
      pending.city,
      pending.startDate,
      pending.endDate,
      pending.deliveryWindow,
      pending.deliveryAddress,
      pending.pickupAddress,
      pending.contactPhone,
      pending.notes,
      pending.subtotalCents,
      pending.taxRateBps,
      pending.taxCents,
      pending.totalCents
    )
    .run();
  return orderId;
};

const sendPaidOrderConfirmation = async (
  env: EmailEnv | undefined,
  input: {
    email: string;
    customerName: string;
    orderId: string;
    pending: PendingOrder;
  }
) => {
  if (!env) {
    return;
  }
  await sendOrderConfirmationEmail(env, {
    email: input.email,
    customerName: input.customerName,
    orderId: input.orderId,
    kitName: kits[input.pending.kit].name,
    startDate: input.pending.startDate,
    endDate: input.pending.endDate,
    deliveryAddress: input.pending.deliveryAddress,
  });
};

export const fulfillCheckoutSession = async (options: {
  db: D1Database;
  auth: AuthInstance;
  origin: string;
  session: Stripe.Checkout.Session;
  emailEnv?: EmailEnv;
}) => {
  if (options.session.mode !== "payment") {
    return { handled: false as const };
  }
  const orderId =
    options.session.metadata?.orderId ?? options.session.client_reference_id;
  if (!orderId) {
    return { handled: false as const };
  }
  const pending = await options.db
    .prepare(`SELECT ${pendingColumns} FROM pending_orders WHERE id=?1`)
    .bind(orderId)
    .first<PendingOrder>();
  if (!pending) {
    return { handled: false as const };
  }
  if (pending.status === "paid" && pending.rentalOrderId && pending.userId) {
    return {
      handled: true as const,
      replayed: true as const,
      orderId: pending.rentalOrderId,
      userId: pending.userId,
    };
  }
  const email = (
    options.session.customer_details?.email ??
    options.session.customer_email ??
    pending.email
  )
    .trim()
    .toLowerCase();
  const name =
    options.session.customer_details?.name?.trim() ||
    email.split("@")[0] ||
    "ArkBins Customer";
  const userId = await ensureVerifiedUser(options.db, email, name);
  const stripeCustomerId =
    typeof options.session.customer === "string"
      ? options.session.customer
      : (options.session.customer?.id ?? null);
  if (stripeCustomerId) {
    await options.db
      .prepare(
        `UPDATE "user" SET "stripeCustomerId"=?1,"updatedAt"=${now} WHERE id=?2`
      )
      .bind(stripeCustomerId, userId)
      .run();
  }
  const rentalOrderId = await attachPaidOrder(options.db, pending, userId);
  await options.db
    .prepare(
      `UPDATE pending_orders SET status='paid',user_id=?1,rental_order_id=?2,stripe_customer_id=?3,
 stripe_checkout_session_id=COALESCE(stripe_checkout_session_id,?4),updated_at=${now}
 WHERE id=?5 AND status!='cancelled'`
    )
    .bind(
      userId,
      rentalOrderId,
      stripeCustomerId,
      options.session.id,
      pending.id
    )
    .run();
  await options.auth.api.signInMagicLink({
    body: {
      email,
      callbackURL: `${options.origin}/dashboard`,
      newUserCallbackURL: `${options.origin}/dashboard`,
    },
    headers: new Headers({ origin: options.origin }),
  });
  await sendPaidOrderConfirmation(options.emailEnv, {
    email,
    customerName: name,
    orderId: rentalOrderId,
    pending,
  });
  return {
    handled: true as const,
    replayed: false as const,
    orderId: rentalOrderId,
    userId,
    email,
  };
};

export const verifyStripeEvent = async (options: {
  env: StripeEnv;
  payload: string;
  signature: string | undefined;
  stripe?: Stripe;
}) => {
  if (!webhookConfigured(options.env)) {
    return {
      ok: false as const,
      status: 503 as const,
      body: { error: "Stripe webhook is not configured" },
    };
  }
  if (!options.signature) {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: "Missing Stripe signature" },
    };
  }
  const stripe = options.stripe ?? createStripeClient(options.env);
  try {
    const event = await stripe.webhooks.constructEventAsync(
      options.payload,
      options.signature,
      options.env.STRIPE_WEBHOOK_SECRET ?? ""
    );
    return { ok: true as const, event };
  } catch {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: "Invalid Stripe signature" },
    };
  }
};

export const readPendingOrder = (db: D1Database, id: string) =>
  db
    .prepare(`SELECT ${pendingColumns} FROM pending_orders WHERE id=?1`)
    .bind(id)
    .first<PendingOrder>();
