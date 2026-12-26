// Pure rules for the compact Bins & dates and Details steps: accordion summaries,
// which accordion an error belongs to, the rental calendar's visible range and the
// one-line route status under an address.
import type { RouteCheck } from "@/lib/booking";
import {
  MOVE_PACKAGES,
  cityState,
  formatUsPhone,
  formatCurrency,
  formatReadableDate,
  formatRentalLength,
  getPackagePrice,
  shortWindowLabel,
} from "@/lib/shared";
import type {
  BookingFormValues,
  FieldErrors,
  PackageKey,
  RentalDays,
} from "@/lib/shared";

/** Closed Bins accordion: "Small Home Move · 40 bins · $349.00". */
export const binsSummary = (pkg: PackageKey, days: RentalDays) => {
  const p = MOVE_PACKAGES[pkg];
  return `${p.name} · ${p.bins} bins · ${formatCurrency(getPackagePrice(pkg, days))}`;
};

/** "Sat, Dec 26" -> "Dec 26" for tight summaries. */
const shortDay = (iso: string) =>
  formatReadableDate(iso).replace(/^\w+, /u, "");

/** Closed Delivery accordion: "Sat, Dec 26 · 10 AM–12 PM → Jan 9". */
export const deliverySummary = (
  v: Pick<BookingFormValues, "deliveryDate" | "deliveryWindow">,
  pickupDate: string
) =>
  `${formatReadableDate(v.deliveryDate)} · ${shortWindowLabel(v.deliveryWindow)} → ${shortDay(pickupDate)}`;

/** Line over the calendar: "Sat, Dec 26 → Sat, Jan 9 · 2 weeks". */
export const rentalSpanLine = (
  deliveryDate: string,
  pickupDate: string,
  days: RentalDays
) =>
  `${formatReadableDate(deliveryDate)} → ${formatReadableDate(pickupDate)} · ${formatRentalLength(days)}`;

/**
 * Last day the rental calendar shows. The rental may end after the booking
 * horizon, so its pickup stays visible (web RentalCalendar rule).
 */
export const lastShownDate = (maxDate: string, pickupDate: string) =>
  pickupDate > maxDate ? pickupDate : maxDate;

/** Accordions on Bins & dates (bins, delivery) and Details (contact, address). */
export type WizardSection = "bins" | "delivery" | "contact" | "address";

type Field = keyof BookingFormValues;
const DELIVERY_FIELDS: Field[] = [
  "deliveryDate",
  "deliveryWindow",
  "pickupWindow",
];
const BINS_FIELDS: Field[] = ["pkg", "rentalDays"];
const CONTACT_FIELDS: Field[] = ["fullName", "email", "phone"];
const ADDRESS_FIELDS: Field[] = [
  "deliveryStreet",
  "deliveryUnit",
  "deliveryCity",
  "deliveryZip",
  "pickupStreet",
  "pickupUnit",
  "pickupCity",
  "pickupZip",
  "notes",
];
const SECTION_FIELDS: [WizardSection, Field[]][] = [
  ["bins", BINS_FIELDS],
  ["delivery", DELIVERY_FIELDS],
  ["contact", CONTACT_FIELDS],
  ["address", ADDRESS_FIELDS],
];

/** Accordions that hold an error, so Continue can open them. */
export const sectionsWithErrors = (errors: FieldErrors): WizardSection[] =>
  SECTION_FIELDS.filter(([, fields]) =>
    fields.some((k) => Boolean(errors[k]))
  ).map(([section]) => section);

/** First error inside one accordion, shown under it while it is closed. */
export const sectionError = (errors: FieldErrors, section: WizardSection) =>
  SECTION_FIELDS.find(([s]) => s === section)?.[1]
    .map((k) => errors[k])
    .find(Boolean);

/** Closed Contact accordion: "Jamie Rivera · (501) 555-0123". */
export const contactSummary = (
  v: Pick<BookingFormValues, "fullName" | "email" | "phone">
) => {
  const parts = [
    v.fullName.trim(),
    formatUsPhone(v.phone.trim()) || v.email.trim(),
  ];
  const line = parts.filter(Boolean).join(" · ");
  return line || "Name, email and phone";
};

/** Closed Address accordion: street and city, or what is still missing. */
export const addressSummary = (
  v: Pick<
    BookingFormValues,
    | "deliveryStreet"
    | "deliveryCity"
    | "deliveryAddressVerified"
    | "samePickupAddress"
    | "pickupCity"
  >
) => {
  if (!(v.deliveryAddressVerified && v.deliveryStreet.trim())) {
    return "Add the delivery address";
  }
  const where = `${v.deliveryStreet.trim()}, ${cityState(v.deliveryCity)}`;
  return v.samePickupAddress || !v.pickupCity
    ? where
    : `${where} → ${cityState(v.pickupCity)}`;
};

/**
 * One status line under a verified address, so "Verified" and "Route checked"
 * never stack as two blocks. `last` marks the address that carries the
 * out-of-town distance (the pickup address when it is separate).
 */
export const routeStatus = ({
  verified,
  pending,
  route,
  last,
}: {
  verified: boolean;
  pending: boolean;
  route: RouteCheck | undefined;
  last: boolean;
}): string | undefined => {
  if (!verified) {
    return;
  }
  if (route) {
    return last && route.travel
      ? `Route checked · ${Math.round(route.miles)} mi, out-of-town move`
      : "Route checked";
  }
  return pending ? "Checking route…" : undefined;
};

/** Verified address line: "Little Rock, AR 72201". */
export const placeLine = (city: string, zip: string) =>
  `${cityState(city)} ${zip}`.trim();
