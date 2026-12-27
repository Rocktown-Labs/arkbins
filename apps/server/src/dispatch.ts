// Dispatch, fleet and saved-profile API (migration 013). Mounted inside the orders router, so every
// route has a signed-in user and every /admin/* route has already passed the admin check.
//
// - Driver roster and per-order driver assignment.
// - Field steps for a delivery: loaded (pick & load), on the way, arrived, dropped off with proof.
//   Dropping off marks the order delivered in the same batch, under the same start-date rule as
//   the order API's "advance".
// - Per-tote fleet registry: intake by code range, wash bay, warranty, retirement, sticker reprints.
// - A customer's saved address and phone, and packing progress on their own active orders.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import { canonicalBinCode } from "./bin-code";
import { today } from "./order-policy";
import type { OrdersEnv } from "./orders";
import {
  MAX_PHOTO_BYTES,
  deletePhotoObjects,
  readCapped,
  sniffImage,
} from "./photo-store";
import { syncRentalTimeline } from "./rental-timeline";
import { parse } from "./validation";

const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export const fleetStatuses = [
  "available",
  "sanitizing",
  "warranty",
  "retired",
] as const;
export type FleetStatus = (typeof fleetStatuses)[number];
export const dispatchSteps = [
  "loaded",
  "unloaded",
  "en_route",
  "arrived",
] as const;
// How many of the order's totes the driver scans at the door to prove the stack is this order's.
export const VERIFY_COUNT = 2;
const MAX_INTAKE = 200;

export interface StaffMember {
  id: string;
  name: string;
  role: "owner" | "driver";
  phone: string | null;
  vehicle: string | null;
  active: boolean;
}
export interface Dispatch {
  orderId: string;
  driverId: string | null;
  loadedAt: string | null;
  enRouteAt: string | null;
  arrivedAt: string | null;
  droppedAt: string | null;
  handoff: "contactless" | "handed" | null;
  verifiedCodes: string[];
  proofNote: string | null;
  hasProofPhoto: boolean;
  updatedAt: string | null;
}
export interface FleetUnit {
  code: string;
  kind: "tote" | "donation";
  status: FleetStatus;
  turns: number;
  stickerRevision: number;
  receiptRef: string | null;
  purchasedOn: string | null;
  note: string | null;
  updatedAt: string;
  // Live order holding this code, if any: the unit is out with that order.
  orderId: string | null;
  orderStatus: "booked" | "delivered" | null;
  loaded: boolean;
}
export interface FleetSummary {
  registered: number;
  inWarehouse: number;
  onTruck: number;
  withCustomers: number;
  sanitizing: number;
  warranty: number;
  retired: number;
  donationInWarehouse: number;
}
export interface FleetEvent {
  id: number;
  type: "intake" | "dispatch" | "return" | "sticker" | "status" | "note";
  detail: Record<string, unknown> | null;
  actorId: string | null;
  createdAt: string;
}
export interface CustomerProfile {
  street: string | null;
  unit: string | null;
  city: string | null;
  zip: string | null;
  phone: string | null;
  updatedAt: string | null;
}
export interface OrderProgress {
  orderId: string;
  totes: number;
  scanned: number;
  packed: number;
}

const staffColumns = "id,name,role,phone,vehicle,active=1 AS active";
const dispatchColumns = `order_id AS orderId,driver_id AS driverId,loaded_at AS loadedAt,en_route_at AS enRouteAt,
 arrived_at AS arrivedAt,dropped_at AS droppedAt,handoff,verified_codes AS verifiedCodes,proof_note AS proofNote,
 proof_photo_key IS NOT NULL AS hasProofPhoto,updated_at AS updatedAt`;
const unitColumns = `f.code,f.status,f.turns,f.sticker_revision AS stickerRevision,f.receipt_ref AS receiptRef,
 f.purchased_on AS purchasedOn,f.note,f.updated_at AS updatedAt,b.order_id AS orderId,r.status AS orderStatus,
 (d.loaded_at IS NOT NULL AND r.status='booked') AS loaded`;
// A tote scanned onto a booked order that hasn't been loaded is still physically on the shelf.
// The summary cards and the list filters share these two predicates so their counts agree.
const staged = "(r.status='booked' AND d.loaded_at IS NULL)";
const onShelf = `(b.order_id IS NULL OR ${staged})`;

const unitJoins = `FROM fleet_units f
 LEFT JOIN order_bins b ON b.code=f.code AND b.active=1
 LEFT JOIN rental_orders r ON r.id=b.order_id
 LEFT JOIN order_dispatch d ON d.order_id=b.order_id`;

type StaffRow = Omit<StaffMember, "active"> & { active: number };
type DispatchRow = Omit<Dispatch, "verifiedCodes" | "hasProofPhoto"> & {
  verifiedCodes: string | null;
  hasProofPhoto: number;
};
type UnitRow = Omit<FleetUnit, "kind" | "loaded"> & { loaded: number };

const toStaff = (row: StaffRow): StaffMember => ({
  ...row,
  active: Boolean(row.active),
});
const toDispatch = (row: DispatchRow): Dispatch => ({
  ...row,
  hasProofPhoto: Boolean(row.hasProofPhoto),
  verifiedCodes: row.verifiedCodes
    ? (JSON.parse(row.verifiedCodes) as string[])
    : [],
});
const emptyDispatch = (orderId: string): Dispatch => ({
  arrivedAt: null,
  driverId: null,
  droppedAt: null,
  enRouteAt: null,
  handoff: null,
  hasProofPhoto: false,
  loadedAt: null,
  orderId,
  proofNote: null,
  updatedAt: null,
  verifiedCodes: [],
});
const toUnit = (row: UnitRow): FleetUnit => ({
  ...row,
  kind: row.code.startsWith("DON") ? "donation" : "tote",
  loaded: Boolean(row.loaded),
});

const readDispatch = async (db: D1Database, orderId: string) => {
  const row = await db
    .prepare(`SELECT ${dispatchColumns} FROM order_dispatch WHERE order_id=?`)
    .bind(orderId)
    .first<DispatchRow>();
  return row ? toDispatch(row) : emptyDispatch(orderId);
};

interface OrderFacts {
  id: string;
  status: string;
  startDate: string;
  totes: number;
  donationTotes: number;
  dollies: number;
}
const readOrder = (db: D1Database, id: string) =>
  db
    .prepare(
      `SELECT id,status,start_date AS startDate,totes,donation_totes AS donationTotes,dollies
       FROM rental_orders WHERE id=?`
    )
    .bind(id)
    .first<OrderFacts>();

const liveCodes = async (db: D1Database, orderId: string) => {
  const { results } = await db
    .prepare(
      "SELECT code FROM order_bins WHERE order_id=? AND active=1 ORDER BY code"
    )
    .bind(orderId)
    .all<{ code: string }>();
  return results.map((r) => r.code);
};

const staffInput = z.strictObject({
  name: text(60),
  role: z.enum(["owner", "driver"]).default("driver"),
  phone: optionalText(30),
  vehicle: optionalText(60),
});
const staffPatch = z
  .strictObject({
    name: text(60),
    phone: optionalText(30),
    vehicle: optionalText(60),
    active: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: "Nothing to change" });
const stepInput = z.strictObject({
  step: z.enum(dispatchSteps),
  // Dollies carry no sticker, so the loader confirms the count by hand.
  dolliesLoaded: z.int().min(0).max(100).optional(),
});
const dropInput = z.strictObject({
  handoff: z.enum(["contactless", "handed"]),
  verifiedCodes: z.array(z.string().max(40)).max(200),
  note: optionalText(500),
});
const intakeInput = z
  .strictObject({
    kind: z.enum(["tote", "donation"]),
    from: z.int().min(1).max(999),
    to: z.int().min(1).max(999),
    receiptRef: optionalText(80),
    purchasedOn: z.iso.date().nullable().optional(),
  })
  .refine((v) => v.to >= v.from, { message: "Range ends before it starts" })
  .refine((v) => v.to - v.from < MAX_INTAKE, {
    message: `Add up to ${MAX_INTAKE} codes at a time`,
  })
  .refine((v) => v.kind === "tote" || v.to <= 99, {
    message: "Donation codes stop at DON-99",
  });
const unitPatch = z
  .strictObject({
    status: z.enum(fleetStatuses),
    note: optionalText(500),
    receiptRef: optionalText(80),
    purchasedOn: z.iso.date().nullable(),
    expectedUpdatedAt: z.string().max(40),
  })
  .partial()
  .refine((p) => Object.keys(p).some((k) => k !== "expectedUpdatedAt"), {
    message: "Nothing to change",
  });
const fleetQuery = z.object({
  status: z.enum([...fleetStatuses, "out"]).optional(),
  q: z.string().trim().max(20).optional(),
  // "summary" skips the unit list, for the overview cards.
  view: z.enum(["summary"]).optional(),
});
const profileInput = z.strictObject({
  street: optionalText(120),
  unit: optionalText(40),
  city: optionalText(60),
  zip: z
    .string()
    .trim()
    .regex(/^\d{5}$/u)
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s().-]{7,20}$/u)
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
});

const code = (kind: "tote" | "donation", n: number) =>
  kind === "tote"
    ? `BIN-${String(n).padStart(3, "0")}`
    : `DON-${String(n).padStart(2, "0")}`;

const notFound = { error: "Order not found" } as const;

export const dispatch = new Hono<OrdersEnv>()
  // ---- Driver roster ----
  .get("/admin/staff", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT ${staffColumns} FROM staff ORDER BY active DESC, role DESC, name`
    ).all<StaffRow>();
    return c.json({ staff: results.map(toStaff) }, 200);
  })
  .post(
    "/admin/staff",
    validator("json", parse(staffInput, "Invalid driver")),
    async (c) => {
      const b = c.req.valid("json");
      const row = await c.env.DB.prepare(
        `INSERT INTO staff(id,name,role,phone,vehicle,created_by,updated_by,request_id)
         VALUES (?1,?2,?3,?4,?5,?6,?6,?7) RETURNING ${staffColumns}`
      )
        .bind(
          crypto.randomUUID(),
          b.name,
          b.role,
          b.phone ?? null,
          b.vehicle ?? null,
          c.var.user.id,
          c.get("requestId") ?? null
        )
        .first<StaffRow>();
      return c.json({ member: row ? toStaff(row) : null }, 201);
    }
  )
  .patch(
    "/admin/staff/:id",
    validator("json", parse(staffPatch, "Invalid driver update")),
    async (c) => {
      const b = c.req.valid("json");
      const row = await c.env.DB.prepare(
        `UPDATE staff SET name=COALESCE(?2,name),
         phone=CASE WHEN ?3 THEN ?4 ELSE phone END,vehicle=CASE WHEN ?5 THEN ?6 ELSE vehicle END,
         active=COALESCE(?7,active),updated_by=?8,request_id=?9,updated_at=${now}
         WHERE id=?1 RETURNING ${staffColumns}`
      )
        .bind(
          c.req.param("id"),
          b.name ?? null,
          b.phone === undefined ? 0 : 1,
          b.phone ?? null,
          b.vehicle === undefined ? 0 : 1,
          b.vehicle ?? null,
          b.active === undefined ? null : Number(b.active),
          c.var.user.id,
          c.get("requestId") ?? null
        )
        .first<StaffRow>();
      return row
        ? c.json({ member: toStaff(row) }, 200)
        : c.json({ error: "Driver not found" }, 404);
    }
  )
  // ---- Dispatch ----
  // Every open order's dispatch row, for the schedule and filters.
  .get("/admin/dispatch", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT ${dispatchColumns} FROM order_dispatch
       WHERE order_id IN (SELECT id FROM rental_orders WHERE status IN ('booked','delivered'))`
    ).all<DispatchRow>();
    return c.json({ dispatch: results.map(toDispatch) }, 200);
  })
  .get("/admin/orders/:id/dispatch", async (c) => {
    const order = await readOrder(c.env.DB, c.req.param("id"));
    if (!order) {
      return c.json(notFound, 404);
    }
    return c.json({ dispatch: await readDispatch(c.env.DB, order.id) }, 200);
  })
  .put(
    "/admin/orders/:id/driver",
    validator(
      "json",
      parse(
        z.strictObject({ driverId: z.string().max(100).nullable() }),
        "Invalid driver"
      )
    ),
    async (c) => {
      const db = c.env.DB;
      const { driverId } = c.req.valid("json");
      const order = await readOrder(db, c.req.param("id"));
      if (!order) {
        return c.json(notFound, 404);
      }
      if (order.status !== "booked" && order.status !== "delivered") {
        return c.json({ error: "This order is closed" }, 409);
      }
      if (driverId) {
        const driver = await db
          .prepare("SELECT active FROM staff WHERE id=?")
          .bind(driverId)
          .first<{ active: number }>();
        if (!driver?.active) {
          return c.json({ error: "Pick an active driver" }, 400);
        }
      }
      await db
        .prepare(
          `INSERT INTO order_dispatch(order_id,driver_id,updated_by,request_id) VALUES (?1,?2,?3,?4)
           ON CONFLICT(order_id) DO UPDATE SET driver_id=excluded.driver_id,updated_by=excluded.updated_by,
           request_id=excluded.request_id,updated_at=${now}`
        )
        .bind(order.id, driverId, c.var.user.id, c.get("requestId") ?? null)
        .run();
      return c.json({ dispatch: await readDispatch(db, order.id) }, 200);
    }
  )
  .post(
    "/admin/orders/:id/dispatch",
    validator("json", parse(stepInput, "Invalid dispatch step")),
    async (c) => {
      const db = c.env.DB;
      const { step, dolliesLoaded } = c.req.valid("json");
      const order = await readOrder(db, c.req.param("id"));
      if (!order) {
        return c.json(notFound, 404);
      }
      if (order.status !== "booked") {
        return c.json(
          { error: "Field steps are for orders awaiting delivery" },
          409
        );
      }
      const current = await readDispatch(db, order.id);
      if (step === "loaded") {
        const codes = await liveCodes(db, order.id);
        const totes = codes.filter((c2) => c2.startsWith("BIN")).length;
        const donation = codes.length - totes;
        if (totes < order.totes || donation < order.donationTotes) {
          return c.json(
            {
              error: `Scan every tote first: ${totes}/${order.totes} totes, ${donation}/${order.donationTotes} donation`,
            },
            409
          );
        }
        if (dolliesLoaded !== order.dollies) {
          return c.json(
            { error: `Confirm all ${order.dollies} dollies are loaded` },
            409
          );
        }
      }
      // Each step needs the one before it and is a no-op when already recorded.
      const sql = {
        loaded: `loaded_at=COALESCE(loaded_at,${now})`,
        unloaded:
          "loaded_at=CASE WHEN en_route_at IS NULL THEN NULL ELSE loaded_at END",
        en_route: `en_route_at=CASE WHEN loaded_at IS NOT NULL THEN COALESCE(en_route_at,${now}) ELSE en_route_at END`,
        arrived: `arrived_at=CASE WHEN en_route_at IS NOT NULL THEN COALESCE(arrived_at,${now}) ELSE arrived_at END`,
      }[step];
      if (step === "unloaded" && current.enRouteAt) {
        return c.json({ error: "The driver already left" }, 409);
      }
      if (step === "en_route" && !current.loadedAt) {
        return c.json({ error: "Load the order first" }, 409);
      }
      if (step === "arrived" && !current.enRouteAt) {
        return c.json({ error: "Tap “On the way” first" }, 409);
      }
      await db
        .prepare(
          `INSERT INTO order_dispatch(order_id,updated_by,request_id) VALUES (?1,?2,?3)
           ON CONFLICT(order_id) DO NOTHING`
        )
        .bind(order.id, c.var.user.id, c.get("requestId") ?? null)
        .run();
      await db
        .prepare(
          `UPDATE order_dispatch SET ${sql},updated_by=?2,request_id=?3,updated_at=${now}
           WHERE order_id=?1 AND dropped_at IS NULL`
        )
        .bind(order.id, c.var.user.id, c.get("requestId") ?? null)
        .run();
      return c.json({ dispatch: await readDispatch(db, order.id) }, 200);
    }
  )
  .post("/admin/orders/:id/dropoff/photo", async (c) => {
    const bucket = c.env.PHOTOS;
    if (!bucket) {
      return c.json(
        { error: "Photo storage isn’t set up on this server yet" },
        503
      );
    }
    const db = c.env.DB;
    const order = await readOrder(db, c.req.param("id"));
    if (!order) {
      return c.json(notFound, 404);
    }
    const current = await readDispatch(db, order.id);
    if (order.status !== "booked" || !current.arrivedAt || current.droppedAt) {
      return c.json({ error: "Take the photo after arriving" }, 409);
    }
    const body = await readCapped(c.req.raw.body, MAX_PHOTO_BYTES);
    if (!body) {
      return c.json(
        {
          error: `Photos must be ${MAX_PHOTO_BYTES / (1024 * 1024)} MB or smaller`,
        },
        413
      );
    }
    const type = sniffImage(body.subarray(0, 16));
    const claimed = (c.req.header("Content-Type") ?? "").split(";")[0]?.trim();
    if (!type || claimed !== type) {
      return c.json({ error: "Send a JPEG, PNG or WebP photo" }, 415);
    }
    const key = `dropoff/${order.id}/${crypto.randomUUID()}`;
    const old = await db
      .prepare(
        "SELECT proof_photo_key AS key FROM order_dispatch WHERE order_id=?"
      )
      .bind(order.id)
      .first<{ key: string | null }>();
    await bucket.put(key, body, { httpMetadata: { contentType: type } });
    const saved = await db
      .prepare(
        `UPDATE order_dispatch SET proof_photo_key=?2,updated_by=?3,request_id=?4,updated_at=${now}
         WHERE order_id=?1 AND dropped_at IS NULL AND arrived_at IS NOT NULL`
      )
      .bind(order.id, key, c.var.user.id, c.get("requestId") ?? null)
      .run();
    if (!saved.meta.changes) {
      await deletePhotoObjects(bucket, [key]);
      return c.json({ error: "Drop-off already recorded" }, 409);
    }
    // A retake replaces the earlier photo.
    if (old?.key) {
      await deletePhotoObjects(bucket, [old.key]);
    }
    return c.json({ dispatch: await readDispatch(db, order.id) }, 201);
  })
  .get("/admin/orders/:id/dropoff/photo", async (c) => {
    const bucket = c.env.PHOTOS;
    const row = await c.env.DB.prepare(
      "SELECT proof_photo_key AS key FROM order_dispatch WHERE order_id=?"
    )
      .bind(c.req.param("id"))
      .first<{ key: string | null }>();
    const object = bucket && row?.key ? await bucket.get(row.key) : null;
    if (!object) {
      return c.json({ error: "Photo not found" }, 404);
    }
    return new Response(object.body as unknown as ReadableStream, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'",
        "Content-Type": object.httpMetadata?.contentType ?? "image/jpeg",
        "X-Content-Type-Options": "nosniff",
      },
    });
  })
  .post(
    "/admin/orders/:id/dropoff",
    validator("json", parse(dropInput, "Invalid drop-off")),
    async (c) => {
      const db = c.env.DB;
      const b = c.req.valid("json");
      const order = await readOrder(db, c.req.param("id"));
      if (!order) {
        return c.json(notFound, 404);
      }
      const current = await readDispatch(db, order.id);
      if (current.droppedAt || order.status !== "booked") {
        return c.json(
          { error: "Drop-off already recorded", dispatch: current },
          409
        );
      }
      if (!current.arrivedAt) {
        return c.json({ error: "Slide to arrive first" }, 409);
      }
      if (order.startDate > today()) {
        return c.json(
          {
            error: `Can't mark delivered before the start date (${order.startDate}).`,
          },
          409
        );
      }
      const onOrder = new Set(await liveCodes(db, order.id));
      const verified = [
        ...new Set(
          b.verifiedCodes.map((raw) => canonicalBinCode(raw) ?? raw.trim())
        ),
      ];
      const stray = verified.filter((v) => !onOrder.has(v));
      if (stray.length) {
        return c.json({ error: `Not on this order: ${stray.join(", ")}` }, 400);
      }
      const required = Math.min(VERIFY_COUNT, onOrder.size);
      if (verified.length < required) {
        return c.json({ error: `Scan ${required} totes from this order` }, 400);
      }
      if (b.handoff === "contactless" && !current.hasProofPhoto) {
        return c.json(
          { error: "Contactless drop-offs need a photo of the drop spot" },
          400
        );
      }
      const requestId = c.get("requestId") ?? null;
      const [proof, delivered] = await db.batch([
        db
          .prepare(
            `UPDATE order_dispatch SET dropped_at=${now},handoff=?2,verified_codes=?3,proof_note=?4,
             updated_by=?5,request_id=?6,updated_at=${now}
             WHERE order_id=?1 AND dropped_at IS NULL AND arrived_at IS NOT NULL
             AND EXISTS (SELECT 1 FROM rental_orders WHERE id=?1 AND status='booked')`
          )
          .bind(
            order.id,
            b.handoff,
            JSON.stringify(verified),
            b.note ?? null,
            c.var.user.id,
            requestId
          ),
        db
          .prepare(
            `UPDATE rental_orders SET status='delivered',updated_at=${now},updated_by=?2,request_id=?3
             WHERE id=?1 AND status='booked'
             AND EXISTS (SELECT 1 FROM order_dispatch WHERE order_id=?1 AND dropped_at IS NOT NULL)`
          )
          .bind(order.id, c.var.user.id, requestId),
      ]);
      if (!proof?.meta.changes || !delivered?.meta.changes) {
        return c.json({ error: "Order changed, refresh" }, 409);
      }
      // Starts the delivered email and the pickup-day notice.
      await syncRentalTimeline(c.env, order.id);
      return c.json({ dispatch: await readDispatch(db, order.id) }, 200);
    }
  )
  // ---- Fleet ----
  .get(
    "/admin/fleet",
    validator("query", parse(fleetQuery, "Invalid fleet filter")),
    async (c) => {
      const db = c.env.DB;
      const { status, q, view } = c.req.valid("query");
      const where: string[] = [];
      const binds: string[] = [];
      if (status === "out") {
        where.push(`b.order_id IS NOT NULL AND NOT ${staged}`);
      } else if (status === "available") {
        where.push(`f.status='available' AND ${onShelf}`);
      } else if (status) {
        where.push("f.status=? AND b.order_id IS NULL");
        binds.push(status);
      }
      if (q) {
        where.push("f.code LIKE ?");
        binds.push(`%${q.toUpperCase().replaceAll(/[%_]/gu, "")}%`);
      }
      const [units, summary] = await Promise.all([
        view === "summary"
          ? { results: [] as UnitRow[] }
          : db
              .prepare(
                `SELECT ${unitColumns} ${unitJoins} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
                 ORDER BY f.code LIMIT 501`
              )
              .bind(...binds)
              .all<UnitRow>(),
        db
          .prepare(
            `SELECT count(*) AS registered,
             coalesce(sum(f.status='available' AND ${onShelf} AND f.code LIKE 'BIN%'),0) AS inWarehouse,
             coalesce(sum(f.status='available' AND ${onShelf} AND f.code LIKE 'DON%'),0) AS donationInWarehouse,
             coalesce(sum(r.status='booked' AND d.loaded_at IS NOT NULL),0) AS onTruck,
             coalesce(sum(r.status='delivered'),0) AS withCustomers,
             coalesce(sum(f.status='sanitizing' AND b.order_id IS NULL),0) AS sanitizing,
             coalesce(sum(f.status='warranty' AND b.order_id IS NULL),0) AS warranty,
             coalesce(sum(f.status='retired'),0) AS retired
             ${unitJoins}`
          )
          .first<FleetSummary>(),
      ]);
      return c.json(
        {
          summary: summary as FleetSummary,
          truncated: units.results.length > 500,
          units: units.results.slice(0, 500).map(toUnit),
        },
        200
      );
    }
  )
  .post(
    "/admin/fleet",
    validator("json", parse(intakeInput, "Invalid code range")),
    async (c) => {
      const db = c.env.DB;
      const b = c.req.valid("json");
      const codes = Array.from({ length: b.to - b.from + 1 }, (_, i) =>
        code(b.kind, b.from + i)
      );
      const insert = db.prepare(
        `INSERT INTO fleet_units(code,receipt_ref,purchased_on,created_by,updated_by,request_id)
         VALUES (?1,?2,?3,?4,?4,?5) ON CONFLICT(code) DO NOTHING`
      );
      const results = await db.batch(
        codes.map((c2) =>
          insert.bind(
            c2,
            b.receiptRef ?? null,
            b.purchasedOn ?? null,
            c.var.user.id,
            c.get("requestId") ?? null
          )
        )
      );
      const added = codes.filter((_, i) => results[i]?.meta.changes);
      return c.json(
        {
          added,
          alreadyRegistered: codes.filter((c2) => !added.includes(c2)),
        },
        201
      );
    }
  )
  // Wash bay: everything cleaned goes back on the shelf.
  .post(
    "/admin/fleet/cleaned",
    validator(
      "json",
      parse(
        z.strictObject({
          codes: z.array(z.string().max(40)).min(1).max(500).optional(),
        }),
        "Invalid codes"
      )
    ),
    async (c) => {
      const { codes } = c.req.valid("json");
      const canonical = codes?.map((raw) => canonicalBinCode(raw) ?? "");
      const { results } = await c.env.DB.prepare(
        `UPDATE fleet_units SET status='available',updated_by=?1,request_id=?2,updated_at=${now}
         WHERE status='sanitizing' AND (?3 IS NULL OR code IN (SELECT value FROM json_each(?3)))
         RETURNING code`
      )
        .bind(
          c.var.user.id,
          c.get("requestId") ?? null,
          canonical ? JSON.stringify(canonical) : null
        )
        .all<{ code: string }>();
      return c.json({ cleaned: results.map((r) => r.code) }, 200);
    }
  )
  .get("/admin/fleet/:code", async (c) => {
    const db = c.env.DB;
    const canonical = canonicalBinCode(c.req.param("code"));
    if (!canonical) {
      return c.json({ error: "Not an ArkBins code" }, 400);
    }
    const [unit, events, live] = await Promise.all([
      db
        .prepare(`SELECT ${unitColumns} ${unitJoins} WHERE f.code=?`)
        .bind(canonical)
        .first<UnitRow>(),
      db
        .prepare(
          `SELECT id,type,detail,actor_id AS actorId,created_at AS createdAt FROM fleet_unit_events
           WHERE code=? ORDER BY id DESC LIMIT 50`
        )
        .bind(canonical)
        .all<Omit<FleetEvent, "detail"> & { detail: string | null }>(),
      db
        .prepare(
          `SELECT r.id AS orderId,r.status,r.email,r.city,r.start_date AS startDate,r.end_date AS endDate,
           b.room,b.status AS binStatus,d.loaded_at IS NOT NULL AS loaded
           FROM order_bins b JOIN rental_orders r ON r.id=b.order_id
           LEFT JOIN order_dispatch d ON d.order_id=b.order_id
           WHERE b.code=? AND b.active=1`
        )
        .bind(canonical)
        .first<{
          orderId: string;
          status: "booked" | "delivered";
          email: string;
          city: string;
          startDate: string;
          endDate: string;
          room: string | null;
          binStatus: string;
          loaded: number;
        }>(),
    ]);
    return c.json(
      {
        code: canonical,
        events: events.results.map((e) => ({
          ...e,
          detail: e.detail
            ? (JSON.parse(e.detail) as Record<string, unknown>)
            : null,
        })),
        live: live ? { ...live, loaded: Boolean(live.loaded) } : null,
        unit: unit ? toUnit(unit) : null,
      },
      200
    );
  })
  .patch(
    "/admin/fleet/:code",
    validator("json", parse(unitPatch, "Invalid tote update")),
    async (c) => {
      const db = c.env.DB;
      const canonical = canonicalBinCode(c.req.param("code"));
      const b = c.req.valid("json");
      if (!canonical) {
        return c.json({ error: "Not an ArkBins code" }, 400);
      }
      if (b.status) {
        const live = await db
          .prepare("SELECT 1 FROM order_bins WHERE code=? AND active=1")
          .bind(canonical)
          .first();
        if (live) {
          return c.json(
            { error: "This tote is out on an order; change it after pickup" },
            409
          );
        }
      }
      const row = await db
        .prepare(
          `UPDATE fleet_units SET status=COALESCE(?2,status),
           note=CASE WHEN ?3 THEN ?4 ELSE note END,
           receipt_ref=CASE WHEN ?5 THEN ?6 ELSE receipt_ref END,
           purchased_on=CASE WHEN ?7 THEN ?8 ELSE purchased_on END,
           updated_by=?9,request_id=?10,updated_at=${now}
           WHERE code=?1 AND (?11 IS NULL OR updated_at=?11) RETURNING code`
        )
        .bind(
          canonical,
          b.status ?? null,
          b.note === undefined ? 0 : 1,
          b.note ?? null,
          b.receiptRef === undefined ? 0 : 1,
          b.receiptRef ?? null,
          b.purchasedOn === undefined ? 0 : 1,
          b.purchasedOn ?? null,
          c.var.user.id,
          c.get("requestId") ?? null,
          b.expectedUpdatedAt ?? null
        )
        .first();
      if (!row) {
        const exists = await db
          .prepare("SELECT 1 FROM fleet_units WHERE code=?")
          .bind(canonical)
          .first();
        return exists
          ? c.json({ error: "Tote changed, refresh" }, 409)
          : c.json({ error: "Tote not registered" }, 404);
      }
      const unit = await db
        .prepare(`SELECT ${unitColumns} ${unitJoins} WHERE f.code=?`)
        .bind(canonical)
        .first<UnitRow>();
      return c.json({ unit: unit ? toUnit(unit) : null }, 200);
    }
  )
  .post(
    "/admin/fleet/:code/reprint",
    validator(
      "json",
      parse(z.strictObject({ reason: text(200) }), "Give a reason")
    ),
    async (c) => {
      const db = c.env.DB;
      const canonical = canonicalBinCode(c.req.param("code"));
      if (!canonical) {
        return c.json({ error: "Not an ArkBins code" }, 400);
      }
      const { reason } = c.req.valid("json");
      const actor = c.var.user.id;
      const requestId = c.get("requestId") ?? null;
      const [updated] = await db.batch([
        db
          .prepare(
            `UPDATE fleet_units SET sticker_revision=sticker_revision+1,updated_by=?2,request_id=?3,updated_at=${now}
             WHERE code=?1`
          )
          .bind(canonical, actor, requestId),
        db
          .prepare(
            `INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id)
             SELECT ?1,'note',json_object('reprintReason',?2),?3,?4 WHERE EXISTS (SELECT 1 FROM fleet_units WHERE code=?1)`
          )
          .bind(canonical, reason, actor, requestId),
      ]);
      if (!updated?.meta.changes) {
        return c.json({ error: "Tote not registered" }, 404);
      }
      const unit = await db
        .prepare(`SELECT ${unitColumns} ${unitJoins} WHERE f.code=?`)
        .bind(canonical)
        .first<UnitRow>();
      return c.json({ unit: unit ? toUnit(unit) : null }, 200);
    }
  )
  // ---- Customer ----
  .get("/me/profile", async (c) => {
    const row = await c.env.DB.prepare(
      "SELECT street,unit,city,zip,phone,updated_at AS updatedAt FROM customer_profiles WHERE user_id=?"
    )
      .bind(c.var.user.id)
      .first<CustomerProfile>();
    const empty: CustomerProfile = {
      city: null,
      phone: null,
      street: null,
      unit: null,
      updatedAt: null,
      zip: null,
    };
    return c.json({ profile: row ?? empty }, 200);
  })
  .put(
    "/me/profile",
    validator("json", parse(profileInput, "Check the address and phone")),
    async (c) => {
      const b = c.req.valid("json");
      const row = await c.env.DB.prepare(
        `INSERT INTO customer_profiles(user_id,street,unit,city,zip,phone) VALUES (?1,?2,?3,?4,?5,?6)
         ON CONFLICT(user_id) DO UPDATE SET street=excluded.street,unit=excluded.unit,city=excluded.city,
         zip=excluded.zip,phone=excluded.phone,updated_at=${now}
         RETURNING street,unit,city,zip,phone,updated_at AS updatedAt`
      )
        .bind(
          c.var.user.id,
          b.street ?? null,
          b.unit ?? null,
          b.city ?? null,
          b.zip ?? null,
          b.phone ?? null
        )
        .first<CustomerProfile>();
      return c.json({ profile: row }, 200);
    }
  )
  // Packing progress on the caller's own open orders: stickers scanned and totes packed.
  .get("/me/progress", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT r.id AS orderId,r.totes,
       coalesce(sum(b.code LIKE 'BIN%'),0) AS scanned,
       coalesce(sum(b.code LIKE 'BIN%' AND b.status IN ('packed','unpacked')),0) AS packed
       FROM rental_orders r LEFT JOIN order_bins b ON b.order_id=r.id AND b.active=1
       WHERE r.user_id=? AND r.status IN ('booked','delivered')
       GROUP BY r.id`
    )
      .bind(c.var.user.id)
      .all<OrderProgress>();
    return c.json({ progress: results }, 200);
  });
