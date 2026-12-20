// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  RentalCalendar,
  buildMonthWeeks,
} from "../../components/rental-calendar";

afterEach(cleanup);

describe("buildMonthWeeks", () => {
  it("drops elapsed weeks and keeps weekday columns aligned", () => {
    // December 2026 starts on a Tuesday; from the 21st only two weeks remain.
    const weeks = buildMonthWeeks(2026, 11, "2026-12-21", "2027-06-30");
    expect(weeks).toHaveLength(2);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    // The 20th (a Sunday) is hidden, so the 21st sits in the Monday column.
    expect(weeks[0].map((cell) => cell.day)).toEqual([
      null,
      21,
      22,
      23,
      24,
      25,
      26,
    ]);
    expect(weeks[1].map((cell) => cell.day)).toEqual([
      27,
      28,
      29,
      30,
      31,
      null,
      null,
    ]);
  });

  it("blanks days after the booking horizon", () => {
    const weeks = buildMonthWeeks(2027, 0, "2026-12-21", "2027-01-05");
    const days = weeks.flat().flatMap((cell) => (cell.day ? [cell.day] : []));
    expect(days).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("RentalCalendar", () => {
  it("shows no past dates or months and marks today when a window is open", () => {
    // 7:59 AM CST on Dec 20, 2026: today still has every window open.
    render(
      <RentalCalendar
        deliveryDate="2026-12-21"
        weeks={2}
        now={new Date("2026-12-20T13:59:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(screen.getByText("December 2026")).toBeTruthy();
    const previous = screen.getByRole("button", { name: "Previous month" });
    expect((previous as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Dec 19\b/u })).toBeNull();
    expect(
      screen.getByRole("button", { name: /Dec 20\b.*today/u })
    ).toBeTruthy();
  });

  it("starts at tomorrow once today's last window has started", () => {
    // 4:00 PM CST: the 4–6 PM window has started.
    render(
      <RentalCalendar
        deliveryDate="2026-12-21"
        weeks={2}
        now={new Date("2026-12-20T22:00:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(screen.queryByRole("button", { name: /Dec 20\b/u })).toBeNull();
    expect(screen.getByRole("button", { name: /Dec 21\b/u })).toBeTruthy();
  });
});
