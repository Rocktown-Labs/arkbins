import { describe, expect, test } from "vitest";

import { parseToteCount, toteSummary } from "../tote-ledger";
import type { ToteFlow } from "../tote-ledger";

const flow = (over: Partial<ToteFlow> = {}): ToteFlow => ({
  physical: 100,
  planned: 0,
  received: 0,
  peak: 0,
  shortfall: 0,
  coveredByPlanned: 0,
  uncovered: 0,
  ...over,
});

describe("toteSummary", () => {
  test("says shelf stock is enough when peak fits on the shelf", () => {
    expect(toteSummary(flow({ peak: 80 }))).toEqual({
      tone: "ok",
      text: "Shelf stock covers peak demand.",
    });
  });

  test("names the shortfall that planned totes cover", () => {
    expect(
      toteSummary(flow({ peak: 110, shortfall: 10, coveredByPlanned: 10 }))
    ).toMatchObject({
      tone: "warn",
      text: expect.stringContaining("10 totes beyond shelf stock"),
    });
  });

  test("flags uncovered totes as overbooked", () => {
    expect(
      toteSummary(
        flow({ peak: 130, shortfall: 30, coveredByPlanned: 10, uncovered: 20 })
      )
    ).toMatchObject({
      tone: "bad",
      text: expect.stringContaining("20 totes short"),
    });
  });
});

describe("parseToteCount", () => {
  test("accepts whole non-negative counts only", () => {
    expect(parseToteCount(" 12 ")).toBe(12);
    expect(parseToteCount("0")).toBe(0);
    expect(parseToteCount("-1")).toBeNull();
    expect(parseToteCount("1.5")).toBeNull();
    expect(parseToteCount("")).toBeNull();
    expect(parseToteCount("11", 10)).toBeNull();
  });
});
