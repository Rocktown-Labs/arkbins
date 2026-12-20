// Sticker sheet maths: which codes to print and where each QR points. No React, no network.
import { canonicalBinCode } from "../../../server/src/bin-code";

export const STICKER_INCHES = 3;
export const MAX_SHEET_STICKERS = 120;

export interface StickerSpec {
  code: string;
  kind: "tote" | "donation";
}

const nextCodes = (start: string, count: number, kind: "BIN" | "DON") => {
  const canonical = canonicalBinCode(start);
  const max = kind === "BIN" ? 999 : 99;
  const first =
    canonical?.startsWith(kind) === true ? Number(canonical.slice(4)) : 1;
  const codes: string[] = [];
  for (let n = first; n <= max && codes.length < count; n += 1) {
    codes.push(`${kind}-${String(n).padStart(kind === "BIN" ? 3 : 2, "0")}`);
  }
  return codes;
};

const clampCount = (value: number, max: number) =>
  Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value), 0), max) : 0;

export const stickerRun = (input: {
  start: string;
  count: number;
  donationStart?: string;
  donations: number;
}): StickerSpec[] => {
  const totes = clampCount(input.count, MAX_SHEET_STICKERS);
  const donations = clampCount(input.donations, MAX_SHEET_STICKERS - totes);
  return [
    ...nextCodes(input.start, totes, "BIN").map((code) => ({
      code,
      kind: "tote" as const,
    })),
    ...nextCodes(input.donationStart ?? "DON-01", donations, "DON").map(
      (code) => ({ code, kind: "donation" as const })
    ),
  ];
};

// Real stickers point at the production site. A preview can point them at itself so a phone scan
// opens the build under test; only http(s) origins are accepted.
export const stickerUrl = (code: string, origin = "https://arkbins.com") => {
  const safe = /^https?:\/\/[^/?#\s]+$/u.test(origin)
    ? origin
    : "https://arkbins.com";
  return `${safe}/q/${code}`;
};

export const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size)
  );
