// Admin view of the test-stage email outbox (migration 022). Mounted inside the orders router, so
// /admin/* has already passed the admin check. Outside local and pr-* stages it answers 404.
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import { isOutboxStage } from "./email";
import type { OrdersEnv } from "./orders";
import { syncRentalTimeline } from "./rental-timeline";
import { parse } from "./validation";

export interface OutboxEmail {
  id: string;
  to: string;
  subject: string;
  text: string;
  provider: string;
  delivered: boolean;
  createdAt: string;
}

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

const limitFrom = (value?: string) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
};

const clockInput = z.strictObject({ days: z.int().min(1).max(30) });

export const outbox = new Hono<OrdersEnv>()
  // Test-copy clock: "move time forward" by pulling every simulated (sandbox) order's dates back
  // N days, so delivery day, pickup and late fees can be role-played without waiting. Real
  // orders are never touched, and outside local and pr-* stages it answers 404.
  .post(
    "/admin/test-clock",
    validator("json", parse(clockInput, "Days must be 1 to 30")),
    async (c) => {
      if (!isOutboxStage(c.env.ARKBINS_STAGE)) {
        return c.json({ error: "Not found" }, 404);
      }
      if (c.var.user.role !== "admin") {
        return c.json({ error: "Admins only" }, 403);
      }
      const { days } = c.req.valid("json");
      const { results } = await c.env.DB.prepare(
        `UPDATE rental_orders SET start_date=date(start_date,'-'||?1||' days'),end_date=date(end_date,'-'||?1||' days'),
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_by=?2,request_id=?3
 WHERE simulated=1 AND status IN ('booked','delivered') RETURNING id`
      )
        .bind(days, c.var.user.id, c.var.requestId ?? null)
        .all<{ id: string }>();
      const ids = results.map((row) => row.id);
      // Reminders and pickup notices that are now due go out right away.
      await Promise.all(ids.map((id) => syncRentalTimeline(c.env, id)));
      return c.json({ shifted: ids.length, days }, 200);
    }
  )
  .get("/admin/outbox", async (c) => {
    if (!isOutboxStage(c.env.ARKBINS_STAGE)) {
      return c.json({ error: "Not found" }, 404);
    }
    const to = c.req.query("to")?.trim().toLowerCase();
    const limit = limitFrom(c.req.query("limit"));
    const { results } = await c.env.DB.prepare(
      `SELECT id,to_address AS "to",subject,body_text AS text,provider,delivered,created_at AS createdAt
 FROM email_outbox WHERE (?1 IS NULL OR lower(to_address)=?1) ORDER BY created_at DESC LIMIT ?2`
    )
      .bind(to || null, limit)
      .all<Omit<OutboxEmail, "delivered"> & { delivered: number }>();
    const emails: OutboxEmail[] = results.map((row) => ({
      ...row,
      delivered: row.delivered === 1,
    }));
    return c.json({ emails }, 200);
  });

// Role-play testers use test accounts on the reserved example.invalid domain (password sign-in on
// test stages, see auth.ts). They cannot receive mail, so on test stages their own emails are
// readable here without signing in. Any other address, and every non-test stage, answers 404.
export const TESTER_DOMAIN = "@example.invalid";
const TESTER_ADDRESS = /^[a-z0-9][a-z0-9.-]{0,40}@example\.invalid$/u;
const TESTER_LIMIT = 10;

export const isTesterAddress = (email: string) =>
  TESTER_ADDRESS.test(email.trim().toLowerCase());

// ops-* and crew-* testers act as staff, so the admin and crew screens can be role-played.
export const isTesterStaff = (stage: string | undefined, email: string) =>
  isOutboxStage(stage) &&
  isTesterAddress(email) &&
  /^(?:ops|crew)[a-z0-9.-]*@/u.test(email.trim().toLowerCase());

/** The staff role a tester login plays on a test copy: ops-* run operations, crew-* drive. */
export const testerRole = (stage: string | undefined, email: string) => {
  if (!isTesterStaff(stage, email)) {
    return null;
  }
  return email.trim().toLowerCase().startsWith("crew") ? "crew" : "admin";
};

export const testerInbox = new Hono<{
  Bindings: Pick<OrdersEnv["Bindings"], "ARKBINS_STAGE" | "DB">;
}>().get("/api/test-inbox", async (c) => {
  const to = c.req.query("to")?.trim().toLowerCase() ?? "";
  if (!(isOutboxStage(c.env.ARKBINS_STAGE) && isTesterAddress(to))) {
    return c.json({ error: "Not found" }, 404);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT id,subject,body_text AS text,created_at AS createdAt FROM email_outbox
 WHERE lower(to_address)=?1 ORDER BY created_at DESC LIMIT ?2`
  )
    .bind(to, TESTER_LIMIT)
    .all<{ id: string; subject: string; text: string; createdAt: string }>();
  return c.json({ emails: results }, 200);
});
