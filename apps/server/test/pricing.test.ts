// Pure checks for rental prices and the late-pickup fee.
import { describe, expect, test } from "bun:test";

import {
  EXTRA_WEEK_CENTS,
  HELPER_RATE_CENTS,
  helperInput,
  helperLineDescription,
  helperMinHours,
  kits,
  laborCentsFor,
  lateFee,
  orderHelpersSchema,
  parseStoredHelpers,
  quote,
  quoteInput,
  rentalLengthLabel,
  resolveHelpers,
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
      taxCents: null,
      totalCents: null,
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

describe("Packing & Loading Help pricing and rules", () => {
  const sameDay = { crew: 2, hours: 3, dayMode: "same" as const };

  test("charges a flat $55 per helper-hour", () => {
    expect(HELPER_RATE_CENTS).toBe(5500);
    expect(
      laborCentsFor(
        resolveHelpers(sameDay, {
          startDate: "2027-01-10",
          deliveryWindow: "10-12",
        })
      )
    ).toBe(2 * 3 * 5500);
  });

  test("two-hour minimum grows to the crew size for 3 and 4 helpers", () => {
    expect([1, 2, 3, 4].map(helperMinHours)).toEqual([2, 2, 3, 4]);
  });

  test.each([
    [{ crew: 0, hours: 2, dayMode: "same" }],
    [{ crew: 5, hours: 2, dayMode: "same" }],
    [{ crew: 1, hours: 1, dayMode: "same" }],
    [{ crew: 1, hours: 7, dayMode: "same" }],
    [{ crew: 3, hours: 2, dayMode: "same" }],
    [{ crew: 4, hours: 3, dayMode: "same" }],
    [{ crew: 2, hours: 3, dayMode: "other" }],
    [{ crew: 2, hours: 3, dayMode: "other", date: "2027-01-11" }],
    [{ crew: 2, hours: 3, dayMode: "other", window: "10-12" }],
    [
      {
        crew: 2,
        hours: 3,
        dayMode: "same",
        date: "2027-01-11",
        window: "10-12",
      },
    ],
    [{ crew: 2, hours: 3, dayMode: "same", date: "2027-01-11" }],
    [{ crew: 2, hours: 3, dayMode: "same", window: "10-12" }],
    [{ crew: 2.5, hours: 3, dayMode: "same" }],
    [{ crew: 2, hours: 3, dayMode: "same", extra: true }],
    [{ crew: 2, hours: 3, dayMode: "later" }],
  ])("rejects %o", (input) => {
    expect(helperInput.safeParse(input).success).toBe(false);
  });

  test.each([
    [{ crew: 1, hours: 2, dayMode: "same" }],
    [{ crew: 3, hours: 3, dayMode: "same" }],
    [{ crew: 4, hours: 4, dayMode: "same" }],
    [{ crew: 4, hours: 6, dayMode: "same" }],
    [
      {
        crew: 2,
        hours: 3,
        dayMode: "other",
        date: "2027-01-12",
        window: "14-16",
      },
    ],
  ])("accepts %o", (input) => {
    expect(helperInput.safeParse(input).success).toBe(true);
  });

  test("resolves same-day help to the drop-off date and window", () => {
    expect(
      resolveHelpers(sameDay, {
        startDate: "2027-01-10",
        deliveryWindow: "10-12",
      })
    ).toEqual({
      crew: 2,
      hours: 3,
      dayMode: "same",
      date: "2027-01-10",
      window: "10-12",
    });
  });

  test("keeps an explicit helper day and window", () => {
    expect(
      resolveHelpers(
        {
          crew: 1,
          hours: 4,
          dayMode: "other",
          date: "2027-01-12",
          window: "14-16",
        },
        { startDate: "2027-01-10", deliveryWindow: "10-12" }
      )
    ).toEqual({
      crew: 1,
      hours: 4,
      dayMode: "other",
      date: "2027-01-12",
      window: "14-16",
    });
    expect(
      resolveHelpers(undefined, { startDate: "", deliveryWindow: "10-12" })
    ).toBeNull();
    expect(laborCentsFor(null)).toBe(0);
  });

  test("describes the labor line with helpers, hours, rate and no truck", () => {
    expect(helperLineDescription({ crew: 1, hours: 2 })).toBe(
      "1 helper × 2 hrs @ $55/hr · Labor only, no truck"
    );
    expect(helperLineDescription({ crew: 3, hours: 4 })).toBe(
      "3 helpers × 4 hrs @ $55/hr · Labor only, no truck"
    );
  });

  test("parses stored helper JSON safely", () => {
    const stored = JSON.stringify({
      crew: 2,
      hours: 3,
      dayMode: "same",
      date: "2027-01-10",
      window: "10-12",
    });
    expect(parseStoredHelpers(stored)).toEqual(JSON.parse(stored));
    expect(orderHelpersSchema.safeParse(JSON.parse(stored)).success).toBe(true);
    expect(parseStoredHelpers(null)).toBeNull();
    expect(parseStoredHelpers("")).toBeNull();
    expect(parseStoredHelpers("not json")).toBeNull();
    expect(parseStoredHelpers('{"crew":2}')).toBeNull();
    expect(
      parseStoredHelpers(
        JSON.stringify({
          crew: 2,
          hours: 3,
          dayMode: "same",
          date: "2027-01-10",
          window: "08-10",
          extra: true,
        })
      )
    ).toBeNull();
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
