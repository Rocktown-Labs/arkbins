import { afterAll, beforeAll, describe, expect, test } from "bun:test";
// Migration 025 widens the delivery_window CHECK on pending_orders and rental_orders from
// 08-18 (5 windows) to 06-20 (7 windows: 6 AM to 8 PM Central, Monday-Sunday) by rebuilding
// both tables and every table that references rental_orders / order_bins on a populated local
// D1 (Miniflare, foreign keys on, as in production). Every row, index and trigger must survive,
// and no audit or fleet events may be written by the copy.
import { readdirSync, readFileSync } from "node:fs";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { HOOK_TIMEOUT_MS, statements } from "./harness";

const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
const FILES = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();
const BEFORE = FILES.filter((file) => file < "025");
const M025 = FILES.find((file) => file.startsWith("025_"));
const TABLES = [
  "rental_orders",
  "pending_orders",
  "rental_order_issues",
  "move_setups",
  "order_helpers",
  "order_dispatch",
  "order_bins",
  "bin_photos",
  "order_charges",
  "order_reviews",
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
        .replaceAll(/--[^\n]*/gu, "")
        .replaceAll(/\s+/gu, " ")
        .replaceAll(" ,", ",")
        .replaceAll(", ", ",")
        .replaceAll(" )", ")")
        .replaceAll("( ", "(")
        .replace('"pending_orders"', "pending_orders")
        .replace('"rental_orders"', "rental_orders")
        .replace(
          "('06-08','08-10','10-12','12-14','14-16','16-18','18-20')",
          "('08-10','10-12','12-14','14-16','16-18')"
        )
        .trim(),
    ])
  );
};

const order = (id: string, status: string, deliveryWindow = "10-12") =>
  `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,city,start_date,end_date,
   delivery_window,delivery_address,contact_phone,subtotal_cents,tax_rate_bps,tax_cents,total_cents,
   status,idempotency_key,request_id)
   VALUES ('${id}','u-${id}','${id}@example.invalid','2br',2,20,2,'Searcy','2026-12-01','2026-12-15',
   '${deliveryWindow}','1 Main St, Searcy','501-555-0100',19900,900,1791,21691,'${status}','k-${id}','r-${id}')`;

const pending = (id: string, deliveryWindow = "08-10") =>
  `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,city,start_date,end_date,
   delivery_window,delivery_address,contact_phone,subtotal_cents,amount_cents,status,
   stripe_checkout_session_id,idempotency_key)
   VALUES ('${id}','g@example.invalid','1br',1,10,1,'Conway','2026-12-20','2026-12-27','${deliveryWindow}',
   '2 Oak St, Conway','501-555-0101',8000,8000,'pending','cs_${id}','pk-${id}')`;

const seed = async () => {
  await db.batch(
    [
      "INSERT INTO fleet_units(code,created_by) VALUES ('BIN-001','admin'),('BIN-004','admin')",
      order("o-booked", "booked", "10-12"),
      order("o-delivered", "delivered", "12-14"),
      order("o-picked", "picked_up", "16-18"),
      `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,description)
       VALUES ('iss-1','o-delivered','u-o-delivered','delivery','Late drop')`,
      `INSERT INTO move_setups(order_id,setup) VALUES ('o-booked','{"rooms":["Kitchen"]}')`,
      `INSERT INTO order_bins(order_id,code,label,room,added_by,picked_up_at,picked_up_by) VALUES
       ('o-delivered','BIN-001','Pots','Kitchen','u-o-delivered',NULL,NULL)`,
      `INSERT INTO bin_photos(id,order_id,code,object_key,content_type,bytes,added_by) VALUES
       ('ph-1','o-delivered','BIN-001','photos/ph-1.jpg','image/jpeg',1200,'u-o-delivered')`,
      `INSERT INTO order_helpers(id,order_id,name,contact,token_hash,created_by) VALUES
       ('h-1','o-delivered','Kim','kim@example.invalid','hash-1','u-o-delivered')`,
      `INSERT INTO staff(id,name,created_by) VALUES ('s-1','Driver One','admin')`,
      `INSERT INTO order_dispatch(order_id,driver_id,loaded_at,door_pass,door_pass_scanned_at) VALUES
       ('o-delivered','s-1','2026-12-01T08:00:00.000Z','dp-1','2026-12-01T14:00:00.000Z')`,
      `INSERT INTO order_charges(id,order_id,kind,bin_code,description,amount_cents,created_by) VALUES
       ('chg-1','o-delivered','damage','BIN-001','Cracked lid',2500,'admin')`,
      `INSERT INTO order_reviews(order_id,rating,comment) VALUES
       ('o-picked',5,'Great service')`,
      pending("pend-open", "08-10"),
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
  if (!M025) {
    throw new Error("migration 025 is missing");
  }
  mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-m025-${crypto.randomUUID()}` },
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
  await apply(M025);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("migration 025 on a populated D1", () => {
  test("foreign keys stay on and pass integrity checks", async () => {
    const [fk] = await all<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(fk.foreign_keys).toBe(1);
    expect(await all("PRAGMA foreign_key_check")).toEqual([]);
  });

  test("preserves every row, index, and trigger without emitting extra events", async () => {
    expect(await snapshot()).toEqual(before);
    expect(await objects()).toEqual(beforeObjects);
  });

  test("accepts 06-08 and 18-20 and rejects out-of-hours windows", async () => {
    await run(order("o-early", "booked", "06-08"));
    await run(order("o-late", "booked", "18-20"));
    await run(pending("pend-early", "06-08"));
    await run(pending("pend-late", "18-20"));
    const inserted = await all<{ delivery_window: string; id: string }>(
      "SELECT id,delivery_window FROM rental_orders WHERE id IN ('o-early','o-late') ORDER BY id"
    );
    expect(inserted).toEqual([
      { delivery_window: "06-08", id: "o-early" },
      { delivery_window: "18-20", id: "o-late" },
    ]);
    for (const bad of ["04-06", "20-22"]) {
      // oxlint-disable-next-line no-await-in-loop
      await expect(
        run(
          `UPDATE rental_orders SET delivery_window='${bad}' WHERE id='o-booked'`
        )
      ).rejects.toThrow(/CHECK/u);
      // oxlint-disable-next-line no-await-in-loop
      await expect(
        run(
          `UPDATE pending_orders SET delivery_window='${bad}' WHERE id='pend-open'`
        )
      ).rejects.toThrow(/CHECK/u);
    }
  });

  test("triggers fire once on the rebuilt tables", async () => {
    const created = await all(
      "SELECT 1 FROM audit_events WHERE entity_id='o-early' AND action='created'"
    );
    expect(created).toHaveLength(1);
    await run(
      "INSERT INTO order_bins(order_id,code,added_by) VALUES ('o-early','BIN-004','u-o-early')"
    );
    await run(
      "UPDATE rental_orders SET status='delivered', updated_by='admin' WHERE id='o-early'"
    );
    await run(
      "UPDATE rental_orders SET status='picked_up', updated_by='admin' WHERE id='o-early'"
    );
    const actions = await all<{ action: string }>(
      "SELECT action FROM audit_events WHERE entity_id='o-early' ORDER BY id"
    );
    expect(actions.map((a) => a.action)).toEqual([
      "created",
      "bin_added",
      "delivered",
      "picked_up",
    ]);
    const fleet = await all<{ type: string }>(
      "SELECT type FROM fleet_unit_events WHERE json_extract(detail,'$.orderId')='o-early' ORDER BY id"
    );
    expect(fleet.map((e) => e.type)).toEqual(["dispatch", "return"]);
    const bins = await all<{ active: number }>(
      "SELECT active FROM order_bins WHERE order_id='o-early'"
    );
    expect(bins).toEqual([{ active: 0 }]);
  });
});
