import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

export interface OrdersEnv {
  Bindings: { DB: D1Database; ORIGIN: string };
  Variables: {
    user: {
      id: string;
      email: string;
      name: string;
      role: "customer" | "admin";
    };
  };
}

// Launch fleet: 100 HDX 27-gal totes (research-pack.md). Red-lid donation totes are tracked separately.
const FLEET_TOTES = 100;
// Longest rental is 3 weeks, so only booked orders starting within 21 days before a date can overlap it.
const MAX_DAYS = 21;
const kits = {
  "1br": {
    name: "1-Bedroom / Dorm Kit",
    totes: 20,
    dollies: 1,
    priceCents: { 1: 6900, 2: 8900, 3: 10_900 },
  },
  "2br": {
    name: "2-Bedroom Home Kit",
    totes: 35,
    dollies: 1,
    priceCents: { 1: 9900, 2: 11_900, 3: 14_900 },
  },
  "3br": {
    name: "3-Bedroom House Kit",
    totes: 55,
    dollies: 2,
    priceCents: { 1: 13_900, 2: 16_900, 3: 19_900 },
  },
  "4br": {
    name: "4-Bedroom+ Big Move",
    totes: 75,
    dollies: 2,
    priceCents: { 1: 17_900, 2: 21_900, 3: 25_900 },
  },
} as const;
const cities = [
  "Searcy",
  "Beebe",
  "Cabot",
  "Conway",
  "Little Rock",
  "Jonesboro",
] as const;
const windows = ["08-10", "10-12", "12-14", "14-16", "16-18"] as const;
// Only Searcy's combined rate is verified (B1 spec §6.3: 10.25% sales + 1% short-term rental).
// Other cities are destination-sourced and get tax at confirmation, never a guessed rate.
const taxRateBps: Partial<Record<(typeof cities)[number], number>> = {
  Searcy: 1125,
};
const statuses = ["booked", "delivered", "picked_up", "cancelled"] as const;
const next = { booked: "delivered", delivered: "picked_up" } as const;

const kit = z.enum(["1br", "2br", "3br", "4br"]);
const weeks = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const city = z.enum(cities);
const quoteInput = z.strictObject({ kit, weeks, city });
const orderInput = z.strictObject({
  kit,
  weeks,
  city,
  startDate: z.iso.date(),
  deliveryWindow: z.enum(windows),
  deliveryAddress: z.string().trim().min(5).max(200),
  pickupAddress: z.string().trim().min(5).max(200).optional(),
  contactPhone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s().-]{7,20}$/u),
  notes: z.string().trim().max(500).optional(),
});
const actionInput = z.strictObject({ action: z.enum(["advance", "cancel"]) });
const availabilityQuery = z.object({
  start: z.iso.date(),
  weeks: z.coerce.number().pipe(weeks),
});
const listQuery = z.object({ status: z.enum(statuses).optional() });
const issueCategories = [
  "missing_tote",
  "damaged_tote",
  "delivery",
  "pickup",
  "billing",
  "other",
] as const;
const issueInput = z.strictObject({
  category: z.enum(issueCategories),
  // Matches printed QR stickers: BIN-042, DON-01.
  binCode: z
    .string()
    .regex(/^(?:BIN-\d{3}|DON-\d{2})$/u)
    .optional(),
  description: z.string().trim().min(3).max(1000),
});
const issueAction = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("resolve"),
    resolution: z.string().trim().min(3).max(1000),
  }),
  z.strictObject({ action: z.literal("reopen") }),
]);
const issueQuery = z.object({
  status: z.enum(["open", "resolved"]).optional(),
});
const issueColumns = `id,order_id AS orderId,reporter_id AS reporterId,category,bin_code AS binCode,description,status,
resolution,resolved_by AS resolvedBy,resolved_at AS resolvedAt,created_at AS createdAt`;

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

const quote = (input: z.infer<typeof quoteInput>) => {
  const k = kits[input.kit];
  const subtotalCents = k.priceCents[input.weeks];
  const rate = taxRateBps[input.city] ?? null;
  const taxCents =
    rate === null ? null : Math.round((subtotalCents * rate) / 10_000);
  return {
    kit: input.kit,
    weeks: input.weeks,
    city: input.city,
    totes: k.totes,
    dollies: k.dollies,
    donationTotes: 1,
    subtotalCents,
    taxRateBps: rate,
    taxCents,
    totalCents: taxCents === null ? null : subtotalCents + taxCents,
  };
};
type Quote = ReturnType<typeof quote>;

// Totes free on the busiest day of [?1, ?1 + ?2 days). Returned (picked_up) and cancelled totes are free.
// Booked orders hold totes from start_date until end_date. Delivered orders hold them until an
// admin marks them picked_up, even when overdue, so late returns never free totes early.
const freeTotes = `WITH RECURSIVE days(day) AS (
 SELECT ?1 UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < date(?1,'+'||(?2-1)||' days')
), live AS MATERIALIZED (
 SELECT start_date,end_date,totes,status FROM rental_orders
 WHERE (status='booked' AND start_date>date(?1,'-${MAX_DAYS} days') AND start_date<date(?1,'+'||?2||' days'))
 OR (status='delivered' AND start_date<date(?1,'+'||?2||' days'))
) SELECT ${FLEET_TOTES}-COALESCE(MAX(used),0) AS free FROM (
 SELECT day,SUM(totes) used FROM days JOIN live
 ON start_date<=day AND (end_date>day OR status='delivered') GROUP BY day
)`;
const columns = `id,user_id AS userId,email,kit,weeks,totes,dollies,donation_totes AS donationTotes,city,
start_date AS startDate,end_date AS endDate,delivery_window AS deliveryWindow,delivery_address AS deliveryAddress,
pickup_address AS pickupAddress,contact_phone AS contactPhone,notes,subtotal_cents AS subtotalCents,
tax_rate_bps AS taxRateBps,tax_cents AS taxCents,total_cents AS totalCents,status,created_at AS createdAt,updated_at AS updatedAt`;

export type Order = Omit<Quote, "city"> & {
  id: string;
  userId: string;
  email: string;
  city: (typeof cities)[number];
  startDate: string;
  endDate: string;
  deliveryWindow: (typeof windows)[number];
  deliveryAddress: string;
  pickupAddress: string | null;
  contactPhone: string;
  notes: string | null;
  status: (typeof statuses)[number];
  createdAt: string;
  updatedAt: string;
};

const parse =
  <T extends z.ZodType>(schema: T, message: string) =>
  (value: unknown, c: { json: (b: object, s: 400) => Response }) => {
    const result = schema.safeParse(value);
    return result.success
      ? (result.data as z.infer<T>)
      : c.json({ error: message, issues: z.flattenError(result.error) }, 400);
  };

const nextStatus = (
  current: Order["status"],
  action: "advance" | "cancel"
): Order["status"] | undefined => {
  if (action === "cancel") {
    return current === "booked" ? "cancelled" : undefined;
  }
  return next[current as keyof typeof next];
};

// The fleet runs on Arkansas time; a UTC date would reject same-day bookings after ~6pm.
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );

export const orders = new Hono<OrdersEnv>()
  .use("*", async (c, n) => {
    if (!c.var.user) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    c.header("Cache-Control", "private, no-store");
    await n();
  })
  .get("/catalog", (c) =>
    c.json({ kits, cities, windows, fleetTotes: FLEET_TOTES }, 200)
  )
  .get(
    "/availability",
    validator("query", parse(availabilityQuery, "Invalid availability query")),
    async (c) => {
      const q = c.req.valid("query");
      const free = await c.env.DB.prepare(freeTotes)
        .bind(q.start, q.weeks * 7)
        .first<number>("free");
      return c.json({ availableTotes: free ?? 0 }, 200);
    }
  )
  .post("/quote", validator("json", parse(quoteInput, "Invalid quote")), (c) =>
    c.json(quote(c.req.valid("json")), 200)
  )
  .get(
    "/orders",
    validator("query", parse(listQuery, "Invalid status")),
    async (c) => {
      const { user } = c.var;
      const { status } = c.req.valid("query");
      const where: string[] = [];
      const binds: string[] = [];
      if (user.role !== "admin") {
        where.push("user_id=?");
        binds.push(user.id);
      }
      if (status) {
        where.push("status=?");
        binds.push(status);
      }
      const rows = await c.env.DB.prepare(
        `SELECT ${columns} FROM rental_orders ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT 100`
      )
        .bind(...binds)
        .all<Order>();
      return c.json(rows.results, 200);
    }
  )
  .get("/orders/:id", async (c) => {
    const { user } = c.var;
    const row = await c.env.DB.prepare(
      `SELECT ${columns} FROM rental_orders WHERE id=?1 AND (?2 OR user_id=?3)`
    )
      .bind(c.req.param("id"), user.role === "admin" ? 1 : 0, user.id)
      .first<Order>();
    return row ? c.json(row, 200) : c.json({ error: "Not found" }, 404);
  })
  .post(
    "/orders",
    validator("json", parse(orderInput, "Invalid order")),
    async (c) => {
      const b = c.req.valid("json");
      if (b.startDate < today() || b.startDate > "9999-12-01") {
        return c.json({ error: "Start date must be today or later" }, 400);
      }
      const { user } = c.var;
      const q = quote(b);
      // Capacity check and insert run as one statement, so two bookings cannot both take the last totes.
      const row = await c.env.DB.prepare(
        `INSERT INTO rental_orders(start_date,end_date,id,user_id,email,kit,weeks,totes,dollies,city,delivery_window,
 delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents)
 SELECT ?1,date(?1,'+'||?2||' days'),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19
 WHERE ?8 <= (${freeTotes}) RETURNING ${columns}`
      )
        .bind(
          b.startDate,
          b.weeks * 7,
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
          q.subtotalCents,
          q.taxRateBps,
          q.taxCents,
          q.totalCents
        )
        .first<Order>();
      return row
        ? c.json(row, 201)
        : c.json({ error: "Insufficient totes" }, 409);
    }
  )
  .patch(
    "/orders/:id",
    validator("json", parse(actionInput, "Invalid action")),
    async (c) => {
      const { user } = c.var;
      const id = c.req.param("id");
      const isAdmin = user.role === "admin";
      const row = await c.env.DB.prepare(
        "SELECT status FROM rental_orders WHERE id=?1 AND (?2 OR user_id=?3)"
      )
        .bind(id, isAdmin ? 1 : 0, user.id)
        .first<Pick<Order, "status">>();
      if (!row) {
        return c.json({ error: "Not found" }, 404);
      }
      const { action } = c.req.valid("json");
      if (action === "advance" && !isAdmin) {
        return c.json({ error: "Admins only" }, 403);
      }
      const status = nextStatus(row.status, action);
      if (!status) {
        return c.json({ error: "Invalid transition" }, 409);
      }
      const updated = await c.env.DB.prepare(
        `UPDATE rental_orders SET status=?1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE id=?2 AND status=?3 RETURNING ${columns}`
      )
        .bind(status, id, row.status)
        .first<Order>();
      return updated
        ? c.json(updated, 200)
        : c.json({ error: "Order changed, refresh" }, 409);
    }
  )
  .post(
    "/orders/:id/issues",
    validator("json", parse(issueInput, "Invalid issue")),
    async (c) => {
      const { user } = c.var;
      const b = c.req.valid("json");
      // Insert only when the caller can see the order; no row means 404.
      const row = await c.env.DB.prepare(
        `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,bin_code,description)
 SELECT ?1,id,?2,?3,?4,?5 FROM rental_orders WHERE id=?6 AND (?7 OR user_id=?2) RETURNING ${issueColumns}`
      )
        .bind(
          crypto.randomUUID(),
          user.id,
          b.category,
          b.binCode ?? null,
          b.description,
          c.req.param("id"),
          user.role === "admin" ? 1 : 0
        )
        .first<Issue>();
      return row ? c.json(row, 201) : c.json({ error: "Not found" }, 404);
    }
  )
  .get("/orders/:id/issues", async (c) => {
    const { user } = c.var;
    const rows = await c.env.DB.prepare(
      `SELECT ${issueColumns} FROM rental_order_issues WHERE order_id=?1 AND EXISTS
 (SELECT 1 FROM rental_orders o WHERE o.id=?1 AND (?2 OR o.user_id=?3)) ORDER BY created_at DESC LIMIT 100`
    )
      .bind(c.req.param("id"), user.role === "admin" ? 1 : 0, user.id)
      .all<Issue>();
    return c.json(rows.results, 200);
  })
  .get(
    "/issues",
    validator("query", parse(issueQuery, "Invalid status")),
    async (c) => {
      const { user } = c.var;
      const { status } = c.req.valid("query");
      const rows = await c.env.DB.prepare(
        `SELECT ${issueColumns} FROM rental_order_issues i WHERE (?1 OR EXISTS
 (SELECT 1 FROM rental_orders o WHERE o.id=i.order_id AND o.user_id=?2)) AND (?3 IS NULL OR status=?3)
 ORDER BY created_at DESC LIMIT 100`
      )
        .bind(user.role === "admin" ? 1 : 0, user.id, status ?? null)
        .all<Issue>();
      return c.json(rows.results, 200);
    }
  )
  .patch(
    "/issues/:id",
    validator("json", parse(issueAction, "Invalid issue action")),
    async (c) => {
      const { user } = c.var;
      if (user.role !== "admin") {
        return c.json({ error: "Admins only" }, 403);
      }
      const b = c.req.valid("json");
      const resolve = b.action === "resolve";
      const row = await c.env.DB.prepare(
        `UPDATE rental_order_issues SET status=?1,resolution=?2,resolved_by=?3,
 resolved_at=CASE WHEN ?1='resolved' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END
 WHERE id=?4 AND status=?5 RETURNING ${issueColumns}`
      )
        .bind(
          resolve ? "resolved" : "open",
          resolve ? b.resolution : null,
          resolve ? user.id : null,
          c.req.param("id"),
          resolve ? "open" : "resolved"
        )
        .first<Issue>();
      if (row) {
        return c.json(row, 200);
      }
      const exists = await c.env.DB.prepare(
        "SELECT 1 AS one FROM rental_order_issues WHERE id=?"
      )
        .bind(c.req.param("id"))
        .first<number>("one");
      return exists
        ? c.json({ error: "Invalid transition" }, 409)
        : c.json({ error: "Not found" }, 404);
    }
  );
