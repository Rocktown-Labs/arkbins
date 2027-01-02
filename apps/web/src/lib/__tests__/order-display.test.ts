import { describe, expect, it } from "vitest";

import {
  adminStatus,
  customerStatus,
  formatCents,
  formatOrderDate,
  initials,
  kitName,
  nextMilestone,
  pieceSummary,
  shortRef,
  windowText,
} from "../order-display";

describe("order display helpers", () => {
  it("maps live statuses to the original demo chips", () => {
    expect(adminStatus("booked")).toEqual({
      label: "Scheduled",
      chip: "status-scheduled",
    });
    expect(adminStatus("delivered").label).toBe("With Customer");
    expect(customerStatus("delivered").label).toBe("Active Rental");
    expect(customerStatus("picked_up").chip).toBe("status-returned");
    expect(adminStatus("cancelled").chip).toBe("status-cancelled");
  });

  it("names kits and pieces like the demo tickets", () => {
    expect(kitName("1br")).toMatch(/\w/u);
    expect(pieceSummary({ totes: 20, dollies: 1, donationTotes: 1 })).toBe(
      "20 totes · 1 dolly · 1 red donation"
    );
    expect(pieceSummary({ totes: 1, dollies: 2, donationTotes: 0 })).toBe(
      "1 tote · 2 dollies"
    );
  });

  it("formats calendar dates without a time zone shift", () => {
    expect(formatOrderDate("2026-12-21")).toBe("Dec 21, 2026");
    expect(windowText("06-08")).toBe("6:00 AM – 8:00 AM");
    expect(windowText("08-10")).toBe("8:00 AM – 10:00 AM");
    expect(windowText("18-20")).toBe("6:00 PM – 8:00 PM");
    expect(formatCents(12_999)).toBe("$129.99");
  });

  it("picks the next customer milestone", () => {
    const booked = {
      status: "booked" as const,
      startDate: "2026-12-22",
      endDate: "2027-01-05",
    };
    expect(nextMilestone(booked, "2026-12-21")).toEqual({
      label: "Delivery",
      value: "Tomorrow",
      date: "2026-12-22",
    });
    expect(
      nextMilestone({ ...booked, status: "delivered" }, "2026-12-21").value
    ).toBe("15 days");
    expect(
      nextMilestone({ ...booked, status: "delivered" }, "2027-01-06").value
    ).toBe("Overdue");
  });

  it("shortens references and initials", () => {
    expect(shortRef("1a2b3c4d-0000-4000-8000-000000000000")).toBe("#1a2b3c4d");
    expect(initials("Qa Admin Tester")).toBe("QA");
    expect(initials("")).toBe("?");
  });
});
