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

import { withRetry } from "./order-ops";
import { availabilityQuery, can, kits, windows } from "./order-policy";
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
const loadSql = (day: string, slot: string) => `(SELECT COALESCE(SUM(
 CASE WHEN drop_day=${day} THEN ${dropSql("totes")} ELSE 0 END
 + CASE WHEN end_date=${day} THEN ${pickupSql("totes")} ELSE 0 END),0) FROM (
 SELECT CASE WHEN status='booked' THEN start_date END AS drop_day,end_date,totes FROM rental_orders
 WHERE delivery_window=${slot} AND status IN ('booked','delivered') AND (start_date=${day} OR end_date=${day})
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
  totes: string
) => `(${crews} IS NULL OR (
 ${loadSql(start, slot)}+${dropSql(totes)}<=${crews}*${WINDOW_MINUTES}
 AND ${loadSql(end, slot)}+${pickupSql(totes)}<=${crews}*${WINDOW_MINUTES}))`;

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
