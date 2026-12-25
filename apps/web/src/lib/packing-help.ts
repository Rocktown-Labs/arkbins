// Packing & Loading Help (labor only, no truck): shared web rules.
// Pricing, limits and helper-day rules mirror the server contract exported by
// @arkbins/api-client so the web app and native app stay in step.
import {
  HELPER_MAX_CREW,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_CENTS,
  helperMinHours,
  laborCentsFor,
} from "@arkbins/api-client";

import { MOVE_PACKAGES } from "./bundles";
import type { PackageKey } from "./bundles";

export {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_CENTS,
  helperMinHours,
} from "@arkbins/api-client";
export type { HelperDayMode, HelperInput } from "@arkbins/api-client";

/** Flat labor price in dollars: $55 per helper-hour. */
export const HELPER_RATE = HELPER_RATE_CENTS / 100;

export interface HelperRecommendation {
  crew: number;
  hours: number;
}

/** Suggested crew and hours per package (adjustable in Extras). */
export const HELPER_RECOMMENDATIONS: Record<PackageKey, HelperRecommendation> =
  {
    mini: { crew: 1, hours: 2 },
    apartment: { crew: 2, hours: 2 },
    "small-home": { crew: 2, hours: 3 },
    "large-home": { crew: 3, hours: 4 },
  };

export const helperRecommendationFor = (
  pkg: PackageKey
): HelperRecommendation => HELPER_RECOMMENDATIONS[pkg];

export const packageShortName = (pkg: PackageKey): string =>
  MOVE_PACKAGES[pkg].name.replace(/ Move$/u, "");

export const helperCountLabel = (crew: number): string =>
  `${crew} helper${crew === 1 ? "" : "s"}`;

/** e.g. "2 helpers × 3 hrs @ $55/hr" */
export const helperLine = (crew: number, hours: number): string =>
  `${helperCountLabel(crew)} × ${hours} hrs @ $${HELPER_RATE}/hr`;

/** Labor total in dollars for an enabled helper selection. */
export const helperLaborTotal = (
  enabled: boolean,
  crew: number,
  hours: number
): number =>
  enabled
    ? laborCentsFor({ crew, hours: Math.max(hours, helperMinHours(crew)) }) /
      100
    : 0;

// Crew sizes whose minimum hours exceed the base minimum, e.g. 3 -> 3 hrs, 4 -> 4 hrs.
const LARGER_CREW_MINIMUMS = Array.from(
  { length: HELPER_MAX_CREW - HELPER_MIN_CREW + 1 },
  (_, index) => HELPER_MIN_CREW + index
).filter((crew) => helperMinHours(crew) > HELPER_MIN_HOURS);

/** e.g. "3 helpers require at least 3 hours and 4 helpers require at least 4 hours". */
export const helperCrewMinimumNote = LARGER_CREW_MINIMUMS.map(
  (crew) => `${crew} helpers require at least ${helperMinHours(crew)} hours`
).join(" and ");

/** e.g. "3–4", or null when every crew size shares the base minimum. */
export const helperHigherMinimumCrewRange = LARGER_CREW_MINIMUMS.length
  ? `${LARGER_CREW_MINIMUMS[0]}–${LARGER_CREW_MINIMUMS.at(-1)}`
  : null;

export interface GearSelection {
  pkg: PackageKey;
  extraTenBins: number;
  extraDollies: number;
  donationBins: number;
  blanketPacks: number;
}

/** Gear shown for a booking: package contents plus paid extras. */
export const gearFor = (values: GearSelection) => {
  const pkg = MOVE_PACKAGES[values.pkg];
  return {
    bins: pkg.bins + values.extraTenBins * 10,
    dollies: pkg.dollies + values.extraDollies,
    donationBins: values.donationBins,
    hasBlankets: pkg.includesBlankets || values.blanketPacks > 0,
  };
};

const SERVICE_STATE = "AR";
const CITY_STATE_PATTERN = /^(?<city>.*?),\s*(?<state>\p{L}{2})$/u;

const splitCityState = (
  city: string | undefined
): { city: string; state: string } | null => {
  const match = CITY_STATE_PATTERN.exec((city ?? "").trim());
  const name = match?.groups?.city;
  const state = match?.groups?.state;
  return name && state ? { city: name, state: state.toUpperCase() } : null;
};

/** True when the verified city carries a state suffix other than Arkansas, e.g. "Memphis, TN". */
export const isOutOfStateCity = (city: string | undefined): boolean => {
  const parsed = splitCityState(city);
  return Boolean(parsed && parsed.state !== SERVICE_STATE);
};

/** "Little Rock" -> "Little Rock, AR"; "Memphis, TN" stays "Memphis, TN". */
export const cityState = (city: string | undefined): string => {
  const clean = (city ?? "").trim();
  if (!clean) {
    return "";
  }
  const parsed = splitCityState(clean);
  if (parsed) {
    return `${parsed.city}, ${parsed.state}`;
  }
  return `${clean}, ${SERVICE_STATE}`;
};

/** Compact 2-hour window label for pills and selects, e.g. "10 AM–12 PM". */
export const shortWindowLabel = (window: string): string => {
  const compact = window.replaceAll(":00", "");
  const [start, end] = compact.split(" – ");
  if (!start || !end) {
    return window;
  }
  const startParts = start.split(" ");
  const endParts = end.split(" ");
  return startParts[1] === endParts[1]
    ? `${startParts[0]}–${end}`
    : `${start}–${end}`;
};
