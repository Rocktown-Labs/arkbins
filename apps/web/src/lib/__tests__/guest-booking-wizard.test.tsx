import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { GuestBookingWizard } from "../../components/guest-booking-wizard";

afterEach(() => {
  cleanup();
});

describe("guest booking wizard isolation and required markers", () => {
  it("renders only the current step and marks required labels with a red asterisk", () => {
    render(<GuestBookingWizard />);

    expect(screen.getByText("1. Package")).toBeTruthy();
    expect(screen.getByText("2. Delivery & Pickup")).toBeTruthy();
    expect(screen.getByText("3. Review & Checkout")).toBeTruthy();
    expect(screen.getByText("Mini Move")).toBeTruthy();
    expect(screen.queryByLabelText(/Delivery address/u)).toBeNull();
    expect(screen.queryByLabelText(/Email/u)).toBeNull();
    expect(document.querySelectorAll(".required-mark").length).toBeGreaterThan(
      0
    );

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Choose a package to continue.")).toBeTruthy();
    expect(screen.queryByLabelText(/Delivery address/u)).toBeNull();

    fireEvent.click(screen.getByLabelText(/Mini Move/u));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByLabelText(/Delivery address/u)).toBeTruthy();
    expect(screen.queryByText("Mini Move")).toBeNull();
    expect(screen.queryByLabelText(/Email/u)).toBeNull();
    expect(screen.getByText("8–10 AM")).toBeTruthy();
    expect(screen.getByText("10 AM–12 PM")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.getByText("Enter a delivery address of at least 5 characters.")
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Checkout" })).toBeNull();
  });

  it("jumps to delivery when a homepage package is preselected", () => {
    render(
      <GuestBookingWizard initialPackage="apartment" initialStep="dates" />
    );
    expect(screen.getAllByText(/Apartment Move/u).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Delivery address/u)).toBeTruthy();
    expect(screen.queryByText("Mini Move")).toBeNull();
  });
});
