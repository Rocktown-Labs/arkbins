// Crew screens follow the same load and drop-off rules as the website and the server.
import { describe, expect, test } from "bun:test";

import {
  checkDropScan,
  doorMethod,
  missingText,
  pickupGap,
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
    expect(dropState(arrived, 3, 1, "handed").canComplete).toBe(true);
    expect(
      dropState({ ...arrived, hasProofPhoto: true }, 3, 1, "contactless")
        .canComplete
    ).toBe(true);
  });

  test("a code handoff needs the four digits", () => {
    const arrived = { ...dispatch, enRouteAt: "x", arrivedAt: "y" };
    expect(dropState(arrived, 3, 1, "code", "12").canComplete).toBe(false);
    expect(dropState(arrived, 3, 1, "code", "4821").canComplete).toBe(true);
  });

  test("a scan handoff waits for the customer", () => {
    const arrived = { ...dispatch, enRouteAt: "x", arrivedAt: "y" };
    expect(dropState(arrived, 3, 1, "scan").hint).toContain("Waiting");
    expect(
      dropState({ ...arrived, customerReceivedAt: "z" }, 3, 1, "scan")
        .canComplete
    ).toBe(true);
  });

  test("the customer's choice beats the crew's pick", () => {
    expect(doorMethod("code", true)).toBe("code");
    expect(doorMethod(null, true)).toBe("contactless");
    expect(doorMethod(null, false)).toBe("handed");
  });

  test("an order with one bin needs one scan", () => {
    expect(dropState(dispatch, 1, 0, "handed").required).toBe(1);
  });
});

describe("pickup", () => {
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
