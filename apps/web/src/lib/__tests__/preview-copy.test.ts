import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf-8");

describe("production UI copy", () => {
  it("removes preview and test banners from the live rentals shell", () => {
    const rentals = readSource("../../components/rentals.tsx");
    expect(rentals).not.toContain(
      "Preview · Fictional details only. No payments or dispatch."
    );
    expect(rentals).not.toContain("Create a test account");
    expect(rentals).not.toContain("Test email");
    expect(rentals).not.toContain("Book a test rental");
    expect(rentals).not.toContain("Save unpaid booking");
    expect(rentals).toContain("Issue queue");
    expect(rentals).toContain("Book a rental");
  });

  it("keeps booking, pricing, and the issue queue route wired", () => {
    const issues = readSource("../../routes/admin/issues.tsx");
    const bookingKit = readSource("../booking-kit.ts");
    const bundles = readSource("../bundles.ts");
    expect(issues).toContain('createFileRoute("/admin/issues")');
    expect(bookingKit).toContain("kitFromBookingSearch");
    expect(bundles).toContain("129.99");
    expect(bundles).toContain("199");
    expect(bundles).toContain("349");
    expect(bundles).toContain("499");
  });

  it("omits Admin and Customer Dashboard links from the site footer", () => {
    const footer = readSource("../../components/Footer.tsx");
    expect(footer).not.toContain('to="/admin"');
    expect(footer).not.toContain('to="/dashboard"');
    expect(footer).not.toContain("Customer Dashboard");
    expect(footer).not.toContain(">Admin<");
    expect(footer).toContain('to="/book"');
    expect(footer).toContain('to="/terms"');
    expect(footer).toContain('to="/privacy"');
  });
});
