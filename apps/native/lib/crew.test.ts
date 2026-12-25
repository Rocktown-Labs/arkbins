// Crew screens follow the same load and drop-off rules as the website and the server.
import { describe, expect, test } from "bun:test";

import {
  checkDropScan,
  dropState,
  eventSummary,
  loadProgress,
  scanSummary,
  unitLocation,
} from "./crew";

const dispatch = { enRouteAt: null, arrivedAt: null, hasProofPhoto: false };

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
    expect(dropState(dispatch, 3, 0, true).hint).toContain("On the way");
    const arrived = { enRouteAt: "x", arrivedAt: "y", hasProofPhoto: false };
    expect(dropState(arrived, 3, 1, true).hint).toBe("Scan 1 more tote.");
    expect(dropState(arrived, 3, 2, true).canComplete).toBe(false);
    expect(dropState(arrived, 3, 2, false).canComplete).toBe(true);
    expect(
      dropState({ ...arrived, hasProofPhoto: true }, 3, 2, true).canComplete
    ).toBe(true);
  });

  test("an order with one bin needs one scan", () => {
    expect(dropState(dispatch, 1, 0, true).required).toBe(1);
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
