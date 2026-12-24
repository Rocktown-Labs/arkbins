import { isUniqueViolation } from "./sql";
import type { SqlDatabase } from "./sql";

export type StripeWebhookStatus = "received" | "processed" | "failed";

export interface StripeWebhookEventRow {
  eventId: string;
  eventType: string;
  status: StripeWebhookStatus;
  createdAt: string;
  processedAt: string | null;
}

export interface OrderEventRow {
  id: string;
  orderId: string;
  fromStatus: string;
  toStatus: string;
  actorType: string;
  actorId: string | null;
  metadataJson: string | null;
  createdAt: string;
}

export interface LifecycleRow {
  id: string;
  lifecycleStatus: string;
}

const webhookColumns = `event_id AS eventId, event_type AS eventType, status,
 created_at AS createdAt, processed_at AS processedAt`;

const orderEventColumns = `id, order_id AS orderId, from_status AS fromStatus,
 to_status AS toStatus, actor_type AS actorType, actor_id AS actorId,
 metadata_json AS metadataJson, created_at AS createdAt`;

export const nowIso = () => new Date().toISOString();

export const getStripeWebhookEvent = (
  db: SqlDatabase,
  eventId: string
): Promise<StripeWebhookEventRow | null> =>
  db
    .prepare(
      `SELECT ${webhookColumns} FROM stripe_webhook_events WHERE event_id=?1`
    )
    .bind(eventId)
    .first<StripeWebhookEventRow>();

export const insertStripeWebhookEvent = async (
  db: SqlDatabase,
  input: { eventId: string; eventType: string; createdAt?: string }
): Promise<"inserted" | "duplicate"> => {
  try {
    await db
      .prepare(
        `INSERT INTO stripe_webhook_events(event_id,event_type,status,created_at)
 VALUES (?1,?2,'received',?3)`
      )
      .bind(input.eventId, input.eventType, input.createdAt ?? nowIso())
      .run();
    return "inserted";
  } catch (error) {
    if (isUniqueViolation(error)) {
      return "duplicate";
    }
    throw error;
  }
};

export const markStripeWebhookEvent = (
  db: SqlDatabase,
  eventId: string,
  status: Exclude<StripeWebhookStatus, "received">,
  processedAt = nowIso()
) =>
  db
    .prepare(
      `UPDATE stripe_webhook_events SET status=?1, processed_at=?2 WHERE event_id=?3`
    )
    .bind(status, processedAt, eventId)
    .run();

export const appendOrderEvent = (
  db: SqlDatabase,
  input: {
    id?: string;
    orderId: string;
    fromStatus: string;
    toStatus: string;
    actorType: string;
    actorId?: string | null;
    metadata?: Record<string, unknown> | null;
    createdAt?: string;
  }
) =>
  db
    .prepare(
      `INSERT INTO order_events(id,order_id,from_status,to_status,actor_type,actor_id,metadata_json,created_at)
 VALUES (?1,?2,?3,?4,?5,?6,?7,?8)`
    )
    .bind(
      input.id ?? crypto.randomUUID(),
      input.orderId,
      input.fromStatus,
      input.toStatus,
      input.actorType,
      input.actorId ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
      input.createdAt ?? nowIso()
    )
    .run();

export const listOrderEvents = async (db: SqlDatabase, orderId: string) => {
  const rows = await db
    .prepare(
      `SELECT ${orderEventColumns} FROM order_events WHERE order_id=?1 ORDER BY created_at ASC, id ASC`
    )
    .bind(orderId)
    .all<OrderEventRow>();
  return rows.results;
};

export const readRentalLifecycle = (db: SqlDatabase, orderId: string) =>
  db
    .prepare(
      `SELECT id, lifecycle_status AS lifecycleStatus FROM rental_orders WHERE id=?1`
    )
    .bind(orderId)
    .first<LifecycleRow>();

export const readPendingLifecycle = (db: SqlDatabase, orderId: string) =>
  db
    .prepare(
      `SELECT id, lifecycle_status AS lifecycleStatus FROM pending_orders WHERE id=?1`
    )
    .bind(orderId)
    .first<LifecycleRow>();

export const updateRentalLifecycle = (
  db: SqlDatabase,
  orderId: string,
  fromStatus: string,
  toStatus: string
) =>
  db
    .prepare(
      `UPDATE rental_orders SET lifecycle_status=?1 WHERE id=?2 AND lifecycle_status=?3`
    )
    .bind(toStatus, orderId, fromStatus)
    .run();

export const updatePendingLifecycle = (
  db: SqlDatabase,
  orderId: string,
  fromStatus: string,
  toStatus: string
) =>
  db
    .prepare(
      `UPDATE pending_orders SET lifecycle_status=?1 WHERE id=?2 AND lifecycle_status=?3`
    )
    .bind(toStatus, orderId, fromStatus)
    .run();

export const findPendingOrderIdByRental = (
  db: SqlDatabase,
  rentalOrderId: string
) =>
  db
    .prepare(`SELECT id FROM pending_orders WHERE rental_order_id=?1`)
    .bind(rentalOrderId)
    .first<string>("id");

export const findRentalOrderIdByPending = (
  db: SqlDatabase,
  pendingOrderId: string
) =>
  db
    .prepare(`SELECT rental_order_id FROM pending_orders WHERE id=?1`)
    .bind(pendingOrderId)
    .first<string>("rental_order_id");

export const findOrderByStripeCustomer = (
  db: SqlDatabase,
  customerId: string
) =>
  db
    .prepare(
      `SELECT id, rental_order_id AS rentalOrderId, lifecycle_status AS lifecycleStatus, email
 FROM pending_orders WHERE stripe_customer_id=?1 ORDER BY created_at DESC`
    )
    .bind(customerId)
    .first<{
      id: string;
      rentalOrderId: string | null;
      lifecycleStatus: string;
      email: string;
    }>();

export const findOrderByCheckoutSession = (
  db: SqlDatabase,
  sessionId: string
) =>
  db
    .prepare(
      `SELECT id, rental_order_id AS rentalOrderId, lifecycle_status AS lifecycleStatus, email
 FROM pending_orders WHERE stripe_checkout_session_id=?1`
    )
    .bind(sessionId)
    .first<{
      id: string;
      rentalOrderId: string | null;
      lifecycleStatus: string;
      email: string;
    }>();
