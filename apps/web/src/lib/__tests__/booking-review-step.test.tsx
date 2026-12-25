// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BookingReviewStep } from "../../components/booking-review-step";
import { createInitialBookingValues } from "../booking-validation";
import { helperLaborTotal } from "../packing-help";
import { calculateOrderPricing } from "../tax";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const values = {
  ...createInitialBookingValues("small-home"),
  fullName: "Qa Tester",
  email: "qa@example.invalid",
  phone: "5015550100",
  deliveryStreet: "100 Main St",
  deliveryCity: "Little Rock",
  deliveryZip: "72201",
  deliveryAddressVerified: true,
};

const renderStep = (
  deposit: number,
  errors = {},
  overrides: Partial<typeof values> = {}
) => {
  const handlers = {
    onAcceptChange: vi.fn(),
    onSignatureChange: vi.fn(),
    onEditStep: vi.fn(),
  };
  const merged = { ...values, ...overrides };
  const pricing = calculateOrderPricing({
    pkg: merged.pkg,
    rentalDays: merged.rentalDays,
    city: merged.deliveryCity || "Little Rock",
    extraTenBins: merged.extraTenBins,
    extraDollies: merged.extraDollies,
    blanketPacks: merged.blanketPacks,
    donationBins: merged.donationBins,
    outOfTownMove: merged.outOfTownMove && !merged.samePickupAddress,
  });
  render(
    <BookingReviewStep
      values={merged}
      pickupDate="2027-01-15"
      due={
        pricing.taxableSubtotal +
        helperLaborTotal(merged.helperOn, merged.helperCrew, merged.helperHours)
      }
      deposit={deposit}
      errors={errors}
      {...handlers}
    />
  );
  return handlers;
};

afterEach(cleanup);

describe("BookingReviewStep", () => {
  it("hides a zero deposit and names no payment provider", () => {
    renderStep(0);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/deposit/iu);
    expect(text).not.toMatch(/stripe/iu);
    expect(text).toContain("confirmed bookings are non-refundable");
    expect(text).toContain("48 hours’ notice");
    expect(text).toContain("$25 each");
    expect(text).toContain("$349.00");
    expect(text).toContain("+ tax");
    expect(text).toContain("Extra weeks are $49.99 each.");
    expect(text).not.toMatch(/\[|\]|Confirm w|Draft/u);
  });

  it("renders the move pass schedule, gear, and delivery details", () => {
    renderStep(0);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Your booking");
    expect(text).toContain("Small Home Move");
    expect(text).toContain("40 bins");
    expect(text).toContain("4 dollies");
    expect(text).toContain("Drop-off");
    expect(text).toContain("Pickup");
    expect(text).toContain("Delivery address");
    expect(text).toContain("100 Main St");
    expect(text).toContain("Little Rock, AR 72201");
    expect(text).toContain("Qa Tester");
  });

  it("shows the Packing & Loading Help strip and clause when enabled", () => {
    const handlers = renderStep(
      0,
      {},
      {
        helperOn: true,
        helperCrew: 2,
        helperHours: 3,
      }
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain("Packing & Loading Help");
    expect(text).toContain("Labor only · drop-off day");
    expect(text).toContain("Packing and loading help (labor only, no truck)");
    expect(text).toContain("ArkBins helpers (available nationwide)");
    expect(text).toContain(
      "I also understand ArkBins provides labor-only help"
    );
    expect(text).not.toMatch(/pending legal review|\[|\]/u);
    fireEvent.click(
      screen.getByRole("button", { name: "Edit packing and loading help" })
    );
    expect(handlers.onEditStep).toHaveBeenCalledWith(4);
  });

  it("omits the help strip and labor clause when help is off", () => {
    renderStep(0);
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("Packing & Loading Help");
    expect(text).not.toContain("Packing and loading help (labor only");
    expect(text).not.toContain("I also understand ArkBins provides");
  });

  it("formats verified out-of-state addresses as City, ST without AR", () => {
    renderStep(
      0,
      {},
      {
        deliveryStreet: "125 N Main St",
        deliveryCity: "Memphis, TN",
        deliveryZip: "38103",
        samePickupAddress: false,
        pickupStreet: "1500 Marilla St",
        pickupCity: "Dallas, TX",
        pickupZip: "75201",
        pickupAddressVerified: true,
        outOfTownMove: true,
      }
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain("Memphis, TN 38103");
    expect(text).toContain("Dallas, TX 75201");
    expect(text).not.toContain("AR 38103");
    expect(text).not.toContain("AR 75201");
    expect(text).toContain("Long-distance pickup (+$100)");
    expect(text).toContain("Drop-off address");
    expect(text).not.toContain("Delivery address");
  });

  it("shows a nonzero deposit in the agreement", () => {
    renderStep(75);
    expect(document.body.textContent).toContain(
      "plus a $75.00 refundable security deposit"
    );
  });

  it("groups required consent and signature with linked errors", () => {
    const handlers = renderStep(0, {
      acceptedPolicy: "Accept the policy to continue.",
      eSignature: "Type your full name to sign.",
    });
    const group = screen.getByRole("group", { name: "Agree and sign" });
    const box = screen.getByRole("checkbox");
    const signature = screen.getByLabelText(/Type your full name to sign/u);
    expect(group.contains(box) && group.contains(signature)).toBe(true);
    expect(box.hasAttribute("required")).toBe(true);
    expect(box.getAttribute("aria-describedby")).toBe("accept-policy-error");
    expect(signature.getAttribute("aria-describedby")).toBe(
      "e-signature-hint e-signature-error"
    );
    fireEvent.click(box);
    expect(handlers.onAcceptChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Edit schedule" }));
    expect(handlers.onEditStep).toHaveBeenCalledWith(2);
  });
});
