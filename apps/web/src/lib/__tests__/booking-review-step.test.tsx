// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BookingReviewStep } from "../../components/booking-review-step";
import { createInitialBookingValues } from "../booking-validation";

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
};

const renderStep = (deposit: number, errors = {}) => {
  const handlers = {
    onAcceptChange: vi.fn(),
    onSignatureChange: vi.fn(),
    onEditStep: vi.fn(),
  };
  render(
    <BookingReviewStep
      values={values}
      orderLabel="Small Home · 40 bins, 2 dollies"
      dueLabel="Due today $199.00"
      pickupDate="2027-01-15"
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
    expect(text).toContain("Due today $199.00");
    expect(text).toContain("Extra weeks are $49.99 each.");
  });

  it("shows a nonzero deposit in the recap and the agreement", () => {
    renderStep(75);
    expect(screen.getByText("$75.00 refundable")).toBeTruthy();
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
