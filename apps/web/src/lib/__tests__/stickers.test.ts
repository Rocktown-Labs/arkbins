import jsQR from "jsqr";
import { describe, expect, it } from "vitest";

import { getQrMatrix } from "../qr";
import { chunk, stickerRun, stickerUrl } from "../stickers";

// Paint a QR matrix to RGBA pixels (4-module white quiet zone) and decode it like a phone would.
const decode = (value: string, pixelsPerModule = 6) => {
  const matrix = getQrMatrix(value, "Q");
  const modules = matrix.size + 8;
  const side = modules * pixelsPerModule;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const r = Math.floor(y / pixelsPerModule) - 4;
      const c = Math.floor(x / pixelsPerModule) - 4;
      if (matrix.data[r]?.[c] === true) {
        const at = (y * side + x) * 4;
        pixels.fill(0, at, at + 3);
      }
    }
  }
  return jsQR(pixels, side, side)?.data;
};

describe("sticker QR codes", () => {
  it("decode back to the exact sticker URL", () => {
    for (const code of ["BIN-001", "BIN-042", "BIN-999", "DON-07"]) {
      expect(decode(stickerUrl(code))).toBe(`https://arkbins.com/q/${code}`);
    }
  });

  it("decode when pointed at a preview origin", () => {
    const url = stickerUrl("BIN-010", "https://pr-31.arkbins.pages.dev");
    expect(decode(url)).toBe("https://pr-31.arkbins.pages.dev/q/BIN-010");
  });

  it("refuse unsafe origins", () => {
    expect(stickerUrl("BIN-001", "data:text/html,hi")).toBe(
      "https://arkbins.com/q/BIN-001"
    );
    expect(stickerUrl("BIN-001", "https://evil.test/path")).toBe(
      "https://arkbins.com/q/BIN-001"
    );
  });
});

describe("stickerRun", () => {
  it("counts up from the start code and appends donation totes", () => {
    const run = stickerRun({ count: 3, donations: 2, start: "bin-9" });
    expect(run.map((s) => s.code)).toEqual([
      "BIN-009",
      "BIN-010",
      "BIN-011",
      "DON-01",
      "DON-02",
    ]);
    expect(run.at(-1)?.kind).toBe("donation");
  });

  it("caps the sheet and stops at the last valid code", () => {
    expect(
      stickerRun({ count: 9999, donations: 50, start: "BIN-001" })
    ).toHaveLength(120);
    expect(stickerRun({ count: 5, donations: 0, start: "BIN-998" })).toEqual([
      { code: "BIN-998", kind: "tote" },
      { code: "BIN-999", kind: "tote" },
    ]);
    expect(
      stickerRun({ count: -2, donations: Number.NaN, start: "x" })
    ).toEqual([]);
  });

  it("chunks into pages of six", () => {
    expect(chunk([1, 2, 3, 4, 5, 6, 7], 6)).toEqual([[1, 2, 3, 4, 5, 6], [7]]);
  });
});
