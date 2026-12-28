export const orderQueueEventTypes = [
  "order.confirmed",
  "order.extended",
  "order.refunded",
] as const;
export type OrderQueueEventType = (typeof orderQueueEventTypes)[number];

export interface OrderConfirmedEvent {
  type: "order.confirmed";
  eventId: string;
  pendingOrderId: string;
  orderId: string;
  userId: string;
  email: string;
  customerName: string;
}

export interface OrderExtendedEvent {
  type: "order.extended";
  eventId: string;
  pendingOrderId: string | null;
  orderId: string;
  email: string;
  extraWeeks: number | null;
  // What the customer paid for the extension (self-serve "add a week").
  extension?: {
    weeks: number;
    weekCents: number;
    subtotalCents: number;
    taxCents: number;
    totalCents: number;
  };
}

export interface OrderRefundedEvent {
  type: "order.refunded";
  eventId: string;
  pendingOrderId: string | null;
  orderId: string;
  email: string;
}

export type OrderQueueEvent =
  | OrderConfirmedEvent
  | OrderExtendedEvent
  | OrderRefundedEvent;

export interface EventsQueue {
  send: (message: OrderQueueEvent) => Promise<unknown>;
}

export const isOrderQueueEvent = (value: unknown): value is OrderQueueEvent => {
  if (typeof value !== "object" || value === null || !("type" in value)) {
    return false;
  }
  const { type } = value;
  return (
    type === "order.confirmed" ||
    type === "order.extended" ||
    type === "order.refunded"
  );
};

export const isDeadLetterQueue = (queueName: string) =>
  queueName.includes("dlq") || queueName.includes("dead-letter");
