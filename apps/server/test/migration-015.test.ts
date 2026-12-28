import { afterAll, beforeAll, describe, expect, test } from "bun:test";
// Migration 015 widens the weeks CHECK to 1-4 by rebuilding rental_orders, pending_orders and
// every table that hangs off rental_orders, on a populated local D1 (Miniflare, foreign keys
// on, as in production). Every row, index and trigger must survive, and no audit or fleet
// events may be written by the copy.
import { readdirSync, readFileSync } from "node:fs";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { statements, HOOK_TIMEOUT_MS } from "./harness";

const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
const FILES = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();
const BEFORE = FILES.filter((file) => file < "015");
const M015 = FILES.find((file) => file.startsWith("015_"));
const TABLES = [
  "rental_orders",
  "pending_orders",
  "rental_order_issues",
  "move_setups",
  "order_helpers",
  "order_dispatch",
  "order_bins",
  "bin_photos",
] as const;

let mf: Miniflare;
let db: D1Database;

const apply = async (file: string) => {
  const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
  for (const statement of statements(sql)) {
    // oxlint-disable-next-line no-await-in-loop
    await db.prepare(statement).run();
  }
};
const all = async <T = Record<string, unknown>>(sql: string) => {
  const { results } = await db.prepare(sql).all<T>();
  return results;
};
const run = (sql: string) => db.prepare(sql).run();
// Table, index and trigger definitions on the rebuilt tables, keyed by name.
const objects = async () => {
  const rows = await all<{ name: string; sql: string; type: string }>(
    `SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL
       AND tbl_name IN (${TABLES.map((t) => `'${t}'`).join(",")})`
  );
  return Object.fromEntries(
    rows.map((o) => [
      `${o.type}:${o.name}`,
      o.sql
        .replaceAll(/\s+/gu, " ")
        .replace("BETWEEN 1 AND 4", "BETWEEN 1 AND 3")
        .trim(),
    ])
  );
};

const order = (id: string, status: string, weeks = 2, end = "2026-12-15") =>
  `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,city,start_date,end_date,
   delivery_window,delivery_address,contact_phone,subtotal_cents,tax_rate_bps,tax_cents,total_cents,
   status,idempotency_key,request_id)
   VALUES ('${id}','u-${id}','${id}@example.invalid','2br',${weeks},20,2,'Searcy','2026-12-01','${end}',
   '10-12','1 Main St, Searcy','501-555-0100',19900,1125,2239,22139,'${status}','key-${id}','req-${id}')`;

const seed = async () => {
  await db.batch(
    [
      order("o-booked", "booked"),
      order("o-delivered", "delivered"),
      order("o-picked", "picked_up", 3, "2026-12-22"),
      order("o-cancelled", "cancelled"),
      `UPDATE rental_orders SET returned_totes=18,returned_dollies=2,late_days=3,late_reason='customer',
       late_fee_cents=4999,pending_order_id='pend-paid' WHERE id='o-picked'`,
      `INSERT INTO move_setups(order_id,setup) VALUES ('o-booked','{"rooms":["Kitchen"]}')`,
      `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,bin_code,description,
       idempotency_key,request_id) VALUES
       ('i-1','o-delivered','u-o-delivered','damaged_tote','BIN-004','Cracked lid','ik-1','req-i1')`,
      `INSERT INTO fleet_units(code,created_by) VALUES ('BIN-004','admin')`,
      `INSERT INTO order_bins(order_id,code,label,room,added_by) VALUES
       ('o-delivered','BIN-004','Pots','Kitchen','u-o-delivered'),
       ('o-delivered','DON-01',NULL,NULL,'u-o-delivered')`,
      `INSERT INTO bin_photos(id,order_id,code,object_key,content_type,bytes,added_by) VALUES
       ('ph-1','o-delivered','BIN-004','photos/ph-1.jpg','image/jpeg',1200,'u-o-delivered')`,
      `INSERT INTO order_helpers(id,order_id,name,contact,token_hash,created_by) VALUES
       ('h-1','o-delivered','Kim','kim@example.invalid','hash-1','u-o-delivered')`,
      `INSERT INTO staff(id,name,created_by) VALUES ('s-1','Driver One','admin')`,
      `INSERT INTO order_dispatch(order_id,driver_id,loaded_at) VALUES ('o-delivered','s-1','2026-12-01T08:00:00.000Z')`,
      `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,city,start_date,end_date,
       delivery_window,delivery_address,contact_phone,subtotal_cents,amount_cents,status,
       stripe_checkout_session_id,idempotency_key,rental_order_id)
       VALUES
       ('pend-open','g@example.invalid','1br',1,10,1,'Conway','2026-12-20','2026-12-27','08-10',
        '2 Oak St, Conway','501-555-0101',8000,8000,'pending','cs_1','pk-1',NULL),
       ('pend-paid','p@example.invalid','2br',3,20,2,'Searcy','2026-12-01','2026-12-22','10-12',
        '1 Main St, Searcy','501-555-0100',24899,27700,'paid','cs_2','pk-2','o-picked')`,
    ].map((sql) => db.prepare(sql))
  );
};

const snapshot = async () => ({
  audits: await all("SELECT * FROM audit_events ORDER BY id"),
  fleetEvents: await all("SELECT * FROM fleet_unit_events ORDER BY id"),
  fleet: await all("SELECT * FROM fleet_units ORDER BY code"),
  ...Object.fromEntries(
    await Promise.all(
      TABLES.map(async (t) => [
        t,
        await all(`SELECT * FROM ${t} ORDER BY rowid`),
      ])
    )
  ),
});

let before: Awaited<ReturnType<typeof snapshot>>;
let beforeObjects: Record<string, string>;

beforeAll(async () => {
  if (!M015) {
    throw new Error("migration 015 is missing");
  }
  mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-m015-${crypto.randomUUID()}` },
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
    })
  );
  await mf.ready;
  db = await mf.getD1Database("DB");
  for (const file of BEFORE) {
    // oxlint-disable-next-line no-await-in-loop
    await apply(file);
  }
  await seed();
  before = await snapshot();
  beforeObjects = await objects();
  await apply(M015);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("migration 015 on a populated D1", () => {
  test("foreign keys stay on, as in production", async () => {
    const [fk] = await all<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(fk.foreign_keys).toBe(1);
  });

  test("keeps every row and column order, and writes no audit or fleet events", async () => {
    for (const t of TABLES) {
      expect(before[t]).not.toHaveLength(0);
    }
    expect(before.audits.length).toBeGreaterThan(0);
    expect(before.fleetEvents.length).toBeGreaterThan(0);
    const after = await snapshot();
    expect(after).toEqual(before);
    for (const t of TABLES) {
      expect(Object.keys(after[t][0])).toEqual(Object.keys(before[t][0]));
    }
  });

  test("recreates every table, index and trigger, changing only the weeks CHECK", async () => {
    expect(await objects()).toEqual(beforeObjects);
    const checks = await all<{ sql: string }>(
      "SELECT sql FROM sqlite_schema WHERE name IN ('rental_orders','pending_orders')"
    );
    for (const { sql } of checks) {
      expect(sql).toContain("CHECK(weeks BETWEEN 1 AND 4)");
    }
    const leftovers = await all(
      "SELECT name FROM sqlite_schema WHERE type='table' AND (name LIKE '%\\_015' ESCAPE '\\' OR name LIKE '%\\_new' ESCAPE '\\')"
    );
    expect(leftovers).toEqual([]);
  });

  test("foreign keys still hold and cascade", async () => {
    expect(await all("PRAGMA foreign_key_check")).toEqual([]);
    await expect(
      run(
        "INSERT INTO rental_order_issues(id,order_id,reporter_id,category,description) VALUES ('i-x','nope','u','other','x')"
      )
    ).rejects.toThrow(/FOREIGN KEY/u);
    await run("DELETE FROM rental_order_issues WHERE order_id='o-delivered'");
    await run("DELETE FROM rental_orders WHERE id='o-delivered'");
    for (const t of [
      "order_bins",
      "bin_photos",
      "order_helpers",
      "order_dispatch",
    ]) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await all(`SELECT * FROM ${t}`)).toEqual([]);
    }
    expect(await all("SELECT order_id FROM move_setups")).toEqual([
      { order_id: "o-booked" },
    ]);
  });

  test("accepts 4-week and 30-day rentals and still rejects 0 or 5 weeks", async () => {
    await run(order("o-28", "booked", 4, "2026-12-29"));
    await run(order("o-30", "booked", 4, "2026-12-31"));
    await run("UPDATE pending_orders SET weeks=4 WHERE id='pend-open'");
    const lengths = await all<{ days: number; id: string }>(
      "SELECT id,CAST(julianday(end_date)-julianday(start_date) AS INTEGER) AS days FROM rental_orders WHERE id IN ('o-28','o-30') ORDER BY id"
    );
    expect(lengths).toEqual([
      { days: 28, id: "o-28" },
      { days: 30, id: "o-30" },
    ]);
    for (const bad of [0, 5]) {
      // oxlint-disable-next-line no-await-in-loop
      await expect(run(order(`o-bad-${bad}`, "booked", bad))).rejects.toThrow(
        /CHECK/u
      );
      // oxlint-disable-next-line no-await-in-loop
      await expect(
        run(`UPDATE pending_orders SET weeks=${bad} WHERE id='pend-open'`)
      ).rejects.toThrow(/CHECK/u);
    }
  });

  test("triggers fire once on the rebuilt tables", async () => {
    const created = await all(
      "SELECT 1 FROM audit_events WHERE entity_id='o-30' AND action='created'"
    );
    expect(created).toHaveLength(1);
    await run(
      "INSERT INTO order_bins(order_id,code,added_by) VALUES ('o-30','BIN-004','u-o-30')"
    );
    await run(
      "UPDATE rental_orders SET status='delivered', updated_by='admin' WHERE id='o-30'"
    );
    await run(
      "UPDATE rental_orders SET status='picked_up', updated_by='admin' WHERE id='o-30'"
    );
    const actions = await all<{ action: string }>(
      "SELECT action FROM audit_events WHERE entity_id='o-30' ORDER BY id"
    );
    expect(actions.map((a) => a.action)).toEqual([
      "created",
      "bin_added",
      "delivered",
      "picked_up",
    ]);
    const fleet = await all<{ type: string }>(
      "SELECT type FROM fleet_unit_events WHERE json_extract(detail,'$.orderId')='o-30' ORDER BY id"
    );
    expect(fleet.map((e) => e.type)).toEqual(["dispatch", "return"]);
    const bins = await all<{ active: number }>(
      "SELECT active FROM order_bins WHERE order_id='o-30'"
    );
    expect(bins).toEqual([{ active: 0 }]);
  });
});
