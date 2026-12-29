import { appendOrderEvent } from "@arkbins/db/repositories";
import type { D1Database } from "@cloudflare/workers-types";
import type { Stripe } from "stripe";
import { z } from "zod";

import { DISTANCE_FEE_DOLLARS } from "../../../packages/config/booking-coverage";
import type { AuthInstance } from "./auth";
import { crewFitsSql, windowFull, windowFullError } from "./crew-windows";
import { sendOrderConfirmationEmail } from "./email";
import type { EmailEnv } from "./email";
import { capacitySql, isUniqueViolation } from "./order-ops";
import type { Capacity } from "./order-ops";
import type { OrderHelpers, PricedWeeks, windows } from "./order-policy";
import {
  bookingTimeError,
  helperLineDescription,
  helperScheduleError,
  kits,
  laborCentsFor,
  orderFields,
  parseStoredHelpers,
  resolveHelpers,
  withRentalLength,
  quote,
  rentalLengthLabel,
} from "./order-policy";
import { confirmPendingPayment } from "./order-state";
import {
  createStripeClient,
  paymentsMode,
  stripeConfigured,
  webhookConfigured,
} from "./stripe-client";
import type { StripeEnv } from "./stripe-client";

export const PENDING_TTL_MINUTES = 30;

export const checkoutInput = withRentalLength(
  orderFields.extend({
    email: z.email(),
    turnstileToken: z.string().max(2048).optional(),
    "cf-turnstile-response": z.string().max(2048).optional(),
    extras: z
      .strictObject({
        stacks: z.number().int().min(0).max(20),
        dollies: z.number().int().min(0).max(20),
        blankets: z.number().int().min(0).max(20),
        donations: z.number().int().min(1).max(20),
        travel: z.boolean(),
      })
      .optional(),
    agreement: z
      .strictObject({
        name: z.string().trim().min(1).max(150),
        signature: z.string().trim().min(1).max(150),
        pickup: z.string().max(60),
        accepted: z.literal(true),
      })
      .optional(),
  })
);

export type CheckoutInput = z.infer<typeof checkoutInput>;

export interface PendingOrder {
  id: string;
  email: string;
  kit: keyof typeof kits;
  weeks: PricedWeeks;
  totes: number;
  dollies: number;
  donationTotes: number;
  city: string;
  startDate: string;
  endDate: string;
  deliveryWindow: (typeof windows)[number];
  deliveryAddress: string;
  pickupAddress: string | null;
  contactPhone: string;
  notes: string | null;
  helpers: OrderHelpers | null;
  laborCents: number;
  subtotalCents: number;
  taxRateBps: number | null;
  taxCents: number | null;
  totalCents: number | null;
  amountCents: number;
  status: "pending" | "paid" | "cancelled" | "expired";
  stripeCheckoutSessionId: string | null;
  stripeCustomerId: string | null;
  userId: string | null;
  rentalOrderId: string | null;
  checkoutUrl: string | null;
  idempotencyKey: string | null;
  expiresAt: string;
  magicLinkSentAt: string | null;
  // 1 when checkout ran against the Stripe sandbox: no money moved.
  simulated: number;
}

const pendingColumns = `id,email,kit,weeks,totes,dollies,donation_totes AS donationTotes,city,
start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,delivery_address AS deliveryAddress,
pickup_address AS pickupAddress,contact_phone AS contactPhone,notes,helpers,labor_cents AS laborCents,
subtotal_cents AS subtotalCents,
tax_rate_bps AS taxRateBps,tax_cents AS taxCents,total_cents AS totalCents,amount_cents AS amountCents,status,
stripe_checkout_session_id AS stripeCheckoutSessionId,stripe_customer_id AS stripeCustomerId,user_id AS userId,
rental_order_id AS rentalOrderId,checkout_url AS checkoutUrl,idempotency_key AS idempotencyKey,
expires_at AS expiresAt,magic_link_sent_at AS magicLinkSentAt,simulated`;

type PendingRow = Omit<PendingOrder, "helpers"> & { helpers: string | null };
const toPendingOrder = (row: PendingRow): PendingOrder => ({
  ...row,
  helpers: parseStoredHelpers(row.helpers),
});

const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const expiresAtFromNow = () =>
  new Date(Date.now() + PENDING_TTL_MINUTES * 60_000).toISOString();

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

// Once a Stripe session exists, only a confirmed terminal event can release its hold.
const expireStalePendingOrders = (db: D1Database) =>
  db
    .prepare(
      `UPDATE pending_orders SET status='expired',updated_at=${now}
 WHERE status='pending' AND stripe_checkout_session_id IS NULL AND expires_at<=${now}`
    )
    .run();

const pendingDuplicate = (
  email: string,
  address: string
) => `SELECT id FROM pending_orders WHERE lower(email)=${email} AND start_date=?1
 AND lower(trim(delivery_address))=lower(trim(${address}))
 AND (status='paid' OR (status='pending' AND (stripe_checkout_session_id IS NOT NULL OR expires_at>${now})))`;

const bookedDuplicate = (
  email: string,
  address: string
) => `SELECT id FROM rental_orders WHERE lower(email)=${email} AND start_date=?1
 AND status IN ('booked','delivered') AND lower(trim(delivery_address))=lower(trim(${address}))`;

const bookingConflict = async (
  db: D1Database,
  email: string,
  input: CheckoutInput,
  quoted: ReturnType<typeof quote>
) => {
  const duplicate = await db
    .prepare(
      `SELECT id FROM (${pendingDuplicate("?2", "?3")} UNION ALL ${bookedDuplicate("?2", "?3")}) LIMIT 1`
    )
    .bind(input.startDate, email, input.deliveryAddress)
    .first<string>("id");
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
  const free = await capacity(db, input.startDate, input.days);
  const donationShort =
    free?.freeDonationTotes !== null &&
    free?.freeDonationTotes !== undefined &&
    free.freeDonationTotes < quoted.donationTotes;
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
  if (await windowFull(db, input, quoted.totes)) {
    return {
      ok: false as const,
      status: 409 as const,
      body: windowFullError(input.deliveryWindow),
    };
  }
  return null;
};

const paymentsUnavailable = (preview: boolean) => ({
  ok: false as const,
  status: 503 as const,
  body: {
    error: preview
      ? "Online checkout isn't active on this preview yet."
      : "Online checkout is temporarily unavailable. Please check back shortly.",
  },
});

const replayCheckout = (row: PendingOrder) => {
  if (row.status !== "pending") {
    return null;
  }
  if (row.checkoutUrl && row.stripeCheckoutSessionId) {
    return {
      ok: true as const,
      status: 200 as const,
      body: {
        orderId: row.id,
        checkoutUrl: row.checkoutUrl,
        sessionId: row.stripeCheckoutSessionId,
        amountCents: row.amountCents,
        laborCents: row.laborCents,
        helpers: row.helpers,
      },
    };
  }
  return null;
};

interface CheckoutOptions {
  db: D1Database;
  env: StripeEnv & { ORIGIN: string };
  input: CheckoutInput;
  stripe?: Stripe;
  idempotencyKey?: string;
  preview?: boolean;
}

// Stripe product tax codes. Rentals keep the existing general tangible-goods code.
// Packing & Loading Help is labor only (no truck), so its separate line uses Stripe's
// published General - Services code. Both lines use exclusive tax behavior and stay
// inside automatic_tax: Stripe Tax decides the destination tax for each line, so we do
// not hardcode a tax exemption for labor in the session (and the web summary's local
// "tax on bins only" estimate is not a substitute for Stripe's calculation).
const DISTANCE_FEE_CENTS = DISTANCE_FEE_DOLLARS * 100;
const STRIPE_TAX_CODE = "txcd_99999999";
const STRIPE_LABOR_TAX_CODE = "txcd_20030000";

const openStripeCheckout = async (
  options: CheckoutOptions,
  id: string,
  email: string,
  amountCents: number,
  laborCents: number,
  helpers: OrderHelpers | null
) => {
  const stripe = options.stripe ?? createStripeClient(options.env);
  const kit = kits[options.input.kit];
  const simulated = paymentsMode(options.env) === "test";
  const distanceCents = options.input.extras?.travel ? DISTANCE_FEE_CENTS : 0;
  const rentalCents = amountCents - laborCents - distanceCents;
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    {
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: rentalCents,
        tax_behavior: "exclusive",
        product_data: {
          name: `${simulated ? "TEST ORDER · " : ""}${kit.name} · ${rentalLengthLabel(options.input.days)}`,
          tax_code: STRIPE_TAX_CODE,
        },
      },
    },
    ...(distanceCents > 0
      ? [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: distanceCents,
              tax_behavior: "exclusive",
              product_data: {
                name: `${simulated ? "TEST ORDER · " : ""}Distance fee`,
                tax_code: STRIPE_TAX_CODE,
              },
            },
          },
        ]
      : []),
    ...(helpers && laborCents > 0
      ? [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: laborCents,
              tax_behavior: "exclusive",
              product_data: {
                name: `${simulated ? "TEST ORDER · " : ""}Packing & Loading Help`,
                description: helperLineDescription(helpers),
                tax_code: STRIPE_LABOR_TAX_CODE,
              },
            },
          },
        ]
      : []),
  ];
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: email,
      customer_creation: "always",
      client_reference_id: id,
      metadata: {
        orderId: id,
        kit: options.input.kit,
        ...(simulated ? { simulated: "true" } : {}),
      },
      success_url: `${options.env.ORIGIN}/book/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${options.env.ORIGIN}/book/cancel?order_id=${id}`,
      expires_at: Math.floor(Date.now() / 1000) + PENDING_TTL_MINUTES * 60,
      // Stripe Tax: the price is before tax and Stripe adds the tax for the customer's address.
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      line_items: lineItems,
    });
    const attached = await options.db
      .prepare(
        `UPDATE pending_orders SET stripe_checkout_session_id=?1,checkout_url=?2,updated_at=${now}
 WHERE id=?3 AND status='pending' AND expires_at>${now}`
      )
      .bind(session.id, session.url, id)
      .run();
    if (!attached.meta.changes) {
      return paymentsUnavailable(Boolean(options.preview));
    }
    return {
      ok: true as const,
      status: 201 as const,
      body: {
        orderId: id,
        checkoutUrl: session.url,
        sessionId: session.id,
        amountCents,
        laborCents,
        helpers,
      },
    };
  } catch {
    await options.db
      .prepare(
        `UPDATE pending_orders SET status='cancelled',updated_at=${now} WHERE id=?1 AND status='pending' AND stripe_checkout_session_id IS NULL`
      )
      .bind(id)
      .run();
    return paymentsUnavailable(Boolean(options.preview));
  }
};

export const createPendingCheckout = async (options: CheckoutOptions) => {
  if (!(stripeConfigured(options.env) || options.stripe)) {
    return paymentsUnavailable(Boolean(options.preview));
  }
  const { extras, agreement } = options.input;
  const quoted = quote(options.input);
  if (extras) {
    quoted.totes += extras.stacks * 10;
    quoted.dollies += extras.dollies;
    quoted.donationTotes = extras.donations;
    quoted.subtotalCents +=
      extras.stacks * 4999 +
      (extras.dollies + extras.blankets) * 1500 +
      (extras.donations - 1) * 1000 +
      (extras.travel ? DISTANCE_FEE_CENTS : 0);
  }
  const helpers = resolveHelpers(options.input.helpers, {
    startDate: options.input.startDate,
    deliveryWindow: options.input.deliveryWindow,
  });
  const laborCents = laborCentsFor(helpers);
  // subtotal_cents is the pre-tax checkout subtotal: bin rental + extras + labor.
  quoted.subtotalCents += laborCents;
  // Stripe Tax adds tax on the Checkout page, so the amount we store before payment is the
  // pre-tax subtotal. The real tax and total are saved from the paid Stripe session.
  const amountCents = quoted.subtotalCents;
  quoted.taxCents = null;
  quoted.totalCents = null;
  await expireStalePendingOrders(options.db);
  if (options.idempotencyKey) {
    const existing = await options.db
      .prepare(
        `SELECT ${pendingColumns} FROM pending_orders WHERE idempotency_key=?1`
      )
      .bind(options.idempotencyKey)
      .first<PendingRow>();
    const replayed = existing ? replayCheckout(toPendingOrder(existing)) : null;
    if (replayed) {
      return replayed;
    }
  }
  const email = options.input.email.trim().toLowerCase();
  const timeError = bookingTimeError(
    options.input.startDate,
    options.input.deliveryWindow
  );
  if (timeError) {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: timeError },
    };
  }
  const helperTimeError = helperScheduleError(helpers, options.input.startDate);
  if (helperTimeError) {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: helperTimeError },
    };
  }
  const id = crypto.randomUUID();
  const reserved = await options.db
    .prepare(
      `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,pickup_address,contact_phone,notes,helpers,labor_cents,subtotal_cents,tax_rate_bps,tax_cents,
 total_cents,amount_cents,status,idempotency_key,expires_at,simulated)
 SELECT ?4,?3,?5,?6,?7,?8,?9,?10,?1,date(?1,'+'||?2||' days'),
 ?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,'pending',?23,?24,?25
 FROM (${capacitySql}) cap
 WHERE ?7<=cap.freeTotes AND ?8<=cap.freeDollies
 AND (cap.freeDonationTotes IS NULL OR ?9<=cap.freeDonationTotes)
 AND ${crewFitsSql("?1", "date(?1,'+'||?2||' days')", "?11", "?7")}
 AND NOT EXISTS (${pendingDuplicate("?3", "?12")})
 AND NOT EXISTS (${bookedDuplicate("?3", "?12")})
 ON CONFLICT(idempotency_key) DO NOTHING`
    )
    .bind(
      options.input.startDate,
      options.input.days,
      email,
      id,
      options.input.kit,
      options.input.weeks,
      quoted.totes,
      quoted.dollies,
      quoted.donationTotes,
      options.input.city,
      options.input.deliveryWindow,
      options.input.deliveryAddress,
      options.input.pickupAddress ?? null,
      options.input.contactPhone,
      agreement || extras
        ? JSON.stringify({ agreement, extras, notes: options.input.notes })
        : (options.input.notes ?? null),
      helpers ? JSON.stringify(helpers) : null,
      laborCents,
      quoted.subtotalCents,
      quoted.taxRateBps,
      quoted.taxCents,
      quoted.totalCents,
      amountCents,
      options.idempotencyKey ?? null,
      expiresAtFromNow(),
      paymentsMode(options.env) === "test" ? 1 : 0
    )
    .run();
  await appendOrderEvent(options.db, {
    orderId: id,
    fromStatus: "",
    toStatus: "pending_payment",
    actorType: "customer",
    metadata: { kit: options.input.kit, weeks: options.input.weeks },
  });

  if (!reserved.meta.changes) {
    return (
      (await bookingConflict(options.db, email, options.input, quoted)) ?? {
        ok: false as const,
        status: 409 as const,
        body: { error: "Checkout could not be reserved. Please retry." },
      }
    );
  }

  return openStripeCheckout(
    options,
    id,
    email,
    amountCents,
    laborCents,
    helpers
  );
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
  try {
    await db
      .prepare(
        `INSERT INTO "user"(id,name,email,"emailVerified",image,"createdAt","updatedAt")
 VALUES (?1,?2,?3,1,NULL,${now},${now})`
      )
      .bind(id, name, email)
      .run();
    return id;
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
    const winner = await findUserByEmail(db, email);
    if (!winner) {
      throw error;
    }
    return winner.id;
  }
};

const existingRentalForPending = (db: D1Database, pendingId: string) =>
  db
    .prepare("SELECT id FROM rental_orders WHERE pending_order_id=?1")
    .bind(pendingId)
    .first<string>("id");

const attachPaidOrder = async (
  db: D1Database,
  pending: PendingOrder,
  userId: string
) => {
  if (pending.rentalOrderId) {
    return pending.rentalOrderId;
  }
  const already = await existingRentalForPending(db, pending.id);
  if (already) {
    return already;
  }
  const orderId = crypto.randomUUID();
  // A simulated order is a full booking on purpose: it holds stock, blocks a
  // duplicate, and shows on dispatch, so staff can rehearse the whole flow.
  // Only payment, emails, and the "Test order" labels differ. Cancel it to free stock.
  try {
    await db
      .prepare(
        `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,pickup_address,contact_phone,notes,helpers,labor_cents,subtotal_cents,tax_rate_bps,tax_cents,total_cents,status,pending_order_id,simulated)
 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,'booked',?23,?24)`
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
        pending.helpers ? JSON.stringify(pending.helpers) : null,
        pending.laborCents,
        pending.subtotalCents,
        pending.taxRateBps,
        pending.taxCents,
        pending.totalCents,
        pending.id,
        pending.simulated ? 1 : 0
      )
      .run();
    return orderId;
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
    const winner = await existingRentalForPending(db, pending.id);
    if (!winner) {
      throw error;
    }
    return winner;
  }
};

const sendCheckoutMagicLink = async (
  auth: AuthInstance,
  origin: string,
  email: string
) => {
  await auth.api.signInMagicLink({
    body: {
      email,
      callbackURL: `${origin}/dashboard`,
      newUserCallbackURL: `${origin}/dashboard`,
    },
    headers: new Headers({ origin }),
  });
};

const markMagicLinkSent = (db: D1Database, pendingId: string) =>
  db
    .prepare(
      `UPDATE pending_orders SET magic_link_sent_at=${now},updated_at=${now} WHERE id=?1`
    )
    .bind(pendingId)
    .run();

const sessionEmail = (session: Stripe.Checkout.Session, fallback: string) =>
  (session.customer_details?.email ?? session.customer_email ?? fallback)
    .trim()
    .toLowerCase();

const maybeSendMagicLink = async (
  db: D1Database,
  auth: AuthInstance,
  origin: string,
  pending: PendingOrder,
  email: string
) => {
  // A test checkout emails nobody: the tester signs in from the site instead.
  if (pending.magicLinkSentAt || pending.simulated) {
    return;
  }
  await sendCheckoutMagicLink(auth, origin, email);
  await markMagicLinkSent(db, pending.id);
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
  if (!env || input.pending.simulated) {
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
    deliveryWindow: input.pending.deliveryWindow,
    pickupAddress: input.pending.pickupAddress ?? input.pending.deliveryAddress,
    pieces: {
      totes: input.pending.totes,
      dollies: input.pending.dollies,
      donationTotes: input.pending.donationTotes,
    },
    totalCents: input.pending.totalCents ?? input.pending.amountCents,
  });
};

const sessionName = (session: Stripe.Checkout.Session, email: string) =>
  session.customer_details?.name?.trim() ||
  email.split("@")[0] ||
  "ArkBins Customer";

const stripeCustomerIdFrom = (session: Stripe.Checkout.Session) => {
  if (typeof session.customer === "string") {
    return session.customer;
  }
  return session.customer?.id ?? null;
};

// Stripe Tax calculated the tax for the customer's address. Save what was actually charged.
const saveStripeTotals = async (
  db: D1Database,
  pending: PendingOrder,
  session: Stripe.Checkout.Session
) => {
  const taxCents = session.total_details?.amount_tax ?? 0;
  const totalCents = session.amount_total ?? pending.subtotalCents + taxCents;
  pending.taxCents = taxCents;
  pending.totalCents = totalCents;
  await db
    .prepare(
      `UPDATE pending_orders SET tax_cents=?1,total_cents=?2,updated_at=${now} WHERE id=?3`
    )
    .bind(taxCents, totalCents, pending.id)
    .run();
};

export const fulfillCheckoutSession = async (options: {
  db: D1Database;
  auth: AuthInstance;
  origin: string;
  session: Stripe.Checkout.Session;
  emailEnv?: EmailEnv;
  sideEffects?: boolean;
}) => {
  if (options.session.mode !== "payment") {
    return { handled: false as const };
  }
  if (options.session.payment_status !== "paid") {
    return { handled: false as const, unpaid: true as const };
  }
  const orderId =
    options.session.metadata?.orderId ?? options.session.client_reference_id;
  if (!orderId) {
    return { handled: false as const };
  }
  const pendingRow = await options.db
    .prepare(`SELECT ${pendingColumns} FROM pending_orders WHERE id=?1`)
    .bind(orderId)
    .first<PendingRow>();
  if (!pendingRow) {
    return { handled: false as const };
  }
  const pending = toPendingOrder(pendingRow);
  const email = sessionEmail(options.session, pending.email);
  const name = sessionName(options.session, email);
  if (pending.status === "paid" && pending.rentalOrderId && pending.userId) {
    await maybeSendMagicLink(
      options.db,
      options.auth,
      options.origin,
      pending,
      email
    );
    return {
      handled: true as const,
      replayed: true as const,
      orderId: pending.rentalOrderId,
      userId: pending.userId,
      email,
      customerName: name,
    };
  }
  const userId = await ensureVerifiedUser(options.db, email, name);
  const stripeCustomerId = stripeCustomerIdFrom(options.session);
  if (stripeCustomerId) {
    await options.db
      .prepare(
        `UPDATE "user" SET "stripeCustomerId"=?1,"updatedAt"=${now} WHERE id=?2`
      )
      .bind(stripeCustomerId, userId)
      .run();
  }
  await saveStripeTotals(options.db, pending, options.session);
  const rentalOrderId = await attachPaidOrder(options.db, pending, userId);
  await options.db
    .prepare(
      `UPDATE pending_orders SET status='paid',user_id=?1,rental_order_id=?2,stripe_customer_id=?3,
 stripe_checkout_session_id=COALESCE(stripe_checkout_session_id,?4),updated_at=${now}
 WHERE id=?5 AND status IN ('pending','expired','cancelled')`
    )
    .bind(
      userId,
      rentalOrderId,
      stripeCustomerId,
      options.session.id,
      pending.id
    )
    .run();
  await confirmPendingPayment({
    db: options.db,
    pendingOrderId: pending.id,
    rentalOrderId,
    actor: { type: "stripe", id: options.session.id },
  });
  if (options.sideEffects !== false) {
    await maybeSendMagicLink(
      options.db,
      options.auth,
      options.origin,
      pending,
      email
    );
    await sendPaidOrderConfirmation(options.emailEnv, {
      email,
      customerName: name,
      orderId: rentalOrderId,
      pending,
    });
  }
  return {
    handled: true as const,
    replayed: false as const,
    orderId: rentalOrderId,
    userId,
    email,
    customerName: name,
  };
};

export const expireCheckoutSession = async (
  db: D1Database,
  session: Stripe.Checkout.Session
) => {
  const orderId = session.metadata?.orderId ?? session.client_reference_id;
  if (!orderId) {
    return { handled: false as const };
  }
  await db
    .prepare(
      `UPDATE pending_orders SET status='expired',updated_at=${now}
 WHERE id=?1 AND status='pending' AND stripe_checkout_session_id=?2`
    )
    .bind(orderId, session.id)
    .run();
  return { handled: true as const, orderId };
};

// Closes the Stripe page so a cancelled order cannot be paid later. Stripe
// refuses to expire a completed session; that payment is then kept.
export const closeStripeSession = async (stripe: Stripe, sessionId: string) => {
  try {
    await stripe.checkout.sessions.expire(sessionId);
    return "closed" as const;
  } catch (error) {
    const session = await stripe.checkout.sessions
      .retrieve(sessionId)
      .catch(() => null);
    if (session?.status === "expired") {
      return "closed" as const;
    }
    if (session?.status === "complete") {
      return "paid" as const;
    }
    throw error;
  }
};

export const cancelPendingCheckout = async (
  db: D1Database,
  orderId: string,
  stripe?: Stripe
) => {
  await expireStalePendingOrders(db);
  const pending = await readPendingOrder(db, orderId);
  if (!pending) {
    return { ok: false as const, status: 404 as const };
  }
  if (pending.status === "paid") {
    return { ok: false as const, status: 409 as const, pending };
  }
  if (pending.status === "pending") {
    if (!(stripe && pending.stripeCheckoutSessionId)) {
      return { ok: false as const, status: 503 as const, pending };
    }
    const closed = await closeStripeSession(
      stripe,
      pending.stripeCheckoutSessionId
    ).catch(() => "unavailable" as const);
    if (closed === "unavailable") {
      return { ok: false as const, status: 503 as const, pending };
    }
    if (closed === "paid") {
      return { ok: false as const, status: 409 as const, pending };
    }
    await db
      .prepare(
        `UPDATE pending_orders SET status='cancelled',updated_at=${now} WHERE id=?1 AND status='pending'`
      )
      .bind(orderId)
      .run();
  }
  return {
    ok: true as const,
    status: 200 as const,
    pending: { ...pending, status: "cancelled" as const },
  };
};

const DAY_MS = 86_400_000;

// What the confirmation page shows. Only the Stripe session ID unlocks it,
// the same as Stripe's own receipt page.
const paidSummary = (pending: PendingOrder) => {
  const days = Math.round(
    (Date.parse(pending.endDate) - Date.parse(pending.startDate)) / DAY_MS
  );
  return {
    kitName: kits[pending.kit].name,
    rentalLength: rentalLengthLabel(days),
    totes: pending.totes,
    dollies: pending.dollies,
    donationTotes: pending.donationTotes,
    startDate: pending.startDate,
    endDate: pending.endDate,
    deliveryWindow: pending.deliveryWindow,
    deliveryAddress: pending.deliveryAddress,
    pickupAddress: pending.pickupAddress ?? pending.deliveryAddress,
    helpers: pending.helpers
      ? {
          crew: pending.helpers.crew,
          hours: pending.helpers.hours,
          date: pending.helpers.date,
          window: pending.helpers.window,
        }
      : null,
    subtotalCents: pending.subtotalCents,
    taxCents: pending.taxCents ?? 0,
    totalCents: pending.totalCents ?? pending.amountCents,
  };
};

export const checkoutStatus = async (db: D1Database, sessionId: string) => {
  await expireStalePendingOrders(db);
  const pendingRow = await db
    .prepare(
      `SELECT ${pendingColumns} FROM pending_orders WHERE stripe_checkout_session_id=?1`
    )
    .bind(sessionId)
    .first<PendingRow>();
  if (!pendingRow) {
    return { status: "not_found" as const };
  }
  const pending = toPendingOrder(pendingRow);
  if (pending.status === "paid") {
    // The account is created from the Stripe session email, which the
    // customer can change on Stripe's page, so read it from the account.
    const account = pending.userId
      ? await db
          .prepare(`SELECT email FROM "user" WHERE id=?1`)
          .bind(pending.userId)
          .first<{ email: string }>()
      : null;
    return {
      status: "paid" as const,
      orderId: pending.rentalOrderId,
      email: account?.email ?? pending.email,
      simulated: Boolean(pending.simulated),
      // The webhook emails a sign-in link once the account exists.
      signInEmailSent: Boolean(pending.magicLinkSentAt),
      summary: paidSummary(pending),
    };
  }
  if (pending.status === "pending") {
    return { status: "pending" as const, orderId: pending.id };
  }
  return { status: pending.status, orderId: pending.id };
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
    // A sandbox deployment refuses live events and a live one refuses
    // sandbox events, so a misrouted webhook can never mark an order paid.
    if (Boolean(event.livemode) !== (paymentsMode(options.env) === "live")) {
      return {
        ok: false as const,
        status: 400 as const,
        body: { error: "Stripe event mode does not match this deployment" },
      };
    }
    return { ok: true as const, event };
  } catch {
    return {
      ok: false as const,
      status: 400 as const,
      body: { error: "Invalid Stripe signature" },
    };
  }
};

export const readPendingOrder = async (db: D1Database, id: string) => {
  const row = await db
    .prepare(`SELECT ${pendingColumns} FROM pending_orders WHERE id=?1`)
    .bind(id)
    .first<PendingRow>();
  return row ? toPendingOrder(row) : null;
};
