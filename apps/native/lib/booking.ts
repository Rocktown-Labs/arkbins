// Pure booking rules for the native order flow: the same steps, prices and checkout
// body as the website's booking wizard (apps/web/src/components/booking-wizard.tsx).
import type { CheckoutSchema, RouteSchema } from "@arkbins/api-client";
import type { z } from "zod";

import { plural } from "@/lib/crew";
import {
  MOVE_PACKAGES,
  addDaysToIsoDate,
  calculateOrderPricing,
  deliveryWindowCode,
  formatCurrency,
  formatFullAddressLine,
  helperLaborTotal,
  kitFromPackage,
  validateStep,
} from "@/lib/shared";
import type {
  BookingFormValues,
  BookingStep,
  DeliveryWindow,
  FieldErrors,
  SanitizedBookingPayload,
} from "@/lib/shared";

export type CheckoutBody = z.input<CheckoutSchema>;
export type RouteBody = z.input<RouteSchema>;

// The customer sees four steps; internal steps 1 and 2 (package, dates) share the planner.
export const SHOWN_STEPS = [
  { id: 1, label: "Bins & dates", title: "Choose bins & dates" },
  { id: 3, label: "Details", title: "Where should we deliver?" },
  { id: 4, label: "Extras", title: "Optional add-ons" },
  { id: 5, label: "Sign & Pay", title: "Review & sign agreement" },
] as const;
export type ShownStep = (typeof SHOWN_STEPS)[number]["id"];

export interface RouteCheck {
  request: string;
  travel: boolean;
  miles: number;
  city: string;
  taxRateBps: number | null;
}

export const deliveryLine = (v: BookingFormValues) =>
  formatFullAddressLine({
    street: v.deliveryStreet,
    unit: v.deliveryUnit,
    city: v.deliveryCity,
    zip: v.deliveryZip,
  });

export const pickupLine = (v: BookingFormValues) =>
  v.samePickupAddress || !v.pickupStreet.trim()
    ? undefined
    : formatFullAddressLine({
        street: v.pickupStreet,
        unit: v.pickupUnit,
        city: v.pickupCity,
        zip: v.pickupZip,
      });

/** Bins in one "Extra 10 bins" add-on pack. */
export const BINS_PER_EXTRA_PACK = 10;

/** Closed Add-ons summary: "1 free red donation bin" or what was added. */
export const addonSummary = (v: BookingFormValues) => {
  const parts: string[] = [];
  if (v.extraTenBins > 0) {
    parts.push(`${v.extraTenBins * BINS_PER_EXTRA_PACK} extra bins`);
  }
  if (v.extraDollies > 0) {
    parts.push(plural(v.extraDollies, "extra dolly", "extra dollies"));
  }
  if (v.blanketPacks > 0) {
    parts.push(plural(v.blanketPacks, "blanket pack", "blanket packs"));
  }
  parts.push(
    v.donationBins > 1
      ? `${v.donationBins} red donation bins`
      : "1 free red donation bin"
  );
  return parts.join(" · ");
};

// The route check runs only once both addresses came from the address search.
export const routeRequest = (v: BookingFormValues): RouteBody | null => {
  const verified =
    v.deliveryAddressVerified &&
    (v.samePickupAddress || v.pickupAddressVerified);
  if (!verified) {
    return null;
  }
  return {
    delivery: deliveryLine({ ...v, deliveryUnit: "" }),
    pickup: pickupLine({ ...v, pickupUnit: "" }),
  };
};

// A route answer counts only for the addresses it was asked about.
export const routeReady = (
  v: BookingFormValues,
  route: RouteCheck | undefined
): route is RouteCheck => {
  const request = routeRequest(v);
  return Boolean(
    request &&
    route &&
    route.request === JSON.stringify(request) &&
    route.travel === v.outOfTownMove
  );
};

// Steps the customer must pass before `target`. Details also needs a finished route check.
export const validateUpTo = (
  v: BookingFormValues,
  target: ShownStep,
  ready: boolean,
  now = new Date()
): { step: ShownStep; errors: FieldErrors } | null => {
  const internal: BookingStep[] = [1, 2, 3, 4, 5];
  for (const step of internal.filter((s) => s < target)) {
    const shown: ShownStep = step <= 2 ? 1 : (step as ShownStep);
    const check = validateStep(step, v, now);
    if (!check.valid) {
      return { step: shown, errors: check.errors };
    }
    if (step === 3 && !ready) {
      return {
        step: 3,
        errors: {
          [!v.samePickupAddress ? "pickupStreet" : "deliveryStreet"]:
            "Still verifying your address—try again in a moment.",
        },
      };
    }
  }
  return null;
};

// Tax is calculated by Stripe at checkout for the delivery address, so the app shows
// the pre-tax total (gear plus any Packing & Loading Help), like the website.
export const quoteFor = (v: BookingFormValues) => {
  const pkg = MOVE_PACKAGES[v.pkg];
  const pricing = calculateOrderPricing({
    pkg: v.pkg,
    rentalDays: v.rentalDays,
    city: v.deliveryCity || "Little Rock",
    extraTenBins: v.extraTenBins,
    extraDollies: v.extraDollies,
    blanketPacks: v.blanketPacks,
    donationBins: v.donationBins,
    outOfTownMove: v.outOfTownMove,
  });
  const labor = helperLaborTotal(v.helperOn, v.helperCrew, v.helperHours);
  return {
    bins: pkg.bins + v.extraTenBins * 10,
    dollies: pkg.dollies + v.extraDollies,
    pickupDate: addDaysToIsoDate(v.deliveryDate, v.rentalDays),
    pricing,
    labor,
    taxRowLabel: "Tax",
    taxLabel: "Added at checkout",
    due: formatCurrency(pricing.taxableSubtotal + labor),
  };
};

export const checkoutBody = (
  v: SanitizedBookingPayload,
  route: Pick<RouteCheck, "city">,
  delivery: string,
  pickup: string | undefined
): CheckoutBody => ({
  email: v.email,
  kit: kitFromPackage(v.pkg),
  days: v.rentalDays,
  city: route.city,
  startDate: v.deliveryDate,
  deliveryWindow: deliveryWindowCode(v.deliveryWindow as DeliveryWindow),
  deliveryAddress: delivery,
  pickupAddress: pickup,
  contactPhone: v.phone,
  notes: v.notes || undefined,
  ...(v.helpers ? { helpers: v.helpers } : {}),
  extras: {
    stacks: v.extraTenBins,
    dollies: v.extraDollies,
    donations: v.donationBins,
    blankets: v.blanketPacks,
    travel: v.outOfTownMove,
  },
  agreement: {
    name: v.fullName,
    signature: v.eSignature,
    pickup: v.pickupWindow,
    accepted: true,
  },
});

// The same body keeps the same Idempotency-Key, so a retry never books twice.
export const nextAttempt = (
  previous: { body: string; key: string },
  body: string,
  newKey: () => string
) => (previous.body === body ? previous : { body, key: newKey() });

export const isStripeCheckoutUrl = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("https://checkout.stripe.com/");

// Idempotency keys only need to be unique per attempt; Hermes may not ship crypto.randomUUID.
const randomPart = () => Math.random().toString(36).slice(2, 10);

export const newAttemptKey = () => {
  const native = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (native?.randomUUID) {
    return native.randomUUID();
  }
  return `${Date.now().toString(36)}-${randomPart()}-${randomPart()}`;
};
