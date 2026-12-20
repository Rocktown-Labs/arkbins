import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync(
  new URL("../../styles/app.css", import.meta.url),
  "utf-8"
);

describe("homepage mobile showcase layout", () => {
  it("keeps the family app showcase from forcing a wide grid track", () => {
    expect(css).toContain(
      "grid-template-columns: minmax(0, 0.96fr) minmax(0, 1.04fr);"
    );
    expect(css).toContain(".app-showcase-grid > *");
    expect(css).toContain(".app-preview-panel .member-filter-row");
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("grid-template-columns: 56px minmax(0, 1fr) auto;");
  });

  it("keeps homepage content above the mobile bottom nav", () => {
    expect(css).toContain(
      "padding-bottom: calc(120px + env(safe-area-inset-bottom));"
    );
  });
});
