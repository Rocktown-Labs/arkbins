// Reliability and observability for the order API: capacity SQL, retries, structured events,
// health checks and reconciliation. Logs carry ids, counts and states only, never contact details.
import type { D1Database } from "@cloudflare/workers-types";

import { today } from "./order-policy";

export const SHORTFALL_REPORTER = "system";
// One system issue per order: the key embeds the order id. ":" never matches a client key.
export const SHORTFALL_KEY = "pickup-shortfall:";
const OPEN_ISSUE_ALERT_HOURS = 48;
const HEALTH_HORIZON_DAYS = 90;

// Per-day equipment use over [?1, ?1 + ?2 days), then `tail` reads from `used`.
// Booked orders hold equipment from start_date until end_date. Delivered orders hold it until
// pickup, even when overdue. Picked-up orders with missing items hold the missing count until
// their shortfall issue is resolved, so lost totes are never rebooked.
// `exclude` is an extra condition on rental_orders rows, so a reschedule can leave out its own order.
const usage = (tail: string, exclude = "") => `WITH RECURSIVE days(day) AS (
 SELECT ?1 UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < date(?1,'+'||(?2-1)||' days')
), live AS MATERIALIZED (
 SELECT start_date,end_date,status,totes,dollies,donation_totes FROM rental_orders
 WHERE ((status='booked' AND end_date>?1 AND start_date<date(?1,'+'||?2||' days'))
 OR (status='delivered' AND start_date<date(?1,'+'||?2||' days')))${exclude}
 UNION ALL
 SELECT o.start_date,o.end_date,o.status,o.totes-o.returned_totes,o.dollies-o.returned_dollies,0 FROM rental_orders o
 WHERE o.status='picked_up' AND (o.returned_totes<o.totes OR o.returned_dollies<o.dollies)
 AND EXISTS (SELECT 1 FROM rental_order_issues i WHERE i.order_id=o.id AND i.reporter_id='${SHORTFALL_REPORTER}'
 AND i.idempotency_key='${SHORTFALL_KEY}'||o.id AND i.status='open')
 UNION ALL
 SELECT p.start_date,p.end_date,p.status,p.totes,p.dollies,p.donation_totes FROM pending_orders p
 WHERE p.status='pending' AND p.start_date<date(?1,'+'||?2||' days') AND p.end_date>?1
 AND (p.stripe_checkout_session_id IS NOT NULL OR p.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
 AND NOT EXISTS (SELECT 1 FROM rental_orders o WHERE o.pending_order_id=p.id)
), used AS (
 SELECT day,SUM(totes) t,SUM(dollies) d,SUM(donation_totes) n FROM days JOIN live
 ON start_date<=day AND (end_date>day OR status IN ('delivered','picked_up')) GROUP BY day
), stock AS (
 SELECT (SELECT total FROM inventory WHERE sku='tote') tote,(SELECT total FROM inventory WHERE sku='dolly') dolly,
 (SELECT total FROM inventory WHERE sku='donation_tote') donation,
 COALESCE((SELECT outstanding FROM tote_plan WHERE id=1),0) planned,COALESCE((SELECT received_total FROM tote_plan WHERE id=1),0) received
) ${tail}`;

// One row: free units on the busiest day of the range. freeDonationTotes is NULL while untracked.
// Totes can also come from planned purchases (tote_plan.outstanding), so the tote ceiling is
// physical + planned. Dollies and donation totes have no planned supply.
const capacityTail = `SELECT stock.tote+stock.planned-COALESCE(MAX(t),0) AS freeTotes,stock.dolly-COALESCE(MAX(d),0) AS freeDollies,
 stock.donation-COALESCE(MAX(n),0) AS freeDonationTotes FROM stock LEFT JOIN used`;
export const capacitySql = usage(capacityTail);
/** capacitySql without one order's own hold. `orderId` is a SQL expression, such as "?7". */
export const capacityExceptSql = (orderId: string) =>
  usage(capacityTail, ` AND id<>${orderId}`);
const overbookedSql =
  usage(`SELECT COUNT(*) AS days,MIN(day) AS firstDay FROM used,stock
 WHERE t>stock.tote+stock.planned OR d>stock.dolly OR (stock.donation IS NOT NULL AND n>stock.donation)`);
// Peak tote demand over the range, split into what is on the shelf and what is only planned.
const toteFlowSql =
  usage(`SELECT stock.tote AS physical,stock.planned AS planned,stock.received AS received,COALESCE(MAX(t),0) AS peak
 FROM stock LEFT JOIN used`);

export interface Capacity {
  freeTotes: number;
  freeDollies: number;
  freeDonationTotes: number | null;
}

// Tote ledger for admins over the next HEALTH_HORIZON_DAYS. `shortfall` is the exact number of
// totes peak demand needs beyond what is physically on hand. `coveredByPlanned` is the part
// planned purchases can supply; `uncovered` is what neither covers, so the booking is overbooked.
export interface ToteFlow {
  physical: number;
  planned: number;
  received: number;
  peak: number;
  shortfall: number;
  coveredByPlanned: number;
  uncovered: number;
}
export const toteFlow = async (
  db: D1Database,
  day: string
): Promise<ToteFlow> => {
  const row = await db
    .prepare(toteFlowSql)
    .bind(day, HEALTH_HORIZON_DAYS)
    .first<{
      physical: number;
      planned: number;
      received: number;
      peak: number;
    }>();
  const physical = row?.physical ?? 0;
  const planned = row?.planned ?? 0;
  const peak = row?.peak ?? 0;
  const shortfall = Math.max(0, peak - physical);
  const coveredByPlanned = Math.min(shortfall, planned);
  return {
    physical,
    planned,
    received: row?.received ?? 0,
    peak,
    shortfall,
    coveredByPlanned,
    uncovered: shortfall - coveredByPlanned,
  };
};

const PICK_ANOTHER =
  "Pick another start date; the calendar greys out the days that are full.";
const shortOf = (
  unit: { one: string; many: string },
  free: number,
  need: number
) =>
  free > 0
    ? `Only ${free} ${free === 1 ? unit.one : unit.many} ${free === 1 ? "is" : "are"} free for those dates and this kit needs ${need}. ${PICK_ANOTHER}`
    : `Every ${unit.one} is booked for those dates. ${PICK_ANOTHER}`;

/**
 * The 409 body for a booking the equipment can't cover. It names the first resource that ran
 * out, in the order the booking statement checks them, and says what to do next.
 */
export const shortageBody = (
  free: Capacity | null,
  need: { totes: number; dollies: number }
) => {
  const totes = Math.max(free?.freeTotes ?? 0, 0);
  const dollies = Math.max(free?.freeDollies ?? 0, 0);
  const counts = { availableTotes: totes, availableDollies: dollies };
  if (totes < need.totes) {
    return {
      error: shortOf({ one: "tote", many: "totes" }, totes, need.totes),
      code: "insufficient_totes",
      ...counts,
    };
  }
  if (dollies < need.dollies) {
    return {
      error: shortOf({ one: "dolly", many: "dollies" }, dollies, need.dollies),
      code: "insufficient_dollies",
      ...counts,
    };
  }
  return {
    error: `Donation totes are booked out for those dates. ${PICK_ANOTHER}`,
    code: "insufficient_donation_totes",
    ...counts,
  };
};

// D1 failure classes, as fixed labels so a raw message (which can echo SQL values) never
// reaches logs. Constraint comes first: it is never retried, even inside a wrapper whose own
// message looks transient. Transient classes follow Cloudflare's "Retry failed queries" list.
const ERROR_KINDS = [
  ["constraint", /constraint/iu, false],
  ["overloaded", /overloaded|too many requests|queued/iu, true],
  ["timeout", /timed? ?out|exceeded/iu, true],
  ["network", /network connection lost|reset because|transient/iu, true],
  ["busy", /SQLITE_BUSY|database is locked/iu, true],
  ["internal", /internal error/iu, true],
  ["d1", /D1_/u, false],
] as const;
const messageOf = (value: unknown) => {
  if (typeof value === "string") {
    return value;
  }
  const message =
    typeof value === "object" && value !== null && "message" in value
      ? value.message
      : undefined;
  return typeof message === "string" ? message : undefined;
};
// Libraries (Better Auth, Kysely) wrap the D1 error, so walk the cause chain, innermost first:
// the root cause names the failure, wrapper messages are generic.
const messagesOf = (error: unknown): string[] => {
  const messages: string[] = [];
  let current = error;
  for (let depth = 0; depth < 5 && current !== undefined; depth += 1) {
    const message = messageOf(current);
    if (message !== undefined) {
      messages.unshift(message);
    }
    current =
      typeof current === "object" && current !== null && "cause" in current
        ? current.cause
        : undefined;
  }
  return messages;
};
const classify = (error: unknown) => {
  const messages = messagesOf(error);
  if (messages.some((message) => ERROR_KINDS[0][1].test(message))) {
    return ERROR_KINDS[0];
  }
  for (const message of messages) {
    const kind = ERROR_KINDS.find(([, pattern]) => pattern.test(message));
    if (kind) {
      return kind;
    }
  }
  return null;
};
export const errorKind = (error: unknown) => classify(error)?.[0] ?? "other";
export const isTransient = (error: unknown) => classify(error)?.[2] === true;
// One 503 body for every handler, so clients retry on `retryable` (with Retry-After: 1).
export const UNAVAILABLE = {
  error: "Temporarily unavailable, retry",
  retryable: true,
} as const;
export const isUniqueViolation = (error: unknown) => {
  const messages = [
    error instanceof Error ? error.message : "",
    error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : "",
  ];
  return messages.some((message) => /UNIQUE constraint failed/iu.test(message));
};

// Bounded retry with jittered backoff for idempotent work only (reads, keyed creates, guarded updates).
const RETRY_ATTEMPTS = 3;
const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- Workers have no promise-based timer.
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
export const withRetry = async <T>(
  run: () => Promise<T>,
  onRetry?: (attempt: number) => void,
  attempt = 1
): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (attempt >= RETRY_ATTEMPTS || !isTransient(error)) {
      throw error;
    }
    onRetry?.(attempt);
    await sleep(20 * 2 ** attempt + Math.random() * 20);
    return withRetry(run, onRetry, attempt + 1);
  }
};

// Stable fingerprint of a parsed request body, so a reused Idempotency-Key with a different body is caught.
export const fingerprint = async (body: Record<string, unknown>) => {
  const canonical = JSON.stringify(
    Object.keys(body)
      .toSorted()
      .map((key) => [key, body[key] ?? null])
  );
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

type Field = string | number | boolean | null | undefined;
// One JSON line per domain event; Workers Logs indexes the fields for queries and alerts.
export const logEvent = (
  event: string,
  requestId: string | undefined,
  fields: Record<string, Field> = {}
) => {
  console.log(
    JSON.stringify({ event, requestId: requestId ?? "none", ...fields })
  );
};

interface Alert {
  check: string;
  severity: "warn" | "critical";
  count: number;
  detail: string;
  action: string;
}

// COUNT/MIN always return one row, so the null fallbacks below never fire on a healthy DB.
const healthRows = async (db: D1Database, day: string) => {
  const [overbooked, overdue, missed, issues, shortfalls, inventory] =
    await Promise.all([
      db
        .prepare(overbookedSql)
        .bind(day, HEALTH_HORIZON_DAYS)
        .first<{ days: number; firstDay: string | null }>(),
      db
        .prepare(
          "SELECT COUNT(*) AS n,MIN(end_date) AS oldest FROM rental_orders WHERE status='delivered' AND end_date<?1"
        )
        .bind(day)
        .first<{ n: number; oldest: string | null }>(),
      db
        .prepare(
          "SELECT COUNT(*) AS n,MIN(start_date) AS oldest FROM rental_orders WHERE status='booked' AND start_date<?1"
        )
        .bind(day)
        .first<{ n: number; oldest: string | null }>(),
      db
        .prepare(
          "SELECT COUNT(*) AS n,MIN(created_at) AS oldest FROM rental_order_issues WHERE status='open'"
        )
        .first<{ n: number; oldest: string | null }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM rental_order_issues WHERE status='open' AND reporter_id=?1 AND idempotency_key LIKE ?2||'%'`
        )
        .bind(SHORTFALL_REPORTER, SHORTFALL_KEY)
        .first<{ n: number }>(),
      db
        .prepare(
          "SELECT sku,total,updated_at AS updatedAt FROM inventory ORDER BY sku"
        )
        .all<{ sku: string; total: number | null; updatedAt: string }>(),
    ]);
  const zero = { n: 0, oldest: null };
  return {
    inventory: inventory.results,
    issues: issues ?? zero,
    missed: missed ?? zero,
    overbooked: overbooked ?? { days: 0, firstDay: null },
    overdue: overdue ?? zero,
    shortfalls: shortfalls?.n ?? 0,
  };
};

export const health = async (db: D1Database, now = new Date()) => {
  const day = today(now);
  const { overbooked, overdue, missed, issues, shortfalls, inventory } =
    await healthRows(db, day);
  const count = {
    missed: missed.n,
    open: issues.n,
    overbooked: overbooked.days,
    overdue: overdue.n,
  };
  const openIssueAgeHours = issues.oldest
    ? Math.floor((now.getTime() - Date.parse(issues.oldest)) / 3_600_000)
    : 0;
  const alerts = alertsFor({
    count,
    firstOverbookedDay: overbooked.firstDay,
    oldestMissed: missed.oldest,
    oldestOverdue: overdue.oldest,
    openIssueAgeHours,
  });
  return {
    status: overallStatus(alerts),
    checkedAt: now.toISOString(),
    today: day,
    overbookedDays: count.overbooked,
    firstOverbookedDay: overbooked.firstDay,
    overduePickups: count.overdue,
    missedDeliveries: count.missed,
    openIssues: count.open,
    oldestOpenIssueHours: openIssueAgeHours,
    openShortfalls: shortfalls,
    inventory,
    alerts,
  };
};

const overallStatus = (alerts: Alert[]) => {
  if (alerts.some((a) => a.severity === "critical")) {
    return "critical" as const;
  }
  return alerts.length > 0 ? ("warn" as const) : ("ok" as const);
};

// Each alert names the runbook section in ~/OpenBot/Shared/arkbins/qa/RUNBOOK.md.
const alertsFor = (s: {
  count: { overbooked: number; overdue: number; missed: number; open: number };
  firstOverbookedDay: string | null;
  oldestOverdue: string | null;
  oldestMissed: string | null;
  openIssueAgeHours: number;
}): Alert[] =>
  [
    {
      check: "overbooked_days",
      severity: "critical" as const,
      count: s.count.overbooked,
      detail: `Bookings exceed inventory on ${s.count.overbooked} day(s), first ${s.firstOverbookedDay}`,
      action:
        "Raise inventory if units were added, or contact and move the latest bookings on that day (runbook: Overbooked days)",
      firing: s.count.overbooked > 0,
    },
    {
      check: "overdue_pickups",
      severity: "warn" as const,
      count: s.count.overdue,
      detail: `${s.count.overdue} delivered order(s) past their end date, oldest ${s.oldestOverdue}`,
      action:
        "Schedule pickup or mark picked up with returned counts (runbook: Overdue pickups)",
      firing: s.count.overdue > 0,
    },
    {
      check: "missed_deliveries",
      severity: "warn" as const,
      count: s.count.missed,
      detail: `${s.count.missed} booked order(s) past their start date, oldest ${s.oldestMissed}`,
      action:
        "Mark delivered, or cancel with a reason (runbook: Missed deliveries)",
      firing: s.count.missed > 0,
    },
    {
      check: "stale_issues",
      severity: "warn" as const,
      count: s.count.open,
      detail: `Oldest open issue is ${s.openIssueAgeHours}h old`,
      action: "Triage open issues in admin (runbook: Issue queue)",
      firing: s.count.open > 0 && s.openIssueAgeHours >= OPEN_ISSUE_ALERT_HOURS,
    },
  ]
    .filter((a) => a.firing)
    .map(({ firing: _, ...alert }) => alert);

// Opens the shortfall issue for any picked-up order missing items that lacks one. Safe to run
// any number of times: the unique (reporter, key) index makes each insert happen once.
export const shortfallIssueSql = `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,description,idempotency_key,updated_by,request_id)
 SELECT lower(hex(randomblob(16))),o.id,'${SHORTFALL_REPORTER}','missing_tote',
 'Pickup shortfall: '||o.returned_totes||' of '||o.totes||' totes, '||o.returned_dollies||' of '||o.dollies||' dollies returned',
 '${SHORTFALL_KEY}'||o.id,?2,?3 FROM rental_orders o
 WHERE o.status='picked_up' AND (o.returned_totes<o.totes OR o.returned_dollies<o.dollies) AND (?1 IS NULL OR o.id=?1)
 AND NOT EXISTS (SELECT 1 FROM rental_order_issues i WHERE i.order_id=o.id AND i.reporter_id='${SHORTFALL_REPORTER}' AND i.idempotency_key='${SHORTFALL_KEY}'||o.id)
 ON CONFLICT DO NOTHING`;

export const reconcile = async (
  db: D1Database,
  actorId = "cron",
  requestId = "reconcile"
) => {
  const started = Date.now();
  const repaired = await withRetry(() =>
    db.prepare(shortfallIssueSql).bind(null, actorId, requestId).run()
  );
  const report = await withRetry(() => health(db));
  const result = {
    repairedShortfallIssues: repaired.meta.changes ?? 0,
    health: report,
  };
  await withRetry(() =>
    db
      .prepare(
        // Guarded on the request id, so a retried insert whose reply was lost writes one row.
        "INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) SELECT 'ops','reconcile','ran',?1,?2,?3 WHERE NOT EXISTS (SELECT 1 FROM audit_events WHERE entity='ops' AND entity_id='reconcile' AND request_id=?2)"
      )
      .bind(
        actorId,
        requestId,
        JSON.stringify({
          repaired: result.repairedShortfallIssues,
          status: report.status,
          alerts: report.alerts.map((a) => a.check),
        })
      )
      .run()
  );
  logEvent("ops.reconcile", requestId, {
    status: report.status,
    repaired: result.repairedShortfallIssues,
    overbookedDays: report.overbookedDays,
    overduePickups: report.overduePickups,
    missedDeliveries: report.missedDeliveries,
    openIssues: report.openIssues,
    latencyMs: Date.now() - started,
  });
  return result;
};
