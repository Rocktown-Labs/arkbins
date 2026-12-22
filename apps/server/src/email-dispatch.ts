import type { D1Database } from "@cloudflare/workers-types";

import { sendDeliveryReminderEmail, sendPickupNoticeEmail } from "./email";
import type { EmailEnv } from "./email";
import { today } from "./order-policy";

interface DispatchEnv extends EmailEnv {
  DB: D1Database;
}

interface ReminderOrder {
  id: string;
  email: string;
  startDate: string;
  endDate: string;
  deliveryWindow: string;
  deliveryAddress: string;
  pickupAddress: string | null;
}

const addDays = (start: string, days: number) => {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const alreadySent = (db: D1Database, orderId: string, action: string) =>
  db
    .prepare(
      `SELECT 1 FROM audit_events WHERE entity='order' AND entity_id=?1 AND action=?2`
    )
    .bind(orderId, action)
    .first();

const markSent = (
  db: D1Database,
  orderId: string,
  action: string,
  requestId: string
) =>
  db
    .prepare(
      `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
 VALUES ('order',?1,?2,NULL,?3,'{}')`
    )
    .bind(orderId, action, requestId)
    .run();

const customerName = (email: string) =>
  email.split("@")[0] || "ArkBins Customer";

export const dispatchScheduledEmails = async (
  env: DispatchEnv,
  requestId: string
) => {
  const chicagoToday = today();
  const tomorrow = addDays(chicagoToday, 1);
  const deliveryRows = await env.DB.prepare(
    `SELECT id,email,start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,
 delivery_address AS deliveryAddress,pickup_address AS pickupAddress
 FROM rental_orders WHERE status='booked' AND simulated=0 AND start_date=?1`
  )
    .bind(tomorrow)
    .all<ReminderOrder>();
  for (const order of deliveryRows.results ?? []) {
    const action = "email.delivery_reminder";
    // oxlint-disable-next-line no-await-in-loop
    if (await alreadySent(env.DB, order.id, action)) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sendDeliveryReminderEmail(env, {
      email: order.email,
      customerName: customerName(order.email),
      orderId: order.id,
      startDate: order.startDate,
      deliveryWindow: order.deliveryWindow,
      deliveryAddress: order.deliveryAddress,
    });
    // oxlint-disable-next-line no-await-in-loop
    await markSent(env.DB, order.id, action, requestId);
  }

  const pickupRows = await env.DB.prepare(
    `SELECT id,email,start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,
 delivery_address AS deliveryAddress,pickup_address AS pickupAddress
 FROM rental_orders WHERE status='delivered' AND simulated=0 AND end_date<=?1`
  )
    .bind(chicagoToday)
    .all<ReminderOrder>();
  for (const order of pickupRows.results ?? []) {
    const action = "email.pickup_notice";
    // oxlint-disable-next-line no-await-in-loop
    if (await alreadySent(env.DB, order.id, action)) {
      continue;
    }
    const overdue = order.endDate < chicagoToday;
    const daysOverdue = overdue
      ? Math.max(
          1,
          Math.round(
            (Date.parse(`${chicagoToday}T12:00:00Z`) -
              Date.parse(`${order.endDate}T12:00:00Z`)) /
              86_400_000
          )
        )
      : 0;
    // oxlint-disable-next-line no-await-in-loop
    await sendPickupNoticeEmail(env, {
      email: order.email,
      customerName: customerName(order.email),
      orderId: order.id,
      pickupDate: order.endDate,
      pickupAddress: order.pickupAddress || order.deliveryAddress,
      overdue,
      daysOverdue,
    });
    // oxlint-disable-next-line no-await-in-loop
    await markSent(env.DB, order.id, action, requestId);
  }
};
