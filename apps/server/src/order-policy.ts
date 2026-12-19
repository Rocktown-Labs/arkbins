// Catalog, pricing, permissions and input rules for the order API. Pure: no I/O.
import { createAccessControl } from "better-auth/plugins/access";
import { z } from "zod";

export const kits = {
  "1br": {
    name: "1-Bedroom / Dorm Kit",
    totes: 20,
    dollies: 1,
    priceCents: { 1: 6900, 2: 8900, 3: 10_900 },
  },
  "2br": {
    name: "2-Bedroom Home Kit",
    totes: 35,
    dollies: 1,
    priceCents: { 1: 9900, 2: 11_900, 3: 14_900 },
  },
  "3br": {
    name: "3-Bedroom House Kit",
    totes: 55,
    dollies: 2,
    priceCents: { 1: 13_900, 2: 16_900, 3: 19_900 },
  },
  "4br": {
    name: "4-Bedroom+ Big Move",
    totes: 75,
    dollies: 2,
    priceCents: { 1: 17_900, 2: 21_900, 3: 25_900 },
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
export const windows = ["08-10", "10-12", "12-14", "14-16", "16-18"] as const;
// Only Searcy's combined rate is verified (B1 spec §6.3: 10.25% sales + 1% short-term rental).
// Other cities are destination-sourced and get tax at confirmation, never a guessed rate.
const taxRateBps: Partial<Record<(typeof cities)[number], number>> = {
  Searcy: 1125,
};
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
// Longest rental is 3 weeks, so only booked orders starting within 21 days before a date can overlap it.
export const MAX_RENTAL_DAYS = 21;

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
};
export type Role = keyof typeof roles;
type Request = Parameters<(typeof roles)["admin"]["authorize"]>[0];
export const can = (role: Role, request: Request) =>
  roles[role].authorize(request).success;

// null rate: tax is set at confirmation, never guessed.
const taxOn = (cents: number, rateBps: number | null) =>
  rateBps === null ? null : Math.round((cents * rateBps) / 10_000);

export const quote = (input: {
  kit: keyof typeof kits;
  weeks: 1 | 2 | 3;
  city: (typeof cities)[number];
}) => {
  const k = kits[input.kit];
  const subtotalCents = k.priceCents[input.weeks];
  const rate = taxRateBps[input.city] ?? null;
  const taxCents = taxOn(subtotalCents, rate);
  return {
    kit: input.kit,
    weeks: input.weeks,
    city: input.city,
    totes: k.totes,
    dollies: k.dollies,
    donationTotes: 1,
    subtotalCents,
    taxRateBps: rate,
    taxCents,
    totalCents: taxCents === null ? null : subtotalCents + taxCents,
  };
};

// Late pickups: 'customer' (not ready) pays the kit's price for one more week, per started
// week late; 'arkbins' (our delay) pays nothing. 3-week orders use the 2->3 week step.
export const lateReasons = ["customer", "arkbins"] as const;
export type LateReason = (typeof lateReasons)[number];
export const lateDays = (endDate: string, on: string) =>
  Math.max(0, Math.round((Date.parse(on) - Date.parse(endDate)) / 86_400_000));
export const lateFee = (input: {
  kit: keyof typeof kits;
  weeks: 1 | 2 | 3;
  days: number;
  reason: LateReason;
  taxRateBps: number | null;
}) => {
  const p = kits[input.kit].priceCents;
  const weekCents = input.weeks === 1 ? p[2] - p[1] : p[3] - p[2];
  const feeCents =
    input.reason === "customer" ? Math.ceil(input.days / 7) * weekCents : 0;
  return { feeCents, taxCents: taxOn(feeCents, input.taxRateBps) };
};

const next = { booked: "delivered", delivered: "picked_up" } as const;
export const advanceFrom = (status: OrderStatus) =>
  status in next ? next[status as keyof typeof next] : undefined;

// The fleet runs on Arkansas time; a UTC date would reject same-day bookings after ~6pm.
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now);

const kit = z.enum(["1br", "2br", "3br", "4br"]);
const weeks = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const city = z.enum(cities);
export const idempotencyKey = z.string().regex(/^[\w-]{8,100}$/u);
export const quoteInput = z.strictObject({ kit, weeks, city });
export const orderInput = z.strictObject({
  kit,
  weeks,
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
});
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
]);
export const availabilityQuery = z.object({
  start: z.iso.date(),
  weeks: z.coerce.number().pipe(weeks),
});
const page = {
  before: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};
export const orderListQuery = z.object({
  // Matches customer email or order ID, case-insensitive.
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
export const auditQuery = z.object({
  entity: z.enum(["order", "issue", "inventory", "ops"]).optional(),
  entityId: z.string().max(100).optional(),
  ...page,
});
