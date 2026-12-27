// Packing & Loading Help: labor only, nationwide, flat $55 per helper-hour.
// Pure and dependency-free so @arkbins/api-client can share these values with
// the web and native clients without pulling server policy (zod, better-auth)
// into their bundles. Server validation re-exports everything from here.
//
// The 2-hour minimum grows to the crew size for 3- and 4-person crews so the
// smallest booking still pays for 3 or 4 helper-hours (mirrors apps/web).
export const HELPER_RATE_CENTS = 5500;
export const HELPER_MIN_CREW = 1;
export const HELPER_MAX_CREW = 4;
export const HELPER_MIN_HOURS = 2;
export const HELPER_MAX_HOURS = 6;
export const helperDayModes = ["same", "other"] as const;
export type HelperDayMode = (typeof helperDayModes)[number];
export const helperMinHours = (crew: number) =>
  crew <= 2 ? HELPER_MIN_HOURS : crew;
export const laborCentsFor = (
  helpers: { crew: number; hours: number } | null | undefined
) => (helpers ? helpers.crew * helpers.hours * HELPER_RATE_CENTS : 0);
