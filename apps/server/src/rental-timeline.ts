// Per-order email timeline. One Durable Object per rental order holds a single
// alarm for the next email that order is due. Every wake re-reads the order
// from D1, so date changes, extensions and cancellations correct themselves:
// an early wake finds nothing due and re-arms for the real time.
//
// The DO serializes all work for one order, so the audit-row dedupe below
// cannot race. The hourly cron no longer sends email; a daily sweep only
// re-arms timelines for active orders as a safety net.
import type {
  D1Database,
  DurableObjectNamespace,
  DurableObjectState,
} from "@cloudflare/workers-types";

import {
  isOutboxStage,
  sendDeliveryReminderEmail,
  sendPickupNoticeEmail,
  sendReturnProcessedEmail,
  sendReviewRequestEmail,
  sendTotesDeliveredEmail,
  skipsEmail,
} from "./email";
import type { EmailEnv, EmailResult } from "./email";
import { today } from "./order-policy";
import { dayText, sendPush, windowText } from "./push";
import type { PushMessage } from "./push";
import { linkToken } from "./signed-link";

export interface TimelineEnv extends EmailEnv {
  EXPO_ACCESS_TOKEN?: string;
  DB: D1Database;
  RENTAL_TIMELINE?: DurableObjectNamespace;
  // Signs the review link. Without it the review email falls back to a
  // pre-filled email to support.
  BETTER_AUTH_SECRET?: string;
}

export type TimelineAction =
  | "email.delivery_reminder"
  | "email.totes_delivered"
  | "email.pickup_notice"
  | "email.return_processed"
  | "email.review_request";

export interface TimelineOrder {
  id: string;
  userId: string | null;
  email: string;
  name: string | null;
  status: "booked" | "delivered" | "picked_up" | "cancelled";
  simulated: number;
  startDate: string;
  endDate: string;
  deliveryWindow: string;
  deliveryAddress: string;
  pickupAddress: string | null;
  totes: number;
  dollies: number;
  donationTotes: number;
  returnedTotes: number | null;
  returnedDollies: number | null;
  lateDays: number | null;
  lateFeeCents: number;
  totalCents: number | null;
  deliveredAt: string | null;
  pickedUpAt: string | null;
  hasSetup: number;
  // Damage or missing-tote charges still unpaid. No review ask until settled.
  openCharges: number;
  // When the last charge was paid or waived. The review ask waits a day past it.
  chargesSettledAt: string | null;
}

export interface PlannedEmail {
  action: TimelineAction;
  dueAt: number;
  // Past this point the email is stale and is skipped, not sent late.
  expiresAt: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const RETRY_MS = 15 * 60_000;
// A send that keeps failing (a hard-bounced address) stops after this many tries.
const MAX_SEND_FAILURES = 6;
// Days after pickup before we ask for a review.
export const REVIEW_DELAY_DAYS = 3;
// How long a pickup notice keeps retrying, so a hard bounce stops.
export const PICKUP_NOTICE_GRACE_DAYS = 14;
const TIME_ZONE = "America/Chicago";

const zoneParts = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const zoneOffsetMs = (at: number) => {
  const parts = zoneParts.formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
  return asUtc - Math.floor(at / 1000) * 1000;
};

// Epoch ms for a wall-clock hour on an Arkansas calendar date.
export const arkansasAt = (date: string, hour: number) => {
  const guess = Date.parse(
    `${date}T${String(hour).padStart(2, "0")}:00:00.000Z`
  );
  return guess - zoneOffsetMs(guess);
};

export const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const instant = (iso: string | null, fallback: number) => {
  const parsed = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(parsed) ? fallback : parsed;
};

export const planTimeline = (order: TimelineOrder): PlannedEmail[] => {
  if (order.simulated) {
    return [];
  }
  if (order.status === "booked") {
    return [
      {
        action: "email.delivery_reminder",
        dueAt: arkansasAt(addDays(order.startDate, -1), 9),
        // The email says "tomorrow", so it never sends on delivery day
        // (same-day bookings are allowed).
        expiresAt: arkansasAt(order.startDate, 0),
      },
    ];
  }
  if (order.status === "delivered") {
    const deliveredAt = instant(
      order.deliveredAt,
      arkansasAt(order.startDate, 12)
    );
    // The crew arrives at the start of the booked window, so 06-08 notices
    // send at 5 AM Central (before 6 AM) instead of the usual 7 AM Central.
    const pickupNoticeHour = order.deliveryWindow === "06-08" ? 5 : 7;
    return [
      {
        action: "email.totes_delivered",
        dueAt: deliveredAt,
        expiresAt: deliveredAt + 2 * DAY_MS,
      },
      {
        action: "email.pickup_notice",
        // Never in the same wake as the delivery email on a late drop-off.
        dueAt: Math.max(
          arkansasAt(order.endDate, pickupNoticeHour),
          deliveredAt + DAY_MS
        ),
        // Bounded so a hard-bounced address stops retrying. A late drop-off
        // still gets the full grace from delivery.
        expiresAt: Math.max(
          arkansasAt(
            addDays(order.endDate, PICKUP_NOTICE_GRACE_DAYS),
            pickupNoticeHour
          ),
          deliveredAt + PICKUP_NOTICE_GRACE_DAYS * DAY_MS
        ),
      },
    ];
  }
  if (order.status === "picked_up") {
    const pickedUpAt = instant(order.pickedUpAt, arkansasAt(order.endDate, 12));
    const reviewAt = reviewDueAt(order, pickedUpAt);
    const returned: PlannedEmail = {
      action: "email.return_processed",
      dueAt: pickedUpAt,
      expiresAt: pickedUpAt + 3 * DAY_MS,
    };
    // Asking for stars while a damage charge is open reads badly. Once the
    // charge is paid or waived the timeline re-plans and the ask goes out a
    // day later, even when that is past the usual window.
    if (order.openCharges > 0) {
      return [returned];
    }
    return [
      returned,
      {
        action: "email.review_request",
        dueAt: reviewAt,
        expiresAt: reviewAt + 7 * DAY_MS,
      },
    ];
  }
  return [];
};

// A few days after pickup, or the day after the last charge was settled,
// whichever is later.
const reviewDueAt = (order: TimelineOrder, pickedUpAt: number) => {
  const usual = arkansasAt(
    addDays(today(new Date(pickedUpAt)), REVIEW_DELAY_DAYS),
    10
  );
  if (!order.chargesSettledAt) {
    return usual;
  }
  const settled = arkansasAt(
    addDays(today(new Date(order.chargesSettledAt)), 1),
    10
  );
  return Math.max(usual, settled);
};

const loadOrder = (db: D1Database, orderId: string) =>
  db
    .prepare(
      `SELECT o.id,o.user_id AS userId,o.email,u.name,o.status,o.simulated,o.start_date AS startDate,o.end_date AS endDate,
 o.delivery_window AS deliveryWindow,o.delivery_address AS deliveryAddress,o.pickup_address AS pickupAddress,
 o.totes,o.dollies,o.donation_totes AS donationTotes,o.returned_totes AS returnedTotes,
 o.returned_dollies AS returnedDollies,o.late_days AS lateDays,o.late_fee_cents AS lateFeeCents,
 o.total_cents AS totalCents,
 (SELECT MAX(a.created_at) FROM audit_events a WHERE a.entity='order' AND a.entity_id=o.id AND a.action='delivered') AS deliveredAt,
 (SELECT MAX(a.created_at) FROM audit_events a WHERE a.entity='order' AND a.entity_id=o.id AND a.action='picked_up') AS pickedUpAt,
 EXISTS(SELECT 1 FROM move_setups m WHERE m.order_id=o.id) AS hasSetup,
 (SELECT COUNT(*) FROM order_charges c WHERE c.order_id=o.id AND c.status='open') AS openCharges,
 (SELECT MAX(c.paid_at) FROM order_charges c WHERE c.order_id=o.id AND c.status IN ('paid','waived')) AS chargesSettledAt
 FROM rental_orders o LEFT JOIN "user" u ON u.id=o.user_id WHERE o.id=?1`
    )
    .bind(orderId)
    .first<TimelineOrder>();

const alreadySent = (db: D1Database, orderId: string, action: string) =>
  db
    .prepare(
      `SELECT 1 FROM audit_events WHERE entity='order' AND entity_id=?1 AND action=?2`
    )
    .bind(orderId, action)
    .first();

const failedSends = async (db: D1Database, orderId: string, action: string) => {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM audit_events WHERE entity='order' AND entity_id=?1 AND action=?2`
    )
    .bind(orderId, `${action}.failed`)
    .first<{ n: number }>();
  return row?.n ?? 0;
};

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

const customerName = (order: TimelineOrder) =>
  order.name?.trim() || order.email.split("@")[0] || "ArkBins Customer";

const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS
  );

const sendReview = async (
  env: TimelineEnv,
  base: { email: string; customerName: string; orderId: string }
) => {
  const secret = env.BETTER_AUTH_SECRET?.trim();
  return sendReviewRequestEmail(env, {
    ...base,
    ...(secret
      ? { reviewToken: await linkToken(secret, "review", base.orderId) }
      : {}),
  });
};

// The phone push that goes with a timeline email. The review ask stays email only.
export const pushFor = (
  order: TimelineOrder,
  action: TimelineAction,
  now: number
): PushMessage | null => {
  const data = { orderId: order.id };
  if (action === "email.delivery_reminder") {
    return {
      title: "Your totes arrive tomorrow",
      body: `Your ArkBins crew comes between ${windowText(order.deliveryWindow)}.`,
      data,
    };
  }
  if (action === "email.totes_delivered") {
    return {
      title: "Your totes are here",
      body: `Pickup is ${dayText(order.endDate)}.`,
      data,
    };
  }
  if (action === "email.pickup_notice") {
    const late = daysBetween(order.endDate, today(new Date(now)));
    return {
      title: late > 0 ? "Your rental has ended" : "Pickup is today",
      body:
        late > 0
          ? `Your rental ended ${late} day${late === 1 ? "" : "s"} ago. Have your totes packed for pickup.`
          : "Have your totes packed and ready for the crew.",
      data,
    };
  }
  if (action === "email.return_processed") {
    return {
      title: "Return checked in",
      body: "We checked in your totes. Thanks for moving with ArkBins.",
      data,
    };
  }
  return null;
};

const sendFor = (
  env: TimelineEnv,
  order: TimelineOrder,
  action: TimelineAction,
  now: number
): Promise<EmailResult> => {
  const base = {
    email: order.email,
    customerName: customerName(order),
    orderId: order.id,
  };
  const pickupAddress = order.pickupAddress || order.deliveryAddress;
  if (action === "email.delivery_reminder") {
    return sendDeliveryReminderEmail(env, {
      ...base,
      startDate: order.startDate,
      deliveryWindow: order.deliveryWindow,
      deliveryAddress: order.deliveryAddress,
    });
  }
  if (action === "email.totes_delivered") {
    return sendTotesDeliveredEmail(env, {
      ...base,
      pieces: {
        totes: order.totes,
        dollies: order.dollies,
        donationTotes: order.donationTotes,
      },
      pickupDate: order.endDate,
      pickupAddress,
      setupDone: Boolean(order.hasSetup),
    });
  }
  if (action === "email.pickup_notice") {
    const late = daysBetween(order.endDate, today(new Date(now)));
    return sendPickupNoticeEmail(env, {
      ...base,
      pickupDate: order.endDate,
      pickupAddress,
      overdue: late > 0,
      daysOverdue: Math.max(0, late),
    });
  }
  if (action === "email.return_processed") {
    return sendReturnProcessedEmail(env, {
      ...base,
      totes: order.totes,
      returnedTotes: order.returnedTotes ?? order.totes,
      dollies: order.dollies,
      returnedDollies: order.returnedDollies ?? order.dollies,
      lateDays: order.lateDays ?? 0,
      lateFeeCents: order.lateFeeCents,
      totalCents: order.totalCents,
    });
  }
  return sendReview(env, base);
};

// Sends every email that is due and not yet sent, then returns when the next
// one is due (or null when this order has nothing left to send).
export const runTimeline = async (
  env: TimelineEnv,
  orderId: string,
  now: number,
  requestId: string
): Promise<number | null> => {
  const loaded = await loadOrder(env.DB, orderId);
  if (!loaded) {
    return null;
  }
  // A test copy runs the whole email timeline for simulated orders too.
  const order = skipsEmail(env, loaded.simulated)
    ? loaded
    : { ...loaded, simulated: 0 };
  let next: number | null = null;
  const later = (at: number) => {
    next = next === null ? at : Math.min(next, at);
  };
  for (const planned of planTimeline(order)) {
    if (now >= planned.expiresAt) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop
    if (await alreadySent(env.DB, order.id, planned.action)) {
      continue;
    }
    if (now < planned.dueAt) {
      later(planned.dueAt);
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop
    const failures = await failedSends(env.DB, order.id, planned.action);
    if (failures >= MAX_SEND_FAILURES) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop
    const result = await sendFor(env, order, planned.action, now);
    // "log" means no provider is configured (local and some previews): treat
    // it as sent so a preview never loops. A real provider failure retries.
    if (result.delivered || result.provider === "log") {
      // oxlint-disable-next-line no-await-in-loop
      await markSent(env.DB, order.id, planned.action, requestId);
      const push = pushFor(order, planned.action, now);
      if (push) {
        // oxlint-disable-next-line no-await-in-loop
        await sendPush(env, order.userId, push);
      }
    } else {
      const gaveUp = failures + 1 >= MAX_SEND_FAILURES;
      console.error(
        JSON.stringify({
          event: gaveUp
            ? "rental_timeline.send_abandoned"
            : "rental_timeline.send_failed",
          orderId: order.id,
          action: planned.action,
          provider: result.provider,
          attempt: failures + 1,
        })
      );
      // oxlint-disable-next-line no-await-in-loop
      await markSent(env.DB, order.id, `${planned.action}.failed`, requestId);
      if (!gaveUp) {
        later(Math.min(now + RETRY_MS, planned.expiresAt));
      }
    }
  }
  return next;
};

const ORDER_KEY = "orderId";

// Plain class (no `cloudflare:workers` import) so bun tests can load index.ts.
export class RentalTimeline {
  private readonly state: DurableObjectState;
  private readonly env: TimelineEnv;

  constructor(state: DurableObjectState, env: TimelineEnv) {
    this.state = state;
    this.env = env;
  }

  // POST { orderId }: remember the order and wake now to re-plan.
  async fetch(request: Request) {
    const body = (await request.json().catch(() => null)) as {
      orderId?: unknown;
    } | null;
    if (typeof body?.orderId !== "string" || !body.orderId) {
      return new Response("orderId required", { status: 400 });
    }
    await this.state.storage.put(ORDER_KEY, body.orderId);
    await this.state.storage.setAlarm(Date.now());
    return new Response(null, { status: 204 });
  }

  async alarm() {
    const orderId = await this.state.storage.get<string>(ORDER_KEY);
    if (!orderId) {
      return;
    }
    const next = await runTimeline(
      this.env,
      orderId,
      Date.now(),
      crypto.randomUUID()
    );
    if (next === null) {
      // Nothing left for this order: free the object. A later sync re-creates it.
      await this.state.storage.deleteAll();
      return;
    }
    await this.state.storage.setAlarm(next);
  }
}

// Re-plans one order's timeline by waking its Durable Object. Without the
// binding (unit tests) this is a no-op and the daily sweep runs inline.
export const syncRentalTimeline = async (
  env: Pick<TimelineEnv, "RENTAL_TIMELINE">,
  orderId: string
) => {
  const namespace = env.RENTAL_TIMELINE;
  if (!namespace) {
    return;
  }
  try {
    const stub = namespace.get(namespace.idFromName(orderId));
    await stub.fetch("https://rental-timeline/sync", {
      method: "POST",
      body: JSON.stringify({ orderId }),
    });
  } catch (error) {
    // The daily sweep re-arms anything missed here.
    console.error(
      JSON.stringify({
        event: "rental_timeline.sync_failed",
        orderId,
        detail: error instanceof Error ? error.message : String(error),
      })
    );
  }
};

const SWEEP_BATCH = 25;

// Safety net for the cron: re-arms every order that can still get an email.
// Covers orders created before this shipped and any sync call that failed.
export const syncActiveTimelines = async (
  env: TimelineEnv,
  requestId: string,
  now = Date.now()
) => {
  const since = new Date(now - (REVIEW_DELAY_DAYS + 8) * DAY_MS).toISOString();
  const day = today(new Date(now));
  // Bounded by date so orders stuck in a status stop being woken.
  const rows = await env.DB.prepare(
    `SELECT id FROM rental_orders WHERE (simulated=0 OR ?4) AND (
 (status='booked' AND start_date>=?2) OR
 (status='delivered' AND (end_date>=?3 OR updated_at>=?1)) OR
 (status='picked_up' AND updated_at>=?1))`
  )
    .bind(
      since,
      day,
      addDays(day, -(PICKUP_NOTICE_GRACE_DAYS + 1)),
      isOutboxStage(env.ARKBINS_STAGE) ? 1 : 0
    )
    .all<{ id: string }>();
  const ids = (rows.results ?? []).map((row) => row.id);
  for (let i = 0; i < ids.length; i += SWEEP_BATCH) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.all(
      ids
        .slice(i, i + SWEEP_BATCH)
        .map((id) =>
          env.RENTAL_TIMELINE
            ? syncRentalTimeline(env, id)
            : runTimeline(env, id, now, requestId)
        )
    );
  }
  return ids.length;
};

// The sweep runs once a day at 6 AM Arkansas time, ahead of the 7 AM pickup
// notices and 9 AM delivery reminders.
export const isDailySweepHour = (scheduledTime: number) =>
  Number(
    zoneParts
      .formatToParts(new Date(scheduledTime))
      .find((part) => part.type === "hour")?.value
  ) === 6;
