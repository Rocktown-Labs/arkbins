// Packing & Loading Help on native must follow the same selection rules as the website.
import { describe, expect, test } from "bun:test";

import {
  followBooking,
  helperCrewOptions,
  helperHourOptions,
  helperPriceLabel,
  helperWhen,
  resetHelper,
  setHelperCrew,
  setHelperDay,
  setHelperHours,
  stepHelperCrew,
  stepHelperHours,
  toggleHelper,
} from "./helpers";
import { createInitialBookingValues } from "./shared";
import type { BookingFormValues } from "./shared";

const now = new Date("2026-12-24T15:00:00Z");

const base = (patch: Partial<BookingFormValues> = {}): BookingFormValues => ({
  ...createInitialBookingValues("apartment", 14),
  deliveryDate: "2027-01-05",
  helperOtherDate: "2027-01-06",
  ...patch,
});

describe("helper selection", () => {
  test("starts off with the package recommendation as a preview", () => {
    const v = base();
    expect(v.helperOn).toBe(false);
    expect(helperPriceLabel(v)).toBe("+$220 for Apartment · 2 helpers × 2 hrs");
  });

  test("a larger crew raises hours to its minimum and marks the plan edited", () => {
    const v = stepHelperCrew(toggleHelper(base()), 1);
    expect(v.helperCrew).toBe(3);
    expect(v.helperHours).toBe(3);
    expect(v.helperEdited).toBe(true);
    expect(helperPriceLabel(v)).toBe("+$495 · 3 helpers × 3 hrs");
  });

  test("hours stay between the crew minimum and 6", () => {
    const v = toggleHelper(base());
    expect(stepHelperHours(v, -1).helperHours).toBe(2);
    let up = v;
    for (let i = 0; i < 6; i += 1) {
      up = stepHelperHours(up, 1);
    }
    expect(up.helperHours).toBe(6);
  });

  test("crew stays between 1 and 4", () => {
    let v = toggleHelper(base());
    for (let i = 0; i < 5; i += 1) {
      v = stepHelperCrew(v, 1);
    }
    expect(v.helperCrew).toBe(4);
    expect(v.helperHours).toBe(4);
  });

  test("Reset returns to the recommendation", () => {
    const v = resetHelper(stepHelperCrew(toggleHelper(base()), 1));
    expect([v.helperCrew, v.helperHours, v.helperEdited]).toEqual([
      2,
      2,
      false,
    ]);
  });

  test("turning help back on keeps the customer's own plan", () => {
    const edited = stepHelperHours(toggleHelper(base()), 2);
    const v = toggleHelper(toggleHelper(edited));
    expect([v.helperOn, v.helperHours]).toEqual([true, 4]);
  });

  test("an unedited plan follows a package change", () => {
    const prev = toggleHelper(base());
    const v = followBooking(prev, { ...prev, pkg: "large-home" }, now);
    expect([v.helperCrew, v.helperHours]).toEqual([3, 4]);
    const edited = stepHelperHours(prev, 1);
    const kept = followBooking(edited, { ...edited, pkg: "large-home" }, now);
    expect([kept.helperCrew, kept.helperHours]).toEqual([2, 3]);
  });
});

describe("helper day", () => {
  test("another day is never before drop-off", () => {
    const v = setHelperDay(
      base({ helperOtherDate: "2027-01-01" }),
      "other",
      now
    );
    expect(v.helperOtherDate).toBe("2027-01-06");
    const moved = followBooking(v, { ...v, deliveryDate: "2027-01-10" }, now);
    expect(moved.helperOtherDate).toBe("2027-01-10");
  });

  test("describes when helpers arrive", () => {
    expect(helperWhen(base())).toBe("drop-off day (Tue, Jan 5)");
    const other = setHelperDay(base(), "other", now);
    expect(helperWhen(other)).toBe("Wed, Jan 6 · 10 AM–12 PM");
  });

  test("dropdowns offer 1-4 helpers and hours from the crew minimum", () => {
    expect(helperCrewOptions()).toEqual([1, 2, 3, 4]);
    expect(helperHourOptions(2)).toEqual([2, 3, 4, 5, 6]);
    expect(helperHourOptions(3)[0]).toBe(3);
  });

  test("picking a crew from the dropdown keeps hours at the minimum", () => {
    const v = setHelperCrew(toggleHelper(base({ helperHours: 2 })), 4);
    expect(v.helperCrew).toBe(4);
    expect(v.helperHours).toBeGreaterThanOrEqual(helperHourOptions(4)[0]);
    expect(setHelperHours(v, 6).helperHours).toBe(6);
  });

  test("turning help on asks for a new agreement", () => {
    const signed = { ...base(), acceptedPolicy: true, eSignature: "Alex" };
    const on = toggleHelper(signed);
    expect(on.acceptedPolicy).toBe(false);
    expect(on.eSignature).toBe("Alex");
    expect(toggleHelper({ ...on, acceptedPolicy: true }).acceptedPolicy).toBe(
      true
    );
  });
});
