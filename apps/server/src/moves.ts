// QR bin tracking and helper invitations for a customer's move (migration 010).
// Mounted inside the orders router, so every route here already has a signed-in user.
//
// Who can do what, per order:
// - owner: everything while the order is booked or delivered; reads afterwards.
// - admin: reads any order; adds or removes bins while booked or delivered (dispatch scans).
// - helper: someone who accepted the owner's invite link. Reads and packs bins only while the
//   order is booked or delivered; otherwise the order does not exist for them (404).
// Invites are links the owner copies and shares. This API never emails or texts anyone.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import { canonicalBinCode } from "./bin-code";
import { isUniqueViolation } from "./order-ops";
import type { OrdersEnv } from "./orders";
import { binPhotoKeys, deletePhotoObjects } from "./photo-store";
import { parse } from "./validation";

const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const ACTIVE = ["booked", "delivered"] as const;
export { canonicalBinCode } from "./bin-code";
export const binStatuses = ["empty", "packing", "packed", "unpacked"] as const;
export const MAX_HELPERS = 20;
export const itemSources = ["typed", "spoken", "photo"] as const;
export const itemCare = ["fragile", "sharp"] as const;
const INVITE_DAYS = 7;

const binCode = z
  .string()
  .max(200)
  .transform((raw, ctx) => {
    const code = canonicalBinCode(raw);
    if (!code) {
      ctx.addIssue({ code: "custom", message: "Not a bin code" });
      return z.NEVER;
    }
    return code;
  });

const shortText = (max: number) => z.string().trim().min(1).max(max);
const item = z.strictObject({
  id: shortText(100),
  name: shortText(100),
  quantity: z.int().min(1).max(999),
  unpacked: z.boolean().optional(),
  // How the item was added, the bin photo it was spotted in, and a handling note.
  source: z.enum(itemSources).optional(),
  photoId: shortText(100).optional(),
  care: z.enum(itemCare).optional(),
});
const binPatch = z
  .strictObject({
    label: shortText(80).nullable(),
    room: shortText(100).nullable(),
    assigneeId: shortText(100).nullable(),
    status: z.enum(binStatuses),
    items: z.array(item).max(100),
    expectedUpdatedAt: z.string().max(40),
  })
  .partial()
  .refine((p) => Object.keys(p).some((k) => k !== "expectedUpdatedAt"), {
    message: "Nothing to change",
  });
const bulkPatch = z
  .strictObject({
    codes: z.array(binCode).min(1).max(200),
    room: shortText(100).nullable().optional(),
    assigneeId: shortText(100).nullable().optional(),
    status: z.enum(binStatuses).optional(),
  })
  .refine(
    (p) =>
      p.room !== undefined ||
      p.assigneeId !== undefined ||
      p.status !== undefined,
    { message: "Nothing to change" }
  );
const helperInput = z.strictObject({
  name: shortText(60),
  contact: z.string().trim().max(254).optional(),
  memberId: shortText(100).optional(),
});

export type BinStatus = (typeof binStatuses)[number];
export interface BinItem {
  id: string;
  name: string;
  quantity: number;
  unpacked?: boolean;
  source?: (typeof itemSources)[number];
  photoId?: string;
  care?: (typeof itemCare)[number];
}
export interface Bin {
  code: string;
  kind: "tote" | "donation";
  label: string | null;
  room: string | null;
  assigneeId: string | null;
  status: BinStatus;
  items: BinItem[];
  updatedAt: string;
}
export interface Helper {
  id: string;
  name: string;
  contact: string | null;
  memberId: string | null;
  state: "invited" | "joined" | "expired" | "revoked";
  expiresAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
}
export type MoveRole = "owner" | "admin" | "helper";
export interface MoveSummary {
  id: string;
  status: string;
  kit: string;
  city: string;
  startDate: string;
  endDate: string;
  totes: number;
  donationTotes: number;
}
interface SetupMember {
  id: string;
  name: string;
  initials: string;
  accent: string;
  contact?: string;
}
export interface Move {
  role: MoveRole;
  order: MoveSummary;
  rooms: string[];
  members: SetupMember[];
  bins: Bin[];
  helpers: Helper[] | null;
  me: { id: string; memberId: string | null; name: string } | null;
}

interface BinRow {
  code: string;
  label: string | null;
  room: string | null;
  assigneeId: string | null;
  status: BinStatus;
  items: string;
  updatedAt: string;
}
const binColumns =
  "code,label,room,assignee_id AS assigneeId,status,items,updated_at AS updatedAt";
const toBin = (row: BinRow): Bin => ({
  ...row,
  items: JSON.parse(row.items) as BinItem[],
  kind: row.code.startsWith("DON-") ? "donation" : "tote",
});

interface HelperRow {
  id: string;
  name: string;
  contact: string | null;
  memberId: string | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
const helperColumns = `id,name,contact,member_id AS memberId,expires_at AS expiresAt,
accepted_at AS acceptedAt,revoked_at AS revokedAt,created_at AS createdAt`;
const toHelper = (row: HelperRow, at = new Date().toISOString()): Helper => {
  let state: Helper["state"] = "invited";
  if (row.revokedAt) {
    state = "revoked";
  } else if (row.acceptedAt) {
    state = "joined";
  } else if (!row.expiresAt || row.expiresAt <= at) {
    state = "expired";
  }
  return {
    acceptedAt: row.acceptedAt,
    contact: row.contact,
    createdAt: row.createdAt,
    expiresAt: state === "invited" ? row.expiresAt : null,
    id: row.id,
    memberId: row.memberId,
    name: row.name,
    state,
  };
};

interface AccessRow extends MoveSummary {
  userId: string;
  helperId: string | null;
  helperMemberId: string | null;
  helperName: string | null;
}
export interface Access {
  role: MoveRole;
  order: MoveSummary;
  active: boolean;
  helper: { id: string; memberId: string | null; name: string } | null;
}

// Resolves the caller's role on one order. null means "not found" for this caller: helpers lose
// access when the order ends or their invite is revoked, and outsiders learn nothing.
export const accessTo = async (
  db: D1Database,
  orderId: string,
  user: OrdersEnv["Variables"]["user"]
): Promise<Access | null> => {
  const row = await db
    .prepare(
      `SELECT r.id,r.user_id AS userId,r.status,r.kit,r.city,r.start_date AS startDate,r.end_date AS endDate,
       r.totes,r.donation_totes AS donationTotes,h.id AS helperId,h.member_id AS helperMemberId,h.name AS helperName
       FROM rental_orders r
       LEFT JOIN order_helpers h ON h.order_id=r.id AND h.user_id=?2 AND h.revoked_at IS NULL
       WHERE r.id=?1`
    )
    .bind(orderId, user.id)
    .first<AccessRow>();
  if (!row) {
    return null;
  }
  const { userId, helperId, helperMemberId, helperName, ...order } = row;
  const active = (ACTIVE as readonly string[]).includes(order.status);
  let role: MoveRole | null = null;
  if (userId === user.id) {
    role = "owner";
  } else if (user.role === "admin" || user.role === "crew") {
    role = "admin";
  } else if (helperId && active) {
    role = "helper";
  }
  if (!role) {
    return null;
  }
  return {
    active,
    helper:
      role === "helper" && helperId
        ? { id: helperId, memberId: helperMemberId, name: helperName ?? "" }
        : null,
    order,
    role,
  };
};

const notFound = { error: "Order not found" } as const;
const closed = { error: "This move is closed" } as const;

const sha256 = async (text: string) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};
// 32 random bytes, base64url: unguessable, and only its hash is stored.
const newToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};
const inviteToken = z.string().regex(/^[\w-]{43}$/u);
// The token rides in the URL fragment, which browsers never send to servers or in Referer.
const inviteUrl = (origin: string, token: string) =>
  `${new URL("/join", origin).href}#t=${token}`;

const listBins = async (db: D1Database, orderId: string) => {
  const { results } = await db
    .prepare(
      `SELECT ${binColumns} FROM order_bins WHERE order_id=? AND active=1 ORDER BY code`
    )
    .bind(orderId)
    .all<BinRow>();
  return results.map(toBin);
};
const listHelpers = async (db: D1Database, orderId: string) => {
  const { results } = await db
    .prepare(
      `SELECT ${helperColumns} FROM order_helpers WHERE order_id=? ORDER BY created_at, id`
    )
    .bind(orderId)
    .all<HelperRow>();
  return results.map((row) => toHelper(row));
};

export const moves = new Hono<OrdersEnv>()
  .get("/orders/:id/move", async (c) => {
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access) {
      return c.json(notFound, 404);
    }
    const { id } = access.order;
    const setupRow = await c.env.DB.prepare(
      "SELECT setup FROM move_setups WHERE order_id=?"
    )
      .bind(id)
      .first<{ setup: string }>();
    const setup = setupRow
      ? (JSON.parse(setupRow.setup) as {
          rooms?: string[];
          members?: SetupMember[];
        })
      : {};
    const canManage = access.role !== "helper";
    const move: Move = {
      bins: await listBins(c.env.DB, id),
      helpers: canManage ? await listHelpers(c.env.DB, id) : null,
      me: access.helper,
      // Helpers see who is packing, not anyone's phone number or email.
      members: (setup.members ?? []).map(({ contact, ...m }) =>
        canManage && contact ? { ...m, contact } : m
      ),
      order: access.order,
      role: access.role,
      rooms: setup.rooms ?? [],
    };
    return c.json(move, 200);
  })
  .post(
    "/orders/:id/bins",
    validator(
      "json",
      parse(
        z.strictObject({ codes: z.array(binCode).min(1).max(200) }),
        "Invalid bin codes"
      )
    ),
    async (c) => {
      const db = c.env.DB;
      const access = await accessTo(db, c.req.param("id"), c.var.user);
      if (!access) {
        return c.json(notFound, 404);
      }
      // Customers attach stickers once the totes are in hand; dispatch may pre-assign while booked.
      const allowed =
        access.role === "admin"
          ? access.active
          : access.order.status === "delivered";
      if (!allowed) {
        return c.json(
          {
            error: access.active
              ? "Bins can be added once your totes are delivered"
              : closed.error,
          },
          409
        );
      }
      const { id } = access.order;
      const codes = [...new Set(c.req.valid("json").codes)];
      const existing = await db
        .prepare(
          "SELECT code FROM order_bins WHERE order_id=? AND active=1 AND code IN (SELECT value FROM json_each(?))"
        )
        .bind(id, JSON.stringify(codes))
        .all<{ code: string }>();
      const onOrder = new Set(existing.results.map((r) => r.code));
      const fresh = codes.filter((code) => !onOrder.has(code));
      // One statement per code in a single batch (one transaction): each insert re-counts the
      // order's live bins, so the tote and donation-tote limits hold even within the batch, and
      // NOT EXISTS skips stickers that are live on another order.
      const insert = db.prepare(
        `INSERT INTO order_bins(order_id,code,added_by,updated_by,request_id)
         SELECT r.id,?2,?3,?3,?4 FROM rental_orders r
         WHERE r.id=?1 AND r.status IN ('booked','delivered')
           AND (SELECT count(*) FROM order_bins b WHERE b.order_id=r.id AND b.active=1
                AND substr(b.code,1,3)=substr(?2,1,3))
               < CASE substr(?2,1,3) WHEN 'DON' THEN r.donation_totes ELSE r.totes END
           AND NOT EXISTS (SELECT 1 FROM order_bins o WHERE o.code=?2 AND o.active=1)
           AND NOT EXISTS (SELECT 1 FROM fleet_units f WHERE f.code=?2 AND f.status<>'available')
         ON CONFLICT(order_id,code) DO NOTHING`
      );
      let results: { meta: { changes: number } }[] = [];
      try {
        results = fresh.length
          ? await db.batch(
              fresh.map((code) =>
                insert.bind(id, code, c.var.user.id, c.get("requestId"))
              )
            )
          : [];
      } catch (error) {
        if (isUniqueViolation(error)) {
          return c.json(
            { error: "Another scan changed these bins, try again" },
            409
          );
        }
        throw error;
      }
      const added = fresh.filter((_, i) => results[i]?.meta.changes);
      const missed = fresh.filter((_, i) => !results[i]?.meta.changes);
      const live = missed.length
        ? await db
            .prepare(
              "SELECT code FROM order_bins WHERE active=1 AND order_id<>? AND code IN (SELECT value FROM json_each(?))"
            )
            .bind(id, JSON.stringify(missed))
            .all<{ code: string }>()
        : { results: [] };
      const inUse = new Set(live.results.map((r) => r.code));
      // Registered totes in the wash bay, under warranty or retired cannot go out on a move.
      const held = missed.length
        ? await db
            .prepare(
              "SELECT code FROM fleet_units WHERE status<>'available' AND code IN (SELECT value FROM json_each(?))"
            )
            .bind(JSON.stringify(missed))
            .all<{ code: string }>()
        : { results: [] };
      const unavailable = new Set(held.results.map((r) => r.code));
      return c.json(
        {
          added,
          alreadyOnOrder: [...onOrder],
          bins: await listBins(db, id),
          inUse: missed.filter((code) => inUse.has(code)),
          overLimit: missed.filter(
            (code) => !(inUse.has(code) || unavailable.has(code))
          ),
          unavailable: missed.filter(
            (code) => !inUse.has(code) && unavailable.has(code)
          ),
        },
        200
      );
    }
  )
  .patch(
    "/orders/:id/bins",
    validator("json", parse(bulkPatch, "Invalid bin update")),
    async (c) => {
      const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
      if (!access) {
        return c.json(notFound, 404);
      }
      if (!access.active) {
        return c.json(closed, 409);
      }
      const { codes, ...patch } = c.req.valid("json");
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const [column, value] of [
        ["room", patch.room],
        ["assignee_id", patch.assigneeId],
        ["status", patch.status],
      ] as const) {
        if (value !== undefined) {
          values.push(value);
          sets.push(`${column}=?${values.length + 4}`);
        }
      }
      const result = await c.env.DB.prepare(
        `UPDATE order_bins SET ${sets.join(",")},updated_by=?2,request_id=?3,updated_at=${now}
         WHERE order_id=?1 AND active=1 AND code IN (SELECT value FROM json_each(?4))`
      )
        .bind(
          access.order.id,
          c.var.user.id,
          c.get("requestId"),
          JSON.stringify([...new Set(codes)]),
          ...values
        )
        .run();
      return c.json(
        {
          bins: await listBins(c.env.DB, access.order.id),
          updated: result.meta.changes,
        },
        200
      );
    }
  )
  .patch(
    "/orders/:id/bins/:code",
    validator("json", parse(binPatch, "Invalid bin update")),
    async (c) => {
      const code = canonicalBinCode(c.req.param("code"));
      const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
      if (!access || !code) {
        return c.json(notFound, 404);
      }
      if (!access.active) {
        return c.json(closed, 409);
      }
      const { expectedUpdatedAt, ...patch } = c.req.valid("json");
      const columns = {
        assigneeId: "assignee_id",
        items: "items",
        label: "label",
        room: "room",
        status: "status",
      } as const;
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(columns)) {
        const value = patch[key as keyof typeof patch];
        if (value !== undefined) {
          values.push(key === "items" ? JSON.stringify(value) : value);
          sets.push(`${column}=?${values.length + 5}`);
        }
      }
      // ?5 is the optimistic-concurrency guard: two packers editing one bin cannot silently
      // overwrite each other's item list.
      const row = await c.env.DB.prepare(
        `UPDATE order_bins SET ${sets.join(",")},updated_by=?3,request_id=?4,updated_at=${now}
         WHERE order_id=?1 AND code=?2 AND active=1 AND (?5 IS NULL OR updated_at=?5)
         RETURNING ${binColumns}`
      )
        .bind(
          access.order.id,
          code,
          c.var.user.id,
          c.get("requestId"),
          expectedUpdatedAt ?? null,
          ...values
        )
        .first<BinRow>();
      if (row) {
        return c.json(toBin(row), 200);
      }
      const current = await c.env.DB.prepare(
        `SELECT ${binColumns} FROM order_bins WHERE order_id=? AND code=? AND active=1`
      )
        .bind(access.order.id, code)
        .first<BinRow>();
      return current
        ? c.json({ error: "Bin changed, refresh", bin: toBin(current) }, 409)
        : c.json({ error: "Bin not on this order" }, 404);
    }
  )
  .delete("/orders/:id/bins/:code", async (c) => {
    const code = canonicalBinCode(c.req.param("code"));
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || !code) {
      return c.json(notFound, 404);
    }
    if (access.role === "helper") {
      return c.json({ error: "Only the order owner can remove bins" }, 403);
    }
    if (!access.active) {
      return c.json(closed, 409);
    }
    // The bin's photo rows cascade with it; their files are removed only once that has happened.
    const photoKeys = await binPhotoKeys(c.env.DB, access.order.id, code);
    const [removed] = await c.env.DB.batch([
      c.env.DB.prepare(
        "DELETE FROM order_bins WHERE order_id=? AND code=? AND active=1"
      ).bind(access.order.id, code),
      c.env.DB.prepare(
        `INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail)
         SELECT 'order',?1,'bin_removed',?3,?4,json_object('code',?2) WHERE changes() > 0`
      ).bind(access.order.id, code, c.var.user.id, c.get("requestId")),
    ]);
    if (!removed?.meta.changes) {
      return c.json({ error: "Bin not on this order" }, 404);
    }
    await deletePhotoObjects(c.env.PHOTOS, photoKeys);
    return c.json({ removed: code }, 200);
  })
  // A scanned sticker: the bin if the caller can see its order, otherwise the caller's
  // delivered moves it could be added to. Never says which order holds someone else's bin.
  .get("/bins/:code", async (c) => {
    const code = canonicalBinCode(c.req.param("code"));
    if (!code) {
      return c.json({ error: "Not an ArkBins code" }, 400);
    }
    const db = c.env.DB;
    const live = await db
      .prepare(
        "SELECT order_id AS orderId FROM order_bins WHERE code=? AND active=1"
      )
      .bind(code)
      .first<{ orderId: string }>();
    if (live) {
      const access = await accessTo(db, live.orderId, c.var.user);
      if (access) {
        const bin = await db
          .prepare(
            `SELECT ${binColumns} FROM order_bins WHERE order_id=? AND code=? AND active=1`
          )
          .bind(live.orderId, code)
          .first<BinRow>();
        if (bin) {
          return c.json(
            { bin: toBin(bin), code, orderId: live.orderId, role: access.role },
            200
          );
        }
      }
    }
    if (live) {
      return c.json(
        { claimable: [], code, error: "This bin is on another move" },
        404
      );
    }
    const { results } = await db
      .prepare(
        `SELECT r.id,r.status,r.kit,r.city,r.start_date AS startDate,r.end_date AS endDate,r.totes,
         r.donation_totes AS donationTotes
         FROM rental_orders r
         WHERE r.status='delivered' AND (r.user_id=?1 OR EXISTS (
           SELECT 1 FROM order_helpers h WHERE h.order_id=r.id AND h.user_id=?1 AND h.revoked_at IS NULL))
         ORDER BY r.start_date DESC LIMIT 10`
      )
      .bind(c.var.user.id)
      .all<MoveSummary>();
    return c.json(
      { claimable: results, code, error: "Bin not on your moves yet" },
      404
    );
  })
  .get("/orders/:id/helpers", async (c) => {
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || access.role === "helper") {
      return c.json(notFound, 404);
    }
    return c.json(await listHelpers(c.env.DB, access.order.id), 200);
  })
  .post(
    "/orders/:id/helpers",
    validator("json", parse(helperInput, "Invalid helper")),
    async (c) => {
      const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
      if (!access || access.role === "helper") {
        return c.json(notFound, 404);
      }
      if (access.role !== "owner") {
        return c.json(
          { error: "Only the order owner can invite helpers" },
          403
        );
      }
      if (!access.active) {
        return c.json(closed, 409);
      }
      const input = c.req.valid("json");
      const id = crypto.randomUUID();
      const token = newToken();
      // The count guard and insert are one statement, so parallel invites cannot pass the cap.
      const row = await c.env.DB.prepare(
        `INSERT INTO order_helpers(id,order_id,name,contact,member_id,token_hash,expires_at,created_by,updated_by,request_id)
         SELECT ?1,?2,?3,?4,?5,?6,strftime('%Y-%m-%dT%H:%M:%fZ','now','+${INVITE_DAYS} days'),?7,?7,?8
         WHERE (SELECT count(*) FROM order_helpers WHERE order_id=?2 AND revoked_at IS NULL) < ${MAX_HELPERS}
         RETURNING ${helperColumns}`
      )
        .bind(
          id,
          access.order.id,
          input.name,
          input.contact || null,
          input.memberId ?? null,
          await sha256(token),
          c.var.user.id,
          c.get("requestId")
        )
        .first<HelperRow>();
      if (!row) {
        return c.json({ error: `Up to ${MAX_HELPERS} helpers per move` }, 409);
      }
      return c.json(
        {
          helper: toHelper(row),
          inviteUrl: inviteUrl(c.env.ORIGIN, token),
          sent: false,
        },
        201
      );
    }
  )
  // New link for an invite that has not been accepted; the old link stops working.
  .post("/orders/:id/helpers/:helperId/link", async (c) => {
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || access.role !== "owner") {
      return c.json(notFound, 404);
    }
    if (!access.active) {
      return c.json(closed, 409);
    }
    const token = newToken();
    const row = await c.env.DB.prepare(
      `UPDATE order_helpers SET token_hash=?3,expires_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','+${INVITE_DAYS} days'),
       updated_by=?4,request_id=?5,updated_at=${now}
       WHERE id=?1 AND order_id=?2 AND accepted_at IS NULL AND revoked_at IS NULL
       RETURNING ${helperColumns}`
    )
      .bind(
        c.req.param("helperId"),
        access.order.id,
        await sha256(token),
        c.var.user.id,
        c.get("requestId")
      )
      .first<HelperRow>();
    if (!row) {
      return c.json({ error: "Invite not found or already used" }, 404);
    }
    return c.json(
      {
        helper: toHelper(row),
        inviteUrl: inviteUrl(c.env.ORIGIN, token),
        sent: false,
      },
      200
    );
  })
  .delete("/orders/:id/helpers/:helperId", async (c) => {
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || access.role !== "owner") {
      return c.json(notFound, 404);
    }
    const row = await c.env.DB.prepare(
      `UPDATE order_helpers SET revoked_at=${now},token_hash=NULL,updated_by=?3,request_id=?4,updated_at=${now}
       WHERE id=?1 AND order_id=?2 AND revoked_at IS NULL
       RETURNING ${helperColumns}`
    )
      .bind(
        c.req.param("helperId"),
        access.order.id,
        c.var.user.id,
        c.get("requestId")
      )
      .first<HelperRow>();
    if (!row) {
      return c.json({ error: "Helper not found" }, 404);
    }
    return c.json(toHelper(row), 200);
  })
  .post(
    "/invites/accept",
    validator(
      "json",
      parse(z.strictObject({ token: inviteToken }), "Invalid invite link")
    ),
    async (c) => {
      const db = c.env.DB;
      const { user } = c.var;
      const hash = await sha256(c.req.valid("json").token);
      const invite = await db
        .prepare(
          `SELECT h.id,h.order_id AS orderId,r.user_id AS ownerId FROM order_helpers h
           JOIN rental_orders r ON r.id=h.order_id WHERE h.token_hash=?`
        )
        .bind(hash)
        .first<{ id: string; orderId: string; ownerId: string }>();
      const gone = {
        error: "This invite link has expired or was already used",
      };
      if (!invite) {
        return c.json(gone, 410);
      }
      if (invite.ownerId === user.id) {
        return c.json(
          { error: "This is your own move", orderId: invite.orderId },
          409
        );
      }
      const already = await db
        .prepare(
          "SELECT 1 FROM order_helpers WHERE order_id=? AND user_id=? AND revoked_at IS NULL"
        )
        .bind(invite.orderId, user.id)
        .first();
      if (already) {
        return c.json({ alreadyJoined: true, orderId: invite.orderId }, 200);
      }
      // Single use: the guarded update clears the hash, so a replay or a second person finds nothing.
      try {
        const row = await db
          .prepare(
            `UPDATE order_helpers SET user_id=?2,accepted_at=${now},token_hash=NULL,updated_by=?2,request_id=?3,updated_at=${now}
             WHERE token_hash=?1 AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > ${now}
               AND order_id IN (SELECT id FROM rental_orders WHERE status IN ('booked','delivered') AND user_id<>?2)
             RETURNING id,order_id AS orderId,name`
          )
          .bind(hash, user.id, c.get("requestId"))
          .first<{ id: string; orderId: string; name: string }>();
        if (!row) {
          return c.json(gone, 410);
        }
        return c.json(
          {
            alreadyJoined: false,
            helperId: row.id,
            name: row.name,
            orderId: row.orderId,
          },
          200
        );
      } catch (error) {
        // Two invites to the same person accepted at once: the second is redundant.
        if (isUniqueViolation(error)) {
          return c.json({ alreadyJoined: true, orderId: invite.orderId }, 200);
        }
        throw error;
      }
    }
  )
  .get("/helping", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT r.id,r.status,r.kit,r.city,r.start_date AS startDate,r.end_date AS endDate,r.totes,
       r.donation_totes AS donationTotes,h.name AS helperName
       FROM order_helpers h JOIN rental_orders r ON r.id=h.order_id
       WHERE h.user_id=? AND h.revoked_at IS NULL AND r.status IN ('booked','delivered')
       ORDER BY r.start_date`
    )
      .bind(c.var.user.id)
      .all<MoveSummary & { helperName: string }>();
    return c.json(results, 200);
  });
