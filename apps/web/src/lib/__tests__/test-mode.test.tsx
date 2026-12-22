// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TestCardNotice } from "../../components/test-card-notice";

const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf-8");

afterEach(cleanup);

describe("test-mode labels", () => {
  it("keeps the public demo message banner out of the site shell", () => {
    const root = readSource("../../routes/__root.tsx");
    expect(root).not.toContain("TestModeBanner");
    const notice = readSource("../../components/test-card-notice.tsx");
    expect(notice).not.toContain("TestModeBanner");
    expect(notice).not.toContain("Bookings are simulated");
  });

  it("flags the test checkout and gives the Stripe test card before payment", () => {
    const wizard = readSource("../../components/booking-wizard.tsx");
    expect(wizard).toContain("{step === 5 && <TestCardNotice />}");

    render(<TestCardNotice />);
    const notice = screen.getByRole("note", { name: "Test checkout" });
    expect(notice.textContent).toContain("no real payment is taken");
    expect(notice.textContent).toContain("nothing will be delivered");
    expect(notice.textContent).toContain("4242 4242 4242 4242");
    expect(notice.textContent).toContain("Do not enter a real card");
  });
});
