// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  RentalCalendar,
  buildMonthWeeks,
  rentalDurationLabel,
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
        rentalDays={14}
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
    // 5:59 PM CST: the 6–8 PM window is still open.
    const { rerender } = render(
      <RentalCalendar
        deliveryDate="2026-12-21"
        rentalDays={14}
        now={new Date("2026-12-20T23:59:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(
      screen.getByRole("button", { name: /Dec 20\b.*today/u })
    ).toBeTruthy();

    // 6:00 PM CST: the 6–8 PM window has started.
    rerender(
      <RentalCalendar
        deliveryDate="2026-12-21"
        rentalDays={14}
        now={new Date("2026-12-21T00:00:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(screen.queryByRole("button", { name: /Dec 20\b/u })).toBeNull();
    expect(screen.getByRole("button", { name: /Dec 21\b/u })).toBeTruthy();
  });

  it("highlights a 30-day rental across months and labels both ends", () => {
    render(
      <RentalCalendar
        deliveryDate="2026-12-21"
        rentalDays={30}
        now={new Date("2026-12-21T00:00:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(screen.getByText("30 days")).toBeTruthy();
    expect(screen.getByText("Mon, Dec 21 → Wed, Jan 20")).toBeTruthy();
    // Both months render; CSS shows the second beside the first on wide screens.
    expect(screen.getByLabelText("December 2026")).toBeTruthy();
    expect(screen.getByLabelText("January 2027")).toBeTruthy();
    const delivery = screen.getByRole("button", {
      name: /Dec 21\b.*Delivery date/u,
    });
    expect(delivery.textContent).toBe("21Delivery");
    const pickup = screen.getByRole("button", {
      name: /Jan 20\b.*Pickup date/u,
    });
    expect(pickup.textContent).toBe("20Pickup");
    expect(pickup.className).toContain("is-pickup");
    const inRange = [...document.querySelectorAll(".cal-day.is-range")];
    // Dec 22 through Jan 19.
    expect(inRange).toHaveLength(29);
    expect(
      screen.getByRole("button", { name: /Rental continues into January/u })
        .textContent
    ).toContain("Pickup Wed, Jan 20");
    expect(screen.getByText("Pickup (30 days)")).toBeTruthy();
  });

  it("moves pickup when the rental length changes", () => {
    const props = {
      deliveryDate: "2026-12-21",
      now: new Date("2026-12-21T00:00:00Z"),
      onSelectDeliveryDate: () => null,
    };
    const { rerender } = render(<RentalCalendar {...props} rentalDays={7} />);
    expect(
      screen.getByRole("button", { name: /Dec 28\b.*Pickup date/u })
    ).toBeTruthy();
    expect(document.querySelectorAll(".cal-day.is-range")).toHaveLength(6);
    expect(
      screen.queryByRole("button", { name: /Rental continues/u })
    ).toBeNull();
    rerender(<RentalCalendar {...props} rentalDays={28} />);
    expect(
      screen.getByRole("button", { name: /Jan 18\b.*Pickup date/u })
    ).toBeTruthy();
    expect(screen.getByText("4 weeks · 28 days")).toBeTruthy();
    expect(document.querySelectorAll(".cal-day.is-range")).toHaveLength(27);
  });

  it("shows a pickup past the booking horizon without making it bookable", () => {
    // Latest delivery is 180 days out (Jun 18, 2027), so pickup lands in July.
    render(
      <RentalCalendar
        deliveryDate="2027-06-18"
        rentalDays={30}
        now={new Date("2026-12-21T00:00:00Z")}
        onSelectDeliveryDate={() => null}
      />
    );
    expect(screen.getByLabelText("July 2027")).toBeTruthy();
    const pickup = document.querySelector(".cal-day.is-pickup");
    expect(pickup?.tagName).toBe("SPAN");
    expect(pickup?.textContent).toBe("18Pickup");
    expect(screen.queryByRole("button", { name: /Jun 19\b/u })).toBeNull();
  });
});

describe("rentalDurationLabel", () => {
  it("adds the day count to whole weeks", () => {
    expect(rentalDurationLabel(7)).toBe("1 week · 7 days");
    expect(rentalDurationLabel(28)).toBe("4 weeks · 28 days");
    expect(rentalDurationLabel(30)).toBe("30 days");
  });
});
