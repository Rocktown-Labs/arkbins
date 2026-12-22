// Pure checks for rental prices and the late-pickup fee.
import { describe, expect, test } from "bun:test";

import {
  EXTRA_WEEK_CENTS,
  kits,
  lateFee,
  quote,
  quoteInput,
  rentalLengthLabel,
} from "../src/order-policy";

describe("rental pricing", () => {
  test("one-week prices end in .99 except the $80 Mini", () => {
    expect(Object.values(kits).map((kit) => kit.priceCents[1])).toEqual([
      8000, 14_899, 29_899, 44_899,
    ]);
  });

  test("a 3rd and 4th week each add exactly $49.99", () => {
    for (const kit of Object.values(kits)) {
      expect(kit.priceCents[3] - kit.priceCents[2]).toBe(EXTRA_WEEK_CENTS);
      expect(kit.priceCents[4] - kit.priceCents[2]).toBe(2 * EXTRA_WEEK_CENTS);
    }
  });

  test("quotes use the per-length price", () => {
    expect(
      quote({ kit: "2br", weeks: 1, days: 7, city: "Searcy" })
    ).toMatchObject({
      subtotalCents: 14_899,
      taxCents: 1676,
      totalCents: 16_575,
    });
  });
});

describe("rental lengths", () => {
  test.each([
    [{ weeks: 1 }, 7, 1],
    [{ weeks: 3 }, 21, 3],
    [{ weeks: 4 }, 28, 4],
    [{ days: 14 }, 14, 2],
    [{ days: 28 }, 28, 4],
    [{ days: 30 }, 30, 4],
    [{ days: 30, weeks: 4 }, 30, 4],
    [{ days: 7, weeks: 1 }, 7, 1],
  ])("%o is %i days billed as %i weeks", (length, days, weeks) => {
    expect(
      quoteInput.parse({ kit: "1br", city: "Searcy", ...length })
    ).toMatchObject({ days, weeks });
  });

  test.each([
    {},
    { weeks: 0 },
    { weeks: 5 },
    { days: 6 },
    { days: 29 },
    { days: 31 },
    { days: 28, weeks: 3 },
    { days: 30, weeks: 2 },
    { days: 14, weeks: 1 },
  ])("rejects %o", (length) => {
    expect(
      quoteInput.safeParse({ kit: "1br", city: "Searcy", ...length }).success
    ).toBe(false);
  });

  test("30 days costs the same as 4 weeks", () => {
    for (const kit of Object.keys(kits) as (keyof typeof kits)[]) {
      const q = (length: object) =>
        quote(quoteInput.parse({ kit, city: "Searcy", ...length }));
      expect(q({ days: 30 }).totalCents).toBe(q({ weeks: 4 }).totalCents);
    }
  });

  test("labels say weeks for whole weeks and days otherwise", () => {
    expect([7, 14, 21, 28, 30].map(rentalLengthLabel)).toEqual([
      "1 week",
      "2 weeks",
      "3 weeks",
      "4 weeks",
      "30 days",
    ]);
  });
});

describe("late pickup fee", () => {
  // Regression: deriving the fee from the 2-week minus 1-week price would charge
  // $50.01 on Apartment, Small Home and Large Home 1-week rentals.
  test.each(Object.keys(kits) as (keyof typeof kits)[])(
    "%s pays the published $49.99 per started week at every length",
    (kit) => {
      for (const weeks of [1, 2, 3, 4] as const) {
        expect(
          lateFee({ kit, weeks, days: 1, reason: "customer", taxRateBps: null })
            .feeCents
        ).toBe(4999);
        expect(
          lateFee({ kit, weeks, days: 8, reason: "customer", taxRateBps: null })
            .feeCents
        ).toBe(9998);
      }
    }
  );

  test("our delay is free", () => {
    expect(
      lateFee({
        kit: "4br",
        weeks: 1,
        days: 9,
        reason: "arkbins",
        taxRateBps: 1125,
      })
    ).toEqual({ feeCents: 0, taxCents: 0 });
  });
});
