// Compact Bins & dates and Details: summaries, error routing and route status.
import { describe, expect, test } from "bun:test";

import { createInitialBookingValues } from "./shared";
import {
  addressSummary,
  binsSummary,
  contactSummary,
  deliverySummary,
  lastShownDate,
  placeLine,
  rentalSpanLine,
  routeStatus,
  sectionError,
  sectionsWithErrors,
} from "./wizard";

describe("Bins & dates accordions", () => {
  test("closed Bins shows the package, bin count and price for the length", () => {
    expect(binsSummary("small-home", 14)).toBe(
      "Small Home Move · 40 bins · $349.00"
    );
  });

  test("closed Delivery shows the drop-off day, window and pickup day", () => {
    expect(
      deliverySummary(
        { deliveryDate: "2026-12-26", deliveryWindow: "10:00 AM – 12:00 PM" },
        "2027-01-09"
      )
    ).toBe("Sat, Dec 26 · 10 AM–12 PM → Jan 9");
  });

  test("the calendar line names both days and the rental length", () => {
    expect(rentalSpanLine("2026-12-26", "2027-01-09", 14)).toBe(
      "Sat, Dec 26 → Sat, Jan 9 · 2 weeks"
    );
  });

  test("a pickup past the booking horizon stays visible", () => {
    expect(lastShownDate("2027-06-20", "2027-07-04")).toBe("2027-07-04");
    expect(lastShownDate("2027-06-20", "2027-01-09")).toBe("2027-06-20");
  });

  test("errors open the accordion that holds the field", () => {
    expect(sectionsWithErrors({})).toEqual([]);
    expect(sectionsWithErrors({ pickupWindow: "Choose" })).toEqual([
      "delivery",
    ]);
    expect(
      sectionsWithErrors({ pkg: "Choose", deliveryDate: "Tap a date" })
    ).toEqual(["bins", "delivery"]);
    expect(
      sectionsWithErrors({
        email: "Enter an email",
        deliveryStreet: "Pick one",
      })
    ).toEqual(["contact", "address"]);
  });

  test("a closed accordion shows its own first error", () => {
    const errors = { deliveryDate: "Tap a date", pickupUnit: "Too long" };
    expect(sectionError(errors, "delivery")).toBe("Tap a date");
    expect(sectionError(errors, "address")).toBe("Too long");
    expect(sectionError(errors, "bins")).toBeUndefined();
  });
});

describe("Details address status", () => {
  const route = {
    request: "{}",
    travel: true,
    miles: 212.4,
    city: "Searcy",
    taxRateBps: null,
  };

  test("one line joins verified and route checked", () => {
    expect(
      routeStatus({ verified: true, pending: false, route, last: false })
    ).toBe("Route checked");
    expect(
      routeStatus({ verified: true, pending: false, route, last: true })
    ).toBe("Route checked · 212 mi, out-of-town move");
  });

  test("pending and unverified addresses", () => {
    expect(
      routeStatus({
        verified: true,
        pending: true,
        route: undefined,
        last: true,
      })
    ).toBe("Checking route…");
    expect(
      routeStatus({ verified: false, pending: true, route, last: true })
    ).toBeUndefined();
  });

  test("place line", () => {
    expect(placeLine("Little Rock", "72201")).toBe("Little Rock, AR 72201");
  });
});

describe("Details accordions", () => {
  const base = createInitialBookingValues();

  test("contact summary prefers name and phone", () => {
    expect(
      contactSummary({ ...base, fullName: "", email: "", phone: "" })
    ).toBe("Name, email and phone");
    expect(
      contactSummary({
        ...base,
        fullName: "Jamie Rivera",
        email: "jamie@example.com",
        phone: "5015550123",
      })
    ).toBe("Jamie Rivera · (501) 555-0123");
  });

  test("address summary names what is missing or where it goes", () => {
    expect(addressSummary(base)).toBe("Add the delivery address");
    const verified = {
      ...base,
      deliveryStreet: "1200 Main St",
      deliveryCity: "Little Rock",
      deliveryAddressVerified: true,
    };
    expect(addressSummary(verified)).toBe("1200 Main St, Little Rock, AR");
    expect(
      addressSummary({
        ...verified,
        samePickupAddress: false,
        pickupCity: "Searcy",
      })
    ).toBe("1200 Main St, Little Rock, AR → Searcy, AR");
  });
});
