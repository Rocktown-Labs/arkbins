// Catalog, pricing, permissions and input rules for the order API. Pure: no I/O.
import { createAccessControl } from "better-auth/plugins/access";
import { z } from "zod";

import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_CENTS,
  helperDayModes,
  helperMinHours,
} from "./helper-pricing";

export {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_CENTS,
  helperDayModes,
  helperMinHours,
  laborCentsFor,
} from "./helper-pricing";
export type { HelperDayMode } from "./helper-pricing";

// Ozark package prices by priced week. Two weeks is the standard price and each
// week past two adds $49.99. One-week prices are set on their own so they end in
// .99 (Mini $80), which means the 1-week saving is not always exactly $49.99.
// Keep apps/web/src/lib/bundles.ts in step with these numbers.
export const EXTRA_WEEK_CENTS = 4999;
const packagePrices = (oneWeekCents: number, twoWeekCents: number) =>
  ({
    1: oneWeekCents,
    2: twoWeekCents,
    3: twoWeekCents + EXTRA_WEEK_CENTS,
    4: twoWeekCents + 2 * EXTRA_WEEK_CENTS,
  }) as const;

// Bookable rental lengths in days, and the priced week each one bills as.
// 30 days bills as 4 weeks: the 2 extra days are free, but pickup is still day 30.
export const rentalLengths = { 7: 1, 14: 2, 21: 3, 28: 4, 30: 4 } as const;
export type RentalDays = keyof typeof rentalLengths;
export type PricedWeeks = (typeof rentalLengths)[RentalDays];
export const rentalLengthLabel = (days: number) =>
  days % 7 === 0 ? `${days / 7} week${days === 7 ? "" : "s"}` : `${days} days`;

export const kits = {
  "1br": {
    name: "Mini Move",
    totes: 10,
    dollies: 1,
    priceCents: packagePrices(8000, 12_999),
  },
  "2br": {
    name: "Apartment Move",
    totes: 20,
    dollies: 2,
    priceCents: packagePrices(14_899, 19_900),
  },
  "3br": {
    name: "Small Home Move",
    totes: 40,
    dollies: 4,
    priceCents: packagePrices(29_899, 34_900),
  },
  "4br": {
    name: "Large Home Move",
    totes: 80,
    dollies: 8,
    priceCents: packagePrices(44_899, 49_900),
  },
} as const;
export const cities = [
  "Searcy",
  "Beebe",
  "Cabot",
  "Conway",
  "Little Rock",
  "Jonesboro",
] as const;
export const windows = [
  "06-08",
  "08-10",
  "10-12",
  "12-14",
  "14-16",
  "16-18",
  "18-20",
] as const;
export type DeliveryWindow = (typeof windows)[number];

export const helperInput = z
  .strictObject({
    crew: z.int().min(HELPER_MIN_CREW).max(HELPER_MAX_CREW),
    hours: z.int().min(HELPER_MIN_HOURS).max(HELPER_MAX_HOURS),
    dayMode: z.enum(helperDayModes),
    // Only used (and required) for dayMode "other"; same-day help defaults to
    // the bin drop-off date and window.
    date: z.iso.date().optional(),
    window: z.enum(windows).optional(),
  })
  .superRefine((value, ctx) => {
    const minimum = helperMinHours(value.crew);
    if (value.hours < minimum) {
      ctx.addIssue({
        code: "custom",
        path: ["hours"],
        message: `At least ${minimum} hours for ${value.crew} helpers`,
      });
    }
    if (value.dayMode === "other") {
      if (!value.date) {
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "Choose a date for helper day",
        });
      }
      if (!value.window) {
        ctx.addIssue({
          code: "custom",
          path: ["window"],
          message: "Choose an arrival window for helper day",
        });
      }
    } else {
      // Same-day help always follows drop-off. Reject a stray date/window so
      // clients do not think a second schedule was accepted.
      if (value.date) {
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "Same-day help follows your drop-off date",
        });
      }
      if (value.window) {
        ctx.addIssue({
          code: "custom",
          path: ["window"],
          message: "Same-day help follows your drop-off window",
        });
      }
    }
  });
export type HelperInput = z.infer<typeof helperInput>;
// Persisted and returned shape: the helper day is always resolved to a date
// and window so receipts and dispatch never have to infer it.
export const orderHelpersSchema = z.strictObject({
  crew: z.int().min(HELPER_MIN_CREW).max(HELPER_MAX_CREW),
  hours: z.int().min(HELPER_MIN_HOURS).max(HELPER_MAX_HOURS),
  dayMode: z.enum(helperDayModes),
  date: z.iso.date(),
  window: z.enum(windows),
});
export type OrderHelpers = z.infer<typeof orderHelpersSchema>;
export const parseStoredHelpers = (
  value: string | null | undefined
): OrderHelpers | null => {
  if (!value) {
    return null;
  }
  try {
    const parsed = orderHelpersSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
export const resolveHelpers = (
  helpers: HelperInput | null | undefined,
  schedule: { startDate: string; deliveryWindow: DeliveryWindow }
): OrderHelpers | null => {
  if (!helpers) {
    return null;
  }
  return {
    crew: helpers.crew,
    hours: helpers.hours,
    dayMode: helpers.dayMode,
    date:
      helpers.dayMode === "same"
        ? schedule.startDate
        : (helpers.date ?? schedule.startDate),
    window:
      helpers.dayMode === "same"
        ? schedule.deliveryWindow
        : (helpers.window ?? schedule.deliveryWindow),
  };
};
export const helperLineDescription = (helpers: {
  crew: number;
  hours: number;
}) =>
  `${helpers.crew} helper${helpers.crew === 1 ? "" : "s"} × ${helpers.hours} hrs @ $${HELPER_RATE_CENTS / 100}/hr · Labor only, no truck`;
// Bookings accept any US city name. Free text that names a service city in another case or
// spacing, or with an Arkansas suffix ("Searcy, AR"), is stored under the canonical name.
// quote() runs the same function, so lookup and storage agree.
const serviceCity = new Map(cities.map((c) => [c.toLowerCase(), c]));
const stateSuffix = /,\s*[a-z]{2}$/iu;
const arkansas = /,?\s+(?:ar|ark|arkansas)$/iu;
export const canonicalCity = (value: string) => {
  const spaced = value.trim().replaceAll(/\s+/gu, " ");
  const bare = spaced.replace(arkansas, "");
  return (
    serviceCity.get(spaced.toLowerCase()) ??
    serviceCity.get(bare.toLowerCase()) ??
    spaced.replace(stateSuffix, "")
  );
};
export const cityName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^\p{L}[\p{L}\p{M} .'-]*(?:,\s*\p{L}{2})?$/u)
  .transform(canonicalCity);
export const statuses = [
  "booked",
  "delivered",
  "picked_up",
  "cancelled",
] as const;
export type OrderStatus = (typeof statuses)[number];
export const skus = ["tote", "dolly", "donation_tote"] as const;
export type Sku = (typeof skus)[number];
export const issueCategories = [
  "missing_tote",
  "damaged_tote",
  "delivery",
  "pickup",
  "billing",
  "other",
] as const;
// Longest rental is 30 days, so only booked orders starting within 30 days before a date can overlap it.
export const MAX_RENTAL_DAYS = Math.max(
  ...Object.keys(rentalLengths).map(Number)
);

// Permissions use Better Auth access control so they match the auth server's model.
// The role itself comes from the auth middleware (c.var.user.role).
const ac = createAccessControl({
  order: ["create", "read", "readAny", "cancel", "cancelAny", "fulfill"],
  issue: ["create", "readAny", "resolve"],
  inventory: ["read", "adjust"],
  audit: ["read"],
  ops: ["health"],
} as const);
const roles = {
  customer: ac.newRole({
    order: ["create", "read", "cancel"],
    issue: ["create"],
  }),
  admin: ac.newRole({
    order: ["create", "read", "readAny", "cancel", "cancelAny", "fulfill"],
    issue: ["create", "readAny", "resolve"],
    inventory: ["read", "adjust"],
    audit: ["read"],
    ops: ["health"],
  }),
  // Drivers and loaders: today's route, Pick & Load and Drop-off. They can see every order and
  // move it along, but can't cancel, resolve issues, change stock or read money screens.
  crew: ac.newRole({
    order: ["read", "readAny", "fulfill"],
    issue: ["create", "readAny"],
    inventory: ["read"],
  }),
};
export type Role = keyof typeof roles;
type Request = Parameters<(typeof roles)["admin"]["authorize"]>[0];
export const can = (role: Role, request: Request) =>
  roles[role].authorize(request).success;

// Tax is calculated by Stripe Tax at checkout, so no rate is stored here. A null rate
// means "not known yet": the amount is filled in from Stripe when the order is paid.
export const taxOn = (cents: number, rateBps: number | null) =>
  rateBps === null ? null : Math.round((cents * rateBps) / 10_000);

export const taxRateFor = (_city: string): number | null => null;

export const quote = (input: {
  kit: keyof typeof kits;
  weeks: PricedWeeks;
  days: RentalDays;
  city: string;
}) => {
  const k = kits[input.kit];
  const subtotalCents = k.priceCents[input.weeks];
  const city = canonicalCity(input.city);
  const rate = taxRateFor(input.city);
  const taxCents = taxOn(subtotalCents, rate);
  return {
    kit: input.kit,
    weeks: input.weeks,
    days: input.days,
    city,
    totes: k.totes,
    dollies: k.dollies,
    donationTotes: 1,
    subtotalCents,
    taxRateBps: rate,
    taxCents,
    totalCents: taxCents === null ? null : subtotalCents + taxCents,
  };
};

// Late pickups: 'customer' (not ready) pays the published $49.99 extra-week price per
// started week late, whatever the kit or rental length; 'arkbins' (our delay) pays nothing.
export const lateReasons = ["customer", "arkbins"] as const;
export type LateReason = (typeof lateReasons)[number];
export const lateDays = (endDate: string, on: string) =>
  Math.max(0, Math.round((Date.parse(on) - Date.parse(endDate)) / 86_400_000));
export const lateFee = (input: {
  kit: keyof typeof kits;
  weeks: number;
  days: number;
  reason: LateReason;
  taxRateBps: number | null;
}) => {
  const feeCents =
    input.reason === "customer"
      ? Math.ceil(input.days / 7) * EXTRA_WEEK_CENTS
      : 0;
  return { feeCents, taxCents: taxOn(feeCents, input.taxRateBps) };
};

const next = { booked: "delivered", delivered: "picked_up" } as const;
export const advanceFrom = (status: OrderStatus) =>
  status in next ? next[status as keyof typeof next] : undefined;

const ARKANSAS_TIME_ZONE = "America/Chicago";

// The fleet runs on Arkansas time; a UTC date would reject same-day bookings after ~6pm.
const arkansasDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: ARKANSAS_TIME_ZONE,
});
export const today = (now = new Date()) => arkansasDate.format(now);

const arkansasClock = new Intl.DateTimeFormat("en-US", {
  timeZone: ARKANSAS_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const arkansasMinutes = (now: Date) => {
  const parts = arkansasClock.formatToParts(now);
  const part = (type: "hour" | "minute") => {
    const value = Number(parts.find((p) => p.type === type)?.value);
    if (!Number.isInteger(value)) {
      throw new TypeError(
        `Cannot read the Arkansas ${type} for ${now.toISOString()}`
      );
    }
    return value;
  };
  return part("hour") * 60 + part("minute");
};

// Window codes are "HH-HH" in 24-hour time; anything else must fail loudly, not book.
const windowStartMinutes = (window: (typeof windows)[number]) => {
  const match = /^(?<start>[01]\d|2[0-3])-(?:[01]\d|2[0-4])$/u.exec(window);
  const start = match?.groups?.start;
  if (start === undefined) {
    throw new Error(`Unexpected delivery window code: ${window}`);
  }
  return Number(start) * 60;
};

/**
 * Why a delivery date and window can no longer be booked, in Arkansas time, or
 * null when they can. Same-day delivery is fine until the window starts.
 */
export const bookingTimeError = (
  startDate: string,
  window: (typeof windows)[number],
  now = new Date()
) => {
  const current = today(now);
  if (startDate < current || startDate > "9999-12-01") {
    return "Start date must be today or later";
  }
  if (
    startDate === current &&
    windowStartMinutes(window) <= arkansasMinutes(now)
  ) {
    return "That delivery window has already started. Choose a later window or day.";
  }
  return null;
};

// Same-day help follows the bin delivery window; another day must be on or after
// drop-off and still passes the normal lead-time/window rules.
export const helperScheduleError = (
  helpers: OrderHelpers | null,
  startDate: string
): string | null => {
  if (helpers?.dayMode !== "other") {
    return null;
  }
  if (helpers.date < startDate) {
    return "Helper day must be on or after your drop-off date";
  }
  return bookingTimeError(helpers.date, helpers.window);
};

const kit = z.enum(["1br", "2br", "3br", "4br"]);
// A rental length comes as `days` (7, 14, 21, 28 or 30) or, from older clients,
// as `weeks` (1 to 4, meaning weeks x 7 days). Both may be sent if they agree.
const weeksField = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
const daysField = z.union([
  z.literal(7),
  z.literal(14),
  z.literal(21),
  z.literal(28),
  z.literal(30),
]);
const lengthFields = {
  weeks: weeksField.optional(),
  days: daysField.optional(),
};
/** Adds the checked rental length ({ days, weeks }) to a schema with lengthFields. */
export const withRentalLength = <
  T extends z.ZodType<{ weeks?: number; days?: number }>,
>(
  schema: T
) =>
  schema.transform((v, ctx) => {
    const days = (v.days ??
      (v.weeks === undefined ? undefined : v.weeks * 7)) as
      | RentalDays
      | undefined;
    // `weeks` sent with `days` must be the priced week for those days.
    if (
      days === undefined ||
      (v.weeks !== undefined && v.weeks !== rentalLengths[days])
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid rental length" });
      return z.NEVER;
    }
    return { ...v, days, weeks: rentalLengths[days] };
  });
const city = cityName;
export const idempotencyKey = z.string().regex(/^[\w-]{8,100}$/u);
export const quoteInput = withRentalLength(
  z.strictObject({ kit, ...lengthFields, city })
);
export const orderFields = z.strictObject({
  kit,
  ...lengthFields,
  city,
  startDate: z.iso.date(),
  deliveryWindow: z.enum(windows),
  deliveryAddress: z.string().trim().min(5).max(200),
  pickupAddress: z.string().trim().min(5).max(200).optional(),
  contactPhone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s().-]{7,20}$/u),
  notes: z.string().trim().max(500).optional(),
  helpers: helperInput.optional(),
});
export const orderInput = withRentalLength(orderFields);
export const orderAction = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("advance"),
    expectedStatus: z.enum(["booked", "delivered"]),
    returnedTotes: z.int().min(0).max(1000).optional(),
    returnedDollies: z.int().min(0).max(100).optional(),
    lateReason: z.enum(lateReasons).optional(),
  }),
  z.strictObject({
    action: z.literal("cancel"),
    reason: z.string().trim().min(3).max(300).optional(),
  }),
  // Moves delivery (and pickup, which keeps the same rental length) to a new day or window.
  z.strictObject({
    action: z.literal("reschedule"),
    startDate: z.iso.date(),
    deliveryWindow: z.enum(windows),
  }),
]);
// Customers can move their own booking until this many days before delivery; staff any time
// before delivery.
export const RESCHEDULE_NOTICE_DAYS = 2;
export const availabilityQuery = withRentalLength(
  z.object({
    start: z.iso.date(),
    weeks: z.coerce.number().pipe(weeksField).optional(),
    days: z.coerce.number().pipe(daysField).optional(),
  })
);
const page = {
  before: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};
export const orderListQuery = z.object({
  // Matches customer email, order ID or delivery address, case-insensitive.
  q: z.string().trim().max(100).optional(),
  status: z.enum(statuses).optional(),
  ...page,
});
export const issueInput = z.strictObject({
  category: z.enum(issueCategories),
  // Matches printed QR stickers: BIN-042, DON-01.
  binCode: z
    .string()
    .regex(/^(?:BIN-\d{3}|DON-\d{2})$/u)
    .optional(),
  description: z.string().trim().min(3).max(1000),
});
export const issueAction = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("resolve"),
    resolution: z.string().trim().min(3).max(1000),
  }),
  z.strictObject({ action: z.literal("reopen") }),
]);
export const issueListQuery = z.object({
  status: z.enum(["open", "resolved"]).optional(),
  category: z.enum(issueCategories).optional(),
  ...page,
});
export const inventoryInput = z.strictObject({
  total: z.int().min(0).max(100_000),
});
export const totePlanInput = z.strictObject({
  outstanding: z.int().min(0).max(100_000),
});
export const toteReceiptInput = z.strictObject({
  id: z.uuid(),
  totes: z.int().min(1).max(10_000),
});
export const auditQuery = z.object({
  entity: z.enum(["order", "issue", "inventory", "ops"]).optional(),
  entityId: z.string().max(100).optional(),
  ...page,
});
