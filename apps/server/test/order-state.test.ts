import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { listOrderEvents } from "@arkbins/db/repositories";
import type { D1Database } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import {
  allowedTransitions,
  assertTransition,
  canTransition,
  lifecycleStatuses,
  OrderTransitionError,
  pathToward,
  recordInitialLifecycle,
  transitionOrder,
} from "../src/order-state";
import type { LifecycleStatus } from "../src/order-state";
import { statements, HOOK_TIMEOUT_MS } from "./harness";

const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();

let mf: Miniflare | undefined;
let db: D1Database;

const applyMigrations = async (database: D1Database) => {
  for (const file of MIGRATIONS) {
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
    for (const statement of statements(sql)) {
      // oxlint-disable-next-line no-await-in-loop
      await database.prepare(statement).run();
    }
  }
};

const insertRental = async (id: string, lifecycle: LifecycleStatus) => {
  await db
    .prepare(
      `INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
 delivery_window,delivery_address,contact_phone,subtotal_cents,status,lifecycle_status)
 VALUES (?1,'u-state','state@example.test','1br',1,10,1,1,'Searcy','2026-12-22','2026-12-29','10-12',
 '100 State Lane, Searcy','501-555-0100',12999,'booked',?2)`
    )
    .bind(id, lifecycle)
    .run();
};

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-state-${crypto.randomUUID()}` },
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
    })
  );
  await mf.ready;
  db = await mf.getD1Database("DB");
  await applyMigrations(db);
}, HOOK_TIMEOUT_MS);
afterAll(async () => {
  await mf?.dispose();
}, HOOK_TIMEOUT_MS);

describe("order state machine", () => {
  test("every allowed happy-path and terminal transition passes", () => {
    const allowed: [LifecycleStatus, LifecycleStatus][] = [
      ["pending_payment", "confirmed"],
      ["pending_payment", "canceled"],
      ["confirmed", "scheduled"],
      ["confirmed", "canceled"],
      ["confirmed", "refunded"],
      ["scheduled", "out_for_delivery"],
      ["scheduled", "canceled"],
      ["scheduled", "refunded"],
      ["out_for_delivery", "active_rental"],
      ["out_for_delivery", "canceled"],
      ["active_rental", "pickup_scheduled"],
      ["active_rental", "refunded"],
      ["pickup_scheduled", "wash_bay"],
      ["wash_bay", "completed"],
      ["canceled", "refunded"],
    ];
    for (const [from, to] of allowed) {
      expect(canTransition(from, to)).toBe(true);
      expect(() => assertTransition(from, to)).not.toThrow();
      expect(allowedTransitions(from)).toContain(to);
    }
  });

  test("invalid transitions are rejected with a typed domain error", () => {
    const invalid: [string, string][] = [
      ["pending_payment", "active_rental"],
      ["confirmed", "completed"],
      ["wash_bay", "confirmed"],
      ["completed", "refunded"],
      ["refunded", "confirmed"],
      ["active_rental", "canceled"],
      ["booked", "delivered"],
    ];
    for (const [from, to] of invalid) {
      expect(canTransition(from, to)).toBe(false);
      expect(() => assertTransition(from, to)).toThrow(OrderTransitionError);
    }
    try {
      assertTransition("confirmed", "completed");
      throw new Error("expected invalid transition");
    } catch (error) {
      expect(error).toBeInstanceOf(OrderTransitionError);
      expect((error as OrderTransitionError).code).toBe("invalid_transition");
      expect((error as OrderTransitionError).fromStatus).toBe("confirmed");
      expect((error as OrderTransitionError).toStatus).toBe("completed");
    }
  });

  test("pathToward walks the happy path and refuses illegal jumps that skip terminals", () => {
    expect(pathToward("confirmed", "active_rental")).toEqual([
      "scheduled",
      "out_for_delivery",
      "active_rental",
    ]);
    expect(pathToward("confirmed", "canceled")).toEqual(["canceled"]);
    expect(() => pathToward("completed", "confirmed")).toThrow(
      OrderTransitionError
    );
  });

  test("order_events audit rows are recorded for every transition", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    await insertRental(orderId, "confirmed");
    await recordInitialLifecycle({
      db,
      orderId,
      toStatus: "confirmed",
      actor: { type: "customer", id: "u-state" },
    });
    await transitionOrder({
      db,
      orderId,
      toStatus: "scheduled",
      actor: { type: "admin", id: "u-admin" },
    });
    await transitionOrder({
      db,
      orderId,
      toStatus: "out_for_delivery",
      actor: { type: "admin", id: "u-admin" },
    });
    await transitionOrder({
      db,
      orderId,
      toStatus: "active_rental",
      actor: { type: "admin", id: "u-admin" },
      metadata: { apiStatus: "delivered" },
    });
    const events = await listOrderEvents(db, orderId);
    expect(
      events.map((event) => `${event.fromStatus}->${event.toStatus}`)
    ).toEqual([
      "->confirmed",
      "confirmed->scheduled",
      "scheduled->out_for_delivery",
      "out_for_delivery->active_rental",
    ]);
    expect(events[3]).toMatchObject({
      actorType: "admin",
      actorId: "u-admin",
      toStatus: "active_rental",
    });
    const lifecycle = await db
      .prepare(
        "SELECT lifecycle_status AS lifecycleStatus FROM rental_orders WHERE id=?"
      )
      .bind(orderId)
      .first<string>("lifecycleStatus");
    expect(lifecycle).toBe("active_rental");
  });

  test("rejected transitions leave status and audit log unchanged", async () => {
    const orderId = `ord-${crypto.randomUUID()}`;
    await insertRental(orderId, "confirmed");
    await expect(
      transitionOrder({
        db,
        orderId,
        toStatus: "completed",
        actor: { type: "system" },
      })
    ).rejects.toBeInstanceOf(OrderTransitionError);
    const lifecycle = await db
      .prepare(
        "SELECT lifecycle_status AS lifecycleStatus FROM rental_orders WHERE id=?"
      )
      .bind(orderId)
      .first<string>("lifecycleStatus");
    expect(lifecycle).toBe("confirmed");
    expect(await listOrderEvents(db, orderId)).toEqual([]);
  });

  test("lifecycle status list matches the architecture machine", () => {
    expect(lifecycleStatuses).toEqual([
      "pending_payment",
      "confirmed",
      "scheduled",
      "out_for_delivery",
      "active_rental",
      "pickup_scheduled",
      "wash_bay",
      "completed",
      "canceled",
      "refunded",
    ]);
  });
});
