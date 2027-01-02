import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DELIVERY_WINDOW,
  DEFAULT_PICKUP_WINDOW,
  DELIVERY_WINDOWS,
  applySavedAddress,
  createInitialBookingValues,
  formatUsPhone,
  getFurthestValidStep,
  isValidArkansasZip,
  loadBookingDraft,
  sanitizeAddress,
  sanitizeBookingPayload,
  sanitizeCity,
  sanitizeDiscountCode,
  sanitizeEmail,
  sanitizeName,
  sanitizeUnit,
  sanitizeZip,
  validateFullBooking,
  validateStep,
  getAvailableDeliveryWindows,
  getDefaultDeliveryDate,
  getMinDeliveryDate,
  getTodayIsoDate,
  deliveryWindowCode,
  reconcileDeliveryTiming,
} from "../booking-validation";
import type { BookingFormValues } from "../booking-validation";

// Noon in Arkansas (CST, UTC-6) on Dec 16, independent of the machine's time zone.
const FIXED_NOW = new Date("2026-12-16T18:00:00Z");

const makeValidValues = (
  overrides: Partial<BookingFormValues> = {}
): BookingFormValues => ({
  pkg: "small-home",
  rentalDays: 14,
  deliveryDate: "2026-12-18",
  deliveryWindow: DEFAULT_DELIVERY_WINDOW,
  pickupWindow: DEFAULT_PICKUP_WINDOW,
  fullName: "Alex Carter",
  email: "alex@example.com",
  phone: "(501) 555-0148",
  deliveryStreet: "412 W Markham St",
  deliveryUnit: "Apt 4B",
  deliveryCity: "Little Rock",
  deliveryZip: "72201",
  deliveryAddressVerified: true,
  samePickupAddress: true,
  pickupStreet: "",
  pickupUnit: "",
  pickupCity: "",
  pickupZip: "",
  pickupAddressVerified: false,
  notes: "Gate code 4421",
  discountCode: "",
  includeDonationTote: true,
  donationBins: 1,
  extraTenBins: 0,
  extraDollies: 0,
  blanketPacks: 0,
  outOfTownMove: false,
  helperOn: false,
  helperCrew: 2,
  helperHours: 3,
  helperEdited: false,
  helperDay: "same",
  helperOtherDate: "2026-12-19",
  helperOtherWindow: DEFAULT_DELIVERY_WINDOW,
  helperQueued: false,
  acceptedPolicy: true,
  eSignature: "Alex Carter",
  ...overrides,
});

describe("booking input sanitization", () => {
  it("strips control characters, HTML angle brackets, and collapses whitespace", () => {
    expect(sanitizeName("  <b>Alex</b>\t  Carter\n ")).toBe("bAlex/b Carter");
    expect(sanitizeAddress(" 412  <script>W Markham St\u0000 ")).toBe(
      "412 scriptW Markham St"
    );
    expect(sanitizeUnit("  Apt  4B \n ")).toBe("Apt 4B");
    expect(sanitizeCity("  Bentonville \n ")).toBe("Bentonville");
    expect(sanitizeEmail("  ALEX.Carter@Example.COM \n")).toBe(
      "alex.carter@example.com"
    );
    expect(sanitizeZip("72712-9999abc")).toBe("72712");
    expect(sanitizeDiscountCode(" ark-move! ")).toBe("ARK-MOVE");
  });

  it("formats 10-digit and 11-digit US phone numbers cleanly", () => {
    expect(formatUsPhone("5015550148")).toBe("(501) 555-0148");
    expect(formatUsPhone("1-479-555-0148")).toBe("(479) 555-0148");
    expect(formatUsPhone("501555")).toBe("(501) 555");
    expect(formatUsPhone("")).toBe("");
  });

  it("validates statewide Arkansas ZIP code bounds (71601-72959)", () => {
    expect(isValidArkansasZip("72201")).toBe(true);
    expect(isValidArkansasZip("72701")).toBe(true);
    expect(isValidArkansasZip("72401")).toBe(true);
    expect(isValidArkansasZip("71854")).toBe(true);
    expect(isValidArkansasZip("90210")).toBe(false);
    expect(isValidArkansasZip("7214")).toBe(false);
  });
});

describe("multi-step booking validation", () => {
  it("rejects past dates and started same-day windows on Step 2", () => {
    const past = validateStep(
      2,
      makeValidValues({ deliveryDate: "2026-12-15" }),
      FIXED_NOW
    );
    expect(past.valid).toBe(false);
    expect(past.errors.deliveryDate).toBeDefined();

    const sameDay = validateStep(
      2,
      makeValidValues({ deliveryDate: "2026-12-16" }),
      FIXED_NOW
    );
    expect(sameDay.valid).toBe(false);

    const tomorrow = validateStep(
      2,
      makeValidValues({ deliveryDate: "2026-12-17" }),
      FIXED_NOW
    );
    expect(tomorrow.valid).toBe(true);
  });

  it("uses Arkansas time for today, not the machine's time zone", () => {
    // 11:59 PM Dec 20 in Arkansas is already Dec 21 in UTC.
    expect(getTodayIsoDate(new Date("2026-12-21T05:59:00Z"))).toBe(
      "2026-12-20"
    );
    // One minute later the day rolls over.
    expect(getTodayIsoDate(new Date("2026-12-21T06:00:00Z"))).toBe(
      "2026-12-21"
    );
    // Summer (CDT, UTC-5): 11:30 PM Jul 1 in Arkansas.
    expect(getTodayIsoDate(new Date("2026-07-02T04:30:00Z"))).toBe(
      "2026-07-01"
    );
  });

  it("offers today only for windows that have not started yet", () => {
    // 5:59 AM, 6:00 AM, 1:01 PM, 4:00 PM, 5:59 PM and 6:00 PM CST on Dec 20.
    const at559 = new Date("2026-12-20T11:59:00Z");
    const at600 = new Date("2026-12-20T12:00:00Z");
    const at1301 = new Date("2026-12-20T19:01:00Z");
    const at1600 = new Date("2026-12-20T22:00:00Z");
    const at1759 = new Date("2026-12-20T23:59:00Z");
    const at1800 = new Date("2026-12-21T00:00:00Z");

    expect(getAvailableDeliveryWindows("2026-12-20", at559)).toEqual(
      DELIVERY_WINDOWS
    );
    expect(getAvailableDeliveryWindows("2026-12-20", at600)).toEqual(
      DELIVERY_WINDOWS.slice(1)
    );
    expect(getAvailableDeliveryWindows("2026-12-20", at1301)).toEqual([
      "2:00 PM – 4:00 PM",
      "4:00 PM – 6:00 PM",
      "6:00 PM – 8:00 PM",
    ]);
    expect(getAvailableDeliveryWindows("2026-12-20", at1600)).toEqual([
      "6:00 PM – 8:00 PM",
    ]);
    expect(getAvailableDeliveryWindows("2026-12-20", at1800)).toEqual([]);
    expect(getAvailableDeliveryWindows("2026-12-19", at559)).toEqual([]);
    expect(getAvailableDeliveryWindows("2026-12-21", at1800)).toEqual(
      DELIVERY_WINDOWS
    );

    // Same day stays bookable until the last window starts (6:00 PM Central).
    expect(getMinDeliveryDate(at559)).toBe("2026-12-20");
    expect(getMinDeliveryDate(at1600)).toBe("2026-12-20");
    expect(getMinDeliveryDate(at1759)).toBe("2026-12-20");
    expect(getMinDeliveryDate(at1800)).toBe("2026-12-21");

    // Summer: 5:59 AM CDT is 10:59 UTC.
    expect(
      getAvailableDeliveryWindows(
        "2026-07-01",
        new Date("2026-07-01T10:59:00Z")
      )
    ).toEqual(DELIVERY_WINDOWS);
    expect(
      getAvailableDeliveryWindows(
        "2026-07-01",
        new Date("2026-07-01T11:00:00Z")
      )
    ).toEqual(DELIVERY_WINDOWS.slice(1));
  });

  it("defaults to tomorrow in Arkansas time even when today is open", () => {
    expect(getDefaultDeliveryDate(new Date("2026-12-20T13:59:00Z"))).toBe(
      "2026-12-21"
    );
    expect(getDefaultDeliveryDate(new Date("2026-12-21T05:59:00Z"))).toBe(
      "2026-12-21"
    );
  });

  it("maps every delivery label to the server window it describes", () => {
    expect(DELIVERY_WINDOWS.map(deliveryWindowCode)).toEqual([
      "06-08",
      "08-10",
      "10-12",
      "12-14",
      "14-16",
      "16-18",
      "18-20",
    ]);
  });

  it("rejects a same-day window that has already started", () => {
    const at1201 = new Date("2026-12-20T18:01:00Z");
    const started = validateStep(
      2,
      makeValidValues({
        deliveryDate: "2026-12-20",
        deliveryWindow: "12:00 PM – 2:00 PM",
      }),
      at1201
    );
    expect(started.valid).toBe(false);
    expect(started.errors.deliveryWindow).toBeDefined();

    const later = validateStep(
      2,
      makeValidValues({
        deliveryDate: "2026-12-20",
        deliveryWindow: "2:00 PM – 4:00 PM",
      }),
      at1201
    );
    expect(later.valid).toBe(true);
  });

  it("moves stale drafts and elapsed windows forward", () => {
    const at1201 = new Date("2026-12-20T18:01:00Z");
    // A draft saved last week jumps to the default date, keeping its window.
    expect(
      reconcileDeliveryTiming(
        { deliveryDate: "2026-12-12", deliveryWindow: DELIVERY_WINDOWS[0] },
        at1201
      )
    ).toEqual({
      deliveryDate: "2026-12-21",
      deliveryWindow: DELIVERY_WINDOWS[0],
    });
    // Today, but the chosen window started: pick the first open one.
    expect(
      reconcileDeliveryTiming(
        { deliveryDate: "2026-12-20", deliveryWindow: DELIVERY_WINDOWS[0] },
        at1201
      )
    ).toEqual({
      deliveryDate: "2026-12-20",
      deliveryWindow: "2:00 PM – 4:00 PM",
    });
    // Beyond the 180-day booking horizon: back to the default date.
    expect(
      reconcileDeliveryTiming(
        { deliveryDate: "2027-12-01", deliveryWindow: DELIVERY_WINDOWS[0] },
        at1201
      )
    ).toEqual({
      deliveryDate: "2026-12-21",
      deliveryWindow: DELIVERY_WINDOWS[0],
    });
    // Still valid: nothing to change.
    expect(
      reconcileDeliveryTiming(
        { deliveryDate: "2026-12-20", deliveryWindow: DELIVERY_WINDOWS[6] },
        at1201
      )
    ).toBeNull();
    // Today after the last window started (6:00 PM CST): roll to tomorrow.
    expect(
      reconcileDeliveryTiming(
        { deliveryDate: "2026-12-20", deliveryWindow: DELIVERY_WINDOWS[6] },
        new Date("2026-12-21T00:00:00Z")
      )
    ).toEqual({
      deliveryDate: "2026-12-21",
      deliveryWindow: DELIVERY_WINDOWS[6],
    });
  });

  it("validates contact, street, statewide city, phone, and Arkansas ZIP on Step 3", () => {
    const invalid = validateStep(
      3,
      makeValidValues({
        fullName: "Alex",
        email: "not-an-email",
        phone: "501-555",
        deliveryStreet: "Markham Street",
        deliveryCity: "",
        deliveryZip: "10001",
      }),
      FIXED_NOW
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.fullName).toBeDefined();
    expect(invalid.errors.email).toBeDefined();
    expect(invalid.errors.phone).toBeDefined();
    expect(invalid.errors.deliveryStreet).toBeDefined();
    expect(invalid.errors.deliveryCity).toBeDefined();
    expect(invalid.errors.deliveryZip).toBeDefined();
  });

  it("accepts verified delivery and pickup across state lines on Step 3", () => {
    const values = makeValidValues({
      deliveryCity: "Memphis, TN",
      deliveryZip: "38103",
      deliveryStreet: "125 N Main St",
      deliveryAddressVerified: true,
      samePickupAddress: false,
      pickupCity: "Dallas, TX",
      pickupZip: "75201",
      pickupStreet: "1500 Marilla St",
      pickupAddressVerified: true,
    });
    expect(validateStep(3, values, FIXED_NOW).valid).toBe(true);
  });

  it("requires a verified suggestion before accepting an address", () => {
    const unverified = validateStep(
      3,
      makeValidValues({ deliveryAddressVerified: false }),
      FIXED_NOW
    );
    expect(unverified.valid).toBe(false);
    expect(unverified.errors.deliveryStreet).toBe(
      "Pick your drop-off address from the list."
    );
  });

  it("defaults samePickupAddress to true and hides pickup errors until drop-off is verified", () => {
    expect(createInitialBookingValues().samePickupAddress).toBe(true);
    const res = validateStep(
      3,
      makeValidValues({
        deliveryAddressVerified: false,
        samePickupAddress: false,
        pickupStreet: "",
        pickupCity: "",
        pickupZip: "",
      }),
      FIXED_NOW
    );
    expect(res.valid).toBe(false);
    expect(res.errors.deliveryStreet).toBe(
      "Pick your drop-off address from the list."
    );
    expect(res.errors.pickupStreet).toBeUndefined();
    expect(res.errors.pickupCity).toBeUndefined();
    expect(res.errors.pickupZip).toBeUndefined();
  });

  it("locks future steps when Step 3 details are incomplete", () => {
    const blocked = getFurthestValidStep(
      makeValidValues({ fullName: "", email: "", deliveryStreet: "" }),
      FIXED_NOW
    );
    expect(blocked).toBe(3);

    const unlocked = getFurthestValidStep(makeValidValues(), FIXED_NOW);
    expect(unlocked).toBe(5);
  });

  it("requires pickup street, city, and Arkansas ZIP when pickup differs from delivery", () => {
    const res = validateStep(
      3,
      makeValidValues({
        samePickupAddress: false,
        pickupStreet: "",
        pickupCity: "",
        pickupZip: "30301",
      }),
      FIXED_NOW
    );
    expect(res.valid).toBe(false);
    expect(res.errors.pickupStreet).toBeDefined();
    expect(res.errors.pickupCity).toBeDefined();
    expect(res.errors.pickupZip).toBeDefined();
  });

  it("enforces 1 free red-lid donation bin minimum on Step 4 (1 to 4)", () => {
    expect(
      validateStep(4, makeValidValues({ donationBins: 0 }), FIXED_NOW).valid
    ).toBe(false);
    expect(
      validateStep(4, makeValidValues({ donationBins: 1 }), FIXED_NOW).valid
    ).toBe(true);
    expect(
      validateStep(4, makeValidValues({ donationBins: 2 }), FIXED_NOW).valid
    ).toBe(true);
    expect(
      validateStep(4, makeValidValues({ donationBins: 5 }), FIXED_NOW).valid
    ).toBe(false);
  });

  it("requires typed e-signature to match the renter full name on Step 5", () => {
    const mismatch = validateStep(
      5,
      makeValidValues({ fullName: "Alex Carter", eSignature: "Jordan Miller" }),
      FIXED_NOW
    );
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.eSignature).toContain("Alex Carter");

    const matchCaseInsensitive = validateStep(
      5,
      makeValidValues({
        fullName: "Alex Carter",
        eSignature: "  alex   carter ",
      }),
      FIXED_NOW
    );
    expect(matchCaseInsensitive.valid).toBe(true);
  });

  it("returns sanitized payload with unit, donation bin count, and automatic pickup date", () => {
    const result = validateFullBooking(
      makeValidValues({
        fullName: "  Alex   Carter  ",
        email: "  Alex@Example.COM ",
        phone: "14795550148",
        deliveryStreet: "  412  W Markham St ",
        deliveryUnit: "  Apt 4B ",
        deliveryCity: "  Fayetteville ",
        deliveryZip: "72701",
        donationBins: 2,
        eSignature: " alex carter ",
      }),
      FIXED_NOW
    );
    expect(result.valid).toBe(true);
    expect(result.firstInvalidStep).toBeNull();
    expect(result.sanitized?.fullName).toBe("Alex Carter");
    expect(result.sanitized?.email).toBe("alex@example.com");
    expect(result.sanitized?.phone).toBe("(479) 555-0148");
    expect(result.sanitized?.deliveryUnit).toBe("Apt 4B");
    expect(result.sanitized?.deliveryCity).toBe("Fayetteville");
    expect(result.sanitized?.donationBins).toBe(2);
    expect(result.sanitized?.includeDonationTote).toBe(true);
    expect(result.sanitized?.pickupDate).toBe("2027-01-01");

    const direct = sanitizeBookingPayload(
      makeValidValues({ extraTenBins: 99, donationBins: 0 })
    );
    expect(direct.extraTenBins).toBe(6);
    expect(direct.donationBins).toBe(1);
    expect(direct.includeDonationTote).toBe(true);
  });

  it.each([
    [7, "2026-12-25"],
    [14, "2027-01-01"],
    [21, "2027-01-08"],
    [28, "2027-01-15"],
    [30, "2027-01-17"],
  ] as const)("picks up %i days after delivery", (rentalDays, pickup) => {
    const payload = sanitizeBookingPayload(makeValidValues({ rentalDays }));
    expect(payload.rentalDays).toBe(rentalDays);
    expect(payload.pickupDate).toBe(pickup);
  });

  it("rejects rental lengths the server does not offer", () => {
    for (const rentalDays of [0, 29, 31, 35]) {
      const result = validateStep(
        2,
        makeValidValues({ rentalDays: rentalDays as 14 }),
        FIXED_NOW
      );
      expect(result.errors.rentalDays).toBe(
        "Choose a rental length (1 to 4 weeks or 30 days)."
      );
    }
  });
});

describe("Packing & Loading Help validation", () => {
  it("accepts the recommended crew and default same-day window on Step 4", () => {
    const res = validateStep(
      4,
      makeValidValues({ helperOn: true, helperCrew: 2, helperHours: 3 }),
      FIXED_NOW
    );
    expect(res.valid).toBe(true);
  });

  it("enforces 1-4 helpers, 2-6 hours, and crew minimum hours", () => {
    expect(
      validateStep(
        4,
        makeValidValues({ helperOn: true, helperCrew: 0, helperHours: 3 }),
        FIXED_NOW
      ).errors.helperCrew
    ).toBe("Choose between 1 and 4 helpers.");
    const tooManyCrew = validateStep(
      4,
      makeValidValues({ helperOn: true, helperCrew: 5, helperHours: 3 }),
      FIXED_NOW
    );
    expect(tooManyCrew.errors.helperCrew).toBe(
      "Choose between 1 and 4 helpers."
    );
    expect(tooManyCrew.errors.helperHours).toBeUndefined();
    expect(
      validateStep(
        4,
        makeValidValues({ helperOn: true, helperCrew: 2, helperHours: 1 }),
        FIXED_NOW
      ).errors.helperHours
    ).toBe("Choose between 2 and 6 hours.");
    expect(
      validateStep(
        4,
        makeValidValues({ helperOn: true, helperCrew: 2, helperHours: 7 }),
        FIXED_NOW
      ).errors.helperHours
    ).toBe("Choose between 2 and 6 hours.");
    expect(
      validateStep(
        4,
        makeValidValues({ helperOn: true, helperCrew: 3, helperHours: 2 }),
        FIXED_NOW
      ).errors.helperHours
    ).toBe("At least 3 hours for 3 helpers.");
    expect(
      validateStep(
        4,
        makeValidValues({ helperOn: true, helperCrew: 4, helperHours: 2 }),
        FIXED_NOW
      ).errors.helperHours
    ).toBe("At least 4 hours for 4 helpers.");
  });

  it("allows another helper day on or after drop-off with a future window", () => {
    const ok = validateStep(
      4,
      makeValidValues({
        helperOn: true,
        helperDay: "other",
        helperOtherDate: "2026-12-20",
        helperOtherWindow: DEFAULT_DELIVERY_WINDOW,
      }),
      FIXED_NOW
    );
    expect(ok.valid).toBe(true);

    const beforeDropoff = validateStep(
      4,
      makeValidValues({
        helperOn: true,
        helperDay: "other",
        helperOtherDate: "2026-12-17",
      }),
      FIXED_NOW
    );
    expect(beforeDropoff.errors.helperOtherDate).toBe(
      "Helper day must be on or after your drop-off date."
    );

    const pastWindow = validateStep(
      4,
      makeValidValues({
        deliveryDate: "2026-12-16",
        helperOn: true,
        helperDay: "other",
        helperOtherDate: "2026-12-16",
        helperOtherWindow: DEFAULT_DELIVERY_WINDOW,
      }),
      FIXED_NOW
    );
    expect(pastWindow.errors.helperOtherWindow).toBe(
      "That arrival window has already started. Choose a later window or day."
    );
  });

  it("builds helper payloads only when help is enabled", () => {
    const off = sanitizeBookingPayload(makeValidValues({ helperOn: false }));
    expect(off.helpers).toBeNull();

    const same = sanitizeBookingPayload(
      makeValidValues({ helperOn: true, helperCrew: 3, helperHours: 4 })
    );
    expect(same.helpers).toEqual({ crew: 3, hours: 4, dayMode: "same" });

    const other = sanitizeBookingPayload(
      makeValidValues({
        helperOn: true,
        helperCrew: 2,
        helperHours: 3,
        helperDay: "other",
        helperOtherDate: "2026-12-20",
        helperOtherWindow: DEFAULT_PICKUP_WINDOW,
      })
    );
    expect(other.helpers).toEqual({
      crew: 2,
      hours: 3,
      dayMode: "other",
      date: "2026-12-20",
      window: "12-14",
    });
    expect(other.helperOtherDate).toBe("2026-12-20");

    const fallback = sanitizeBookingPayload(
      makeValidValues({
        helperOn: true,
        helperDay: "other",
        helperOtherDate: "2026-12-99",
        helperOtherWindow: DEFAULT_PICKUP_WINDOW,
      })
    );
    expect(fallback.helperOtherDate).toBe(fallback.deliveryDate);
    expect(fallback.helpers?.date).toBe(fallback.deliveryDate);
  });
});

describe("helper defaults and draft recovery", () => {
  it("falls back to Small Home when an unknown package is passed", () => {
    const values = createInitialBookingValues(
      "mystery" as unknown as Parameters<typeof createInitialBookingValues>[0]
    );
    expect(values.pkg).toBe("small-home");
    expect(values.helperCrew).toBe(2);
    expect(values.helperHours).toBe(3);
  });

  it("recovers another helper day from the draft delivery date and clamps invalid crews", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    try {
      window.localStorage.setItem(
        "arkbins-booking-draft-v2",
        JSON.stringify({
          step: 4,
          highestStep: 4,
          updatedAt: new Date().toISOString(),
          values: makeValidValues({
            deliveryDate: "2027-03-10",
            helperOn: true,
            helperDay: "other",
            helperOtherDate: "1999-01-01",
            helperCrew: 5,
            helperHours: 2,
          }),
        })
      );
      const draft = loadBookingDraft();
      expect(draft?.values.helperOtherDate).toBe("2027-03-11");
      expect(draft?.values.helperCrew).toBe(2);
      expect(draft?.step).toBe(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reconciles a restored helper window with the windows still open", () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    try {
      window.localStorage.setItem(
        "arkbins-booking-draft-v2",
        JSON.stringify({
          step: 4,
          highestStep: 4,
          updatedAt: FIXED_NOW.toISOString(),
          values: makeValidValues({
            deliveryDate: "2026-12-16",
            deliveryWindow: "2:00 PM – 4:00 PM",
            helperOn: true,
            helperDay: "other",
            helperOtherDate: "2026-12-16",
            helperOtherWindow: DELIVERY_WINDOWS[0],
          }),
        })
      );
      const open = getAvailableDeliveryWindows("2026-12-16", FIXED_NOW);
      expect(open).not.toContain(DELIVERY_WINDOWS[0]);
      const draft = loadBookingDraft();
      expect(draft?.values.helperOtherWindow).toBe(open[0]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("applySavedAddress", () => {
  const saved = {
    city: "Searcy",
    phone: "5015550100",
    street: "12 Demo Lane",
    unit: "B",
    zip: "72143",
  };
  const blank = makeValidValues({
    deliveryCity: "",
    deliveryStreet: "",
    deliveryUnit: "",
    deliveryZip: "",
    phone: "",
  });

  it("fills blank fields, formats the phone and leaves the address unverified", () => {
    const next = applySavedAddress(blank, saved);
    expect(next.deliveryStreet).toBe("12 Demo Lane");
    expect(next.deliveryCity).toBe("Searcy");
    expect(next.deliveryZip).toBe("72143");
    expect(next.phone).toBe(formatUsPhone("5015550100"));
    expect(next.deliveryAddressVerified).toBe(false);
  });

  it("keeps an address the customer already started typing", () => {
    const typed = { ...blank, deliveryStreet: "99 Other Rd", phone: "" };
    const next = applySavedAddress(typed, saved);
    expect(next.deliveryStreet).toBe("99 Other Rd");
    expect(next.deliveryCity).toBe("");
  });

  it("never overwrites a phone number already entered", () => {
    const next = applySavedAddress(
      { ...blank, phone: "(870) 555-0111" },
      saved
    );
    expect(next.phone).toBe("(870) 555-0111");
  });
});
