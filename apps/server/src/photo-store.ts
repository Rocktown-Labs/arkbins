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

// Deletes the objects behind a bin's photos; the rows go with the bin (ON DELETE CASCADE).
export const deleteBinPhotoObjects = async (
  db: D1Database,
  bucket: R2Bucket | undefined,
  orderId: string,
  code: string
) => {
  if (!bucket) {
    return;
  }
  const { results } = await db
    .prepare(
      "SELECT object_key AS key FROM bin_photos WHERE order_id=? AND code=?"
    )
    .bind(orderId, code)
    .all<{ key: string }>();
  if (results.length) {
    await bucket.delete(results.map((r) => r.key));
  }
};
