// The native order flow must build the same checkout body and totals as the website.
import { describe, expect, test } from "bun:test";

import {
  checkoutBody,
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
  acceptedPolicy: true,
  eSignature: "Pat Mover",
  ...patch,
});

describe("route check", () => {
  test("waits for a verified address", () => {
    expect(routeRequest(filled({ deliveryAddressVerified: false }))).toBeNull();
  });

  test("asks with the full delivery line and no pickup when it is the same", () => {
    expect(routeRequest(filled())).toEqual({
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
    expect(validateUpTo(filled(), 4, false, now)?.step).toBe(3);
    expect(validateUpTo(filled(), 4, true, now)).toBeNull();
  });

  test("a missing name sends the customer back to Details", () => {
    const blocked = validateUpTo(filled({ fullName: "" }), 5, true, now);
    expect(blocked?.step).toBe(3);
    expect(blocked?.errors.fullName).toBeTruthy();
  });
});

describe("quote", () => {
  test("adds Searcy tax in whole cents", () => {
    const q = quoteFor(filled(), 1125);
    expect(q.taxKnown).toBe(true);
    expect(q.pricing.taxableSubtotal).toBe(199);
    expect(q.taxLabel).toBe("$22.39");
    expect(q.due).toBe("$221.39");
    expect(q.pickupDate).toBe("2027-01-19");
  });

  test("an unknown tax rate is never guessed", () => {
    expect(quoteFor(filled(), null).taxLabel).toBe("Not calculated");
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
