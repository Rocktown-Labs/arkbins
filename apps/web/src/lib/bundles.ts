export type PackageKey = "mini" | "apartment" | "small-home" | "large-home";
/** Rental length in days. 30 days bills as 4 weeks. */
export type RentalDays = 7 | 14 | 21 | 28 | 30;
/** Priced weeks shown on the homepage matrix. */
export type MatrixWeeks = 1 | 2 | 3;

export interface MovePackage {
  key: PackageKey;
  name: string;
  tagline: string;
  sizingLabel: string;
  bins: number;
  dollies: number;
  /** Standard two-week price. */
  basePrice: number;
  /** One-week price, set on its own (not basePrice minus $49.99). */
  oneWeekPrice: number;
  includesBlankets: boolean;
  featured?: boolean;
  tierNote?: string;
  description: string;
  highlights: string[];
}

export const MOVE_PACKAGES: Record<PackageKey, MovePackage> = {
  mini: {
    key: "mini",
    name: "Mini Move",
    tagline: "10 bins + 1 dolly",
    sizingLabel: "Best for dorm rooms and partial moves",
    bins: 10,
    dollies: 1,
    basePrice: 129.99,
    oneWeekPrice: 80,
    includesBlankets: false,
    description:
      "For a dorm room, small load, or partial move. Room sizes are a guide; add extra stacks of 10 bins at checkout if needed.",
    highlights: [
      "10 heavy-duty 27-gal bins",
      "1 rolling dolly",
      "Optional moving blankets at checkout ($15 per 4-pack)",
    ],
  },
  apartment: {
    key: "apartment",
    name: "Apartment Move",
    tagline: "20 bins + 2 dollies",
    sizingLabel: "Best for studios and 1-bedroom apartments",
    bins: 20,
    dollies: 2,
    basePrice: 199,
    oneWeekPrice: 148.99,
    includesBlankets: true,
    description:
      "For a studio or one-bedroom. Includes moving blankets and two rolling dollies so you can wheel stacked bins straight to the door.",
    highlights: [
      "20 heavy-duty 27-gal bins",
      "2 rolling dollies",
      "Moving blankets included",
    ],
  },
  "small-home": {
    key: "small-home",
    name: "Small Home Move",
    tagline: "40 bins + 4 dollies",
    sizingLabel: "Best for 2–3 bedroom homes",
    bins: 40,
    dollies: 4,
    basePrice: 349,
    oneWeekPrice: 298.99,
    includesBlankets: true,
    description:
      "For a house or multi-bedroom move. Four dollies let you keep separate stacks rolling from bedrooms, closets, and the kitchen.",
    highlights: [
      "40 heavy-duty 27-gal bins",
      "4 rolling dollies",
      "Moving blankets included",
    ],
  },
  "large-home": {
    key: "large-home",
    name: "Large Home Move",
    tagline: "80 bins + 8 dollies",
    sizingLabel: "Best for homes with 4 or more bedrooms",
    bins: 80,
    dollies: 8,
    basePrice: 499,
    oneWeekPrice: 448.99,
    includesBlankets: true,
    description:
      "For a full household move. Pairs 80 bins and eight dollies with moving blankets.",
    highlights: [
      "80 heavy-duty 27-gal bins",
      "8 rolling dollies",
      "Moving blankets included",
    ],
  },
};

export const PACKAGE_ORDER: PackageKey[] = [
  "mini",
  "apartment",
  "small-home",
  "large-home",
];

export const RENTAL_DAYS_OPTIONS: RentalDays[] = [7, 14, 21, 28, 30];
export const DEFAULT_RENTAL_DAYS: RentalDays = 14;
/** Homepage matrix columns. The booking dropdown also offers 4 weeks and 30 days. */
export const MATRIX_WEEKS: MatrixWeeks[] = [1, 2, 3];
export const DEFAULT_MATRIX_WEEKS: MatrixWeeks = 2;
export const matrixDays = (weeks: MatrixWeeks): RentalDays =>
  (weeks * 7) as RentalDays;

/**
 * Separate refundable security deposit shown in the booking review. Deposit
 * rows and copy render only when this is above zero. It is display-only:
 * a nonzero value must also be added to checkout pricing and the server.
 */
export const REFUNDABLE_DEPOSIT = 0;

export const ADDON_PRICING = {
  extraWeek: 49.99,
  extraTenBins: 49.99,
  extraDolly: 15,
  blanketPack: 15,
  extraDonationBin: 10,
  outOfTownMove: 100,
} as const;

export const REPLACEMENT_FEES = {
  bin: 25,
  dolly: 40,
  blanket: 15,
} as const;

/**
 * Miles included before the long-distance pickup fee applies. Display copy
 * only: the authoritative check is `routeFee` in
 * apps/server/src/radar-route.ts — keep both values in sync.
 */
export const LONG_DISTANCE_FREE_MILES = 50;

export const isPackageKey = (value: unknown): value is PackageKey =>
  value === "mini" ||
  value === "apartment" ||
  value === "small-home" ||
  value === "large-home";

export const isRentalDays = (value: unknown): value is RentalDays =>
  value === 7 || value === 14 || value === 21 || value === 28 || value === 30;

/** Weeks a rental bills as: 30 days bills as 4 weeks, so the extra 2 days are free. */
export const pricedWeeks = (days: RentalDays): 1 | 2 | 3 | 4 =>
  days === 30 ? 4 : ((days / 7) as 1 | 2 | 3 | 4);

/** Extra $49.99 weeks past the standard two (4 weeks and 30 days have two). */
export const extraWeeksFor = (days: RentalDays): number =>
  Math.max(0, pricedWeeks(days) - 2);

/**
 * Package price for a rental length. Two weeks is the standard price, each
 * week past two adds $49.99, 30 days costs the same as 4 weeks, and one week
 * has its own price. Must match the server's kits in
 * apps/server/src/order-policy.ts.
 */
export const getPackagePrice = (
  pkg: PackageKey,
  days: RentalDays = DEFAULT_RENTAL_DAYS
): number => {
  const spec = MOVE_PACKAGES[pkg];
  if (days === 7) {
    return spec.oneWeekPrice;
  }
  return (
    Math.round(
      (spec.basePrice + extraWeeksFor(days) * ADDON_PRICING.extraWeek) * 100
    ) / 100
  );
};

/** Package line before extra weeks: the 1-week price, or the 2-week price. */
export const includedRental = (
  pkg: PackageKey,
  days: RentalDays
): { price: number; label: string; extraWeekNote: string } => ({
  price:
    days === 7 ? MOVE_PACKAGES[pkg].oneWeekPrice : MOVE_PACKAGES[pkg].basePrice,
  label: days === 7 ? "1-week rental" : "2-week rental",
  extraWeekNote: days === 30 ? " · days 29 and 30 free" : "",
});

/** "1 week", "2 weeks", "4 weeks", or "30 days". */
export const formatRentalLength = (days: RentalDays): string => {
  if (days === 30) {
    return "30 days";
  }
  return days === 7 ? "1 week" : `${days / 7} weeks`;
};

/**
 * Booking dropdown label. 2 and 3 weeks keep their original wording; 1 week
 * shows the package's own one-week price, e.g. "1 week ($148.99)".
 */
export const rentalLengthOptionLabel = (
  pkg: PackageKey,
  days: RentalDays
): string => {
  if (days === 7) {
    return `1 week ($${getPackagePrice(pkg, 7).toFixed(2)})`;
  }
  if (days === 14) {
    return "Included rental (2 weeks)";
  }
  const extra = `+$${(extraWeeksFor(days) * ADDON_PRICING.extraWeek).toFixed(2)}`;
  return days === 30
    ? `30 days (${extra}, same as 4 weeks)`
    : `${formatRentalLength(days)} (${extra})`;
};

export const formatPackageSummary = (
  pkg: MovePackage,
  days: RentalDays = DEFAULT_RENTAL_DAYS
): string => {
  const dollyWord = pkg.dollies === 1 ? "dolly" : "dollies";
  const parts = [`${pkg.bins} bins, ${pkg.dollies} ${dollyWord}`];
  if (pkg.includesBlankets) {
    parts.push("moving blankets");
  }

  parts.push(
    "delivery & pickup",
    days === 30 ? "30-day rental" : `${days / 7}-week rental`
  );
  return parts.join(", ");
};

/** One-line order recap, e.g. "Apartment · 40 bins, 2 dollies, 1 red donation bin". */
export const formatOrderLabel = (
  pkg: MovePackage,
  bins: number,
  dollies: number,
  donationBins: number
): string => {
  const parts = [
    `${bins} ${bins === 1 ? "bin" : "bins"}`,
    `${dollies} ${dollies === 1 ? "dolly" : "dollies"}`,
  ];
  if (donationBins > 0) {
    parts.push(
      `${donationBins} red donation ${donationBins === 1 ? "bin" : "bins"}`
    );
  }
  return `${pkg.name} · ${parts.join(", ")}`;
};

export const formatPackagePickerMeta = (pkg: MovePackage): string => {
  const dollyWord = pkg.dollies === 1 ? "dolly" : "dollies";
  const parts = [`${pkg.bins} bins + ${pkg.dollies} ${dollyWord}`];
  if (pkg.includesBlankets) {
    parts.push("moving blankets");
  }

  return `${parts.join(" · ")}\n${pkg.sizingLabel}`;
};

export const formatPriceCompact = (amount: number): string =>
  Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
