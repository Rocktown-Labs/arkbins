// Strict order lifecycle. Public rental_orders.status stays booked/delivered/
// picked_up/cancelled so existing booking and admin routes keep working; every
// change still walks this machine and appends an order_events row.

import {
  appendOrderEvent,
  findPendingOrderIdByRental,
  readPendingLifecycle,
  readRentalLifecycle,
  updatePendingLifecycle,
  updateRentalLifecycle,
} from "@arkbins/db/repositories";
import type { SqlDatabase } from "@arkbins/db/sql";

import type { OrderStatus } from "./order-policy";

export const lifecycleStatuses = [
  "pending_payment",
  "confirmed",
  "scheduled",
  "out_for_delivery",
  "active_rental",
  "pickup_scheduled",
  "wash_bay",
  "completed",
  "canceled",
  "refunded",
] as const;
export type LifecycleStatus = (typeof lifecycleStatuses)[number];

export const actorTypes = [
  "customer",
  "admin",
  "stripe",
  "system",
  "queue",
] as const;
export type ActorType = (typeof actorTypes)[number];

export interface TransitionActor {
  type: ActorType;
  id?: string | null;
}

export class OrderTransitionError extends Error {
  readonly code = "invalid_transition";
  readonly fromStatus: string;
  readonly toStatus: string;

  constructor(fromStatus: string, toStatus: string) {
    super(`Cannot transition order from ${fromStatus} to ${toStatus}`);
    this.name = "OrderTransitionError";
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
  }
}

const allowed: Record<LifecycleStatus, readonly LifecycleStatus[]> = {
  pending_payment: ["confirmed", "canceled"],
  confirmed: ["scheduled", "canceled", "refunded"],
  scheduled: ["out_for_delivery", "canceled", "refunded"],
  out_for_delivery: ["active_rental", "canceled"],
  active_rental: ["pickup_scheduled", "refunded"],
  pickup_scheduled: ["wash_bay"],
  wash_bay: ["completed"],
  completed: [],
  canceled: ["refunded"],
  refunded: [],
};

const happyPath: readonly LifecycleStatus[] = [
  "pending_payment",
  "confirmed",
  "scheduled",
  "out_for_delivery",
  "active_rental",
  "pickup_scheduled",
  "wash_bay",
  "completed",
];

export const isLifecycleStatus = (value: string): value is LifecycleStatus =>
  (lifecycleStatuses as readonly string[]).includes(value);

export const allowedTransitions = (from: LifecycleStatus) => allowed[from];

export const canTransition = (from: string, to: string) => {
  if (!(isLifecycleStatus(from) && isLifecycleStatus(to))) {
    return false;
  }
  return allowed[from].includes(to);
};

export const assertTransition = (from: string, to: string) => {
  if (!canTransition(from, to)) {
    throw new OrderTransitionError(from, to);
  }
};

export const pathToward = (
  from: LifecycleStatus,
  to: LifecycleStatus
): LifecycleStatus[] => {
  if (from === to) {
    return [];
  }
  if (canTransition(from, to)) {
    return [to];
  }
  const start = happyPath.indexOf(from);
  const end = happyPath.indexOf(to);
  if (start === -1 || end === -1 || end <= start) {
    throw new OrderTransitionError(from, to);
  }
  const steps = happyPath.slice(start + 1, end + 1);
  let current = from;
  for (const step of steps) {
    assertTransition(current, step);
    current = step;
  }
  return [...steps];
};

export const lifecycleForApiStatus = (status: OrderStatus): LifecycleStatus => {
  if (status === "delivered") {
    return "active_rental";
  }
  if (status === "picked_up") {
    return "wash_bay";
  }
  if (status === "cancelled") {
    return "canceled";
  }
  return "confirmed";
};

const asLifecycle = (value: string): LifecycleStatus => {
  if (!isLifecycleStatus(value)) {
    throw new OrderTransitionError(value, value);
  }
  return value;
};

export const recordInitialLifecycle = async (options: {
  db: SqlDatabase;
  orderId: string;
  toStatus: LifecycleStatus;
  actor: TransitionActor;
  metadata?: Record<string, unknown>;
}) => {
  await appendOrderEvent(options.db, {
    orderId: options.orderId,
    fromStatus: "",
    toStatus: options.toStatus,
    actorType: options.actor.type,
    actorId: options.actor.id,
    metadata: options.metadata ?? null,
  });
};

const writeStep = async (options: {
  db: SqlDatabase;
  table: "rental" | "pending";
  orderId: string;
  fromStatus: LifecycleStatus;
  toStatus: LifecycleStatus;
  actor: TransitionActor;
  metadata?: Record<string, unknown>;
}) => {
  assertTransition(options.fromStatus, options.toStatus);
  const updated =
    options.table === "rental"
      ? await updateRentalLifecycle(
          options.db,
          options.orderId,
          options.fromStatus,
          options.toStatus
        )
      : await updatePendingLifecycle(
          options.db,
          options.orderId,
          options.fromStatus,
          options.toStatus
        );
  const changes =
    typeof updated === "object" &&
    updated !== null &&
    "meta" in updated &&
    typeof updated.meta === "object" &&
    updated.meta !== null &&
    "changes" in updated.meta
      ? Number(updated.meta.changes)
      : 1;
  if (changes === 0) {
    const current =
      options.table === "rental"
        ? await readRentalLifecycle(options.db, options.orderId)
        : await readPendingLifecycle(options.db, options.orderId);
    if (current?.lifecycleStatus === options.toStatus) {
      return;
    }
    throw new OrderTransitionError(
      current?.lifecycleStatus ?? options.fromStatus,
      options.toStatus
    );
  }
  await appendOrderEvent(options.db, {
    orderId: options.orderId,
    fromStatus: options.fromStatus,
    toStatus: options.toStatus,
    actorType: options.actor.type,
    actorId: options.actor.id,
    metadata: options.metadata ?? null,
  });
};

export const transitionOrder = async (options: {
  db: SqlDatabase;
  orderId: string;
  toStatus: LifecycleStatus;
  actor: TransitionActor;
  table?: "rental" | "pending";
  metadata?: Record<string, unknown>;
}) => {
  const table = options.table ?? "rental";
  const row =
    table === "rental"
      ? await readRentalLifecycle(options.db, options.orderId)
      : await readPendingLifecycle(options.db, options.orderId);
  if (!row) {
    throw new OrderTransitionError("missing", options.toStatus);
  }
  const from = asLifecycle(row.lifecycleStatus);
  if (from === options.toStatus) {
    return from;
  }
  await writeStep({
    db: options.db,
    table,
    orderId: options.orderId,
    fromStatus: from,
    toStatus: options.toStatus,
    actor: options.actor,
    metadata: options.metadata,
  });
  return options.toStatus;
};

export const walkOrderLifecycle = async (options: {
  db: SqlDatabase;
  orderId: string;
  toStatus: LifecycleStatus;
  actor: TransitionActor;
  table?: "rental" | "pending";
  metadata?: Record<string, unknown>;
}) => {
  const table = options.table ?? "rental";
  const row =
    table === "rental"
      ? await readRentalLifecycle(options.db, options.orderId)
      : await readPendingLifecycle(options.db, options.orderId);
  if (!row) {
    throw new OrderTransitionError("missing", options.toStatus);
  }
  const from = asLifecycle(row.lifecycleStatus);
  const steps = pathToward(from, options.toStatus);
  let current = from;
  for (const step of steps) {
    // Sequential lifecycle hops must commit in order so the audit log matches.
    // oxlint-disable-next-line no-await-in-loop
    await writeStep({
      db: options.db,
      table,
      orderId: options.orderId,
      fromStatus: current,
      toStatus: step,
      actor: options.actor,
      metadata: options.metadata,
    });
    current = step;
  }
  return current;
};

export const syncLifecycleFromApiStatus = async (options: {
  db: SqlDatabase;
  orderId: string;
  apiStatus: OrderStatus;
  actor: TransitionActor;
  metadata?: Record<string, unknown>;
}) =>
  await walkOrderLifecycle({
    db: options.db,
    orderId: options.orderId,
    toStatus: lifecycleForApiStatus(options.apiStatus),
    actor: options.actor,
    metadata: options.metadata,
  });

export const confirmPendingPayment = async (options: {
  db: SqlDatabase;
  pendingOrderId: string;
  rentalOrderId: string;
  actor: TransitionActor;
}) => {
  await transitionOrder({
    db: options.db,
    orderId: options.pendingOrderId,
    toStatus: "confirmed",
    actor: options.actor,
    table: "pending",
    metadata: { rentalOrderId: options.rentalOrderId },
  });
  const rental = await readRentalLifecycle(options.db, options.rentalOrderId);
  if (rental?.lifecycleStatus === "confirmed") {
    const pendingId = await findPendingOrderIdByRental(
      options.db,
      options.rentalOrderId
    );
    await appendOrderEvent(options.db, {
      orderId: options.rentalOrderId,
      fromStatus: "pending_payment",
      toStatus: "confirmed",
      actorType: options.actor.type,
      actorId: options.actor.id,
      metadata: { pendingOrderId: pendingId ?? options.pendingOrderId },
    });
  }
};
