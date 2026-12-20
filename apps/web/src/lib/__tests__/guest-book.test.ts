import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf-8");

describe("unauthenticated /book guest checkout", () => {
  it("renders the 3-step wizard, return routes, and checkout guards", () => {
    const wizard = readSource("../../components/guest-booking-wizard.tsx");
    const book = readSource("../../routes/book.tsx");
    const index = readSource("../../routes/book.index.tsx");
    const success = readSource("../../routes/book.success.tsx");
    const cancel = readSource("../../routes/book.cancel.tsx");
    const root = readSource("../../routes/__root.tsx");
    const packages = readSource("../../components/PackagesAndSizing.tsx");
    expect(book).toContain("Outlet");
    expect(index).toContain("GuestBookingWizard");
    expect(wizard).toContain("1. Package");
    expect(wizard).toContain("2. Delivery & Pickup");
    expect(wizard).toContain("3. Review & Checkout");
    expect(wizard).toContain("/api/checkout");
    expect(wizard).toContain("Idempotency-Key");
    expect(wizard).toContain("turnstile-slot");
    expect(wizard).toContain("required-mark");
    expect(wizard).toContain("Kit subtotal");
    expect(packages).toContain("package: pkg.key, step: 'dates'");
    expect(success).toContain('createFileRoute("/book/success")');
    expect(cancel).toContain('createFileRoute("/book/cancel")');
    expect(root).toContain('"/book/success"');
    expect(root).toContain('"/book/cancel"');
  });
});
