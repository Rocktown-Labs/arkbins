// Order, inventory and issue API (Hono RPC). Mounted by index.ts under /api after the session middleware.
import type {
  D1Database,
  DurableObjectNamespace,
  R2Bucket,
} from "@cloudflare/workers-types";
import { Hono } from "hono";
import type { Context } from "hono";
import { routePath } from "hono/route";
import { validator } from "hono/validator";
import { z } from "zod";

import { crewFitsSql, windowFull, windowFullError } from "./crew-windows";
import { dispatch } from "./dispatch";
import { sendEmail, sendOrderConfirmationEmail, skipsEmail } from "./email";
import type { EmailEnv } from "./email";
import { moves } from "./moves";
import {
  capacityExceptSql,
  capacitySql,
  fingerprint,
  health,
  errorKind,
  isTransient,
  UNAVAILABLE,
  isUniqueViolation,
  logEvent,
  reconcile,
  shortageBody,
  shortfallIssueSql,
  toteFlow,
  withRetry,
} from "./order-ops";
import type { Capacity } from "./order-ops";
import {
  advanceFrom,
  auditQuery,
  availabilityQuery,
  can,
  cities,
  idempotencyKey,
  inventoryInput,
  totePlanInput,
  toteReceiptInput,
  issueAction,
  issueInput,
  issueListQuery,
  kits,
  bookingTimeError,
  helperScheduleError,
  laborCentsFor,
  lateDays,
  lateFee,
  orderAction,
  orderInput,
  orderListQuery,
  parseStoredHelpers,
  RESCHEDULE_NOTICE_DAYS,
  quote,
  quoteInput,
  resolveHelpers,
  skus,
  taxOn,
  today,
  windows,
} from "./order-policy";
import type {
  DeliveryWindow,
  issueCategories,
  LateReason,
  OrderHelpers,
  OrderStatus,
  Role,
} from "./order-policy";
import {
  OrderTransitionError,
  recordInitialLifecycle,
  syncLifecycleFromApiStatus,
} from "./order-state";
import { outbox } from "./outbox";
import { dayText, sendPush, windowText } from "./push";
import { syncRentalTimeline } from "./rental-timeline";
import { parse } from "./validation";

export { reconcile } from "./order-ops";

// Direct unpaid reservations are limited to known development and preview stages.
const allowsDirectBooking = (stage?: string) =>
  /^(?:auth|local|pr-[1-9]\d*)$/u.test(stage ?? "");

export interface OrdersEnv {
  // PHOTOS (R2) holds bin photos; optional so a server without it still runs (photos answer 503).
  Bindings: EmailEnv & {
    ARKBINS_STAGE?: string;
    DB: D1Database;
    EXPO_ACCESS_TOKEN?: string;
    ORIGIN: string;
    PHOTOS?: R2Bucket;
    // Geocodes the delivery address for the crew's arrival geofence; skipped when unset.
    RADAR_SECRET_KEY?: string;
    RENTAL_TIMELINE?: DurableObjectNamespace;
  };
  Variables: {
    user: { id: string; email: string; name: string; role: Role };
    requestId: string;
  };
}

// What a crew login may reach under /admin: today's route, Pick & Load, Drop-off and tote
// lookups. Everything else there (money, stock, staff, settings) stays with admins.
const CREW_ADMIN_PATHS = [
  /^\/api\/admin\/dispatch$/u,
  /^\/api\/admin\/orders\/[^/]+\/(?:dispatch|pickup|pickup\/scan|dropoff|dropoff\/photo|dropoff\/code)$/u,
  /^\/api\/admin\/fleet\/[^/]+$/u,
];
const CREW_READ_ONLY = /^\/api\/admin\/(?:dispatch|fleet\/[^/]+)$/u;
const crewMayUse = (method: string, path: string) =>
  CREW_ADMIN_PATHS.some((pattern) => pattern.test(path)) &&
  (method === "GET" || !CREW_READ_ONLY.test(path));

type Quote = ReturnType<typeof quote>;
// A booking made without checkout gets the same confirmation email a paid checkout sends.
const sendDirectConfirmation = async (
  env: EmailEnv,
  order: Order,
  customerName: string
) => {
  try {
    await sendOrderConfirmationEmail(env, {
      email: order.email,
      customerName: customerName || order.email.split("@")[0] || "there",
      orderId: order.id,
      kitName: kits[order.kit].name,
      startDate: order.startDate,
      endDate: order.endDate,
      deliveryAddress: order.deliveryAddress,
      deliveryWindow: order.deliveryWindow,
      pickupAddress: order.pickupAddress ?? order.deliveryAddress,
      pieces: {
        totes: order.totes,
        dollies: order.dollies,
        donationTotes: order.donationTotes,
      },
      ...(order.totalCents === null ? {} : { totalCents: order.totalCents }),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "order.confirmation_failed",
        orderId: order.id,
        detail: error instanceof Error ? error.name : "unknown",
      })
    );
  }
};

export type Order = Omit<Quote, "city"> & {
  id: string;
  userId: string;
  email: string;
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
  status: OrderStatus;
  returnedTotes: number | null;
  returnedDollies: number | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  lateDays: number | null;
  lateReason: LateReason | null;
  lateFeeCents: number;
  // "paid" when the order came from a completed Stripe checkout; "test" when
  // that checkout ran on the Stripe sandbox and no money moved.
  payment: "paid" | "unpaid" | "test";
  createdAt: string;
  updatedAt: string;
};
export interface Issue {
  id: string;
  orderId: string;
  reporterId: string;
  category: (typeof issueCategories)[number];
  binCode: string | null;
  description: string;
  status: "open" | "resolved";
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}
// Order context the admin issue queue shows next to each ticket.
export interface IssueOrderContext {
  orderEmail: string;
  orderStartDate: string;
  orderStatus: OrderStatus;
}
export interface AuditEvent {
  id: number;
  entity: "order" | "issue" | "inventory" | "ops";
  entityId: string;
  action: string;
  actorId: string | null;
  requestId: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
}
export interface InventoryItem {
  sku: (typeof skus)[number];
  total: number | null;
  updatedAt: string;
}

const columns = `id,user_id AS userId,email,kit,weeks,CAST(julianday(end_date)-julianday(start_date) AS INTEGER) AS days,totes,dollies,donation_totes AS donationTotes,city,
start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,delivery_address AS deliveryAddress,
pickup_address AS pickupAddress,contact_phone AS contactPhone,notes,helpers,labor_cents AS laborCents,
subtotal_cents AS subtotalCents,
tax_rate_bps AS taxRateBps,tax_cents AS taxCents,total_cents AS totalCents,status,returned_totes AS returnedTotes,
returned_dollies AS returnedDollies,cancelled_at AS cancelledAt,cancel_reason AS cancelReason,
late_days AS lateDays,late_reason AS lateReason,late_fee_cents AS lateFeeCents,
CASE WHEN pending_order_id IS NULL THEN 'unpaid' WHEN simulated=1 THEN 'test' ELSE 'paid' END AS payment,created_at AS createdAt,updated_at AS updatedAt`;
type OrderRow = Omit<Order, "helpers"> & { helpers: string | null };
const toOrder = (row: OrderRow): Order => ({
  ...row,
  helpers: parseStoredHelpers(row.helpers),
});
const toKeyedOrder = (row: Keyed<OrderRow>): Keyed<Order> => ({
  ...toOrder(row),
  requestHash: row.requestHash,
});
const issueColumns = `id,order_id AS orderId,reporter_id AS reporterId,category,bin_code AS binCode,description,status,
resolution,resolved_by AS resolvedBy,resolved_at AS resolvedAt,created_at AS createdAt`;
const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const REPLAYED = "Idempotent-Replayed";

const keyError = {
  error: "Idempotency-Key header must be 8-100 letters, digits, - or _",
} as const;
// undefined: header absent. null: header present but malformed.
const readKey = (header: string | undefined) => {
  if (header === undefined) {
    return;
  }
  const parsed = idempotencyKey.safeParse(header);
  return parsed.success ? parsed.data : null;
};

// One active booking per customer, start date and delivery address. A reload or a second tab
// sends a new Idempotency-Key, so the key alone can't catch it. Arguments are SQL placeholders.
const duplicateWhere = (start: string, userId: string, address: string) =>
  `d.user_id=${userId} AND d.start_date=${start} AND d.status IN ('booked','delivered')
 AND lower(trim(d.delivery_address))=lower(trim(${address}))`;

const capacity = (db: D1Database, start: string, days: number) =>
  db.prepare(capacitySql).bind(start, days).first<Capacity>();

// Why a valid booking was not inserted: too little equipment over its dates, or no crew time
// left in its window. Equipment is checked first because its message names what is free.
const capacityRejection = async (
  db: D1Database,
  b: { startDate: string; days: number; deliveryWindow: DeliveryWindow },
  q: { totes: number; dollies: number }
) => {
  const free = await withRetry(() => capacity(db, b.startDate, b.days));
  const equipmentFits =
    (free?.freeTotes ?? 0) >= q.totes && (free?.freeDollies ?? 0) >= q.dollies;
  if (equipmentFits && (await withRetry(() => windowFull(db, b, q.totes)))) {
    return {
      reason: "window_full",
      free,
      body: windowFullError(b.deliveryWindow),
    } as const;
  }
  return {
    reason: "capacity",
    free,
    body: shortageBody(free, q),
  } as const;
};

type Keyed<T> = T & { requestHash: string | null };
const strip = <T>({ requestHash: _, ...row }: Keyed<T>) => row as T;

// Find-or-create keyed on (owner, Idempotency-Key). A retry after a lost reply finds the first
// row; a racing duplicate hits the unique index and reads the winner.
const keyed = async <T>(options: {
  find: () => Promise<Keyed<T> | null>;
  create: () => Promise<T | null>;
  hash: string;
}) => {
  const settle = (row: Keyed<T>) =>
    row.requestHash === options.hash
      ? ({ kind: "replayed", row: strip(row) } as const)
      : ({ kind: "conflict" } as const);
  const existing = await options.find();
  if (existing) {
    return settle(existing);
  }
  try {
    const row = await options.create();
    if (row) {
      return { kind: "created", row } as const;
    }
    // A racing duplicate may have taken the last units, so the capacity WHERE dropped this row
    // before the unique index could fire. Read the winner before calling it a rejection.
    const winner = await options.find();
    return winner ? settle(winner) : ({ kind: "rejected" } as const);
  } catch (error) {
    const winner = isUniqueViolation(error) ? await options.find() : null;
    if (winner) {
      return settle(winner);
    }
    throw error;
  }
};

type OrderCtx = Context<OrdersEnv>;
type Advance = Extract<z.infer<typeof orderAction>, { action: "advance" }>;
type Cancel = Extract<z.infer<typeof orderAction>, { action: "cancel" }>;
type Reschedule = Extract<
  z.infer<typeof orderAction>,
  { action: "reschedule" }
>;
type ReadOrder = () => Promise<Order | null>;

const returnError = (row: Order, b: Advance, pickingUp: boolean) => {
  const returning =
    b.returnedTotes !== undefined || b.returnedDollies !== undefined;
  if (returning && !pickingUp) {
    return "Returned counts apply only at pickup";
  }
  if (
    (b.returnedTotes ?? 0) > row.totes ||
    (b.returnedDollies ?? 0) > row.dollies
  ) {
    return "Returned more than the order holds";
  }
  return null;
};
const noLateCharge = {
  days: null,
  reason: null,
  feeCents: 0,
  taxCents: null,
} as const;
// A pickup after the return date must say who caused the delay; only 'customer' adds a fee.
const latePickup = (row: Order, b: Advance, pickingUp: boolean) => {
  const days = pickingUp ? lateDays(row.endDate, today()) : 0;
  if (b.lateReason && days === 0) {
    return {
      error: { error: "lateReason applies only to late pickups" },
      status: 400,
    } as const;
  }
  if (!b.lateReason || days === 0) {
    if (days > 0) {
      return {
        error: {
          error: `Pickup is ${days} day(s) past the return date (${row.endDate}). Say whether the customer wasn't ready or ArkBins was late.`,
          code: "late_reason_required",
          lateDays: days,
        },
        status: 409,
      } as const;
    }
    return { charge: noLateCharge };
  }
  const fee = lateFee({
    kit: row.kit,
    weeks: row.weeks,
    days,
    reason: b.lateReason,
    taxRateBps: row.taxRateBps,
  });
  return { charge: { days, reason: b.lateReason, ...fee } };
};

// Once the crew starts scanning totes back onto the truck, the scans are the count: a pickup
// can't claim more totes than were scanned. Fewer is a shortfall and opens an issue.
const pickupScanShort = async (db: D1Database, row: Order, b: Advance) => {
  const scans = await db
    .prepare(
      `SELECT count(*) AS n,coalesce(sum(code LIKE 'BIN%'),0) AS totes FROM order_bins
       WHERE order_id=? AND active=1 AND picked_up_at IS NOT NULL`
    )
    .bind(row.id)
    .first<{ n: number; totes: number }>();
  const claimed = b.returnedTotes ?? row.totes;
  return scans && scans.n > 0 && claimed > scans.totes
    ? `Scan every tote you picked up: ${scans.totes} of ${claimed} scanned`
    : null;
};

// Fulfillment step. The status change and the shortfall issue commit together; audit rows come from triggers.
const advanceOrder = async (
  c: OrderCtx,
  row: Order,
  b: Advance,
  read: ReadOrder
) => {
  const { user } = c.var;
  const requestId = c.get("requestId");
  const { id } = row;
  if (!can(user.role, { order: ["fulfill"] })) {
    return c.json({ error: "Admins only" }, 403);
  }
  const target = advanceFrom(b.expectedStatus);
  if (target === "delivered" && row.startDate > today()) {
    return c.json(
      {
        error: `Can't mark delivered before the start date (${row.startDate}).`,
      },
      409
    );
  }
  const badReturn = returnError(row, b, target === "picked_up");
  if (badReturn) {
    return c.json({ error: badReturn }, 400);
  }
  const short =
    target === "picked_up" ? await pickupScanShort(c.env.DB, row, b) : null;
  if (short) {
    return c.json({ error: short, code: "pickup_scan_short" }, 409);
  }
  const late = latePickup(row, b, target === "picked_up");
  if ("error" in late) {
    return c.json(late.error, late.status);
  }
  const [updated] = await withRetry(() =>
    c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE rental_orders SET status=?1,updated_at=${now},updated_by=?2,request_id=?3,
 returned_totes=CASE WHEN ?1='picked_up' THEN COALESCE(?4,totes) ELSE returned_totes END,
 returned_dollies=CASE WHEN ?1='picked_up' THEN COALESCE(?5,dollies) ELSE returned_dollies END,
 late_days=CASE WHEN ?1='picked_up' THEN ?8 ELSE late_days END,
 late_reason=CASE WHEN ?1='picked_up' THEN ?9 ELSE late_reason END,
 late_fee_cents=CASE WHEN ?1='picked_up' THEN ?10 ELSE late_fee_cents END,subtotal_cents=subtotal_cents+?10,
 tax_cents=CASE WHEN tax_cents IS NULL OR ?11 IS NULL THEN tax_cents ELSE tax_cents+?11 END,
 total_cents=CASE WHEN total_cents IS NULL THEN NULL ELSE total_cents+?10+CASE WHEN tax_cents IS NULL OR ?11 IS NULL THEN 0 ELSE ?11 END END
 WHERE id=?6 AND status=?7 RETURNING ${columns}`
      ).bind(
        target ?? null,
        user.id,
        requestId ?? null,
        b.returnedTotes ?? null,
        b.returnedDollies ?? null,
        id,
        b.expectedStatus,
        late.charge.days,
        late.charge.reason,
        late.charge.feeCents,
        late.charge.taxCents
      ),
      c.env.DB.prepare(shortfallIssueSql).bind(id, user.id, requestId ?? null),
    ])
  );
  const orderRow = (updated?.results as OrderRow[] | undefined)?.[0];
  const order = orderRow ? toOrder(orderRow) : null;
  if (order) {
    await syncLifecycleFromApiStatus({
      db: c.env.DB,
      orderId: id,
      apiStatus: order.status,
      actor: { type: "admin", id: user.id },
      metadata: { requestId: requestId ?? null, apiStatus: order.status },
    });
    // Delivered and picked-up orders start their next emails right away.
    await syncRentalTimeline(c.env, id);
    logEvent("order.status", requestId, {
      orderId: id,
      from: b.expectedStatus,
      to: order.status,
      missingTotes:
        order.returnedTotes === null ? 0 : order.totes - order.returnedTotes,
      missingDollies:
        order.returnedDollies === null
          ? 0
          : order.dollies - order.returnedDollies,
      lateDays: order.lateDays,
      lateReason: order.lateReason,
      lateFeeCents: order.lateFeeCents,
    });
    return c.json(order, 200);
  }
  const current = await withRetry(read);
  if (current && current.status === target) {
    c.header(REPLAYED, "true");
    return c.json(current, 200);
  }
  return c.json(
    { error: "Order changed, refresh", status: current?.status ?? null },
    409
  );
};

const cancelOrder = async (
  c: OrderCtx,
  row: Order,
  b: Cancel,
  read: ReadOrder
) => {
  const { user } = c.var;
  const requestId = c.get("requestId");
  const { id } = row;
  const any = can(user.role, { order: ["cancelAny"] });
  if (!(any || can(user.role, { order: ["cancel"] }))) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (row.status === "cancelled") {
    c.header(REPLAYED, "true");
    return c.json(row, 200);
  }
  if (row.status !== "booked") {
    return c.json(
      { error: "Only booked orders can be cancelled", status: row.status },
      409
    );
  }
  if (!any && row.startDate < today()) {
    return c.json(
      { error: "Rental has started; contact ArkBins to cancel" },
      409
    );
  }
  const cancelledRow = await withRetry(() =>
    c.env.DB.prepare(
      `UPDATE rental_orders SET status='cancelled',cancelled_at=${now},updated_at=${now},cancel_reason=?1,
 updated_by=?2,request_id=?3 WHERE id=?4 AND status='booked' RETURNING ${columns}`
    )
      .bind(b.reason ?? null, user.id, requestId ?? null, id)
      .first<OrderRow>()
  );
  const cancelled = cancelledRow ? toOrder(cancelledRow) : null;
  if (cancelled) {
    await syncLifecycleFromApiStatus({
      db: c.env.DB,
      orderId: id,
      apiStatus: "cancelled",
      actor: {
        type: user.role === "customer" ? "customer" : "admin",
        id: user.id,
      },
      metadata: { requestId: requestId ?? null },
    });
    await syncRentalTimeline(c.env, id);
    logEvent("order.status", requestId, {
      orderId: id,
      from: "booked",
      to: "cancelled",
      byAdmin: user.role !== "customer",
    });
    return c.json(cancelled, 200);
  }
  const current = await withRetry(read);
  if (current?.status === "cancelled") {
    c.header(REPLAYED, "true");
    return c.json(current, 200);
  }
  return c.json(
    { error: "Order changed, refresh", status: current?.status ?? null },
    409
  );
};

const plusDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Why a reschedule can't be saved, before any write. null means try the update.
const rescheduleRefusal = (
  row: Order,
  b: Reschedule,
  user: OrdersEnv["Variables"]["user"]
) => {
  const staff = can(user.role, { order: ["cancelAny"] });
  if (!(staff || row.userId === user.id)) {
    return { status: 403, body: { error: "Forbidden" } } as const;
  }
  if (row.status !== "booked") {
    return {
      status: 409,
      body: {
        error: "Only a booking that hasn't been delivered can be moved.",
        status: row.status,
      },
    } as const;
  }
  if (!staff && row.startDate < plusDays(today(), RESCHEDULE_NOTICE_DAYS)) {
    return {
      status: 409,
      body: {
        error: `Delivery is less than ${RESCHEDULE_NOTICE_DAYS} days away, so the crew is already loading. Call or email ArkBins to move it.`,
        code: "reschedule_too_late",
      },
    } as const;
  }
  const helpers = resolveHelpers(row.helpers, b);
  const timeError =
    bookingTimeError(b.startDate, b.deliveryWindow) ??
    helperScheduleError(helpers, b.startDate);
  return timeError
    ? ({ status: 400, body: { error: timeError } } as const)
    : null;
};

const rescheduleRejection = async (
  db: D1Database,
  row: Order,
  b: Reschedule
) => {
  const free = await withRetry(() =>
    db
      .prepare(capacityExceptSql("?3"))
      .bind(b.startDate, row.days, row.id)
      .first<Capacity>()
  );
  const fits =
    (free?.freeTotes ?? 0) >= row.totes &&
    (free?.freeDollies ?? 0) >= row.dollies;
  return fits ? windowFullError(b.deliveryWindow) : shortageBody(free, row);
};

// Plain-text notice: the new delivery day and window, and the pickup that moved with it.
const sendRescheduleNotice = async (env: OrdersEnv["Bindings"], o: Order) => {
  const delivery = `${dayText(o.startDate)} between ${windowText(o.deliveryWindow)}`;
  const pickup = `${dayText(o.endDate)} between ${windowText(o.deliveryWindow)}`;
  try {
    if (!skipsEmail(env, o.payment === "test")) {
      await sendEmail(env, {
        to: o.email,
        subject: `Your ArkBins delivery moved to ${dayText(o.startDate)}`,
        text: `Your ${kits[o.kit].name} is now delivered ${delivery}.\n\nPickup moved with it: ${pickup}. The price and rental length stay the same.\n\nReply to this email if anything looks wrong.\n\nArkBins`,
      });
    }
    await sendPush(env, o.userId, {
      title: "Delivery moved",
      body: `Totes arrive ${delivery}. Pickup ${dayText(o.endDate)}.`,
      data: { orderId: o.id },
    });
  } catch {
    console.error(
      JSON.stringify({ event: "order.reschedule_notice_failed", orderId: o.id })
    );
  }
};

// Moves delivery to a new day or window. The rental length, price and helpers' "same day"
// choice carry over, and the equipment and crew checks leave this order's own hold out.
const rescheduleOrder = async (
  c: OrderCtx,
  row: Order,
  b: Reschedule,
  read: ReadOrder
) => {
  const { user } = c.var;
  const requestId = c.get("requestId");
  if (
    row.startDate === b.startDate &&
    row.deliveryWindow === b.deliveryWindow
  ) {
    c.header(REPLAYED, "true");
    return c.json(row, 200);
  }
  const refusal = rescheduleRefusal(row, b, user);
  if (refusal) {
    return c.json(refusal.body, refusal.status);
  }
  const helpers = resolveHelpers(row.helpers, b);
  const end = "date(?1,'+'||?2||' days')";
  const updatedRow = await withRetry(() =>
    c.env.DB.prepare(
      `UPDATE rental_orders SET start_date=?1,end_date=${end},delivery_window=?4,helpers=?5,
 updated_at=${now},updated_by=?6,request_id=?7
 WHERE id=?3 AND status='booked' AND start_date=?8 AND delivery_window=?9
 AND EXISTS (SELECT 1 FROM (${capacityExceptSql("?3")}) cap WHERE ?10<=cap.freeTotes AND ?11<=cap.freeDollies
 AND (cap.freeDonationTotes IS NULL OR cap.freeDonationTotes>=?12))
 AND ${crewFitsSql("?1", end, "?4", "?10", "?3")} RETURNING ${columns}`
    )
      .bind(
        b.startDate,
        row.days,
        row.id,
        b.deliveryWindow,
        helpers ? JSON.stringify(helpers) : null,
        user.id,
        requestId ?? null,
        row.startDate,
        row.deliveryWindow,
        row.totes,
        row.dollies,
        row.donationTotes
      )
      .first<OrderRow>()
  );
  if (updatedRow) {
    const moved = toOrder(updatedRow);
    // The delivery reminder and pickup notices follow the new dates.
    await syncRentalTimeline(c.env, row.id);
    const notice = sendRescheduleNotice(c.env, moved);
    try {
      c.executionCtx.waitUntil(notice);
    } catch {
      await notice;
    }
    logEvent("order.rescheduled", requestId, {
      orderId: row.id,
      from: row.startDate,
      to: moved.startDate,
      window: moved.deliveryWindow,
      byStaff: user.role !== "customer",
    });
    return c.json(moved, 200);
  }
  const current = await withRetry(read);
  if (
    !current ||
    current.status !== "booked" ||
    current.startDate !== row.startDate ||
    current.deliveryWindow !== row.deliveryWindow
  ) {
    return c.json(
      { error: "Order changed, refresh", status: current?.status ?? null },
      409
    );
  }
  return c.json(await rescheduleRejection(c.env.DB, row, b), 409);
};

// A damaged-tote report takes that tote out of rotation: it goes on warranty hold, so it isn't
// packed for the next move until ops inspects it and sets it back to available.
const holdDamagedUnit = async (c: OrderCtx, code: string, issueId: string) => {
  const requestId = c.get("requestId") ?? null;
  const [held] = await withRetry(() =>
    c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE fleet_units SET status='warranty',updated_by=?2,request_id=?3,updated_at=${now}
 WHERE code=?1 AND status IN ('available','sanitizing')`
      ).bind(code, c.var.user.id, requestId),
      c.env.DB.prepare(
        `INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id)
 SELECT code,'note',json_object('issueId',?2,'note','Reported damaged; on hold until inspected'),?3,?4
 FROM fleet_units WHERE code=?1`
      ).bind(code, issueId, c.var.user.id, requestId),
    ])
  );
  return (held?.meta.changes ?? 0) > 0;
};

export const orders = new Hono<OrdersEnv>()
  // oxlint-disable-next-line promise/prefer-await-to-callbacks
  .onError((error, c) => {
    const requestId = c.get("requestId");
    if (isTransient(error)) {
      logEvent("db.unavailable", requestId, {
        kind: errorKind(error),
        method: c.req.method,
        route: routePath(c),
      });
      c.header("Retry-After", "1");
      return c.json(UNAVAILABLE, 503);
    }
    if (error instanceof OrderTransitionError) {
      logEvent("order.invalid_transition", requestId, {
        from: error.fromStatus,
        to: error.toStatus,
      });
      return c.json({ error: error.message, code: error.code, requestId }, 409);
    }
    // Class name only: messages can echo SQL values.
    logEvent("api.error", requestId, {
      name: error.name,
      kind: errorKind(error),
      method: c.req.method,
      route: routePath(c),
    });
    return c.json({ error: "Internal error", requestId }, 500);
  })
  .use("*", async (c, proceed) => {
    if (!c.var.user) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    c.header("Cache-Control", "private, no-store");
    await proceed();
  })
  .use("/admin/*", async (c, proceed) => {
    const { role } = c.var.user;
    const crewPath = role === "crew" && crewMayUse(c.req.method, c.req.path);
    if (role !== "admin" && !crewPath) {
      return c.json({ error: "Admins only" }, 403);
    }
    await proceed();
  })
  .get("/orders/:id/setup", async (c) => {
    const row = await c.env.DB.prepare(
      "SELECT s.setup FROM rental_orders r LEFT JOIN move_setups s ON s.order_id=r.id WHERE r.id=? AND r.user_id=?"
    )
      .bind(c.req.param("id"), c.var.user.id)
      .first<{ setup: string | null }>();
    if (!row) {
      return c.json({ error: "Order not found" }, 404);
    }
    return c.json({ setup: row.setup ? JSON.parse(row.setup) : null });
  })
  .put(
    "/orders/:id/setup",
    validator(
      "json",
      parse(
        z.object({
          rooms: z.array(z.string().trim().min(1).max(100)).max(100),
          members: z
            .array(
              z.object({
                id: z.string().max(100),
                name: z.string().max(100),
                initials: z.string().max(12),
                accent: z.string().regex(/^#[a-f0-9]{3,8}$/iu),
                contact: z.string().max(254).optional(),
              })
            )
            .min(1)
            .max(60),
        }),
        "Invalid rooms or helpers"
      )
    ),
    async (c) => {
      const result = await c.env.DB.prepare(
        "INSERT INTO move_setups(order_id,setup) SELECT id,? FROM rental_orders WHERE id=? AND user_id=? AND status IN ('booked','delivered') ON CONFLICT(order_id) DO UPDATE SET setup=excluded.setup"
      )
        .bind(
          JSON.stringify(c.req.valid("json")),
          c.req.param("id"),
          c.var.user.id
        )
        .run();
      if (!result.meta.changes) {
        return c.json({ error: "Active order not found" }, 404);
      }
      return c.json({ saved: true });
    }
  )
  .get("/catalog", async (c) => {
    const tote = await withRetry(() =>
      c.env.DB.prepare("SELECT total FROM inventory WHERE sku='tote'").first<
        number | null
      >("total")
    );
    return c.json({ kits, cities, windows, fleetTotes: tote ?? 0 }, 200);
  })
  .get(
    "/availability",
    validator("query", parse(availabilityQuery, "Invalid availability query")),
    async (c) => {
      const q = c.req.valid("query");
      const free = await withRetry(() => capacity(c.env.DB, q.start, q.days));
      const donation = free?.freeDonationTotes ?? null;
      return c.json(
        {
          availableTotes: Math.max(free?.freeTotes ?? 0, 0),
          availableDollies: Math.max(free?.freeDollies ?? 0, 0),
          availableDonationTotes:
            donation === null ? null : Math.max(donation, 0),
        },
        200
      );
    }
  )
  .post("/quote", validator("json", parse(quoteInput, "Invalid quote")), (c) =>
    c.json(quote(c.req.valid("json")), 200)
  )
  .get(
    "/orders",
    validator("query", parse(orderListQuery, "Invalid order query")),
    async (c) => {
      const { user } = c.var;
      const q = c.req.valid("query");
      const all = can(user.role, { order: ["readAny"] });
      const term = q.q ? q.q.toLowerCase() : null;
      const rows = await withRetry(() =>
        c.env.DB.prepare(
          `SELECT ${columns} FROM rental_orders WHERE (?1 OR user_id=?2) AND (?3 IS NULL OR status=?3)
 AND (?4 IS NULL OR created_at<?4) AND (?5 IS NULL OR instr(lower(email),?5)>0 OR instr(lower(id),?5)>0 OR instr(lower(delivery_address),?5)>0)
 ORDER BY created_at DESC LIMIT ?6`
        )
          .bind(
            all ? 1 : 0,
            user.id,
            q.status ?? null,
            q.before ?? null,
            term,
            q.limit
          )
          .all<OrderRow>()
      );
      return c.json(rows.results.map(toOrder), 200);
    }
  )
  .get("/orders/:id", async (c) => {
    const { user } = c.var;
    const row = await withRetry(() =>
      c.env.DB.prepare(
        `SELECT ${columns} FROM rental_orders WHERE id=?1 AND (?2 OR user_id=?3)`
      )
        .bind(
          c.req.param("id"),
          can(user.role, { order: ["readAny"] }) ? 1 : 0,
          user.id
        )
        .first<OrderRow>()
    );
    return row
      ? c.json(toOrder(row), 200)
      : c.json({ error: "Not found" }, 404);
  })
  .post(
    "/orders",
    (c, next) => {
      if (!allowsDirectBooking(c.env.ARKBINS_STAGE)) {
        return c.json({ error: "Use checkout to book your rental." }, 403);
      }
      return next();
    },
    validator("json", parse(orderInput, "Invalid order")),
    async (c) => {
      const started = Date.now();
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { order: ["create"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const key = readKey(c.req.header("Idempotency-Key"));
      if (!key) {
        return c.json(keyError, 400);
      }
      const b = c.req.valid("json");
      const helpers = resolveHelpers(b.helpers, {
        startDate: b.startDate,
        deliveryWindow: b.deliveryWindow,
      });
      const timeError =
        bookingTimeError(b.startDate, b.deliveryWindow) ??
        helperScheduleError(helpers, b.startDate);
      // A retry of an order that already exists must replay it, even after
      // its delivery window started, so only new orders get the time check.
      if (
        timeError &&
        !(await withRetry(() =>
          c.env.DB.prepare(
            "SELECT 1 FROM rental_orders WHERE user_id=?1 AND idempotency_key=?2"
          )
            .bind(user.id, key)
            .first()
        ))
      ) {
        return c.json({ error: timeError }, 400);
      }
      const q = quote(b);
      const laborCents = laborCentsFor(helpers);
      const subtotalCents = q.subtotalCents + laborCents;
      // Tax follows the full pre-tax subtotal (including labor) so direct orders
      // match checkout, where labor is its own taxable line item.
      const taxCents = taxOn(subtotalCents, q.taxRateBps);
      const totalCents = taxCents === null ? null : subtotalCents + taxCents;
      const hash = await fingerprint(b);
      let attempts = 1;
      const result = await withRetry(
        () =>
          keyed<Order>({
            find: async () => {
              const row = await c.env.DB.prepare(
                `SELECT ${columns},request_hash AS requestHash FROM rental_orders WHERE user_id=?1 AND idempotency_key=?2`
              )
                .bind(user.id, key)
                .first<Keyed<OrderRow>>();
              return row ? toKeyedOrder(row) : null;
            },
            hash,
            // Capacity check and insert are one statement, so two bookings cannot both take the last units.
            create: async () => {
              const row = await c.env.DB.prepare(
                `INSERT INTO rental_orders(start_date,end_date,id,user_id,email,kit,weeks,totes,dollies,city,delivery_window,
 delivery_address,pickup_address,contact_phone,notes,helpers,labor_cents,subtotal_cents,tax_rate_bps,tax_cents,total_cents,
 idempotency_key,request_hash,updated_by,request_id)
 SELECT ?1,date(?1,'+'||?2||' days'),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?4,?24
 FROM (${capacitySql}) cap WHERE ?8<=cap.freeTotes AND ?9<=cap.freeDollies
 AND (cap.freeDonationTotes IS NULL OR cap.freeDonationTotes>=1)
 AND ${crewFitsSql("?1", "date(?1,'+'||?2||' days')", "?11", "?8")}
 AND NOT EXISTS (SELECT 1 FROM rental_orders d WHERE ${duplicateWhere("?1", "?4", "?12")}) RETURNING ${columns}`
              )
                .bind(
                  b.startDate,
                  b.days,
                  crypto.randomUUID(),
                  user.id,
                  user.email,
                  b.kit,
                  b.weeks,
                  q.totes,
                  q.dollies,
                  b.city,
                  b.deliveryWindow,
                  b.deliveryAddress,
                  b.pickupAddress ?? null,
                  b.contactPhone,
                  b.notes ?? null,
                  helpers ? JSON.stringify(helpers) : null,
                  laborCents,
                  subtotalCents,
                  q.taxRateBps,
                  taxCents,
                  totalCents,
                  key,
                  hash,
                  requestId ?? null
                )
                .first<OrderRow>();
              return row ? toOrder(row) : null;
            },
          }),
        (attempt) => {
          attempts = attempt + 1;
          logEvent("db.retry", requestId, { route: "POST /orders", attempt });
        }
      );
      const timing = { latencyMs: Date.now() - started, attempts };
      switch (result.kind) {
        case "created": {
          await recordInitialLifecycle({
            db: c.env.DB,
            orderId: result.row.id,
            toStatus: "confirmed",
            actor: { type: "customer", id: user.id },
            metadata: { requestId: requestId ?? null },
          });
          // The email and the reminder schedule run after the reply where the runtime allows it.
          const followUp = Promise.all([
            sendDirectConfirmation(c.env, result.row, user.name),
            syncRentalTimeline(c.env, result.row.id),
          ]);
          try {
            c.executionCtx.waitUntil(followUp);
          } catch {
            await followUp;
          }
          logEvent("order.created", requestId, {
            orderId: result.row.id,
            kit: b.kit,
            weeks: b.weeks,
            days: b.days,
            city: b.city,
            totes: q.totes,
            dollies: q.dollies,
            ...timing,
          });
          return c.json(result.row, 201);
        }
        case "replayed": {
          logEvent("order.replayed", requestId, {
            orderId: result.row.id,
            ...timing,
          });
          c.header(REPLAYED, "true");
          return c.json(result.row, 200);
        }
        case "conflict": {
          logEvent("order.key_conflict", requestId, timing);
          return c.json(
            {
              error: "Idempotency-Key was already used with a different order",
            },
            422
          );
        }
        default: {
          const duplicate = await withRetry(() =>
            c.env.DB.prepare(
              `SELECT d.id FROM rental_orders d WHERE ${duplicateWhere("?1", "?2", "?3")}`
            )
              .bind(b.startDate, user.id, b.deliveryAddress)
              .first<string>("id")
          );
          if (duplicate) {
            logEvent("order.rejected", requestId, {
              reason: "duplicate",
              orderId: duplicate,
              ...timing,
            });
            return c.json(
              {
                error: `You already have a booking for this address starting ${b.startDate}. Cancel it from your orders while it is still booked, or contact ArkBins to change it.`,
                code: "duplicate_booking",
                orderId: duplicate,
              },
              409
            );
          }
          const rejected = await capacityRejection(c.env.DB, b, q);
          logEvent("order.rejected", requestId, {
            reason: rejected.reason,
            kit: b.kit,
            weeks: b.weeks,
            days: b.days,
            window: b.deliveryWindow,
            freeTotes: rejected.free?.freeTotes,
            freeDollies: rejected.free?.freeDollies,
            ...timing,
          });
          return c.json(rejected.body, 409);
        }
      }
    }
  )
  .patch(
    "/orders/:id",
    validator("json", parse(orderAction, "Invalid action")),
    async (c) => {
      const { user } = c.var;
      const id = c.req.param("id");
      const b = c.req.valid("json");
      const read = () =>
        c.env.DB.prepare(
          `SELECT ${columns} FROM rental_orders WHERE id=?1 AND (?2 OR user_id=?3)`
        )
          .bind(id, can(user.role, { order: ["readAny"] }) ? 1 : 0, user.id)
          .first<OrderRow>()
          .then((row) => (row ? toOrder(row) : null));
      const row = await withRetry(read);
      if (!row) {
        return c.json({ error: "Not found" }, 404);
      }
      if (b.action === "advance") {
        return advanceOrder(c, row, b, read);
      }
      return b.action === "reschedule"
        ? rescheduleOrder(c, row, b, read)
        : cancelOrder(c, row, b, read);
    }
  )
  .post(
    "/orders/:id/issues",
    validator("json", parse(issueInput, "Invalid issue")),
    async (c) => {
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { issue: ["create"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const key = readKey(c.req.header("Idempotency-Key"));
      if (key === null) {
        return c.json(keyError, 400);
      }
      const b = c.req.valid("json");
      const hash = await fingerprint({ ...b, orderId: c.req.param("id") });
      // Without a key a lost reply cannot be told apart from a failed insert, so only keyed creates retry.
      const open = () =>
        keyed<Issue>({
          find: async () =>
            key
              ? await c.env.DB.prepare(
                  `SELECT ${issueColumns},request_hash AS requestHash FROM rental_order_issues WHERE reporter_id=?1 AND idempotency_key=?2`
                )
                  .bind(user.id, key)
                  .first<Keyed<Issue>>()
              : null,
          hash,
          // Insert only when the caller can see the order; no row means 404.
          create: () =>
            c.env.DB.prepare(
              `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,bin_code,description,idempotency_key,request_hash,updated_by,request_id)
 SELECT ?1,id,?2,?3,?4,?5,?8,?9,?2,?10 FROM rental_orders WHERE id=?6 AND (?7 OR user_id=?2) RETURNING ${issueColumns}`
            )
              .bind(
                crypto.randomUUID(),
                user.id,
                b.category,
                b.binCode ?? null,
                b.description,
                c.req.param("id"),
                can(user.role, { order: ["readAny"] }) ? 1 : 0,
                key ?? null,
                hash,
                requestId ?? null
              )
              .first<Issue>(),
        });
      const result = key ? await withRetry(open) : await open();
      switch (result.kind) {
        case "created": {
          const held =
            b.category === "damaged_tote" && b.binCode
              ? await holdDamagedUnit(c, b.binCode, result.row.id)
              : false;
          logEvent("issue.opened", requestId, {
            issueId: result.row.id,
            orderId: result.row.orderId,
            category: b.category,
            held,
          });
          return c.json(result.row, 201);
        }
        case "replayed": {
          c.header(REPLAYED, "true");
          return c.json(result.row, 200);
        }
        case "conflict": {
          return c.json(
            {
              error: "Idempotency-Key was already used with a different issue",
            },
            422
          );
        }
        default: {
          return c.json({ error: "Not found" }, 404);
        }
      }
    }
  )
  .get("/orders/:id/issues", async (c) => {
    const { user } = c.var;
    const rows = await withRetry(() =>
      c.env.DB.prepare(
        `SELECT ${issueColumns} FROM rental_order_issues WHERE order_id=?1 AND EXISTS
 (SELECT 1 FROM rental_orders o WHERE o.id=?1 AND (?2 OR o.user_id=?3)) ORDER BY created_at DESC LIMIT 100`
      )
        .bind(
          c.req.param("id"),
          can(user.role, { order: ["readAny"] }) ? 1 : 0,
          user.id
        )
        .all<Issue>()
    );
    return c.json(rows.results, 200);
  })
  .get(
    "/issues",
    validator("query", parse(issueListQuery, "Invalid issue query")),
    async (c) => {
      const { user } = c.var;
      const q = c.req.valid("query");
      const rows = await withRetry(() =>
        c.env.DB.prepare(
          `SELECT ${issueColumns},
 (SELECT email FROM rental_orders o WHERE o.id=i.order_id) AS orderEmail,
 (SELECT start_date FROM rental_orders o WHERE o.id=i.order_id) AS orderStartDate,
 (SELECT status FROM rental_orders o WHERE o.id=i.order_id) AS orderStatus
 FROM rental_order_issues i WHERE (?1 OR EXISTS
 (SELECT 1 FROM rental_orders o WHERE o.id=i.order_id AND o.user_id=?2)) AND (?3 IS NULL OR status=?3)
 AND (?4 IS NULL OR category=?4) AND (?5 IS NULL OR created_at<?5) ORDER BY created_at DESC LIMIT ?6`
        )
          .bind(
            can(user.role, { issue: ["readAny"] }) ? 1 : 0,
            user.id,
            q.status ?? null,
            q.category ?? null,
            q.before ?? null,
            q.limit
          )
          .all<Issue & IssueOrderContext>()
      );
      return c.json(rows.results, 200);
    }
  )
  .patch(
    "/issues/:id",
    validator("json", parse(issueAction, "Invalid issue action")),
    async (c) => {
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { issue: ["resolve"] })) {
        return c.json({ error: "Admins only" }, 403);
      }
      const b = c.req.valid("json");
      const resolve = b.action === "resolve";
      const id = c.req.param("id");
      const row = await withRetry(() =>
        c.env.DB.prepare(
          `UPDATE rental_order_issues SET status=?1,resolution=?2,resolved_by=?3,updated_by=?6,request_id=?7,
 resolved_at=CASE WHEN ?1='resolved' THEN ${now} END
 WHERE id=?4 AND status=?5 RETURNING ${issueColumns}`
        )
          .bind(
            resolve ? "resolved" : "open",
            resolve ? b.resolution : null,
            resolve ? user.id : null,
            id,
            resolve ? "open" : "resolved",
            user.id,
            requestId ?? null
          )
          .first<Issue>()
      );
      if (row) {
        logEvent(resolve ? "issue.resolved" : "issue.reopened", requestId, {
          issueId: id,
          orderId: row.orderId,
          category: row.category,
        });
        return c.json(row, 200);
      }
      const current = await withRetry(() =>
        c.env.DB.prepare(
          `SELECT ${issueColumns} FROM rental_order_issues WHERE id=?`
        )
          .bind(id)
          .first<Issue>()
      );
      if (!current) {
        return c.json({ error: "Not found" }, 404);
      }
      // Already in the requested state: a retried request, so answer as if it just happened.
      c.header(REPLAYED, "true");
      return c.json(current, 200);
    }
  )
  .get("/admin/inventory", async (c) => {
    const rows = await withRetry(() =>
      c.env.DB.prepare(
        "SELECT sku,total,updated_at AS updatedAt FROM inventory ORDER BY sku"
      ).all<InventoryItem>()
    );
    const free = await withRetry(() => capacity(c.env.DB, today(), 1));
    const totes = await withRetry(() => toteFlow(c.env.DB, today()));
    return c.json({ items: rows.results, today: free, totes }, 200);
  })
  .patch(
    "/admin/totes/plan",
    validator("json", parse(totePlanInput, "Invalid tote plan")),
    async (c) => {
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { inventory: ["adjust"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const { outstanding } = c.req.valid("json");
      const saved = await withRetry(() =>
        c.env.DB.prepare(
          `UPDATE tote_plan SET outstanding=?1,updated_by=?2,request_id=?3,updated_at=${now} WHERE id=1 RETURNING outstanding`
        )
          .bind(outstanding, user.id, requestId ?? null)
          .first<{ outstanding: number }>()
      );
      if (!saved) {
        return c.json({ error: "Tote plan is missing" }, 500);
      }
      const totes = await withRetry(() => toteFlow(c.env.DB, today()));
      logEvent("inventory.planned", requestId, {
        outstanding,
        uncovered: totes.uncovered,
      });
      return c.json({ totes }, 200);
    }
  )
  .post(
    "/admin/totes/receipts",
    validator("json", parse(toteReceiptInput, "Invalid tote receipt")),
    async (c) => {
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { inventory: ["adjust"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const body = c.req.valid("json");
      // The client's receipt id makes a retry or double submit a no-op: only the first insert
      // fires the trigger that moves the totes from planned to physical.
      const inserted = await withRetry(() =>
        c.env.DB.prepare(
          `INSERT INTO tote_receipts(id,totes,actor_id,request_id) VALUES (?1,?2,?3,?4) ON CONFLICT(id) DO NOTHING`
        )
          .bind(body.id, body.totes, user.id, requestId ?? null)
          .run()
      );
      const totes = await withRetry(() => toteFlow(c.env.DB, today()));
      if (!inserted.meta.changes) {
        c.header(REPLAYED, "true");
        return c.json({ receipt: { id: body.id }, totes }, 200);
      }
      logEvent("inventory.received", requestId, {
        totes: body.totes,
        uncovered: totes.uncovered,
      });
      return c.json(
        { receipt: { id: body.id, totes: body.totes }, totes },
        201
      );
    }
  )
  .patch(
    "/admin/inventory/:sku",
    validator(
      "json",
      parse(
        z.strictObject({ total: inventoryInput.shape.total.nullable() }),
        "Invalid inventory"
      )
    ),
    async (c) => {
      const { user } = c.var;
      const requestId = c.get("requestId");
      if (!can(user.role, { inventory: ["adjust"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const sku = z.enum(skus).safeParse(c.req.param("sku"));
      if (!sku.success) {
        return c.json({ error: "Not found" }, 404);
      }
      const { total } = c.req.valid("json");
      if (total === null && sku.data !== "donation_tote") {
        return c.json(
          { error: "Only donation totes can be untracked (null)" },
          400
        );
      }
      const row = await withRetry(() =>
        c.env.DB.prepare(
          `UPDATE inventory SET total=?1,updated_by=?2,request_id=?3,updated_at=${now} WHERE sku=?4
 RETURNING sku,total,updated_at AS updatedAt`
        )
          .bind(total, user.id, requestId ?? null, sku.data)
          .first<InventoryItem>()
      );
      const report = await withRetry(() => health(c.env.DB));
      logEvent("inventory.adjusted", requestId, {
        sku: sku.data,
        total,
        overbookedDays: report.overbookedDays,
      });
      return c.json(
        {
          item: row,
          overbookedDays: report.overbookedDays,
          firstOverbookedDay: report.firstOverbookedDay,
        },
        200
      );
    }
  )
  .get(
    "/admin/audit",
    validator("query", parse(auditQuery, "Invalid audit query")),
    async (c) => {
      if (!can(c.var.user.role, { audit: ["read"] })) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const q = c.req.valid("query");
      const rows = await withRetry(() =>
        c.env.DB.prepare(
          `SELECT id,entity,entity_id AS entityId,action,actor_id AS actorId,request_id AS requestId,detail,
 created_at AS createdAt FROM audit_events WHERE (?1 IS NULL OR entity=?1) AND (?2 IS NULL OR entity_id=?2)
 AND (?3 IS NULL OR created_at<?3) ORDER BY id DESC LIMIT ?4`
        )
          .bind(q.entity ?? null, q.entityId ?? null, q.before ?? null, q.limit)
          .all<Omit<AuditEvent, "detail"> & { detail: string | null }>()
      );
      return c.json(
        rows.results.map((r): AuditEvent => ({
          ...r,
          detail: r.detail ? JSON.parse(r.detail) : null,
        })),
        200
      );
    }
  )
  .get("/admin/health", async (c) => {
    if (!can(c.var.user.role, { ops: ["health"] })) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const report = await withRetry(() => health(c.env.DB));
    logEvent("ops.health", c.get("requestId"), {
      status: report.status,
      alerts: report.alerts.length,
    });
    return c.json(report, 200);
  })
  .post("/admin/reconcile", async (c) => {
    if (!can(c.var.user.role, { ops: ["health"] })) {
      return c.json({ error: "Forbidden" }, 403);
    }
    return c.json(
      await reconcile(c.env.DB, c.var.user.id, c.get("requestId")),
      200
    );
  })
  .route("/", moves)
  .route("/", outbox)
  .route("/", dispatch);
