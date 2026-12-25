// Packing & Loading Help (labor only, no truck): the same selection rules as the
// website's booking wizard (apps/web/src/components/booking-wizard.tsx), as pure
// transitions on the booking form so the screen and the tests share them.
import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  addDaysToIsoDate,
  formatPriceCompact,
  formatReadableDate,
  getAvailableDeliveryWindows,
  getMaxDeliveryDate,
  helperCountLabel,
  helperLaborTotal,
  helperMinHours,
  helperRecommendationFor,
  packageShortName,
  shortWindowLabel,
} from "@/lib/shared";
import type { BookingFormValues, HelperDayMode } from "@/lib/shared";

type Values = BookingFormValues;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const isRecommended = (v: Values, crew: number, hours: number) => {
  const rec = helperRecommendationFor(v.pkg);
  return crew === rec.crew && hours === rec.hours;
};

export const stepHelperCrew = (v: Values, delta: number): Values => {
  const crew = clamp(v.helperCrew + delta, HELPER_MIN_CREW, HELPER_MAX_CREW);
  const hours = Math.max(
    helperMinHours(crew),
    Math.min(HELPER_MAX_HOURS, v.helperHours)
  );
  return {
    ...v,
    helperCrew: crew,
    helperHours: hours,
    helperEdited: !isRecommended(v, crew, hours),
    helperQueued: false,
  };
};

export const stepHelperHours = (v: Values, delta: number): Values => {
  const hours = clamp(
    v.helperHours + delta,
    helperMinHours(v.helperCrew),
    HELPER_MAX_HOURS
  );
  return {
    ...v,
    helperHours: hours,
    helperEdited: !isRecommended(v, v.helperCrew, hours),
    helperQueued: false,
  };
};

// Turning help on restores the customer's own selection, else the recommendation.
export const toggleHelper = (v: Values): Values => {
  if (v.helperOn) {
    return { ...v, helperOn: false, helperQueued: false };
  }
  const rec = helperRecommendationFor(v.pkg);
  const crew = v.helperEdited ? v.helperCrew : rec.crew;
  const hours = v.helperEdited ? v.helperHours : rec.hours;
  return {
    ...v,
    helperOn: true,
    helperCrew: crew,
    helperHours: Math.max(helperMinHours(crew), hours),
    helperQueued: false,
    // Adding help adds Clause 4 and the labor consent, so the customer signs again.
    acceptedPolicy: false,
  };
};

export const resetHelper = (v: Values): Values => {
  const rec = helperRecommendationFor(v.pkg);
  return {
    ...v,
    helperCrew: rec.crew,
    helperHours: rec.hours,
    helperEdited: false,
    helperQueued: false,
  };
};

// Keeps the helper window on one that is still open for the helper day.
const openWindow = (v: Values, date: string, now: Date) => {
  const available = getAvailableDeliveryWindows(date, now);
  return available.includes(v.helperOtherWindow)
    ? v.helperOtherWindow
    : (available[0] ?? v.helperOtherWindow);
};

export const setHelperDay = (
  v: Values,
  day: HelperDayMode,
  now = new Date()
): Values => {
  if (day === "same") {
    return { ...v, helperDay: "same", helperQueued: false };
  }
  let date = v.helperOtherDate;
  if (date < v.deliveryDate) {
    date =
      v.deliveryDate < getMaxDeliveryDate(now)
        ? addDaysToIsoDate(v.deliveryDate, 1)
        : v.deliveryDate;
  }
  return {
    ...v,
    helperDay: "other",
    helperOtherDate: date,
    helperOtherWindow: openWindow(v, date, now),
    helperQueued: false,
  };
};

export const setHelperDate = (
  v: Values,
  date: string,
  now = new Date()
): Values => ({
  ...v,
  helperOtherDate: date,
  helperOtherWindow: openWindow(v, date, now),
});

// Follow-on changes when the package or drop-off date changes: an unedited crew
// follows the new package, and a helper day never falls before drop-off.
export const followBooking = (
  prev: Values,
  next: Values,
  now = new Date()
): Values => {
  let out = next;
  if (next.pkg !== prev.pkg && !next.helperEdited) {
    const rec = helperRecommendationFor(next.pkg);
    out = { ...out, helperCrew: rec.crew, helperHours: rec.hours };
  }
  if (out.helperDay === "other" && out.helperOtherDate < out.deliveryDate) {
    out = setHelperDate(out, out.deliveryDate, now);
  }
  return out;
};

// Day choices for "Pick another day": drop-off day onward, as many days as the
// drop-off picker offers, capped at the booking limit. A chosen day outside that
// window stays listed so the selection is always visible.
export const helperDayChoices = (v: Values, now = new Date(), count = 28) => {
  const max = getMaxDeliveryDate(now);
  const days: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const day = addDaysToIsoDate(v.deliveryDate, i);
    if (day > max) {
      break;
    }
    days.push(day);
  }
  const chosen = v.helperOtherDate;
  if (
    v.helperDay === "other" &&
    chosen >= v.deliveryDate &&
    chosen <= max &&
    !days.includes(chosen)
  ) {
    days.push(chosen);
  }
  return days;
};

export const helperLabor = (v: Values) =>
  helperLaborTotal(v.helperOn, v.helperCrew, v.helperHours);

// "+$110 for Apartment · 2 helpers × 2 hrs"; off shows what turning it on adds.
export const helperPriceLabel = (v: Values) => {
  const rec = helperRecommendationFor(v.pkg);
  if (v.helperOn) {
    const suffix = v.helperEdited ? "" : ` for ${packageShortName(v.pkg)}`;
    const total = helperLaborTotal(true, v.helperCrew, v.helperHours);
    return `+${formatPriceCompact(total)}${suffix} · ${helperCountLabel(v.helperCrew)} × ${v.helperHours} hrs`;
  }
  const crew = v.helperEdited ? v.helperCrew : rec.crew;
  const hours = v.helperEdited ? v.helperHours : rec.hours;
  return `+${formatPriceCompact(helperLaborTotal(true, crew, hours))} for ${packageShortName(v.pkg)} · ${helperCountLabel(crew)} × ${hours} hrs`;
};

// "drop-off day (Sat, Dec 26)" or "Mon, Dec 28 · 10 AM–12 PM".
export const helperWhen = (v: Values) =>
  v.helperDay === "other"
    ? `${formatReadableDate(v.helperOtherDate)} · ${shortWindowLabel(v.helperOtherWindow)}`
    : `drop-off day (${formatReadableDate(v.deliveryDate)})`;
