import type { D1Database, MessageBatch } from "@cloudflare/workers-types";

import { createAuth } from "./auth";
import type { AuthBindings } from "./auth";
import { readPendingOrder } from "./checkout";
import type { PendingOrder } from "./checkout";
import {
  sendOrderConfirmationEmail,
  sendRefundReceiptEmail,
  skipsEmail,
} from "./email";
import { kits } from "./order-policy";
import { isDeadLetterQueue, isOrderQueueEvent } from "./queue-events";
import type { OrderQueueEvent } from "./queue-events";
import { notifyOps } from "./rental-lifecycle";
import { syncRentalTimeline } from "./rental-timeline";
import type { TimelineEnv } from "./rental-timeline";

export interface QueueConsumerEnv extends AuthBindings {
  DB: D1Database;
  RENTAL_TIMELINE?: TimelineEnv["RENTAL_TIMELINE"];
}

const alreadyHandled = (db: D1Database, orderId: string, action: string) =>
  db
    .prepare(
      `SELECT 1 FROM audit_events WHERE entity='order' AND entity_id=?1 AND action=?2`
    )
    .bind(orderId, action)
    .first();

const markHandled = (
  db: D1Database,
  orderId: string,
  action: string,
  eventId: string
) =>
  db
    .prepare(
      `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 VALUES ('order',?1,?2,NULL,?3,'{}')`
    )
    .bind(orderId, action, eventId)
    .run();

const customerName = (email: string, fallback?: string) =>
  fallback?.trim() || email.split("@")[0] || "ArkBins Customer";

const sendMagicLink = async (env: QueueConsumerEnv, email: string) => {
  const auth = createAuth(env);
  await auth.api.signInMagicLink({
    body: {
      email,
      callbackURL: `${env.ORIGIN}/dashboard`,
      newUserCallbackURL: `${env.ORIGIN}/dashboard`,
    },
    headers: new Headers({ origin: env.ORIGIN }),
  });
};

const confirmationName = (
  event: Extract<
    OrderQueueEvent,
    { type: "order.confirmed" | "order.extended" }
  >
) => (event.type === "order.confirmed" ? event.customerName : undefined);

interface RentalRow {
  email: string;
  kit: keyof typeof kits;
  startDate: string;
  endDate: string;
  deliveryAddress: string;
  simulated: number;
}

const rentalFor = (db: D1Database, orderId: string) =>
  db
    .prepare(
      `SELECT email,kit,start_date AS startDate,end_date AS endDate,delivery_address AS deliveryAddress,simulated
 FROM rental_orders WHERE id=?1`
    )
    .bind(orderId)
    .first<RentalRow>();

const confirmationFrom = (
  rental: RentalRow | null,
  pending: PendingOrder | null,
  event: Extract<
    OrderQueueEvent,
    { type: "order.confirmed" | "order.extended" }
  >
) => {
  const email = rental?.email ?? event.email;
  const kit = rental?.kit ?? pending?.kit ?? "2br";
  return {
    email,
    customerName: customerName(email, confirmationName(event)),
    orderId: event.orderId,
    kitName: kits[kit].name,
    startDate: rental?.startDate ?? pending?.startDate ?? "",
    endDate: rental?.endDate ?? pending?.endDate ?? "",
    deliveryAddress: rental?.deliveryAddress ?? pending?.deliveryAddress ?? "",
  };
};

// The extended email shows what the extension cost, never the booking total,
// which the customer paid earlier.
const amountsFor = (
  event: Extract<
    OrderQueueEvent,
    { type: "order.confirmed" | "order.extended" }
  >,
  pending: PendingOrder | null
) => {
  if (event.type === "order.extended") {
    return event.extension ? { extension: event.extension } : {};
  }
  return pending
    ? { totalCents: pending.totalCents ?? pending.amountCents }
    : {};
};

const sendConfirmation = async (
  env: QueueConsumerEnv,
  event: Extract<
    OrderQueueEvent,
    { type: "order.confirmed" | "order.extended" }
  >
) => {
  const pending = event.pendingOrderId
    ? await readPendingOrder(env.DB, event.pendingOrderId)
    : null;
  const rental = await rentalFor(env.DB, event.orderId);
  if (skipsEmail(env, pending?.simulated || rental?.simulated)) {
    return;
  }
  await sendOrderConfirmationEmail(env, {
    ...confirmationFrom(rental, pending, event),
    variant: event.type === "order.extended" ? "extended" : "confirmed",
    ...(pending
      ? {
          deliveryWindow: pending.deliveryWindow,
          pickupAddress: pending.pickupAddress ?? pending.deliveryAddress,
          pieces: {
            totes: pending.totes,
            dollies: pending.dollies,
            donationTotes: pending.donationTotes,
          },
        }
      : {}),
    ...amountsFor(event, pending),
  });
};

const sendRefundReceipt = (env: QueueConsumerEnv, event: OrderQueueEvent) =>
  sendRefundReceiptEmail(env, { email: event.email, orderId: event.orderId });

export const processOrderQueueEvent = async (
  env: QueueConsumerEnv,
  event: OrderQueueEvent
) => {
  // A rental can be extended more than once, so each paid extension is its
  // own action. The other events happen once per order.
  const action =
    event.type === "order.extended"
      ? `queue.order.extended.${event.eventId}`
      : `queue.${event.type}`;
  if (await alreadyHandled(env.DB, event.orderId, action)) {
    notifyOps(event, "replayed");
    return;
  }
  if (event.type === "order.confirmed") {
    // Match the direct webhook path: simulated orders email only on test copies.
    const pending = event.pendingOrderId
      ? await readPendingOrder(env.DB, event.pendingOrderId)
      : null;
    if (!skipsEmail(env, pending?.simulated)) {
      await sendMagicLink(env, event.email);
      await sendConfirmation(env, event);
    }
  } else if (event.type === "order.extended") {
    await sendConfirmation(env, event);
  } else {
    await sendRefundReceipt(env, event);
  }
  await syncRentalTimeline(env, event.orderId);
  notifyOps(event, "processed");
  await markHandled(env.DB, event.orderId, action, event.eventId);
};

export const handleEventsBatch = async (
  batch: MessageBatch<unknown>,
  env: QueueConsumerEnv
) => {
  if (isDeadLetterQueue(batch.queue)) {
    for (const message of batch.messages) {
      console.error(
        JSON.stringify({
          event: "queue.dead_letter",
          queue: batch.queue,
          messageId: message.id,
          attempts: message.attempts,
        })
      );
      message.ack();
    }
    return;
  }
  for (const message of batch.messages) {
    try {
      if (!isOrderQueueEvent(message.body)) {
        console.error(
          JSON.stringify({
            event: "queue.invalid_payload",
            messageId: message.id,
          })
        );
        message.ack();
        continue;
      }
      // Each message is independent: ack success, retry only the failure.
      // oxlint-disable-next-line no-await-in-loop
      await processOrderQueueEvent(env, message.body);
      message.ack();
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "queue.retry",
          messageId: message.id,
          attempts: message.attempts,
          errorName: error instanceof Error ? error.name : "NonError",
        })
      );
      message.retry();
    }
  }
};
