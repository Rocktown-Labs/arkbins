// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PricingMatrix } from "../../components/pricing-matrix";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    className,
  }: {
    to: string;
    search: Record<string, string | number>;
    children: ReactNode;
    className?: string;
  }) => (
    <a
      className={className}
      href={`${to}?${new URLSearchParams(
        Object.entries(search).map(([k, v]) => [k, String(v)])
      ).toString()}`}
    >
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const priceButton = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`, "u") });

describe("PricingMatrix", () => {
  it("shows every package at 1, 2 and 3 weeks with 2 weeks selected", () => {
    render(<PricingMatrix />);
    expect(priceButton("Mini Move, 1 week, \\$80\\.00").textContent).toBe(
      "$80.00"
    );
    expect(priceButton("Apartment Move, 1 week, \\$148\\.99")).toBeTruthy();
    expect(priceButton("Small Home Move, 1 week, \\$298\\.99")).toBeTruthy();
    expect(priceButton("Large Home Move, 1 week, \\$448\\.99")).toBeTruthy();
    expect(priceButton("Large Home Move, 3 weeks, \\$548\\.99")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /4 weeks|30 days/u })
    ).toBeNull();
    expect(
      priceButton("Small Home Move, 2 weeks").getAttribute("aria-pressed")
    ).toBe("true");
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/book?package=small-home&days=14&step=dates"
    );
  });

  it("carries the chosen package and length into booking", () => {
    render(<PricingMatrix />);
    fireEvent.click(priceButton("Apartment Move, 1 week"));
    expect(document.querySelector(".pm-summary-price")?.textContent).toBe(
      "$148.99"
    );
    expect(screen.getByText("Apartment Move · 1 week (7 days)")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/book?package=apartment&days=7&step=dates"
    );
  });

  it("switches the shown length from the phone selector", () => {
    render(<PricingMatrix />);
    const group = screen.getByRole("group", { name: "Rental length" });
    const three = [...group.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("3 weeks")
    );
    fireEvent.click(three as HTMLButtonElement);
    expect(three?.getAttribute("aria-pressed")).toBe("true");
    expect(priceButton("Mini Move, 3 weeks").className).toContain(
      "is-current-length"
    );
    expect(document.querySelector(".pm-summary-price")?.textContent).toBe(
      "$398.99"
    );
  });
});
