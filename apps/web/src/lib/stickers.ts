// Sticker sheet maths: which codes to print and where each QR points. No React, no network.
// bin-code.ts is dependency-free on purpose: it is the one code scheme for server and web.
import { canonicalBinCode } from "../../../server/src/bin-code";
import { PRODUCTION_ORIGIN } from "./site";

export const MAX_SHEET_STICKERS = 120;

// The /stickers page's search params when opened from the panels (route search is required).
export const STICKER_SHEET_DEFAULTS = {
  count: 10,
  don: 2,
  start: "BIN-001",
  target: "live",
} as const satisfies {
  count: number;
  don: number;
  start: string;
  target: "here" | "live";
};

export interface StickerSpec {
  code: string;
  kind: "tote" | "donation";
}

const nextCodes = (start: string, count: number, kind: "BIN" | "DON") => {
  const canonical = canonicalBinCode(start);
  const first =
    canonical?.startsWith(kind) === true ? Number(canonical.slice(4)) : 1;
  const codes: string[] = [];
  for (let n = first; codes.length < count; n += 1) {
    // canonicalBinCode pads the number and rejects codes past the range, ending the run.
    const code = canonicalBinCode(`${kind}-${n}`);
    if (!code) {
      break;
    }
    codes.push(code);
  }
  return codes;
};

export const clampCount = (value: number, max: number) =>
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
export const stickerUrl = (code: string, origin = PRODUCTION_ORIGIN) => {
  const safe = /^https?:\/\/[^/?#\s]+$/u.test(origin)
    ? origin
    : PRODUCTION_ORIGIN;
  return `${safe}/q/${code}`;
};

export const chunk = <T>(items: T[], size: number) => {
  const step = Number.isFinite(size) ? Math.max(Math.trunc(size), 1) : 1;
  return Array.from({ length: Math.ceil(items.length / step) }, (_, i) =>
    items.slice(i * step, i * step + step)
  );
};
