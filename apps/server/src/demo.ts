import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { validator } from "hono/validator";
import { z } from "zod";

const FLEET_SIZE = 100;
const sizes = { mini: 10, apartment: 20, "small-home": 40, "large-home": 80 };
const customers = {
  Alex: {
    email: "alex@example.invalid",
    city: "Little Rock",
    address: "100 Demo Lane",
  },
  Sam: {
    email: "sam@example.invalid",
    city: "Fayetteville",
    address: "200 Sample Court",
  },
} as const;
const booking = z.strictObject({
  customer: z.enum(["Alex", "Sam"]),
  package: z.enum(["mini", "apartment", "small-home", "large-home"]),
  start: z.iso.date(),
});
const action = z.strictObject({ action: z.enum(["advance", "cancel"]) });
const next = {
  Booked: "Loaded",
  Loaded: "Delivered",
  Delivered: "Returned",
} as const;
interface Order {
  id: string;
  customer: "Alex" | "Sam";
  package: keyof typeof sizes;
  bins: number;
  start: string;
  end: string;
  status: keyof typeof next | "Cancelled" | "Returned";
}
// Each demo session has its own fleet. Count peak concurrent rentals over 14 days.
const capacity = `WITH RECURSIVE days(day) AS (
 SELECT ?1 UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < date(?1,'+13 days')
) SELECT ${FLEET_SIZE}-COALESCE(MAX(used),0) AS available FROM (
 SELECT day,SUM(bins) used FROM days JOIN orders ON start<=day AND end>day
 WHERE owner=?2 AND status IN ('Booked','Loaded','Delivered') GROUP BY day
)`;
const fields = "id,customer,package,bins,start,end,status";
const app = new Hono<{
  Bindings: { DB: D1Database; ORIGIN: string };
  Variables: { owner: string };
}>()
  .use("*", (c, n) =>
    cors({
      origin: c.env.ORIGIN,
      allowHeaders: ["Authorization", "Content-Type"],
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    })(c, n)
  )
  .get("/", (c) =>
    c.json({
      service: "arkbins-server",
      mode: "demo",
      payments: false,
      dispatch: false,
    })
  )
  .use("/api/*", async (c, n) => {
    c.header("Cache-Control", "private, no-store");
    const token = c.req
      .header("Authorization")
      ?.match(/^Bearer (?<key>[a-f0-9]{64})$/u)?.groups?.key;
    if (!token) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token)
    );
    c.set(
      "owner",
      Array.from(new Uint8Array(hash), (v) =>
        v.toString(16).padStart(2, "0")
      ).join("")
    );
    await n();
  })
  .get("/api/customers", (c) => c.json(customers))
  .get("/api/availability/:date", async (c) => {
    const date = c.req.param("date");
    if (!z.iso.date().safeParse(date).success) {
      return c.json({ error: "Invalid date" }, 400);
    }
    const available = await c.env.DB.prepare(capacity)
      .bind(date, c.get("owner"))
      .first<number>("available");
    return c.json({ available: available ?? 0 }, 200);
  })
  .get("/api/orders", async (c) => {
    const rows = await c.env.DB.prepare(
      `SELECT ${fields} FROM orders WHERE owner=? ORDER BY rowid DESC LIMIT 100`
    )
      .bind(c.get("owner"))
      .all<Order>();
    return c.json(
      rows.results.map((row) => ({ ...row, details: customers[row.customer] }))
    );
  })
  .post(
    "/api/orders",
    validator("json", (v: z.infer<typeof booking>, c) => {
      const result = booking.safeParse(v);
      if (
        !result.success ||
        result.data.start < new Date().toISOString().slice(0, 10) ||
        result.data.start > "9999-12-16"
      ) {
        return c.json({ error: "Invalid demo booking" }, 400);
      }
      return result.data;
    }),
    async (c) => {
      const b = c.req.valid("json");
      const row =
        await c.env.DB.prepare(`INSERT INTO orders(start,owner,id,customer,package,bins,end)
 SELECT ?1,?2,?3,?4,?5,?6,date(?1,'+14 days') WHERE ?6 <= (${capacity}) RETURNING ${fields}`)
          .bind(
            b.start,
            c.get("owner"),
            crypto.randomUUID(),
            b.customer,
            b.package,
            sizes[b.package]
          )
          .first<Order>();
      return row
        ? c.json(row, 201)
        : c.json({ error: "Insufficient bins" }, 409);
    }
  )
  .patch(
    "/api/orders/:id",
    validator("json", (v: z.infer<typeof action>, c) => {
      const result = action.safeParse(v);
      return result.success
        ? result.data
        : c.json({ error: "Invalid action" }, 400);
    }),
    async (c) => {
      const id = c.req.param("id");
      const owner = c.get("owner");
      const row = await c.env.DB.prepare(
        "SELECT status FROM orders WHERE owner=? AND id=?"
      )
        .bind(owner, id)
        .first<Order>();
      if (!row) {
        return c.json({ error: "Not found" }, 404);
      }
      let status: string | undefined = next[row.status as keyof typeof next];
      if (c.req.valid("json").action === "cancel") {
        status = row.status === "Booked" ? "Cancelled" : undefined;
      }
      if (!status) {
        return c.json({ error: "Invalid transition" }, 409);
      }
      const updated = await c.env.DB.prepare(
        `UPDATE orders SET status=? WHERE owner=? AND id=? AND status=? RETURNING ${fields}`
      )
        .bind(status, owner, id, row.status)
        .first<Order>();
      return updated
        ? c.json(updated, 200)
        : c.json({ error: "Refresh orders" }, 409);
    }
  );
export type AppType = typeof app;
export default app;
