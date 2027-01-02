// The native order flow must build the same checkout body and totals as the website.
import { describe, expect, test } from "bun:test";

import {
  addonSummary,
  checkoutBody,
  deliveryLine,
  pickupLine,
  isStripeCheckoutUrl,
  nextAttempt,
  quoteFor,
  routeReady,
  routeRequest,
  validateUpTo,
} from "./booking";
import { createInitialBookingValues, validateFullBooking } from "./shared";
import type { BookingFormValues } from "./shared";

const now = new Date("2026-12-24T15:00:00Z");

const filled = (patch: Partial<BookingFormValues> = {}): BookingFormValues => ({
  ...createInitialBookingValues("apartment", 14),
  deliveryDate: "2027-01-05",
  fullName: "Pat Mover",
  email: "pat@example.com",
  phone: "5015550100",
  deliveryStreet: "100 Main St",
  deliveryCity: "Searcy",
  deliveryZip: "72143",
  deliveryAddressVerified: true,
  samePickupAddress: true,
  acceptedPolicy: true,
  eSignature: "Pat Mover",
  ...patch,
});

describe("route check", () => {
  test("waits for a verified address", () => {
    expect(routeRequest(filled({ deliveryAddressVerified: false }))).toBeNull();
  });

  test("asks with the full delivery line and no pickup when it is the same", () => {
    expect(routeRequest(filled({ deliveryUnit: "Unit B" }))).toEqual({
      delivery: "100 Main St, Searcy, AR 72143",
      pickup: undefined,
    });
  });

  test("an answer for other addresses is not ready", () => {
    const v = filled();
    const route = {
      request: JSON.stringify(routeRequest(v)),
      travel: false,
      miles: 3,
      city: "Searcy",
      taxRateBps: 1125,
    };
    expect(routeReady(v, route)).toBe(true);
    expect(routeReady(filled({ deliveryStreet: "200 Main St" }), route)).toBe(
      false
    );
  });
});

describe("steps", () => {
  test("Details is blocked until the route check is ready", () => {
    const blocked = validateUpTo(filled(), 4, false, now);
    expect(blocked?.step).toBe(3);
    expect(blocked?.errors.deliveryStreet).toBe(
      "Still verifying your address—try again in a moment."
    );
    expect(validateUpTo(filled(), 4, true, now)).toBeNull();
  });

  test("a missing name sends the customer back to Details", () => {
    const blocked = validateUpTo(filled({ fullName: "" }), 5, true, now);
    expect(blocked?.step).toBe(3);
    expect(blocked?.errors.fullName).toBeTruthy();
  });
});

describe("quote", () => {
  test("shows the pre-tax total; Stripe adds tax at checkout", () => {
    const q = quoteFor(filled());
    expect(q.pricing.taxableSubtotal).toBe(199);
    expect(q.labor).toBe(0);
    expect(q.taxLabel).toBe("Added at checkout");
    expect(q.taxRowLabel).toBe("Tax");
    expect(q.due).toBe("$199.00");
    expect(q.pickupDate).toBe("2027-01-19");
  });

  test("adds Packing & Loading Help as labor", () => {
    const q = quoteFor(
      filled({ helperOn: true, helperCrew: 2, helperHours: 3 })
    );
    expect(q.labor).toBe(330);
    expect(q.due).toBe("$529.00");
  });

  test("an out-of-state address shows a plain Tax row", () => {
    expect(quoteFor(filled({ deliveryCity: "Memphis, TN" })).taxRowLabel).toBe(
      "Tax"
    );
  });
});

describe("checkout body", () => {
  test("matches the website's body", () => {
    const result = validateFullBooking(
      filled({ extraTenBins: 1, notes: "Gate code 12" }),
      now
    );
    expect(result.valid).toBe(true);
    if (!result.sanitized) {
      throw new Error("expected a valid booking");
    }
    expect(
      checkoutBody(
        result.sanitized,
        { city: "Searcy" },
        "100 Main St, Searcy, AR 72143",
        undefined
      )
    ).toEqual({
      email: "pat@example.com",
      kit: "2br",
      days: 14,
      city: "Searcy",
      startDate: "2027-01-05",
      deliveryWindow: "10-12",
      deliveryAddress: "100 Main St, Searcy, AR 72143",
      pickupAddress: undefined,
      contactPhone: "(501) 555-0100",
      notes: "Gate code 12",
      extras: {
        stacks: 1,
        dollies: 0,
        donations: 1,
        blankets: 0,
        travel: false,
      },
      agreement: {
        name: "Pat Mover",
        signature: "Pat Mover",
        pickup: "12:00 PM \u2013 2:00 PM",
        accepted: true,
      },
    });
  });

  test("sends helpers for another day with date and window", () => {
    const result = validateFullBooking(
      filled({
        helperOn: true,
        helperCrew: 3,
        helperHours: 4,
        helperDay: "other",
        helperOtherDate: "2027-01-06",
        helperOtherWindow: "8:00 AM \u2013 10:00 AM",
      }),
      now
    );
    expect(result.valid).toBe(true);
    if (!result.sanitized) {
      throw new Error("expected a valid booking");
    }
    const body = checkoutBody(
      result.sanitized,
      { city: "Searcy" },
      "x",
      undefined
    );
    expect(body.helpers).toEqual({
      crew: 3,
      hours: 4,
      dayMode: "other",
      date: "2027-01-06",
      window: "08-10",
    });
  });

  test("validates and maps the early and late daily windows", () => {
    for (const [label, code] of [
      ["6:00 AM \u2013 8:00 AM", "06-08"],
      ["6:00 PM \u2013 8:00 PM", "18-20"],
    ] as const) {
      const result = validateFullBooking(
        filled({
          deliveryWindow: label,
          pickupWindow: label,
        }),
        now
      );
      expect(result.valid).toBe(true);
      if (!result.sanitized) {
        throw new Error(`expected valid booking for ${code}`);
      }
      const body = checkoutBody(
        result.sanitized,
        { city: "Searcy" },
        "x",
        undefined
      );
      expect(body.deliveryWindow).toBe(code);
      expect(body.agreement.pickup).toBe(label);
    }
  });

  test("leaves helpers out when help is off", () => {
    const result = validateFullBooking(filled(), now);
    if (!result.sanitized) {
      throw new Error("expected a valid booking");
    }
    expect(
      "helpers" in
        checkoutBody(result.sanitized, { city: "Searcy" }, "x", undefined)
    ).toBe(false);
  });

  test("keeps the idempotency key while the body is unchanged", () => {
    let n = 0;
    const key = () => `key-${(n += 1)}`;
    const first = nextAttempt({ body: "", key: "" }, "a", key);
    expect(nextAttempt(first, "a", key)).toBe(first);
    expect(nextAttempt(first, "b", key).key).toBe("key-2");
  });

  test("opens only Stripe checkout pages", () => {
    expect(
      isStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_1")
    ).toBe(true);
    expect(
      isStripeCheckoutUrl("https://evil.example/checkout.stripe.com")
    ).toBe(false);
  });
});

describe("Sign & Pay summary lines", () => {
  test("Where shows the full delivery address with the unit", () => {
    expect(deliveryLine(filled({ deliveryUnit: "Apt 4B" }))).toBe(
      "100 Main St, Apt 4B, Searcy, AR 72143"
    );
    expect(pickupLine(filled())).toBeUndefined();
  });

  test("a different pickup address gets its own line", () => {
    expect(
      pickupLine(
        filled({
          samePickupAddress: false,
          pickupStreet: "9 Beale St",
          pickupCity: "Memphis, TN",
          pickupZip: "38103",
        })
      )
    ).toBe("9 Beale St, Memphis, TN 38103");
    expect(
      pickupLine(filled({ samePickupAddress: false, pickupStreet: "" }))
    ).toBeUndefined();
  });

  test("closed Add-ons name the free donation bin or what was added", () => {
    expect(addonSummary(filled())).toBe("1 free red donation bin");
    expect(
      addonSummary(
        filled({ extraTenBins: 2, extraDollies: 1, donationBins: 3 })
      )
    ).toBe("20 extra bins · 1 extra dolly · 3 red donation bins");
  });
});
