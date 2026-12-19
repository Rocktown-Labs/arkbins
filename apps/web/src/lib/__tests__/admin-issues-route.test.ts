import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("/admin/issues route", () => {
  it("registers a file route so the issue queue is not a 404", () => {
    const source = readFileSync(
      new URL("../../routes/admin/issues.tsx", import.meta.url),
      "utf-8"
    );
    expect(source).toContain('createFileRoute("/admin/issues")');
  });
});
