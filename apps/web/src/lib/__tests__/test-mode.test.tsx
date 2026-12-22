// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  TestCardNotice,
  TestModeBanner,
} from "../../components/test-mode-banner";

afterEach(cleanup);

describe("test-mode labels", () => {
  it("tells every visitor bookings are simulated", () => {
    render(<TestModeBanner />);
    expect(screen.getByRole("note").textContent).toContain(
      "no real payment is taken"
    );
  });

  it("gives the Stripe test card before checkout", () => {
    render(<TestCardNotice />);
    const notice = screen.getByRole("note", { name: "Test checkout" });
    expect(notice.textContent).toContain("4242 4242 4242 4242");
    expect(notice.textContent).toContain("Do not enter a real card");
  });
});
