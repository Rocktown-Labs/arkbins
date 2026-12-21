// Bin photo rules and R2 cleanup shared by the photos router, moves.ts and tests. No hono imports.
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_BIN = 6;

export interface BinPhoto {
  id: string;
  code: string;
  contentType: PhotoType;
  bytes: number;
  addedBy: string;
  createdAt: string;
}

// What the list endpoint returns: the delete button shows only where the API would allow it.
export interface ListedPhoto extends BinPhoto {
  canDelete: boolean;
}

type PhotoType = "image/jpeg" | "image/png" | "image/webp";

// The declared type must match the file's own signature, so an upload can never be served back
// as anything but an image.
export const sniffImage = (head: Uint8Array): PhotoType | null => {
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (starts(0xff, 0xd8, 0xff)) {
    return "image/jpeg";
  }
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return "image/png";
  }
  const ascii = (from: number, to: number) =>
    String.fromCodePoint(...head.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
};

// The bucket's lifecycle rule deletes objects after PHOTO_DAYS. Rows are hidden a day earlier
// (R2 can expire an object up to a day late, never early) and the cron prunes the old rows, so
// the list never offers a photo whose file is gone and stale rows never hold a slot.
export const PHOTO_DAYS = 60;
export const photoCutoff = `strftime('%Y-%m-%dT%H:%M:%fZ','now','-${PHOTO_DAYS - 1} days')`;

export const prunePhotoRows = (db: D1Database) =>
  db.prepare(`DELETE FROM bin_photos WHERE created_at <= ${photoCutoff}`).run();

export const binPhotoKeys = async (
  db: D1Database,
  orderId: string,
  code: string
) => {
  const { results } = await db
    .prepare(
      "SELECT object_key AS key FROM bin_photos WHERE order_id=? AND code=?"
    )
    .bind(orderId, code)
    .all<{ key: string }>();
  return results.map((row) => row.key);
};

// Rows go first and objects second: a failure in between leaves an unlisted object for the
// lifecycle rule to reclaim, never a listed photo whose file is gone. Object cleanup is best
// effort for the same reason.
export const deletePhotoObjects = async (
  bucket: R2Bucket | undefined,
  keys: string[]
) => {
  if (!bucket || !keys.length) {
    return;
  }
  try {
    await bucket.delete(keys);
  } catch (error) {
    console.warn(
      JSON.stringify({
        level: "warn",
        message: "bin photo cleanup failed",
        reason: error instanceof Error ? error.message : String(error),
      })
    );
  }
};

// Reads a request body into memory but stops at `limit` bytes, whatever Content-Length claims.
export const readCapped = async (
  stream: ReadableStream<Uint8Array> | null,
  limit: number
) => {
  if (!stream) {
    return new Uint8Array(0);
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > limit) {
      // oxlint-disable-next-line no-await-in-loop
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
};
