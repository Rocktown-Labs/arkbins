// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BookPlanner,
  plannerLengths,
  shortWindow,
} from "../../components/book-planner";
import { createInitialBookingValues } from "../booking-validation";
import type { BookingFormValues, FieldErrors } from "../booking-validation";
import { getPackagePrice } from "../bundles";
import type { RentalDays } from "../bundles";
import { formatCurrency } from "../tax";

afterEach(cleanup);

const renderPlanner = (values: BookingFormValues, errors: FieldErrors = {}) => {
  const onField = vi.fn();
  render(
    <BookPlanner
      values={values}
      errors={errors}
      now={new Date("2026-12-23T15:00:00Z")}
      pickupDate={values.deliveryDate}
      deliveryWindowOptions={["8:00 AM – 10:00 AM", "10:00 AM – 12:00 PM"]}
      timingNotice=""
      onField={onField}
    />
  );
  return onField;
};

describe("book planner", () => {
  it("orders the sections Length, Bins, Date, Times and starts with placeholder summaries", () => {
    renderPlanner(createInitialBookingValues("apartment", 14));
    const titles = [...document.querySelectorAll(".book-acc-title")].map(
      (t) => t.textContent
    );
    expect(titles).toEqual(["Length", "Bins", "Date", "Times"]);
    const summaries = [...document.querySelectorAll(".book-acc-summary")].map(
      (s) => s.textContent
    );
    expect(summaries).toEqual([
      "Choose length",
      "Choose bins",
      "Choose date",
      "Choose times",
    ]);
    const pills = [...document.querySelectorAll(".book-length-pill strong")];
    expect(pills.map((p) => p.textContent)).toEqual([
      "1 week",
      "2 weeks",
      "3 weeks",
      "4 weeks",
    ]);
    expect(document.querySelector(".book-length-pill.is-on")).toBeNull();
  });

  it("supports controlled sections and prompt text", () => {
    const onOpenSection = vi.fn();
    const onCompleteSection = vi.fn();
    render(
      <BookPlanner
        values={createInitialBookingValues("apartment", 14)}
        errors={{}}
        now={new Date("2026-12-23T15:00:00Z")}
        pickupDate="2027-01-07"
        deliveryWindowOptions={["8:00 AM – 10:00 AM", "10:00 AM – 12:00 PM"]}
        timingNotice=""
        openSection={2}
        touchedSections={new Set([1])}
        onOpenSection={onOpenSection}
        onCompleteSection={onCompleteSection}
        prompt="Choose a bin package to continue."
        onField={vi.fn()}
      />
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "Choose a bin package to continue."
    );
    expect(document.querySelector(".pkg-radio-row.selected")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Small Home Move/u }));
    expect(onCompleteSection).toHaveBeenCalledWith(2, 3);
    fireEvent.click(screen.getByRole("button", { name: /Length/u }));
    expect(onOpenSection).toHaveBeenCalledWith(1);
  });

  it("keeps a 30-day rental from a link instead of shortening it", () => {
    expect(plannerLengths(14)).not.toContain(30);
    expect(plannerLengths(30 as RentalDays)).toContain(30);
  });

  it("opens Bins after a length pick, priced for the length and shows times side by side", () => {
    const onField = renderPlanner(createInitialBookingValues("apartment", 14));
    fireEvent.click(screen.getByRole("button", { name: /3 weeks/u }));
    expect(onField).toHaveBeenCalledWith("rentalDays", 21);
    expect(
      screen.getAllByText(formatCurrency(getPackagePrice("apartment", 14)), {
        selector: ".pkg-radio-price",
        exact: false,
      }).length
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Times/u }));
    expect(screen.getByLabelText("Delivery time")).toBeTruthy();
    expect(screen.getByLabelText("Pickup time")).toBeTruthy();
    expect(screen.getByLabelText("Delivery time").closest(".book-times")).toBe(
      screen.getByLabelText("Pickup time").closest(".book-times")
    );
  });

  it("shortens window labels for display only", () => {
    expect(shortWindow("8:00 AM – 10:00 AM")).toBe("8–10 AM");
    expect(shortWindow("10:00 AM – 12:00 PM")).toBe("10 AM–12 PM");
    expect(shortWindow("Anytime")).toBe("Anytime");
  });

  it("shows a blocking pickup error even while the Times section is closed", () => {
    renderPlanner(createInitialBookingValues("apartment", 14), {
      pickupWindow: "Choose a 2-hour pickup window.",
    });
    expect(screen.getByText("Choose a 2-hour pickup window.")).toBeTruthy();
    expect(screen.queryByLabelText("Pickup time")).toBeNull();
  });

  it("moves time errors next to the selects when Times is open", () => {
    renderPlanner(createInitialBookingValues("apartment", 14), {
      pickupWindow: "Choose a 2-hour pickup window.",
    });
    fireEvent.click(screen.getByRole("button", { name: /Times/u }));
    const pickup = screen.getByLabelText("Pickup time");
    expect(pickup.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText("Choose a 2-hour pickup window.")).toHaveLength(
      1
    );
    expect(pickup.getAttribute("aria-describedby")).toBe("pickup-window-error");
  });
});
