// The native date pickers must lay out months and bookable days correctly.
import { describe, expect, test } from "bun:test";

import {
  addMonths,
  canShowMonth,
  isBetween,
  isBookable,
  monthGrid,
  monthLabel,
  monthOf,
  visibleWeeks,
} from "./calendar";

describe("monthGrid", () => {
  test("December 2026 starts on a Tuesday and fills whole weeks", () => {
    const weeks = monthGrid("2026-12");
    expect(weeks[0]).toEqual([
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(weeks).toHaveLength(5);
    expect(weeks.at(-1)?.slice(0, 5)).toEqual([
      "2026-12-27",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  test("a leap February has 29 days", () => {
    const days = monthGrid("2028-02").flat().filter(Boolean);
    expect(days).toHaveLength(29);
    expect(days.at(-1)).toBe("2028-02-29");
  });
});

describe("months", () => {
  test("moves across the year end both ways", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(monthOf("2027-01-09")).toBe("2027-01");
  });

  test("labels the month in words", () => {
    expect(monthLabel("2026-12")).toBe("December 2026");
  });

  test("only shows months inside the booking range", () => {
    expect(canShowMonth("2026-12", "2026-12-26", "2027-02-20")).toBe(true);
    expect(canShowMonth("2026-11", "2026-12-26", "2027-02-20")).toBe(false);
    expect(canShowMonth("2027-03", "2026-12-26", "2027-02-20")).toBe(false);
  });
});

describe("days", () => {
  test("bookable days include both ends of the range", () => {
    expect(isBookable("2026-12-26", "2026-12-26", "2027-02-20")).toBe(true);
    expect(isBookable("2027-02-20", "2026-12-26", "2027-02-20")).toBe(true);
    expect(isBookable("2026-12-25", "2026-12-26", "2027-02-20")).toBe(false);
    expect(isBookable("2027-02-21", "2026-12-26", "2027-02-20")).toBe(false);
  });

  test("the rental span leaves out its own ends", () => {
    expect(isBetween("2026-12-30", "2026-12-26", "2027-01-09")).toBe(true);
    expect(isBetween("2026-12-26", "2026-12-26", "2027-01-09")).toBe(false);
    expect(isBetween("2026-12-30", "2026-12-26")).toBe(false);
  });
});

describe("visible days (web rule)", () => {
  test("past days are blank and fully past weeks are dropped", () => {
    const weeks = visibleWeeks("2026-12", "2026-12-26", "2027-06-20");
    expect(weeks).toEqual([
      [null, null, null, null, null, null, "2026-12-26"],
      [
        "2026-12-27",
        "2026-12-28",
        "2026-12-29",
        "2026-12-30",
        "2026-12-31",
        null,
        null,
      ],
    ]);
  });

  test("a pickup past the horizon still shows, later days do not", () => {
    const weeks = visibleWeeks("2027-01", "2026-12-26", "2027-01-09");
    expect(weeks.flat().findLast(Boolean)).toBe("2027-01-09");
    expect(weeks).toHaveLength(2);
  });
});
