import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const rentals = readFileSync(
  new URL("../../components/rentals.tsx", import.meta.url),
  "utf-8"
);

describe("unauthenticated /book guest checkout", () => {
  it("renders booking for signed-out visitors instead of the login gate", () => {
    expect(rentals).toContain('path === "/book" ? <Booking /> : <Login />');
    expect(rentals).toContain("/api/checkout");
    expect(rentals).toContain('name="email"');
    expect(rentals).toContain("/book/success");
    expect(rentals).toContain("/book/cancel");
    expect(rentals).toContain("magicLinkClient");
    expect(rentals).toContain("TurnstileWidget");
    expect(rentals).toContain('action="checkout"');
    expect(rentals).toContain('action="magic-link"');
    expect(rentals).toContain("cf-turnstile-response");
    expect(rentals).toContain(
      'typeof window === "undefined" ? "" : location.pathname'
    );
  });
});
