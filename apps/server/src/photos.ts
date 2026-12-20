// Bin photos: pictures of a tote's contents, stored in R2 (binding PHOTOS) and indexed in D1
// (migration 011). Anyone on the move (owner, admin, accepted helper) can add and view photos
// while the move is active; the owner and admin, or the helper who took it, can delete one.
// Without a PHOTOS binding every route answers 503 so the rest of the app keeps working.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";

import { canonicalBinCode } from "./bin-code";
import { accessTo } from "./moves";
import type { OrdersEnv } from "./orders";
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_BIN, sniffImage } from "./photo-store";
import type { BinPhoto } from "./photo-store";

const notFound = { error: "Order not found" } as const;
const unavailable = {
  error: "Photo storage isn’t set up on this server yet",
} as const;
const photoColumns = `id,code,content_type AS contentType,bytes,added_by AS addedBy,
  created_at AS createdAt`;

const listPhotos = async (db: D1Database, orderId: string, code: string) => {
  const { results } = await db
    .prepare(
      `SELECT ${photoColumns} FROM bin_photos WHERE order_id=? AND code=? ORDER BY created_at,id`
    )
    .bind(orderId, code)
    .all<BinPhoto>();
  return results;
};

export const photos = new Hono<OrdersEnv>()
  .get("/orders/:id/bins/:code/photos", async (c) => {
    const code = canonicalBinCode(c.req.param("code"));
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || !code) {
      return c.json(notFound, 404);
    }
    return c.json(
      { photos: await listPhotos(c.env.DB, access.order.id, code) },
      200
    );
  })
  .post("/orders/:id/bins/:code/photos", async (c) => {
    const bucket = c.env.PHOTOS;
    if (!bucket) {
      return c.json(unavailable, 503);
    }
    const code = canonicalBinCode(c.req.param("code"));
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access || !code) {
      return c.json(notFound, 404);
    }
    if (!access.active) {
      return c.json({ error: "This move is closed" }, 409);
    }
    const declared = Number(c.req.header("Content-Length") ?? "0");
    if (declared > MAX_PHOTO_BYTES) {
      return c.json({ error: "Photos must be 5 MB or smaller" }, 413);
    }
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (body.byteLength > MAX_PHOTO_BYTES) {
      return c.json({ error: "Photos must be 5 MB or smaller" }, 413);
    }
    const type = sniffImage(body.subarray(0, 16));
    const claimed = (c.req.header("Content-Type") ?? "").split(";")[0]?.trim();
    if (!type || claimed !== type) {
      return c.json({ error: "Send a JPEG, PNG or WebP photo" }, 415);
    }
    const id = crypto.randomUUID();
    const key = `orders/${access.order.id}/${code}/${id}`;
    await bucket.put(key, body, { httpMetadata: { contentType: type } });
    // One statement checks the bin is live on this order and under the photo cap, so two
    // uploads at once cannot push a bin past the limit.
    const inserted = await c.env.DB.prepare(
      `INSERT INTO bin_photos(id,order_id,code,object_key,content_type,bytes,added_by)
       SELECT ?1,?2,?3,?4,?5,?6,?7
       WHERE EXISTS(SELECT 1 FROM order_bins WHERE order_id=?2 AND code=?3 AND active=1)
       AND (SELECT count(*) FROM bin_photos WHERE order_id=?2 AND code=?3) < ?8`
    )
      .bind(
        id,
        access.order.id,
        code,
        key,
        type,
        body.byteLength,
        c.var.user.id,
        MAX_PHOTOS_PER_BIN
      )
      .run();
    if (!inserted.meta.changes) {
      await bucket.delete(key);
      const onBin = await c.env.DB.prepare(
        "SELECT 1 FROM order_bins WHERE order_id=? AND code=? AND active=1"
      )
        .bind(access.order.id, code)
        .first();
      return onBin
        ? c.json(
            { error: `A bin holds up to ${MAX_PHOTOS_PER_BIN} photos` },
            409
          )
        : c.json({ error: "Bin not on this order" }, 404);
    }
    const all = await listPhotos(c.env.DB, access.order.id, code);
    const photo = all.find((p) => p.id === id);
    return c.json({ photo }, 201);
  })
  .get("/orders/:id/photos/:photoId", async (c) => {
    const bucket = c.env.PHOTOS;
    if (!bucket) {
      return c.json(unavailable, 503);
    }
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access) {
      return c.json(notFound, 404);
    }
    const row = await c.env.DB.prepare(
      "SELECT object_key AS key,content_type AS type FROM bin_photos WHERE id=? AND order_id=?"
    )
      .bind(c.req.param("photoId"), access.order.id)
      .first<{ key: string; type: string }>();
    const object = row ? await bucket.get(row.key) : null;
    if (!row || !object) {
      return c.json({ error: "Photo not found" }, 404);
    }
    return new Response(object.body as unknown as ReadableStream, {
      headers: {
        "Cache-Control": "private, max-age=300",
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'",
        "Content-Type": row.type,
        "X-Content-Type-Options": "nosniff",
      },
    });
  })
  .delete("/orders/:id/photos/:photoId", async (c) => {
    const bucket = c.env.PHOTOS;
    if (!bucket) {
      return c.json(unavailable, 503);
    }
    const access = await accessTo(c.env.DB, c.req.param("id"), c.var.user);
    if (!access) {
      return c.json(notFound, 404);
    }
    const row = await c.env.DB.prepare(
      "SELECT object_key AS key,added_by AS addedBy FROM bin_photos WHERE id=? AND order_id=?"
    )
      .bind(c.req.param("photoId"), access.order.id)
      .first<{ key: string; addedBy: string }>();
    if (!row) {
      return c.json({ error: "Photo not found" }, 404);
    }
    if (access.role === "helper" && row.addedBy !== c.var.user.id) {
      return c.json({ error: "Helpers can only delete photos they took" }, 403);
    }
    await bucket.delete(row.key);
    await c.env.DB.prepare("DELETE FROM bin_photos WHERE id=?")
      .bind(c.req.param("photoId"))
      .run();
    return c.json({ removed: c.req.param("photoId") }, 200);
  });
