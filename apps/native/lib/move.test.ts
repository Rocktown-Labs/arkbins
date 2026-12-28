// Move rules: active order, rooms, search, spoken lists and the activity feed.
import { describe, expect, test } from "bun:test";

import type { Bin } from "@arkbins/api-client";

import {
  activeOrder,
  activityFeed,
  ago,
  binCounts,
  binsByRoom,
  daysLeft,
  filterBins,
  highlight,
  initials,
  issueLabel,
  mergeItems,
  parseSpoken,
  searchMove,
  unreadCount,
} from "./move";

const bin = (code: string, over: Partial<Bin> = {}): Bin => ({
  assigneeId: null,
  code,
  items: [],
  kind: code.startsWith("DON-") ? "donation" : "tote",
  label: null,
  room: null,
  status: "empty",
  updatedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});

describe("active order", () => {
  test("a delivered order wins, else the soonest booked one", () => {
    const orders = [
      { id: "a", startDate: "2027-01-10", status: "booked" as const },
      { id: "b", startDate: "2027-01-03", status: "booked" as const },
      { id: "c", startDate: "2026-12-01", status: "picked_up" as const },
    ];
    expect(activeOrder(orders)?.id).toBe("b");
    expect(
      activeOrder([
        ...orders,
        { id: "d", startDate: "2027-02-01", status: "delivered" as const },
      ])?.id
    ).toBe("d");
    expect(activeOrder(orders.slice(2, 3))).toBeNull();
  });
});

describe("days and names", () => {
  test("days left counts whole days and stops at zero", () => {
    const now = new Date(2026, 11, 27, 18, 30);
    expect(daysLeft("2027-01-07", now)).toBe(11);
    expect(daysLeft("2026-12-27", now)).toBe(0);
    expect(daysLeft("2026-12-20", now)).toBe(0);
  });
  test("initials take two words", () => {
    expect(initials("Jordan Lee Smith")).toBe("JL");
    expect(initials("  kim ")).toBe("K");
    expect(initials("")).toBe("");
  });
});

describe("bins by room", () => {
  const bins = [
    bin("BIN-003", { room: "Garage" }),
    bin("BIN-001", {
      room: "Kitchen",
      status: "packed",
      items: [{ id: "1", name: "Mugs", quantity: 6 }],
    }),
    bin("BIN-002"),
    bin("DON-01"),
  ];
  test("setup rooms first, then extra rooms, no-room totes, and Donations last", () => {
    const groups = binsByRoom(bins, ["Kitchen", "Office"]);
    expect(groups.map((g) => g.room)).toEqual([
      "Kitchen",
      "Office",
      "Garage",
      "No room yet",
      "Donations",
    ]);
    expect(groups.at(-1)).toMatchObject({
      donation: true,
      bins: [{ code: "DON-01" }],
    });
    expect(
      binsByRoom(bins, ["Kitchen", "Office"], { keepEmpty: false }).map(
        (g) => g.room
      )
    ).not.toContain("Office");
    // Setup saves Donations with the rooms; it still shows once, last.
    expect(
      binsByRoom(bins, ["Kitchen", "Donations"]).filter(
        (g) => g.room === "Donations"
      )
    ).toHaveLength(1);
  });
  test("counts and filters", () => {
    expect(binCounts(bins, { totes: 20, donationTotes: 2 })).toEqual({
      empty: 3,
      items: 6,
      labeled: 4,
      packed: 1,
      rented: 22,
    });
    expect(filterBins(bins, "packed").map((b) => b.code)).toEqual(["BIN-001"]);
    expect(filterBins(bins, "empty")).toHaveLength(3);
  });
});

describe("search", () => {
  const bins = [
    bin("BIN-001", {
      room: "Kitchen",
      items: [
        { id: "1", name: "Coffee mugs", quantity: 6 },
        { id: "2", name: "Plates", quantity: 8 },
      ],
    }),
    bin("BIN-002", {
      room: "Office",
      items: [{ id: "3", name: "Mug warmer", quantity: 1 }],
    }),
  ];
  test("groups matches by bin and counts items", () => {
    const result = searchMove(bins, "mug");
    expect(result).toMatchObject({ bins: 2, items: 2 });
    expect(result.hits[0]?.items.map((i) => i.name)).toEqual(["Coffee mugs"]);
    expect(searchMove(bins, "kitchen").items).toBe(2);
    expect(searchMove(bins, "  ").bins).toBe(0);
    expect(searchMove(bins, "mug office").hits.map((h) => h.bin.code)).toEqual([
      "BIN-002",
    ]);
  });
  test("highlight marks every matched run", () => {
    expect(highlight("Coffee mugs", "MUG")).toEqual([
      { hit: false, text: "Coffee " },
      { hit: true, text: "mug" },
      { hit: false, text: "s" },
    ]);
    expect(highlight("Plates", "")).toEqual([{ hit: false, text: "Plates" }]);
  });
});

describe("spoken lists", () => {
  test("numbers, care words and separators", () => {
    expect(
      parseSpoken("six mugs, a cutting board and two sharp knives")
    ).toEqual([
      { name: "Mugs", quantity: 6 },
      { name: "Cutting board", quantity: 1 },
      { care: "sharp", name: "Knives", quantity: 2 },
    ]);
    expect(
      parseSpoken("I'm packing 12 wine glasses. a couple of towels")
    ).toEqual([
      { care: "fragile", name: "Wine glasses", quantity: 12 },
      { name: "Towels", quantity: 2 },
    ]);
    expect(parseSpoken(" , and ")).toEqual([]);
    expect(parseSpoken("5000 forks")[0]?.quantity).toBe(999);
  });
  test("merging raises the quantity of a known name", () => {
    let n = 0;
    const merged = mergeItems(
      [{ id: "x", name: "Mugs", quantity: 2 }],
      [
        { name: "mugs", quantity: 4 },
        { name: "Bowls", quantity: 3, source: "spoken" },
      ],
      () => `id-${(n += 1)}`
    );
    expect(merged).toEqual([
      { id: "x", name: "Mugs", quantity: 6 },
      { id: "id-1", name: "Bowls", quantity: 3, source: "spoken" },
    ]);
  });
});

describe("activity feed", () => {
  const now = new Date("2026-12-27T15:00:00.000Z");
  const move = {
    bins: [
      bin("BIN-001", {
        status: "packed",
        room: "Kitchen",
        updatedAt: "2026-12-27T14:00:00.000Z",
        items: [{ id: "1", name: "Mugs", quantity: 6 }],
      }),
      bin("BIN-002"),
    ],
    helpers: [
      {
        acceptedAt: "2026-12-26T09:00:00.000Z",
        contact: null,
        createdAt: "2026-12-25T09:00:00.000Z",
        expiresAt: null,
        id: "h1",
        memberId: null,
        name: "Kim",
        state: "joined" as const,
      },
      {
        acceptedAt: null,
        contact: null,
        createdAt: "2026-12-27T13:00:00.000Z",
        expiresAt: "2027-01-03T13:00:00.000Z",
        id: "h2",
        memberId: null,
        name: "Sam",
        state: "invited" as const,
      },
    ],
    order: {
      city: "",
      donationTotes: 2,
      endDate: "2026-12-28",
      id: "o",
      kit: "studio",
      startDate: "2026-12-20",
      status: "delivered",
      totes: 20,
    },
  };
  test("newest first, from helpers, packed bins and the pickup date", () => {
    const feed = activityFeed(move, now);
    expect(feed.map((a) => a.kind)).toEqual([
      "packed",
      "invited",
      "pickup",
      "joined",
    ]);
    expect(feed[0]).toMatchObject({
      sub: "Kitchen · 6 items",
      title: "BIN-001 packed",
    });
    expect(unreadCount(feed, "2026-12-27T13:30:00.000Z")).toBe(1);
    expect(unreadCount(feed, null)).toBe(4);
  });
  test("relative times", () => {
    expect(ago("2026-12-27T14:58:00.000Z", now)).toBe("2m");
    expect(ago("2026-12-20T10:00:00.000Z", now)).toBe("Dec 20");
  });
});

describe("issueLabel", () => {
  test("turns a category key into a sentence-case tag", () => {
    expect(issueLabel("missing_tote")).toBe("Missing tote");
    expect(issueLabel("damage")).toBe("Damage");
  });
});
