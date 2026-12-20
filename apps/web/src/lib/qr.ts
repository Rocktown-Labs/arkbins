import { encode } from "uqr";

export interface QrMatrix {
  size: number;
  data: boolean[][];
}

export type QrEcc = "L" | "M" | "Q" | "H";

const qrCache = new Map<string, QrMatrix>();

export const getCanonicalStickerUrl = (code: string): string =>
  `https://arkbins.com/q/${code.trim().toUpperCase()}`;

// Printed stickers use 'Q' (recovers ~25% damage: scuffs, tape, wet plastic).
export const getQrMatrix = (value: string, ecc: QrEcc = "M"): QrMatrix => {
  const key = `${ecc}:${value}`;
  const cached = qrCache.get(key);
  if (cached) {
    return cached;
  }
  const result = encode(value, { border: 0, ecc });
  const matrix: QrMatrix = { data: result.data, size: result.size };
  qrCache.set(key, matrix);
  return matrix;
};
