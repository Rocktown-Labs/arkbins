import { encode } from "uqr";

export interface QrMatrix {
  size: number;
  data: boolean[][];
}

export type QrEcc = "L" | "M" | "Q" | "H";

// Bounded: the sticker page encodes up to 120 new URLs per keystroke in its code field.
const QR_CACHE_LIMIT = 500;
const qrCache = new Map<string, QrMatrix>();
export const PRODUCTION_ORIGIN = "https://arkbins.com";

export const getCanonicalStickerUrl = (code: string): string =>
  `${PRODUCTION_ORIGIN}/q/${code.trim().toUpperCase()}`;

// Printed stickers use 'Q' (recovers ~25% damage: scuffs, tape, wet plastic).
export const getQrMatrix = (value: string, ecc: QrEcc = "M"): QrMatrix => {
  const key = `${ecc}:${value}`;
  const cached = qrCache.get(key);
  if (cached) {
    return cached;
  }
  const result = encode(value, { border: 0, ecc });
  const matrix: QrMatrix = { data: result.data, size: result.size };
  if (qrCache.size >= QR_CACHE_LIMIT) {
    const [oldest] = qrCache.keys();
    qrCache.delete(oldest ?? key);
  }
  qrCache.set(key, matrix);
  return matrix;
};
