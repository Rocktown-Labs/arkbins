import { render } from "@testing-library/react";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";

import { StickerDecal } from "../../components/sticker-sheet";

// Rasterise the QR path exactly as the sticker SVG draws it (300-unit decal), then decode.
const decodeDecal = (d: string, scale = 4) => {
  const side = 300 * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const m of d.matchAll(/M(?<x>[\d.]+),(?<y>[\d.]+)h(?<w>[\d.]+)/gu)) {
    const [x, y, w] = [
      Number(m.groups?.x),
      Number(m.groups?.y),
      Number(m.groups?.w),
    ];
    for (
      let py = Math.round(y * scale);
      py < Math.round((y + w) * scale);
      py += 1
    ) {
      for (
        let px = Math.round(x * scale);
        px < Math.round((x + w) * scale);
        px += 1
      ) {
        pixels.fill(0, (py * side + px) * 4, (py * side + px) * 4 + 3);
      }
    }
  }
  return jsQR(pixels, side, side)?.data;
};

describe("StickerDecal", () => {
  it("draws a 3in sticker whose QR scans to the bin URL", () => {
    const { container } = render(
      <StickerDecal sticker={{ code: "BIN-042", kind: "tote" }} />
    );
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("3in");
    expect(container.textContent).toContain("BIN-042");
    const d = container
      .querySelector("path.sticker-qr-modules")
      ?.getAttribute("d");
    expect(decodeDecal(d ?? "")).toBe("https://arkbins.com/q/BIN-042");
  });

  it("scales for the stack demo and still scans", () => {
    const { container } = render(
      <StickerDecal
        inches={1.5}
        origin="http://localhost:3001"
        sticker={{ code: "DON-03", kind: "donation" }}
      />
    );
    expect(container.querySelector("svg")?.getAttribute("width")).toBe("1.5in");
    const d = container
      .querySelector("path.sticker-qr-modules")
      ?.getAttribute("d");
    expect(decodeDecal(d ?? "")).toBe("http://localhost:3001/q/DON-03");
  });
});
