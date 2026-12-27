import type { OrderQueueEvent } from "./queue-events";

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
