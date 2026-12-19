// Load check: `bun test/scale.bench.ts`. Uses bun:sqlite through the D1 shim, so numbers show
// query-plan cost on the host machine, not Cloudflare D1 network latency.
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";

import { Hono } from "hono";

import { orders } from "../src/orders";
import type { OrdersEnv } from "../src/orders";

const SEEDED_ORDERS = Number(process.env.ORDERS ?? 20_000);
const SEEDED_USERS = 2000;
const RUNS = 300;
const DAY_MS = 86_400_000;

const db = new Database(":memory:");
db.exec(
  readFileSync(
    new URL(
      "../../../packages/infra/migrations/003_orders.sql",
      import.meta.url
    ),
    "utf-8"
  )
);
const day = (offset: number) =>
  new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const insert = db.prepare(
  `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,city,start_date,end_date,delivery_window,
 delivery_address,contact_phone,subtotal_cents,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
);
db.transaction(() => {
  for (let i = 0; i < SEEDED_ORDERS; i += 1) {
    // ~3 years of history (returned or cancelled). Future bookings go through the API below,
    // because the 100-tote fleet caps how many can be live at once.
    const start = -22 - (i % 1000);
    const status = i % 7 ? "picked_up" : "cancelled";
    insert.run(
      `seed-${i}`,
      `u-${i % SEEDED_USERS}`,
      "seed@example.test",
      "1br",
      1,
      1,
      1,
      "Searcy",
      day(start),
      day(start + 7),
      "10-12",
      "Seed",
      "501-555-0100",
      6900,
      status
    );
  }
})();

const d1 = {
  prepare: (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      all: () =>
        Promise.resolve({ results: db.query(sql).all(...(args as never[])) }),
      bind: (...values: unknown[]) => {
        args = values;
        return stmt;
      },
      first: (col?: string) => {
        const row = db.query(sql).get(...(args as never[])) as Record<
          string,
          unknown
        > | null;
        return Promise.resolve(row && col ? row[col] : row);
      },
    };
    return stmt;
  },
};
const env = { DB: d1, ORIGIN: "http://localhost:3001" };
const as = (user: OrdersEnv["Variables"]["user"]) =>
  new Hono<OrdersEnv>()
    .use("*", async (c, n) => {
      c.set("user", user);
      await n();
    })
    .route("/api", orders);
const customer = as({
  email: "c@example.test",
  id: "u-7",
  name: "C",
  role: "customer",
});
const admin = as({
  email: "a@example.test",
  id: "u-admin",
  name: "A",
  role: "admin",
});

const measure = async (
  label: string,
  fn: (i: number) => Response | Promise<Response>
) => {
  const times: number[] = [];
  const codes = new Map<number, number>();
  // Sequential on purpose: each sample is one request's latency.
  for (let i = 0; i < RUNS; i += 1) {
    const t = performance.now();
    // oxlint-disable-next-line no-await-in-loop
    const res = await fn(i);
    // oxlint-disable-next-line no-await-in-loop
    await res.arrayBuffer();
    times.push(performance.now() - t);
    codes.set(res.status, (codes.get(res.status) ?? 0) + 1);
  }
  times.sort((a, b) => a - b);
  const pct = (p: number) =>
    (times[Math.floor((times.length - 1) * p)] ?? 0).toFixed(2);
  console.log(
    `${label.padEnd(28)} p50 ${pct(0.5)}ms  p95 ${pct(0.95)}ms  p99 ${pct(0.99)}ms  ${JSON.stringify(Object.fromEntries(codes))}`
  );
};
const json = (body: unknown, method = "POST") => ({
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
  method,
});

console.log(
  `seeded ${SEEDED_ORDERS} orders, ${SEEDED_USERS} users, ${RUNS} runs each`
);
await measure("GET /orders (customer)", () =>
  customer.request("/api/orders", {}, env)
);
await measure("GET /orders (admin)", () =>
  admin.request("/api/orders", {}, env)
);
await measure("POST /quote", () =>
  customer.request(
    "/api/quote",
    json({ city: "Searcy", kit: "2br", weeks: 2 }),
    env
  )
);
await measure("POST /orders (20-tote fill)", (i) =>
  customer.request(
    "/api/orders",
    json({
      city: "Cabot",
      contactPhone: "501-555-0100",
      deliveryAddress: "100 Demo Lane",
      deliveryWindow: "08-10",
      kit: "1br",
      startDate: day(200 + (i % 100)),
      weeks: 1,
    }),
    env
  )
);
await measure("GET /availability 3wk", (i) =>
  customer.request(
    `/api/availability?start=${day(200 + (i % 100))}&weeks=3`,
    {},
    env
  )
);
await measure("POST /orders/:id/issues", (i) =>
  admin.request(
    `/api/orders/seed-${i}/issues`,
    json({ category: "other", description: "load test" }),
    env
  )
);
await measure("GET /issues (admin, open)", () =>
  admin.request("/api/issues?status=open", {}, env)
);
// Overbooking check: 20 simultaneous 20-tote bookings on one date; fleet is 100.
const burst = await Promise.all(
  Array.from({ length: 20 }, () =>
    customer.request(
      "/api/orders",
      json({
        city: "Beebe",
        contactPhone: "501-555-0100",
        deliveryAddress: "200 Sample Court",
        deliveryWindow: "12-14",
        kit: "1br",
        startDate: day(400),
        weeks: 2,
      }),
      env
    )
  )
);
const won = burst.filter((r) => r.status === 201).length;
console.log(
  `burst: 20 x 20-tote bookings -> ${won} booked, ${20 - won} rejected (409)`
);
