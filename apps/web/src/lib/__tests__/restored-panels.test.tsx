// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Order } from "../../../../server/src/orders";
import { AdminOverview } from "../../components/admin-overview";
import { AdminShell } from "../../components/admin-shell";
import {
  CustomerOverview,
  packedShare,
} from "../../components/customer-overview";
import { CustomerShell } from "../../components/customer-shell";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a href={`${to}?${new URLSearchParams(search).toString()}`} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));

afterEach(cleanup);

const order = (over: Partial<Order>): Order =>
  ({
    id: "1a2b3c4d-0000-4000-8000-000000000001",
    userId: "user-1",
    email: "qa-customer@example.invalid",
    kit: "2br",
    weeks: 2,
    days: 14,
    city: "Little Rock",
    totes: 30,
    dollies: 2,
    donationTotes: 1,
    subtotalCents: 19_999,
    taxRateBps: 0,
    taxCents: 0,
    totalCents: 19_999,
    startDate: "2026-12-22",
    endDate: "2027-01-05",
    deliveryWindow: "08-10",
    deliveryAddress: "100 Main St, Little Rock, AR",
    pickupAddress: null,
    contactPhone: "5015550100",
    notes: null,
    status: "booked",
    returnedTotes: null,
    returnedDollies: null,
    cancelledAt: null,
    cancelReason: null,
    lateDays: null,
    lateReason: null,
    lateFeeCents: 0,
    payment: "paid",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...over,
  }) as Order;

describe("restored admin panel", () => {
  it("keeps the original operations navigation without demo role switching", () => {
    render(
      <AdminShell
        activeTab="overview"
        name="Qa Admin"
        email="qa-admin@example.invalid"
        onSignOut={vi.fn()}
      >
        <p>content</p>
      </AdminShell>
    );
    const nav = screen.getByRole("complementary", { name: "Admin Navigation" });
    for (const label of [
      "Overview",
      "Orders & Dispatch",
      "Issue Queue",
      "Add Totes & Stickers",
      "Inventory Ledger",
    ]) {
      expect(within(nav).getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText(/1-tap demo/u)).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByRole("navigation", { name: "Operations Mobile Navigation" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("fills KPI cards and the dispatch schedule from live data", () => {
    render(
      <AdminOverview
        orders={[
          order({
            status: "delivered",
            startDate: "2026-12-10",
            endDate: "2026-12-24",
          }),
          order({ id: "9f9f9f9f-0000-4000-8000-000000000002" }),
          order({
            id: "cccccccc-0000-4000-8000-000000000003",
            status: "picked_up",
          }),
        ]}
        capacity={{ freeTotes: 410, freeDollies: 12, freeDonationTotes: 8 }}
        flow={{ physical: 500, planned: 50, peak: 120 }}
        health={{
          alerts: [{}],
          overduePickups: 1,
          missedDeliveries: 0,
          openIssues: 2,
        }}
        today="2026-12-21"
        ready
        onLocate={vi.fn()}
        staff={[]}
        dispatch={{}}
        onAssign={vi.fn()}
        onStaffChanged={vi.fn()}
      />
    );
    expect(screen.getByRole("heading", { name: "Operations" })).toBeTruthy();
    expect(screen.getByText("410")).toBeTruthy();
    expect(screen.getByText("+8 donation · +12 dollies")).toBeTruthy();
    expect(screen.getByText("1 overdue · 0 missed · 2 issues")).toBeTruthy();
    const table = screen.getByRole("table");
    // Picked-up orders are not stops; the delivered one is sorted by its pickup date.
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText("#9f9f9f9f")).toBeTruthy();
    expect(within(table).queryByText("#cccccccc")).toBeNull();
  });
});

describe("restored customer panel", () => {
  it("keeps the original customer navigation", () => {
    render(
      <CustomerShell
        activeTab="overview"
        name="Qa Customer"
        email="qa-customer@example.invalid"
        rentalsCount={2}
        hasActiveRental
        onSignOut={vi.fn()}
      >
        <p>content</p>
      </CustomerShell>
    );
    for (const label of [
      "My Rentals",
      "Scan Totes",
      "Book a Rental",
      "Account",
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("qa-customer@example.invalid")).toBeTruthy();
  });

  it("shows stat cards, rental tickets and past moves from live orders", () => {
    render(
      <CustomerOverview
        orders={[
          order({}),
          order({
            id: "dddddddd-0000-4000-8000-000000000004",
            status: "picked_up",
            startDate: "2026-10-01",
            endDate: "2026-10-15",
          }),
        ]}
        name="Qa Customer"
        today="2026-12-21"
        ready
      />
    );
    expect(
      screen.getByRole("heading", { name: "Welcome back, Qa" })
    ).toBeTruthy();
    expect(screen.getByText("Tomorrow")).toBeTruthy();
    expect(screen.getByText("1 active · 1 past")).toBeTruthy();
    expect(screen.getByText("#1a2b3c4d")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Past Moves (1)" })
    ).toBeTruthy();
    expect(screen.getByText("$199.99")).toBeTruthy();
  });

  it("shows the soonest milestone across active rentals", () => {
    render(
      <CustomerOverview
        orders={[
          order({
            id: "eeeeeeee-0000-4000-8000-000000000005",
            status: "delivered",
            startDate: "2026-12-10",
            endDate: "2026-12-29",
          }),
          order({ startDate: "2026-12-22" }),
        ]}
        name="Qa Customer"
        today="2026-12-21"
        ready
      />
    );
    const summary = within(
      screen.getByRole("region", { name: "Move summary" })
    );
    expect(summary.getByText("Delivery")).toBeTruthy();
    expect(summary.getByText("Tomorrow")).toBeTruthy();
  });

  it("hides stat cards until orders load and never bills a cancelled move", () => {
    const { rerender } = render(
      <CustomerOverview
        orders={[]}
        name="Qa"
        today="2026-12-21"
        ready={false}
      />
    );
    expect(screen.queryByText("Totes Reserved")).toBeNull();
    rerender(
      <CustomerOverview
        orders={[order({ status: "cancelled", payment: "unpaid" })]}
        name="Qa"
        today="2026-12-21"
        ready
      />
    );
    expect(screen.queryByText(/Due/u)).toBeNull();
  });

  it("labels a sandbox order as a test, never as paid", () => {
    render(
      <CustomerOverview
        orders={[order({ status: "picked_up", payment: "test" })]}
        name="Qa"
        today="2026-12-21"
        ready
      />
    );
    expect(screen.getByText(/Test order · no charge/u)).toBeTruthy();
  });
});

const row = (totes: number, packed: number) => ({
  orderId: "o",
  packed,
  scanned: packed,
  totes,
});

describe("packedShare", () => {
  it("adds rows and rounds to a whole percent", () => {
    expect(packedShare([row(10, 3), row(20, 5)])).toEqual({
      packed: 8,
      percent: 27,
      totes: 30,
    });
  });
  it("clamps packed to the order's totes", () => {
    expect(packedShare([row(10, 14)]).packed).toBe(10);
  });
  it("is zero percent for an order with no totes", () => {
    expect(packedShare([row(0, 0)]).percent).toBe(0);
  });
});
