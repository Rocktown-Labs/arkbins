import { describe, expect, it } from "vitest";

import {
  emptyGuestBooking,
  initialGuestStep,
  validateGuestStep,
} from "../guest-booking";

const today = "2026-12-20";

describe("guest booking wizard validation", () => {
  it("starts on step 2 only when a homepage package and dates step are present", () => {
    expect(initialGuestStep("apartment", "dates")).toBe(2);
    expect(initialGuestStep("apartment", undefined)).toBe(1);
    expect(initialGuestStep(undefined, "dates")).toBe(1);
  });

  it("blocks step 1 until a package is chosen", () => {
    const errors = validateGuestStep(1, emptyGuestBooking(), today);
    expect(errors.pkg).toBe("Choose a package to continue.");
  });

  it("blocks step 2 when required delivery fields are missing or invalid", () => {
    const values = {
      ...emptyGuestBooking("mini"),
      startDate: "2020-01-01",
      deliveryAddress: "x",
    };
    const errors = validateGuestStep(2, values, today);
    expect(errors.startDate).toBe("Delivery date must be today or later.");
    expect(errors.deliveryWindow).toBe("Choose a delivery window.");
    expect(errors.city).toBe("Choose a service city.");
    expect(errors.deliveryAddress).toContain("at least 5 characters");
  });

  it("blocks step 3 when email or phone is invalid", () => {
    const values = {
      ...emptyGuestBooking("apartment"),
      email: "not-an-email",
      phone: "12",
    };
    const errors = validateGuestStep(3, values, today);
    expect(errors.email).toBe("Enter a valid email address.");
    expect(errors.phone).toBe("Enter a valid phone number.");
  });

  it("accepts a complete step 2 and step 3", () => {
    const values = {
      ...emptyGuestBooking("apartment"),
      startDate: "2026-12-24",
      deliveryWindow: "10-12" as const,
      city: "Searcy" as const,
      deliveryAddress: "100 Demo Lane, Searcy",
      email: "guest@example.com",
      phone: "501-555-0100",
    };
    expect(validateGuestStep(1, values, today)).toEqual({});
    expect(validateGuestStep(2, values, today)).toEqual({});
    expect(validateGuestStep(3, values, today)).toEqual({});
  });
});
