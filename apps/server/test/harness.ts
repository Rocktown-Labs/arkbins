// Runs the orders router inside workerd (Miniflare) with a real local D1 SQLite database,
// migrated from packages/infra/migrations. Local only: no Cloudflare account or network.
import { readdirSync, readFileSync } from "node:fs";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import type { OrdersEnv } from "../src/orders";

export type User = OrdersEnv["Variables"]["user"];
const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
// Same set and order the deploy applies: every .sql file, zero-padded names sorted.
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();
const DAY_MS = 86_400_000;
// Booting workerd and migrating a fresh D1 takes a few seconds alone and much
// longer on a busy machine, so suite hooks get more than bun 5 s default.
export const HOOK_TIMEOUT_MS = 60_000;

// Splits a migration file into statements, keeping CREATE TRIGGER ... END; bodies whole.
export const statements = (sql: string) => {
  const out: string[] = [];
  let current: string[] = [];
  let trigger = false;
  for (const line of sql.split("\n")) {
    if (!current.length && (line.startsWith("--") || !line.trim())) {
      continue;
    }
    current.push(line);
    trigger ||= /^\s*CREATE TRIGGER/iu.test(line);
    if (trigger ? /^\s*END;\s*$/iu.test(line) : /;\s*$/u.test(line)) {
      out.push(current.join("\n"));
      current = [];
      trigger = false;
    }
  }
  if (current.length) {
    throw new Error(
      `Unterminated statement: ${current.join("\n").slice(0, 80)}`
    );
  }
  return out;
};

export const startWorker = async ({ photos = true } = {}) => {
  const built = await Bun.build({
    entrypoints: [new URL("fixtures/worker.ts", import.meta.url).pathname],
    format: "esm",
    target: "browser",
  });
  if (!built.success) {
    throw new AggregateError(built.logs, "worker build failed");
  }
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      bindings: { ARKBINS_STAGE: "local", ORIGIN: "http://localhost:3001" },
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-${crypto.randomUUID()}` },
      modules: true,
      ...(photos
        ? { r2Buckets: { PHOTOS: `photos-${crypto.randomUUID()}` } }
        : {}),
      script: await built.outputs[0].text(),
    })
  );
  // Plain fetch to the runtime URL: Miniflare 5 dispatchFetch cannot connect under Bun 1.3.
  const base = await mf.ready;
  const db = await mf.getD1Database("DB");
  for (const file of MIGRATIONS) {
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
    for (const statement of statements(sql)) {
      // oxlint-disable-next-line no-await-in-loop
      await db.prepare(statement).run();
    }
  }
  const request = async (
    user: User | undefined,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ) => {
    const res = await fetch(new URL(path, base), {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
        ...(user ? { "x-test-user": JSON.stringify(user) } : {}),
        ...headers,
      },
      method,
    });
    const text = await res.text();
    return {
      body: (text ? JSON.parse(text) : null) as unknown,
      headers: res.headers,
      status: res.status,
    };
  };
  // Sends bytes as-is (photo uploads) and returns the raw Response.
  const upload = (
    user: User,
    method: string,
    path: string,
    body?: Uint8Array,
    headers: Record<string, string> = {}
  ) =>
    fetch(new URL(path, base), {
      body,
      headers: { "x-test-user": JSON.stringify(user), ...headers },
      method,
    });
  // Empties every table and restores the seeded inventory, so tests share one runtime.
  const reset = async () => {
    await db.batch(
      [
        "DELETE FROM rental_order_issues",
        "DELETE FROM rental_orders",
        "DELETE FROM order_events",
        "DELETE FROM stripe_webhook_events",
        "UPDATE inventory SET total=CASE sku WHEN 'tote' THEN 100 WHEN 'dolly' THEN 12 END",
        "DELETE FROM tote_receipts",
        "UPDATE tote_plan SET outstanding=0,received_total=0,updated_by=NULL,request_id=NULL",
        "DELETE FROM audit_events",
        "DELETE FROM order_dispatch",
        "DELETE FROM staff",
        "DELETE FROM fleet_units",
        "DELETE FROM customer_profiles",
      ].map((sql) => db.prepare(sql))
    );
    // Photo rows cascade away with their orders; their stored files have to be emptied too.
    if (photos) {
      const bucket = await mf.getR2Bucket("PHOTOS");
      const { objects } = await bucket.list();
      if (objects.length) {
        await bucket.delete(objects.map((object) => object.key));
      }
    }
  };
  return { base, db, dispose: () => mf.dispose(), mf, request, reset, upload };
};

export const future = (days: number) => {
  const chicagoToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
  }).format(new Date());
  return new Date(Date.parse(`${chicagoToday}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
};
export const customer = (id: string): User => ({
  email: `${id}@example.test`,
  id,
  name: id,
  role: "customer",
});
export const admin: User = {
  email: "ops@example.test",
  id: "u-admin",
  name: "Ops",
  role: "admin",
};
