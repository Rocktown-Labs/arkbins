import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ADDON_PRICING,
  formatPriceCompact,
  getPackagePrice,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  REPLACEMENT_FEES,
} from "../bundles";
import { HELPER_RATE_LABEL } from "../packing-help";

const llms = readFileSync(
  fileURLToPath(new URL("../../../public/llms.txt", import.meta.url)),
  "utf-8"
);
const sitemap = readFileSync(
  fileURLToPath(new URL("../../../public/sitemap.xml", import.meta.url)),
  "utf-8"
);

// public/llms.txt is a static file, so these checks keep its prices and
// package facts in step with bundles.ts and packing-help.ts.
describe("public/llms.txt", () => {
  it("opens with an H1 and a summary", () => {
    expect(llms.startsWith("# ArkBins\n\n> ")).toBe(true);
  });

  it("lists every package with its 1, 2 and 3 week prices", () => {
    for (const key of PACKAGE_ORDER) {
      const pkg = MOVE_PACKAGES[key];
      const prices = ([7, 14, 21] as const)
        .map((days) => formatPriceCompact(getPackagePrice(key, days)))
        .join(" / ");
      const line = llms
        .split("\n")
        .find((l) => l.startsWith(`- [${pkg.name}](`));
      expect(line).toBeDefined();
      expect(line).toContain(`https://arkbins.com/book?package=${key}`);
      expect(line).toContain(pkg.tagline);
      expect(line).toContain(prices);
    }
  });

  it("matches the add-on, helper and replacement prices", () => {
    expect(llms).toContain(
      `Extra 10 bins ${formatPriceCompact(ADDON_PRICING.extraTenBins)}`
    );
    expect(llms).toContain(
      `extra dolly ${formatPriceCompact(ADDON_PRICING.extraDolly)}`
    );
    expect(llms).toContain(
      `extra red-lid donation bin ${formatPriceCompact(ADDON_PRICING.extraDonationBin)}`
    );
    expect(llms).toContain(`${HELPER_RATE_LABEL} per helper per hour`);
    expect(llms).toContain(
      `${formatPriceCompact(ADDON_PRICING.outOfTownMove)} distance fee`
    );
    expect(llms).toContain(`over ${LONG_DISTANCE_FREE_MILES} driving miles`);
    expect(llms).toContain(
      `${formatPriceCompact(REPLACEMENT_FEES.bin)} per bin, ${formatPriceCompact(REPLACEMENT_FEES.dolly)} per dolly`
    );
  });

  it("links only public pages", () => {
    const links = [...llms.matchAll(/\]\((?<url>https:[^)]+)\)/gu)].map(
      (m) => m.groups?.url ?? ""
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.startsWith("https://arkbins.com/")).toBe(true);
      expect(link).not.toMatch(/\/(?:q|bin|admin|dashboard|my-move|join)\b/u);
    }
  });
});

describe("public/sitemap.xml", () => {
  it("keeps QR, bin and customer pages out", () => {
    expect(sitemap).not.toMatch(
      /arkbins\.com\/(?:q|bin|admin|dashboard|my-move|join|sign-in|stickers)\b/u
    );
  });
});
