import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  extraWeeksFor,
  formatRentalLength,
  includedRental,
} from "./bundles";
import type { PackageKey, RentalDays } from "./bundles";
import { getCityTaxInfo } from "./service-area";

export interface OrderPricingInput {
  pkg: PackageKey;
  rentalDays: RentalDays;
  city?: string;
  extraTenBins?: number;
  extraDollies?: number;
  blanketPacks?: number;
  donationBins?: number;
  outOfTownMove?: boolean;
  promoCode?: string;
}

export interface PromoCodeSpec {
  code: string;
  label: string;
  type: "percent" | "fixed";
  value: number;
}

export const DEMO_PROMO_CODES: Record<string, PromoCodeSpec> = {
  ARKMOVE: {
    code: "ARKMOVE",
    label: "10% off ArkBins move",
    type: "percent",
    value: 0.1,
  },
  WELCOME25: {
    code: "WELCOME25",
    label: "$25 off first move",
    type: "fixed",
    value: 25,
  },
  RAZORBACK: {
    code: "RAZORBACK",
    label: "15% off NWA & campus moves",
    type: "percent",
    value: 0.15,
  },
};

export const resolvePromoCode = (raw?: string): PromoCodeSpec | null => {
  if (!raw) {
    return null;
  }
  const clean = raw.trim().toUpperCase();
  return DEMO_PROMO_CODES[clean] ?? null;
};

export interface OrderLineItem {
  id: string;
  label: string;
  detail?: string;
  amount: number;
  isFree?: boolean;
}

export interface OrderPricingBreakdown {
  packagePrice: number;
  extraWeeksCount: number;
  extraWeeksPrice: number;
  extraTenBinsCount: number;
  extraTenBinsPrice: number;
  extraDolliesCount: number;
  extraDolliesPrice: number;
  blanketPacksCount: number;
  blanketPacksPrice: number;
  donationBinsCount: number;
  extraDonationBinsCount: number;
  extraDonationBinsPrice: number;
  outOfTownPrice: number;
  addonsPrice: number;
  subtotalBeforePromo: number;
  promoCode: string | null;
  promoLabel: string | null;
  promoDiscountAmount: number;
  taxableSubtotal: number;
  salesTaxRate: number;
  shortTermRentalTaxRate: number;
  combinedTaxRate: number;
  salesTaxAmount: number;
  shortTermRentalTaxAmount: number;
  totalTaxAmount: number;
  grandTotal: number;
  taxLabel: string;
  lineItems: OrderLineItem[];
}

const roundCents = (value: number): number => Math.round(value * 100) / 100;

export const formatCurrency = (amount: number): string =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);

export const formatPercent = (rate: number): string =>
  `${(rate * 100).toFixed(2).replace(/\.00$/u, "")}%`;

export const getCombinedTaxRate = (city = "Little Rock"): number => {
  const info = getCityTaxInfo(city);
  return (
    roundCents((info.salesTaxRate + info.shortTermRentalRate) * 10_000) / 10_000
  );
};

const promoDiscount = (
  promo: PromoCodeSpec | null,
  subtotal: number
): number => {
  if (!promo) {
    return 0;
  }
  return promo.type === "percent"
    ? roundCents(subtotal * promo.value)
    : Math.min(subtotal, promo.value);
};

// oxlint-disable-next-line complexity -- one flat breakdown with a line per add-on
export const calculateOrderPricing = (
  input: OrderPricingInput
): OrderPricingBreakdown => {
  const pkgSpec = MOVE_PACKAGES[input.pkg];
  // A 1-week rental has its own package price; weeks past two are their own line,
  // and 30 days bills as 4 weeks.
  const included = includedRental(input.pkg, input.rentalDays);
  const packagePrice = included.price;
  const extraWeeksCount = extraWeeksFor(input.rentalDays);
  const extraWeeksPrice = roundCents(extraWeeksCount * ADDON_PRICING.extraWeek);

  const extraTenBinsCount = Math.max(0, Math.trunc(input.extraTenBins ?? 0));
  const extraDolliesCount = Math.max(0, Math.trunc(input.extraDollies ?? 0));
  const blanketPacksCount = Math.max(0, Math.trunc(input.blanketPacks ?? 0));
  const donationBinsCount = Math.max(1, Math.trunc(input.donationBins ?? 1));
  const extraDonationBinsCount = Math.max(0, donationBinsCount - 1);

  const extraTenBinsPrice = roundCents(
    extraTenBinsCount * ADDON_PRICING.extraTenBins
  );
  const extraDolliesPrice = roundCents(
    extraDolliesCount * ADDON_PRICING.extraDolly
  );
  const blanketPacksPrice = roundCents(
    blanketPacksCount * ADDON_PRICING.blanketPack
  );
  const extraDonationBinsPrice = roundCents(
    extraDonationBinsCount * ADDON_PRICING.extraDonationBin
  );
  const outOfTownPrice = input.outOfTownMove ? ADDON_PRICING.outOfTownMove : 0;

  const addonsPrice = roundCents(
    extraTenBinsPrice +
      extraDolliesPrice +
      blanketPacksPrice +
      extraDonationBinsPrice +
      outOfTownPrice
  );

  const subtotalBeforePromo = roundCents(
    packagePrice + extraWeeksPrice + addonsPrice
  );
  const promo = resolvePromoCode(input.promoCode);
  const promoDiscountAmount = promoDiscount(promo, subtotalBeforePromo);

  const taxableSubtotal = Math.max(
    0,
    roundCents(subtotalBeforePromo - promoDiscountAmount)
  );
  const taxInfo = getCityTaxInfo(input.city ?? "");
  const { salesTaxRate } = taxInfo;
  const shortTermRentalTaxRate = taxInfo.shortTermRentalRate;
  const combinedTaxRate =
    roundCents((salesTaxRate + shortTermRentalTaxRate) * 10_000) / 10_000;

  const salesTaxAmount = roundCents(taxableSubtotal * salesTaxRate);
  const shortTermRentalTaxAmount = roundCents(
    taxableSubtotal * shortTermRentalTaxRate
  );
  const totalTaxAmount = roundCents(salesTaxAmount + shortTermRentalTaxAmount);
  const grandTotal = roundCents(taxableSubtotal + totalTaxAmount);

  const dollyWord = pkgSpec.dollies === 1 ? "dolly" : "dollies";
  const lineItems: OrderLineItem[] = [
    {
      id: "package",
      label: pkgSpec.name,
      detail: `${pkgSpec.bins} bins · ${pkgSpec.dollies} ${dollyWord} · ${formatRentalLength(input.rentalDays)}`,
      amount: packagePrice,
    },
  ];

  if (extraWeeksCount > 0) {
    lineItems.push({
      id: "extra-weeks",
      label: `Extra rental ${extraWeeksCount === 1 ? "week" : "weeks"} × ${extraWeeksCount}`,
      detail: `${formatCurrency(ADDON_PRICING.extraWeek)} / week${included.extraWeekNote}`,
      amount: extraWeeksPrice,
    });
  }

  if (extraTenBinsCount > 0) {
    lineItems.push({
      id: "extra-bins",
      label: `Extra 10 Bins × ${extraTenBinsCount} (+${extraTenBinsCount * 10} bins)`,
      detail: `${formatCurrency(ADDON_PRICING.extraTenBins)} per 10-bin stack`,
      amount: extraTenBinsPrice,
    });
  }

  if (extraDolliesCount > 0) {
    lineItems.push({
      id: "extra-dollies",
      label: `Extra Rolling ${extraDolliesCount === 1 ? "Dolly" : "Dollies"} × ${extraDolliesCount}`,
      detail: `${formatCurrency(ADDON_PRICING.extraDolly)} each`,
      amount: extraDolliesPrice,
    });
  }

  if (blanketPacksCount > 0) {
    lineItems.push({
      id: "blanket-packs",
      label: `Moving Blanket ${blanketPacksCount === 1 ? "Pack" : "Packs"} × ${blanketPacksCount} (${blanketPacksCount * 4} blankets)`,
      detail: `${formatCurrency(ADDON_PRICING.blanketPack)} per 4-pack`,
      amount: blanketPacksPrice,
    });
  }

  if (donationBinsCount >= 1) {
    lineItems.push({
      id: "donation-bin-free",
      label: "1st Red-Lid Donation Bin",
      detail: "Included with your move",
      amount: 0,
      isFree: true,
    });
  }

  if (extraDonationBinsCount > 0) {
    lineItems.push({
      id: "donation-bin-extra",
      label: `Additional Red-Lid Donation ${extraDonationBinsCount === 1 ? "Bin" : "Bins"} × ${extraDonationBinsCount}`,
      detail: `${formatCurrency(ADDON_PRICING.extraDonationBin)} each`,
      amount: extraDonationBinsPrice,
    });
  }

  if (outOfTownPrice > 0) {
    lineItems.push({
      id: "out-of-town",
      label: "Distance fee",
      detail: `Farthest stop over ${LONG_DISTANCE_FREE_MILES} driving miles from Searcy`,
      amount: outOfTownPrice,
    });
  }

  return {
    packagePrice,
    extraWeeksCount,
    extraWeeksPrice,
    extraTenBinsCount,
    extraTenBinsPrice,
    extraDolliesCount,
    extraDolliesPrice,
    blanketPacksCount,
    blanketPacksPrice,
    donationBinsCount,
    extraDonationBinsCount,
    extraDonationBinsPrice,
    outOfTownPrice,
    addonsPrice,
    subtotalBeforePromo,
    promoCode: promo?.code ?? null,
    promoLabel: promo?.label ?? null,
    promoDiscountAmount,
    taxableSubtotal,
    salesTaxRate,
    shortTermRentalTaxRate,
    combinedTaxRate,
    salesTaxAmount,
    shortTermRentalTaxAmount,
    totalTaxAmount,
    grandTotal,
    taxLabel: taxInfo.label,
    lineItems,
  };
};
