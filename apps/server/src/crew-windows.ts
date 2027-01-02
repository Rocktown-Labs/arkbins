// Crew time per delivery window. Every 2-hour window gives each crew WINDOW_MINUTES. A booking
// needs a drop-off on its start day and a pickup on its end day, both in the window it booked,
// and each stop takes service time that grows with its totes plus a drive allowance. So a Large
// Home Move uses about three times the crew time of a Mini Move, and a window closes when its
// crews are full, not after a fixed count of bookings. While crew_plan.crews is NULL there is no
// window limit, which is how bookings worked before this table.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import { capacitySql, withRetry } from "./order-ops";
import {
  availabilityQuery,
  bookingTimeError,
  can,
  kits,
  today,
  windows,
} from "./order-policy";
import type { DeliveryWindow, Role } from "./order-policy";
import { parse } from "./validation";

export const WINDOW_MINUTES = 120;
// ASSUME: stop times from the operations simulator (tools/ops-sim), not measured on real moves.
// Tune drive_minutes in crew_plan once real route times exist.
const DROP_BASE = 12;
const DROP_PER_TOTE = 0.2;
const PICKUP_BASE = 15;
const PICKUP_PER_TOTE = 0.35;

export const dropMinutes = (totes: number) => DROP_BASE + totes * DROP_PER_TOTE;
export const pickupMinutes = (totes: number) =>
  PICKUP_BASE + totes * PICKUP_PER_TOTE;

const crews = "(SELECT crews FROM crew_plan WHERE id=1)";
const drive = "(SELECT drive_minutes FROM crew_plan WHERE id=1)";
const dropSql = (totes: string) =>
  `(${DROP_BASE}+(${totes})*${DROP_PER_TOTE}+${drive})`;
const pickupSql = (totes: string) =>
  `(${PICKUP_BASE}+(${totes})*${PICKUP_PER_TOTE}+${drive})`;

// Crew minutes already taken in window `slot` on `day`. Arguments are SQL expressions. A booked
// order has its drop-off and its pickup ahead; a delivered one only its pickup. Checkout holds
// count like capacitySql counts them, so an unpaid checkout keeps its slot until it expires.
const loadSql = (
  day: string,
  slot: string,
  exclude = ""
) => `(SELECT COALESCE(SUM(
 CASE WHEN drop_day=${day} THEN ${dropSql("totes")} ELSE 0 END
 + CASE WHEN end_date=${day} THEN ${pickupSql("totes")} ELSE 0 END),0) FROM (
 SELECT CASE WHEN status='booked' THEN start_date END AS drop_day,end_date,totes FROM rental_orders
 WHERE delivery_window=${slot} AND status IN ('booked','delivered') AND (start_date=${day} OR end_date=${day})${exclude}
 UNION ALL
 SELECT p.start_date,p.end_date,p.totes FROM pending_orders p
 WHERE p.delivery_window=${slot} AND p.status='pending' AND (p.start_date=${day} OR p.end_date=${day})
 AND (p.stripe_checkout_session_id IS NOT NULL OR p.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
 AND NOT EXISTS (SELECT 1 FROM rental_orders o WHERE o.pending_order_id=p.id)))`;

/**
 * SQL that is true when a new booking of `totes` fits its window on both the start and end day.
 * Arguments are SQL expressions, so the check runs in the same statement as the insert.
 */
export const crewFitsSql = (
  start: string,
  end: string,
  slot: string,
  totes: string,
  // SQL expression for an order to leave out, so a reschedule doesn't count its own stops.
  except?: string
) => {
  const exclude = except ? ` AND id<>${except}` : "";
  return `(${crews} IS NULL OR (
 ${loadSql(start, slot, exclude)}+${dropSql(totes)}<=${crews}*${WINDOW_MINUTES}
 AND ${loadSql(end, slot, exclude)}+${pickupSql(totes)}<=${crews}*${WINDOW_MINUTES}))`;
};

const endOf = "date(?1,'+'||?2||' days')";

/** Each window and whether a booking of `totes` starting `start` for `days` still fits it. */
export const windowsOpen = async (
  db: D1Database,
  start: string,
  days: number,
  totes: number
) => {
  const fits = db.prepare(
    `SELECT ${crewFitsSql("?1", endOf, "?3", "?4")} AS fits`
  );
  const rows = await db.batch<{ fits: number }>(
    windows.map((slot) => fits.bind(start, days, slot, totes))
  );
  return windows.map((slot, i) => ({
    window: slot,
    open: rows[i]?.results[0]?.fits === 1,
  }));
};

// Most days the booking calendar asks about at once: six weeks covers any month grid.
export const MAX_CALENDAR_DAYS = 42;

type DayReason = "past" | "totes" | "dollies" | "donation" | "crew";
interface DayRow {
  freeTotes: number;
  freeDollies: number;
  freeDonationTotes: number | null;
  [slot: `w${number}`]: number;
}

// Free equipment over the whole rental, and which windows still have crew time, for one start
// date. ?1 start, ?2 rental days, ?3 totes.
const daySql = `SELECT cap.freeTotes AS freeTotes,cap.freeDollies AS freeDollies,
 cap.freeDonationTotes AS freeDonationTotes,${windows
   .map((slot, i) => `${crewFitsSql("?1", endOf, `'${slot}'`, "?3")} AS w${i}`)
   .join(",")} FROM (${capacitySql}) cap`;

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const dayReason = (
  row: DayRow | undefined,
  need: { totes: number; dollies: number },
  openWindows: number
): DayReason | null => {
  if ((row?.freeTotes ?? 0) < need.totes) {
    return "totes";
  }
  if ((row?.freeDollies ?? 0) < need.dollies) {
    return "dollies";
  }
  if (
    row?.freeDonationTotes !== null &&
    row?.freeDonationTotes !== undefined &&
    row.freeDonationTotes < 1
  ) {
    return "donation";
  }
  return openWindows ? null : "crew";
};

/**
 * Whether a kit can start on each of `count` days from `from`, with the reason a day is closed
 * and the windows still open. One batch, one statement per day.
 */
export const calendarDays = async (
  db: D1Database,
  input: { from: string; count: number; days: number; kit: keyof typeof kits },
  now = new Date()
) => {
  const need = kits[input.kit];
  const dates = Array.from({ length: input.count }, (_, i) =>
    addDays(input.from, i)
  );
  const first = today(now);
  const live = dates.filter((date) => date >= first);
  const statement = db.prepare(daySql);
  const rows = live.length
    ? await db.batch<DayRow>(
        live.map((date) => statement.bind(date, input.days, need.totes))
      )
    : [];
  const byDate = new Map(
    live.map((date, i) => [date, rows[i]?.results[0]] as const)
  );
  return dates.map((date) => {
    if (date < first) {
      return { date, open: false, reason: "past" as DayReason, windows: [] };
    }
    const row = byDate.get(date);
    const open = windows.filter(
      (slot, i) => row?.[`w${i}`] === 1 && !bookingTimeError(date, slot, now)
    );
    const timeLeft = windows.some((slot) => !bookingTimeError(date, slot, now));
    const reason = timeLeft ? dayReason(row, need, open.length) : "past";
    return {
      date,
      open: reason === null,
      reason,
      windows: reason === null ? open : [],
    };
  });
};

export const windowFull = async (
  db: D1Database,
  input: { startDate: string; days: number; deliveryWindow: DeliveryWindow },
  totes: number
) => {
  const row = await db
    .prepare(`SELECT ${crewFitsSql("?1", endOf, "?3", "?4")} AS fits`)
    .bind(input.startDate, input.days, input.deliveryWindow, totes)
    .first<number>("fits");
  return row !== 1;
};

export const windowFullError = (window: DeliveryWindow) => ({
  error: `Our crews are fully booked for the ${window.replace("-", ":00 to ")}:00 window. Pick another time.`,
  code: "window_full",
});

const crewPlanInput = z.strictObject({
  crews: z.int().min(1).max(100).nullable(),
  driveMinutes: z.int().min(0).max(180).optional(),
});

const kitQuery = z.object({
  kit: z.enum(Object.keys(kits) as [string, ...string[]]),
});

const calendarCount = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_CALENDAR_DAYS)
  .default(MAX_CALENDAR_DAYS);

interface CrewEnv {
  Bindings: { DB: D1Database };
  Variables: {
    user: { id: string; email: string; name: string; role: Role };
    requestId: string;
  };
}

// Mounted ahead of the orders router, so the user check that router does is repeated here.
const staff = (user: CrewEnv["Variables"]["user"] | undefined) =>
  user?.role === "admin" && can(user.role, { inventory: ["adjust"] });

const readPlan = (db: D1Database) =>
  db
    .prepare(
      "SELECT crews,drive_minutes AS driveMinutes,updated_at AS updatedAt FROM crew_plan WHERE id=1"
    )
    .first<{ crews: number | null; driveMinutes: number; updatedAt: string }>();

export const crewWindows = new Hono<CrewEnv>()
  // Public, like /availability: which windows a kit can still book on a start date.
  .get("/availability/windows", async (c) => {
    const length = availabilityQuery.safeParse({
      start: c.req.query("start"),
      weeks: c.req.query("weeks"),
      days: c.req.query("days"),
    });
    const kit = kitQuery.safeParse({ kit: c.req.query("kit") });
    if (!(length.success && kit.success)) {
      return c.json({ error: "Invalid availability query" }, 400);
    }
    const { totes } = kits[kit.data.kit as keyof typeof kits];
    const open = await withRetry(() =>
      windowsOpen(c.env.DB, length.data.start, length.data.days, totes)
    );
    return c.json({ windows: open }, 200);
  })
  // Public: which start dates a kit can still book, so the calendar greys out full days.
  .get("/availability/days", async (c) => {
    const length = availabilityQuery.safeParse({
      start: c.req.query("from"),
      weeks: c.req.query("weeks"),
      days: c.req.query("days"),
    });
    const kit = kitQuery.safeParse({ kit: c.req.query("kit") });
    const count = calendarCount.safeParse(c.req.query("count"));
    if (!(length.success && kit.success && count.success)) {
      return c.json({ error: "Invalid availability query" }, 400);
    }
    const days = await withRetry(() =>
      calendarDays(c.env.DB, {
        from: length.data.start,
        count: count.data,
        days: length.data.days,
        kit: kit.data.kit as keyof typeof kits,
      })
    );
    return c.json({ days }, 200);
  })
  .get("/admin/crew-plan", async (c) => {
    if (!staff(c.var.user)) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const plan = await withRetry(() => readPlan(c.env.DB));
    return c.json({ plan, windowMinutes: WINDOW_MINUTES }, 200);
  })
  .patch(
    "/admin/crew-plan",
    validator("json", parse(crewPlanInput, "Invalid crew plan")),
    async (c) => {
      const { user } = c.var;
      if (!staff(user)) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const body = c.req.valid("json");
      await withRetry(() =>
        c.env.DB.prepare(
          `UPDATE crew_plan SET crews=?1,drive_minutes=COALESCE(?2,drive_minutes),updated_by=?3,
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1`
        )
          .bind(body.crews, body.driveMinutes ?? null, user.id)
          .run()
      );
      const plan = await withRetry(() => readPlan(c.env.DB));
      return c.json({ plan, windowMinutes: WINDOW_MINUTES }, 200);
    }
  );
