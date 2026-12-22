export type PackageKey = "mini" | "apartment" | "small-home" | "large-home";
export type RentalWeeks = 2 | 3 | 4;

export interface MovePackage {
  key: PackageKey;
  name: string;
  tagline: string;
  sizingLabel: string;
  bins: number;
  dollies: number;
  basePrice: number;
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

export const RENTAL_WEEKS_OPTIONS: RentalWeeks[] = [2, 3, 4];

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

export const isRentalWeeks = (value: unknown): value is RentalWeeks =>
  value === 2 || value === 3 || value === 4;

export const getPackagePrice = (
  pkg: PackageKey,
  weeks: RentalWeeks = 2
): number => {
  const base = MOVE_PACKAGES[pkg].basePrice;
  const extraWeeks = Math.max(0, weeks - 2);
  return Math.round((base + extraWeeks * ADDON_PRICING.extraWeek) * 100) / 100;
};

export const formatPackageSummary = (pkg: MovePackage): string => {
  const dollyWord = pkg.dollies === 1 ? "dolly" : "dollies";
  const parts = [`${pkg.bins} bins, ${pkg.dollies} ${dollyWord}`];
  if (pkg.includesBlankets) {
    parts.push("moving blankets");
  }

  parts.push("delivery & pickup", "2-week rental");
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
