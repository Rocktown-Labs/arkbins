// Crew screens follow the same load and drop-off rules as the website and the server.
import { describe, expect, test } from "bun:test";

import {
  checkDropScan,
  doorMethod,
  doorPassQr,
  dropSteps,
  missingText,
  filterTiles,
  handoffPanels,
  pickupBoard,
  toteTiles,
  pickupGap,
  sortScan,
  dropState,
  eventSummary,
  loadProgress,
  scanSummary,
  unitLocation,
} from "./crew";

const dispatch: {
  enRouteAt: string | null;
  arrivedAt: string | null;
  hasProofPhoto: boolean;
  customerReceivedAt: string | null;
} = {
  enRouteAt: null,
  arrivedAt: null,
  hasProofPhoto: false,
  customerReceivedAt: null,
};

const states = (p: ReturnType<typeof handoffPanels>) =>
  p.map((x) => `${x.key}:${x.state}`);

describe("pick and load", () => {
  test("counts totes and the red donation tote separately", () => {
    const order = { totes: 2, donationTotes: 1, dollies: 1 };
    expect(
      loadProgress(order, [{ kind: "tote" }, { kind: "tote" }]).complete
    ).toBe(false);
    expect(
      loadProgress(order, [
        { kind: "tote" },
        { kind: "tote" },
        { kind: "donation" },
      ])
    ).toEqual({
      totes: 2,
      donation: 1,
      complete: true,
    });
  });

  test("explains every scan outcome", () => {
    expect(
      scanSummary({
        added: ["BIN-001"],
        alreadyOnOrder: [],
        bins: [],
        inUse: ["BIN-009"],
        overLimit: [],
        unavailable: [],
      })
    ).toBe("Loaded BIN-001. Out on another order: BIN-009.");
  });
});

describe("drop-off", () => {
  const live = new Set(["BIN-001", "BIN-002", "DON-01"]);

  test("accepts sticker URLs for codes on the order", () => {
    expect(
      checkDropScan("https://arkbins.com/q/BIN-001?ref=qr", live, [])
    ).toEqual({ error: "", verified: ["BIN-001"] });
  });

  test("rejects a tote from another order", () => {
    expect(checkDropScan("BIN-777", live, ["BIN-001"]).error).toContain(
      "isn't on this order"
    );
  });

  test("walks on the way, arrived, scan and photo", () => {
    expect(dropState(dispatch, 3, 0, "contactless").hint).toContain(
      "On the way"
    );
    const arrived = { ...dispatch, enRouteAt: "x", arrivedAt: "y" };
    expect(dropState(arrived, 3, 0, "contactless").hint).toBe(
      "Scan 1 tote from the stack."
    );
    expect(dropState(arrived, 3, 1, "contactless").canComplete).toBe(false);
    expect(
      dropState({ ...arrived, hasProofPhoto: true }, 3, 1, "contactless")
        .canComplete
    ).toBe(true);
  });

  test("a code handoff unlocks only once the server says the code matches", () => {
    const arrived = { ...dispatch, enRouteAt: "x", arrivedAt: "y" };
    const typed = dropState(arrived, 3, 1, "code", false);
    expect(typed.canComplete).toBe(false);
    expect(typed.lock).toBe("Enter their code to unlock");
    expect(dropState(arrived, 3, 1, "code", true).canComplete).toBe(true);
    expect(dropState(arrived, 3, 0, "code", true).lock).toBe(
      "Scan a tote to unlock"
    );
  });

  test("the handoff folds step by step, and the next step waits closed", () => {
    const d = {
      doorPassScannedAt: null,
      customerReceivedAt: null,
      hasProofPhoto: false,
    };
    expect(states(handoffPanels("code", d, false, false))).toEqual([
      "scan:open",
      "code:locked",
    ]);
    expect(states(handoffPanels("code", d, true, false))).toEqual([
      "scan:done",
      "code:open",
    ]);
    expect(states(handoffPanels("code", d, true, true))).toEqual([
      "scan:done",
      "code:done",
    ]);
    expect(
      states(
        handoffPanels("contactless", { ...d, hasProofPhoto: true }, true, false)
      )
    ).toEqual(["scan:done", "photo:done"]);
    expect(states(handoffPanels("scan", d, false, false))).toEqual([
      "pass:open",
      "tote:locked",
    ]);
    expect(
      states(
        handoffPanels("scan", { ...d, doorPassScannedAt: "t" }, false, false)
      )
    ).toEqual(["pass:done", "tote:open"]);
    expect(
      states(
        handoffPanels("scan", { ...d, customerReceivedAt: "t" }, false, false)
      )
    ).toEqual(["pass:done", "tote:done"]);
  });

  test("a scan handoff needs no crew scan and waits for the customer", () => {
    const arrived = { ...dispatch, enRouteAt: "x", arrivedAt: "y" };
    const waiting = dropState(arrived, 3, 0, "scan");
    expect(waiting.required).toBe(0);
    expect(waiting.canComplete).toBe(false);
    expect(waiting.hint).toContain("scans your phone");
    expect(
      dropState({ ...arrived, customerReceivedAt: "z" }, 3, 0, "scan")
        .canComplete
    ).toBe(true);
  });

  test("only the customer's choice is shown, and old orders go contactless", () => {
    expect(doorMethod("code")).toBe("code");
    expect(doorMethod(null)).toBe("contactless");
    expect(dropSteps("code").map((s) => s.label)).toEqual([
      "On way",
      "Arrived",
      "Scan",
      "Code",
      "Done",
    ]);
    expect(dropSteps("scan")[2]?.label).toBe("Knock");
    expect(doorPassQr("ABC")).toBe("ARKBINS-DOOR:ABC");
  });

  test("an order with one bin needs one scan", () => {
    expect(dropState(dispatch, 1, 0, "contactless").required).toBe(1);
  });
});

describe("pickup", () => {
  test("a big pickup shows one count and the sorted totes still out", () => {
    const bins = Array.from({ length: 80 }, (_, i) => ({
      code: `BIN-${String(80 - i).padStart(3, "0")}`,
      kind: i < 8 ? ("donation" as const) : ("tote" as const),
      pickedUpAt: i % 2 === 0 ? "t" : null,
    }));
    const board = pickupBoard(bins, new Set(["BIN-079"]));
    expect(board.total).toBe(80);
    expect(board.back).toBe(41);
    expect(board.left).toHaveLength(39);
    expect(board.left[0]).toBe("BIN-001");
    expect(board.donation).toEqual({ total: 8, back: 5 });
  });

  test("the tote sheet lists totes before donation bins, and filters", () => {
    const tiles = toteTiles(
      [
        { code: "DON-02", kind: "donation", pickedUpAt: null },
        { code: "BIN-042", kind: "tote", pickedUpAt: "t" },
        { code: "BIN-007", kind: "tote", pickedUpAt: null },
        { code: "BIN-100", kind: "tote", pickedUpAt: null },
      ],
      new Set(["BIN-100"])
    );
    expect(tiles.map((t) => `${t.code}:${t.state}`)).toEqual([
      "BIN-007:out",
      "BIN-042:back",
      "BIN-100:saving",
      "DON-02:out",
    ]);
    const codes = (view: "out" | "back" | "all", q?: string) =>
      filterTiles(tiles, view, q).map((t) => t.code);
    expect(codes("out")).toEqual(["BIN-007", "DON-02"]);
    expect(codes("back")).toEqual(["BIN-042", "BIN-100"]);
    expect(codes("all", "42")).toEqual(["BIN-042"]);
    expect(codes("all", "bin-04")).toEqual(["BIN-042"]);
    expect(codes("all", "don")).toEqual(["DON-02"]);
  });

  test("a sweep sends each new code once and reports strays", () => {
    const onOrder = new Set(["BIN-001", "BIN-002"]);
    const seen = new Set(["BIN-001"]);
    expect(sortScan("BIN-001", onOrder, seen)).toEqual({
      valid: true,
      fresh: [],
      stray: [],
    });
    expect(sortScan("bin2", onOrder, seen).fresh).toEqual(["BIN-002"]);
    expect(sortScan("BIN-077", onOrder, seen).stray).toEqual(["BIN-077"]);
    expect(sortScan("hello", onOrder, seen).valid).toBe(false);
  });

  test("counts only scanned totes as returned", () => {
    const gap = pickupGap({
      totes: 10,
      donationTotes: 1,
      scannedTotes: 8,
      scannedDonation: 0,
    });
    expect(gap).toEqual({
      missingTotes: 2,
      missingDonation: 1,
      missing: 3,
      complete: false,
    });
    expect(missingText(gap)).toBe("2 totes and 1 red donation tote");
  });

  test("a full scan is complete", () => {
    expect(
      pickupGap({
        totes: 2,
        donationTotes: 0,
        scannedTotes: 2,
        scannedDonation: 0,
      }).complete
    ).toBe(true);
  });
});

describe("bin record", () => {
  test("a loaded bin is on the truck", () => {
    expect(
      unitLocation(
        { status: "available" },
        {
          orderId: "o",
          status: "booked",
          city: "Searcy",
          startDate: "2027-01-05",
          loaded: true,
        }
      )?.label
    ).toBe("On the truck");
    expect(unitLocation({ status: "sanitizing" }, null)?.label).toBe(
      "Wash bay"
    );
  });

  test("describes status changes in words", () => {
    expect(
      eventSummary({
        type: "status",
        detail: { from: "available", to: "warranty" },
      })
    ).toBe("Status Available to Warranty hold");
  });

  test("shows the reason a sticker was reprinted", () => {
    expect(
      eventSummary({ type: "note", detail: { reprintReason: "Torn" } })
    ).toBe("Reprint reason: Torn");
  });
});
