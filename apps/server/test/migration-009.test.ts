import { afterAll, beforeAll, describe, expect, test } from "bun:test";
// Migration 009 rebuilds rental_orders and pending_orders on a populated local D1 (Miniflare,
// foreign keys on, as in production). Every row, child row, index and trigger must survive.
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
const BEFORE = FILES.filter((file) => file < "009");
const M009 = FILES.find((file) => file.startsWith("009_"));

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
const count = async (table: string) => {
  const row = await db
    .prepare(`SELECT count(*) AS n FROM ${table}`)
    .first<{ n: number }>();
  return row?.n;
};
// Index and trigger definitions on the rebuilt tables, keyed by name.
const objects = async () => {
  const rows = await all<{ name: string; sql: string; type: string }>(
    `SELECT type,name,sql FROM sqlite_schema
     WHERE type IN ('index','trigger') AND sql IS NOT NULL
       AND tbl_name IN ('rental_orders','pending_orders','rental_order_issues','move_setups')`
  );
  return Object.fromEntries(
    rows.map((o) => [
      `${o.type}:${o.name}`,
      o.sql.replaceAll(/\s+/gu, " ").trim(),
    ])
  );
};

const order = (id: string, status: string, extra = "") =>
  `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,city,start_date,end_date,
   delivery_window,delivery_address,contact_phone,subtotal_cents,tax_rate_bps,tax_cents,total_cents,
   status,idempotency_key,request_id${extra ? ",returned_totes,returned_dollies,late_days,late_reason,late_fee_cents,pending_order_id" : ""})
   VALUES ('${id}','u-${id}','${id}@example.com','2br',2,20,2,'Searcy','2026-12-01','2026-12-15',
   '10-12','1 Main St, Searcy','501-555-0100',19900,1125,2239,22139,'${status}','key-${id}','req-${id}'${extra})`;

const seed = async () => {
  await db.batch(
    [
      order("o-booked", "booked"),
      order("o-delivered", "delivered"),
      order("o-picked", "picked_up", ",18,2,3,'customer',4999,'pend-paid'"),
      order("o-cancelled", "cancelled"),
      `UPDATE rental_orders SET city='Little Rock', notes='gate code 4', cancel_reason='moved'
       WHERE id='o-cancelled'`,
      `INSERT INTO move_setups(order_id,setup) VALUES
       ('o-booked','{"rooms":["Kitchen"],"members":[]}'),
       ('o-delivered','{"rooms":["Garage"],"members":[{"id":"m1","name":"Kim"}]}')`,
      `INSERT INTO rental_order_issues(id,order_id,reporter_id,category,bin_code,description,
       idempotency_key,request_id) VALUES
       ('i-1','o-delivered','u-o-delivered','damaged_tote','BIN-004','Cracked lid','ik-1','req-i1'),
       ('i-2','o-picked','u-o-picked','missing_tote','BIN-019','Short two','ik-2','req-i2')`,
      `UPDATE rental_order_issues SET status='resolved', resolution='replaced', resolved_by='admin',
       resolved_at='2026-12-16T00:00:00.000Z', updated_by='admin' WHERE id='i-1'`,
      `INSERT INTO pending_orders(id,email,kit,weeks,totes,dollies,city,start_date,end_date,
       delivery_window,delivery_address,contact_phone,subtotal_cents,amount_cents,status,
       stripe_checkout_session_id,idempotency_key,checkout_url,magic_link_sent_at,rental_order_id)
       VALUES
       ('pend-open','g@example.com','1br',1,10,1,'Conway','2026-12-20','2026-12-27','08-10',
        '2 Oak St, Conway','501-555-0101',7999,7999,'pending','cs_1','pk-1','https://pay.test/1',NULL,NULL),
       ('pend-paid','p@example.com','2br',2,20,2,'Searcy','2026-12-01','2026-12-15','10-12',
        '1 Main St, Searcy','501-555-0100',19900,22139,'paid','cs_2','pk-2',NULL,
        '2026-11-30T00:00:00.000Z','o-picked')`,
    ].map((sql) => db.prepare(sql))
  );
};

const snapshot = async () => ({
  audits: await all("SELECT * FROM audit_events ORDER BY id"),
  issues: await all("SELECT * FROM rental_order_issues ORDER BY id"),
  orders: await all("SELECT * FROM rental_orders ORDER BY id"),
  pending: await all("SELECT * FROM pending_orders ORDER BY id"),
  setups: await all("SELECT * FROM move_setups ORDER BY order_id"),
});

let before: Awaited<ReturnType<typeof snapshot>>;
let beforeObjects: Record<string, string>;

beforeAll(async () => {
  if (!M009) {
    throw new Error("migration 009 is missing");
  }
  mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-m009-${crypto.randomUUID()}` },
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
  await apply(M009);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("migration 009 on a populated D1", () => {
  test("foreign keys stay on, as in production", async () => {
    const [fk] = await all<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(fk.foreign_keys).toBe(1);
  });

  test("keeps every row and child row unchanged, and writes no audit rows", async () => {
    expect(before.orders).toHaveLength(4);
    expect(before.setups).toHaveLength(2);
    expect(before.issues).toHaveLength(2);
    expect(before.pending).toHaveLength(2);
    expect(before.audits.length).toBeGreaterThan(0);
    expect(await snapshot()).toEqual(before);
  });

  test("keeps column order, so SELECT * shapes do not change", async () => {
    const tables = [
      ["rental_orders", before.orders],
      ["pending_orders", before.pending],
      ["rental_order_issues", before.issues],
    ] as const;
    for (const [table, old] of tables) {
      // oxlint-disable-next-line no-await-in-loop
      const rows = await all(`SELECT * FROM ${table} LIMIT 1`);
      expect(Object.keys(rows[0])).toEqual(Object.keys(old[0]));
    }
  });

  test("recreates every index and trigger with the same definition", async () => {
    expect(await objects()).toEqual(beforeObjects);
    const leftovers = await all(
      "SELECT name FROM sqlite_schema WHERE name LIKE '%\\_009' ESCAPE '\\' OR name LIKE '%\\_new' ESCAPE '\\'"
    );
    expect(leftovers).toEqual([]);
  });

  test("foreign keys still point at rental_orders and hold", async () => {
    expect(await all("PRAGMA foreign_key_check")).toEqual([]);
    const issueFk = await all<{ table: string }>(
      "PRAGMA foreign_key_list(rental_order_issues)"
    );
    const setupFk = await all<{ on_delete: string; table: string }>(
      "PRAGMA foreign_key_list(move_setups)"
    );
    expect(issueFk.map((f) => f.table)).toEqual(["rental_orders"]);
    expect(setupFk).toMatchObject([
      { on_delete: "CASCADE", table: "rental_orders" },
    ]);
    await expect(
      db
        .prepare(
          "INSERT INTO rental_order_issues(id,order_id,reporter_id,category,description) VALUES ('i-x','nope','u','other','x')"
        )
        .run()
    ).rejects.toThrow(/FOREIGN KEY/u);
  });

  test("accepts any city text and still rejects blank or oversized names", async () => {
    await db.prepare(order("o-memphis", "booked")).run();
    await db
      .prepare("UPDATE rental_orders SET city='Memphis' WHERE id='o-memphis'")
      .run();
    await db
      .prepare(
        "UPDATE pending_orders SET city='Coeur d''Alene' WHERE id='pend-open'"
      )
      .run();
    for (const bad of ["   ", "x".repeat(81)]) {
      // oxlint-disable-next-line no-await-in-loop
      await expect(
        db
          .prepare("UPDATE rental_orders SET city=? WHERE id='o-memphis'")
          .bind(bad)
          .run()
      ).rejects.toThrow(/CHECK/u);
      // oxlint-disable-next-line no-await-in-loop
      await expect(
        db
          .prepare("UPDATE pending_orders SET city=? WHERE id='pend-open'")
          .bind(bad)
          .run()
      ).rejects.toThrow(/CHECK/u);
    }
  });

  test("triggers fire once on the rebuilt tables", async () => {
    const created = await all<{ detail: string }>(
      "SELECT detail FROM audit_events WHERE entity_id='o-memphis' AND action='created'"
    );
    expect(created).toHaveLength(1);
    await db
      .prepare(
        "UPDATE rental_orders SET status='delivered', updated_by='admin' WHERE id='o-memphis'"
      )
      .run();
    await db
      .prepare(
        "UPDATE rental_orders SET late_days=2, late_reason='arkbins', updated_by='admin' WHERE id='o-booked'"
      )
      .run();
    await db
      .prepare(
        "INSERT INTO rental_order_issues(id,order_id,reporter_id,category,description) VALUES ('i-3','o-memphis','u','other','x')"
      )
      .run();
    await db
      .prepare("UPDATE rental_order_issues SET status='open' WHERE id='i-1'")
      .run();
    const actions = await all<{ action: string; entity_id: string }>(
      "SELECT entity_id,action FROM audit_events WHERE id > (SELECT max(id) FROM audit_events WHERE entity_id='o-memphis' AND action='created') ORDER BY id"
    );
    expect(actions).toEqual([
      { action: "delivered", entity_id: "o-memphis" },
      { action: "late_pickup", entity_id: "o-booked" },
      { action: "opened", entity_id: "i-3" },
      { action: "reopened", entity_id: "i-1" },
    ]);
  });

  test("unique indexes and the move_setups cascade still work", async () => {
    await expect(
      db
        .prepare(
          "UPDATE rental_orders SET idempotency_key='key-o-booked', user_id='u-o-booked' WHERE id='o-delivered'"
        )
        .run()
    ).rejects.toThrow(/UNIQUE/u);
    await expect(
      db
        .prepare(
          "UPDATE pending_orders SET stripe_checkout_session_id='cs_2' WHERE id='pend-open'"
        )
        .run()
    ).rejects.toThrow(/UNIQUE/u);
    await db.prepare("DELETE FROM rental_orders WHERE id='o-booked'").run();
    expect(await count("move_setups")).toBe(1);
  });
});
