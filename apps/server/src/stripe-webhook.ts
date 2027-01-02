import {
  findOrderByCheckoutSession,
  findOrderByStripeCustomer,
  getStripeWebhookEvent,
  insertStripeWebhookEvent,
  markStripeWebhookEvent,
} from "@arkbins/db/repositories";
import type { D1Database } from "@cloudflare/workers-types";
import type { Stripe } from "stripe";

import type { AuthInstance } from "./auth";
import { applyExtension, isAddOnPayment, markChargePaid } from "./billing";
import { expireCheckoutSession, fulfillCheckoutSession } from "./checkout";
import { sendOrderConfirmationEmail, skipsEmail } from "./email";
import type { EmailEnv } from "./email";
import { EXTRA_WEEK_CENTS, kits } from "./order-policy";
import { transitionOrder } from "./order-state";
import type { EventsQueue, OrderQueueEvent } from "./queue-events";
import { syncRentalTimeline } from "./rental-timeline";
import type { TimelineEnv } from "./rental-timeline";

export interface StripeWebhookEnv extends EmailEnv {
  DB: D1Database;
  ORIGIN: string;
  ARKBINS_EVENTS_QUEUE?: EventsQueue;
  RENTAL_TIMELINE?: TimelineEnv["RENTAL_TIMELINE"];
}

const enqueue = async (
  queue: EventsQueue | undefined,
  event: OrderQueueEvent
) => {
  if (!queue) {
    return false;
  }
  await queue.send(event);
  return true;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const stringField = (value: unknown) =>
  typeof value === "string" && value.trim() ? value : null;

const metadataOf = (object: Record<string, unknown>) =>
  asRecord(object.metadata) ?? {};

const isExtensionSession = (session: Stripe.Checkout.Session) =>
  session.metadata?.kind === "extension" ||
  session.metadata?.action === "extend";

const isChargeSession = (session: Stripe.Checkout.Session) =>
  session.metadata?.kind === "charge";

const rentalForEmail = (db: D1Database, orderId: string) =>
  db
    .prepare(
      `SELECT o.email,u.name,o.kit,o.start_date AS startDate,o.end_date AS endDate,
 o.delivery_address AS deliveryAddress,o.pickup_address AS pickupAddress
 FROM rental_orders o LEFT JOIN "user" u ON u.id=o.user_id WHERE o.id=?1`
    )
    .bind(orderId)
    .first<{
      email: string;
      name: string | null;
      kit: keyof typeof kits;
      startDate: string;
      endDate: string;
      deliveryAddress: string;
      pickupAddress: string | null;
    }>();

// Self-serve extension (billing.ts): move the pickup date and add the paid
// amounts once, then send the extended email with the fee lines.
const handlePaidExtension = async (options: {
  env: StripeWebhookEnv;
  eventId: string;
  session: Stripe.Checkout.Session;
}) => {
  const { applied, extension } = await applyExtension(
    options.env.DB,
    options.session
  );
  if (!(applied && extension)) {
    return;
  }
  const amounts = {
    weeks: extension.weeks,
    weekCents: EXTRA_WEEK_CENTS,
    subtotalCents: extension.subtotalCents,
    taxCents: extension.taxCents,
    totalCents: extension.totalCents,
  };
  const queued = await enqueue(options.env.ARKBINS_EVENTS_QUEUE, {
    type: "order.extended",
    eventId: options.eventId,
    pendingOrderId: null,
    orderId: extension.orderId,
    email: extension.email,
    extraWeeks: extension.weeks,
    extension: amounts,
  });
  if (queued) {
    return;
  }
  await syncRentalTimeline(options.env, extension.orderId);
  const rental = await rentalForEmail(options.env.DB, extension.orderId);
  if (rental && !skipsEmail(options.env, extension.simulated)) {
    await sendOrderConfirmationEmail(options.env, {
      email: rental.email,
      customerName:
        rental.name?.trim() || rental.email.split("@")[0] || "ArkBins Customer",
      orderId: extension.orderId,
      kitName: kits[rental.kit].name,
      startDate: rental.startDate,
      endDate: rental.endDate,
      deliveryAddress: rental.deliveryAddress,
      ...(rental.pickupAddress ? { pickupAddress: rental.pickupAddress } : {}),
      variant: "extended",
      extension: amounts,
    });
  }
};

const handlePaidCharge = async (options: {
  env: StripeWebhookEnv;
  session: Stripe.Checkout.Session;
}) => {
  const orderId = await markChargePaid(options.env.DB, options.session);
  if (orderId) {
    // A settled charge lets the review ask go out.
    await syncRentalTimeline(options.env, orderId);
  }
};

const handleExtensionSession = async (options: {
  env: StripeWebhookEnv;
  eventId: string;
  session: Stripe.Checkout.Session;
}) => {
  const pendingId =
    options.session.metadata?.orderId ??
    options.session.client_reference_id ??
    null;
  const pending = pendingId
    ? await findOrderByCheckoutSession(options.env.DB, options.session.id)
    : null;
  const rentalOrderId =
    options.session.metadata?.rentalOrderId ??
    pending?.rentalOrderId ??
    pendingId;
  if (!rentalOrderId) {
    return;
  }
  const email =
    options.session.customer_details?.email ??
    options.session.customer_email ??
    pending?.email ??
    "";
  const extraWeeks = options.session.metadata?.extraWeeks
    ? Number(options.session.metadata.extraWeeks)
    : null;
  const queued = await enqueue(options.env.ARKBINS_EVENTS_QUEUE, {
    type: "order.extended",
    eventId: options.eventId,
    pendingOrderId: pending?.id ?? pendingId,
    orderId: rentalOrderId,
    email,
    extraWeeks,
  });
  if (!queued) {
    await syncRentalTimeline(options.env, rentalOrderId);
    console.info(
      JSON.stringify({
        event: "order.extended",
        orderId: rentalOrderId,
        deferred: false,
      })
    );
  }
};

const handleCheckoutCompleted = async (options: {
  env: StripeWebhookEnv;
  auth: AuthInstance;
  eventId: string;
  session: Stripe.Checkout.Session;
}) => {
  if (isChargeSession(options.session)) {
    // Delayed methods complete unpaid; async_payment_succeeded settles them.
    if (options.session.payment_status === "paid") {
      await handlePaidCharge(options);
    }
    return;
  }
  if (
    isExtensionSession(options.session) &&
    options.session.metadata?.rentalOrderId &&
    options.session.metadata?.extraWeeks
  ) {
    if (options.session.payment_status === "paid") {
      await handlePaidExtension(options);
    }
    return;
  }
  if (isExtensionSession(options.session)) {
    await handleExtensionSession(options);
    return;
  }
  const deferSideEffects = Boolean(options.env.ARKBINS_EVENTS_QUEUE);
  const fulfilled = await fulfillCheckoutSession({
    db: options.env.DB,
    auth: options.auth,
    origin: options.env.ORIGIN,
    session: options.session,
    emailEnv: options.env,
    sideEffects: !deferSideEffects,
  });
  if (!fulfilled.handled) {
    return;
  }
  if (!deferSideEffects && fulfilled.orderId) {
    await syncRentalTimeline(options.env, fulfilled.orderId);
  }
  if (!(deferSideEffects && !fulfilled.replayed)) {
    return;
  }
  const pendingOrderId =
    options.session.metadata?.orderId ??
    options.session.client_reference_id ??
    "";
  await enqueue(options.env.ARKBINS_EVENTS_QUEUE, {
    type: "order.confirmed",
    eventId: options.eventId,
    pendingOrderId,
    orderId: fulfilled.orderId,
    userId: fulfilled.userId,
    email: fulfilled.email ?? "",
    customerName: fulfilled.customerName ?? "ArkBins Customer",
  });
};

const refundTarget = async (
  db: D1Database,
  object: Record<string, unknown>
) => {
  const metadata = metadataOf(object);
  const pendingId =
    stringField(metadata.orderId) ?? stringField(metadata.pendingOrderId);
  if (pendingId) {
    const pending = await db
      .prepare(
        `SELECT id, rental_order_id AS rentalOrderId, email, lifecycle_status AS lifecycleStatus
 FROM pending_orders WHERE id=?1`
      )
      .bind(pendingId)
      .first<{
        id: string;
        rentalOrderId: string | null;
        email: string;
        lifecycleStatus: string;
      }>();
    if (pending) {
      return pending;
    }
  }
  const sessionId = stringField(object.checkout_session);
  if (sessionId) {
    const pending = await findOrderByCheckoutSession(db, sessionId);
    if (pending) {
      return pending;
    }
  }
  const customerId = stringField(object.customer);
  if (customerId) {
    return findOrderByStripeCustomer(db, customerId);
  }
  return null;
};

const handleRefund = async (options: {
  env: StripeWebhookEnv;
  eventId: string;
  object: Record<string, unknown>;
}) => {
  const metadata = metadataOf(options.object);
  const addOn =
    metadata.kind === "extension" ||
    metadata.kind === "charge" ||
    (await isAddOnPayment(
      options.env.DB,
      stringField(options.object.payment_intent)
    ));
  // Refunding an extra week or a damage charge must not cancel the rental.
  if (addOn) {
    return;
  }
  const target = await refundTarget(options.env.DB, options.object);
  if (!target) {
    return;
  }
  const orderId = target.rentalOrderId ?? target.id;
  if (target.rentalOrderId) {
    await transitionOrder({
      db: options.env.DB,
      orderId: target.rentalOrderId,
      toStatus: "refunded",
      actor: { type: "stripe", id: options.eventId },
      metadata: { pendingOrderId: target.id },
    });
    await options.env.DB.prepare(
      `UPDATE rental_orders SET status='cancelled', cancelled_at=COALESCE(cancelled_at, ?1),
 updated_at=?1 WHERE id=?2 AND status!='cancelled'`
    )
      .bind(new Date().toISOString(), target.rentalOrderId)
      .run();
  }
  if (target.lifecycleStatus !== "refunded") {
    try {
      await transitionOrder({
        db: options.env.DB,
        orderId: target.id,
        toStatus:
          target.lifecycleStatus === "pending_payment"
            ? "canceled"
            : "refunded",
        actor: { type: "stripe", id: options.eventId },
        table: "pending",
      });
    } catch {
      // Pending payment can cancel; paid orders refund. Ignore a replayed hop.
    }
  }
  await options.env.DB.prepare(
    `UPDATE pending_orders SET status='cancelled', lifecycle_status=CASE
 WHEN lifecycle_status='pending_payment' THEN 'canceled' ELSE 'refunded' END,
 updated_at=?1 WHERE id=?2`
  )
    .bind(new Date().toISOString(), target.id)
    .run();
  const email =
    "email" in target && typeof target.email === "string" ? target.email : "";
  const queued = await enqueue(options.env.ARKBINS_EVENTS_QUEUE, {
    type: "order.refunded",
    eventId: options.eventId,
    pendingOrderId: target.id,
    orderId,
    email,
  });
  if (!queued) {
    await syncRentalTimeline(options.env, orderId);
    console.info(
      JSON.stringify({ event: "order.refunded", orderId, deferred: false })
    );
  }
};

export const processVerifiedStripeEvent = async (options: {
  env: StripeWebhookEnv;
  auth: AuthInstance;
  event: Stripe.Event;
}) => {
  const inserted = await insertStripeWebhookEvent(options.env.DB, {
    eventId: options.event.id,
    eventType: options.event.type,
  });
  if (inserted === "duplicate") {
    const existing = await getStripeWebhookEvent(
      options.env.DB,
      options.event.id
    );
    if (existing?.status === "processed") {
      return { duplicate: true as const };
    }
  }
  try {
    if (
      options.event.type === "checkout.session.completed" ||
      options.event.type === "checkout.session.async_payment_succeeded"
    ) {
      await handleCheckoutCompleted({
        env: options.env,
        auth: options.auth,
        eventId: options.event.id,
        session: options.event.data.object as Stripe.Checkout.Session,
      });
    } else if (
      options.event.type === "checkout.session.expired" ||
      options.event.type === "checkout.session.async_payment_failed"
    ) {
      await expireCheckoutSession(
        options.env.DB,
        options.event.data.object as Stripe.Checkout.Session
      );
    } else if (
      options.event.type === "charge.refunded" ||
      options.event.type === "refund.created"
    ) {
      await handleRefund({
        env: options.env,
        eventId: options.event.id,
        object: options.event.data.object as unknown as Record<string, unknown>,
      });
    }
    await markStripeWebhookEvent(options.env.DB, options.event.id, "processed");
    return { duplicate: false as const };
  } catch (error) {
    await markStripeWebhookEvent(options.env.DB, options.event.id, "failed");
    throw error;
  }
};
