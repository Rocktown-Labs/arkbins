// Bin photos: pictures of a tote's contents, stored in R2 (binding PHOTOS) and indexed in D1
// (migration 011). Anyone on the move (owner, admin, accepted helper) can add photos while the
// move is active and view them while they can see the move; the owner and admin, or the helper
// who took it, can delete one. Photos expire after PHOTO_DAYS.
// Without a PHOTOS binding every route answers 503 so the rest of the app keeps working.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";

import { canonicalBinCode } from "./bin-code";
import { accessTo } from "./moves";
import type { OrdersEnv } from "./orders";
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_BIN,
  deletePhotoObjects,
  photoCutoff,
  readCapped,
  sniffImage,
} from "./photo-store";
import type { BinPhoto, ListedPhoto } from "./photo-store";

const notFound = { error: "Order not found" } as const;
const unavailable = {
  error: "Photo storage isn’t set up on this server yet",
} as const;
const tooLarge = {
  error: `Photos must be ${MAX_PHOTO_BYTES / (1024 * 1024)} MB or smaller`,
} as const;
const notAnImage = { error: "Send a JPEG, PNG or WebP photo" } as const;
const photoColumns = `id,code,content_type AS contentType,bytes,added_by AS addedBy,
  created_at AS createdAt`;

const canDelete = (
  role: string,
  photo: Pick<BinPhoto, "addedBy">,
  userId: string
) => role !== "helper" || photo.addedBy === userId;

const listPhotos = async (db: D1Database, orderId: string, code: string) => {
  const { results } = await db
    .prepare(
      `SELECT ${photoColumns} FROM bin_photos WHERE order_id=? AND code=?
       AND created_at > ${photoCutoff} ORDER BY created_at,id`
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
    const rows = await listPhotos(c.env.DB, access.order.id, code);
    const listed: ListedPhoto[] = rows.map((photo) => ({
      ...photo,
      canDelete: canDelete(access.role, photo, c.var.user.id),
    }));
    return c.json({ photos: listed }, 200);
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
    if (Number(c.req.header("Content-Length")) > MAX_PHOTO_BYTES) {
      return c.json(tooLarge, 413);
    }
    // Content-Length can be missing or wrong, so the read itself stops at the cap.
    const body = await readCapped(c.req.raw.body, MAX_PHOTO_BYTES);
    if (!body) {
      return c.json(tooLarge, 413);
    }
    const type = sniffImage(body.subarray(0, 16));
    const claimed = (c.req.header("Content-Type") ?? "").split(";")[0]?.trim();
    if (!type || claimed !== type) {
      return c.json(notAnImage, 415);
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
       AND (SELECT count(*) FROM bin_photos WHERE order_id=?2 AND code=?3
            AND created_at > ${photoCutoff}) < ?8`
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
      .run()
      .catch(async (error: unknown) => {
        await deletePhotoObjects(bucket, [key]);
        throw error;
      });
    if (!inserted.meta.changes) {
      await deletePhotoObjects(bucket, [key]);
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
    const photo = await c.env.DB.prepare(
      `SELECT ${photoColumns} FROM bin_photos WHERE id=?`
    )
      .bind(id)
      .first<BinPhoto>();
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
      `SELECT object_key AS key,content_type AS type FROM bin_photos
       WHERE id=? AND order_id=? AND created_at > ${photoCutoff}`
    )
      .bind(c.req.param("photoId"), access.order.id)
      .first<{ key: string; type: string }>();
    const object = row ? await bucket.get(row.key) : null;
    if (!row || !object) {
      return c.json({ error: "Photo not found" }, 404);
    }
    return new Response(object.body as unknown as ReadableStream, {
      headers: {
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
    if (!canDelete(access.role, row, c.var.user.id)) {
      return c.json({ error: "Helpers can only delete photos they took" }, 403);
    }
    await c.env.DB.prepare("DELETE FROM bin_photos WHERE id=? AND order_id=?")
      .bind(c.req.param("photoId"), access.order.id)
      .run();
    await deletePhotoObjects(bucket, [row.key]);
    return c.json({ removed: c.req.param("photoId") }, 200);
  });
