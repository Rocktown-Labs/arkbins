import type { OrderQueueEvent } from "./queue-events";

export interface RentalLifecycleStart {
  orderId: string;
  eventType: OrderQueueEvent["type"];
  started: boolean;
  stub: true;
}

// PR #11 will replace this stub with the durable rental workflow.
export const startRentalLifecycleWorkflow = (
  event: OrderQueueEvent
): Promise<RentalLifecycleStart> => {
  const started: RentalLifecycleStart = {
    orderId: event.orderId,
    eventType: event.type,
    started: event.type === "order.confirmed",
    stub: true,
  };
  console.info(
    JSON.stringify({
      event: "rental.lifecycle.start",
      orderId: event.orderId,
      eventType: event.type,
      stub: true,
    })
  );
  return Promise.resolve(started);
};

export const notifyOps = (event: OrderQueueEvent, detail: string) => {
  console.info(
    JSON.stringify({
      event: "ops.order_event",
      type: event.type,
      orderId: event.orderId,
      detail,
    })
  );
};
