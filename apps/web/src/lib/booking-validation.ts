import { DEFAULT_RENTAL_DAYS, isPackageKey, isRentalDays } from "./bundles";
import type { PackageKey, RentalDays } from "./bundles";
import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  helperMinHours,
  helperRecommendationFor,
} from "./packing-help";
import type { HelperDayMode, HelperInput } from "./packing-help";

/** Customer-facing labels. Order and times match the server window codes below. */
export const DELIVERY_WINDOWS = [
  "6:00 AM – 8:00 AM",
  "8:00 AM – 10:00 AM",
  "10:00 AM – 12:00 PM",
  "12:00 PM – 2:00 PM",
  "2:00 PM – 4:00 PM",
  "4:00 PM – 6:00 PM",
  "6:00 PM – 8:00 PM",
] as const;

export type DeliveryWindow = (typeof DELIVERY_WINDOWS)[number];

export const DEFAULT_DELIVERY_WINDOW: DeliveryWindow = "10:00 AM – 12:00 PM";
export const DEFAULT_PICKUP_WINDOW: DeliveryWindow = "12:00 PM – 2:00 PM";

/** Server `deliveryWindow` code ("HH-HH", 24-hour) for each customer label. */
const WINDOW_CODE_BY_LABEL = {
  "6:00 AM – 8:00 AM": "06-08",
  "8:00 AM – 10:00 AM": "08-10",
  "10:00 AM – 12:00 PM": "10-12",
  "12:00 PM – 2:00 PM": "12-14",
  "2:00 PM – 4:00 PM": "14-16",
  "4:00 PM – 6:00 PM": "16-18",
  "6:00 PM – 8:00 PM": "18-20",
} as const satisfies Record<DeliveryWindow, `${number}-${number}`>;

export type DeliveryWindowCode = (typeof WINDOW_CODE_BY_LABEL)[DeliveryWindow];

export const deliveryWindowCode = (
  window: DeliveryWindow
): DeliveryWindowCode => WINDOW_CODE_BY_LABEL[window];

const windowStartMinutes = (window: DeliveryWindow): number =>
  Number(deliveryWindowCode(window).slice(0, 2)) * 60;
export type BookingStep = 1 | 2 | 3 | 4 | 5;

export interface BookingFormValues {
  pkg: PackageKey;
  rentalDays: RentalDays;
  deliveryDate: string;
  deliveryWindow: string;
  pickupWindow: string;
  fullName: string;
  email: string;
  phone: string;
  deliveryStreet: string;
  deliveryUnit: string;
  deliveryCity: string;
  deliveryZip: string;
  deliveryAddressVerified: boolean;
  samePickupAddress: boolean;
  pickupStreet: string;
  pickupUnit: string;
  pickupCity: string;
  pickupZip: string;
  pickupAddressVerified: boolean;
  notes: string;
  discountCode: string;
  includeDonationTote: boolean;
  donationBins: number;
  extraTenBins: number;
  extraDollies: number;
  blanketPacks: number;
  outOfTownMove: boolean;
  helperOn: boolean;
  helperCrew: number;
  helperHours: number;
  helperEdited: boolean;
  helperDay: HelperDayMode;
  helperOtherDate: string;
  helperOtherWindow: DeliveryWindow;
  helperQueued: boolean;
  acceptedPolicy: boolean;
  eSignature: string;
}

export interface SanitizedBookingPayload extends BookingFormValues {
  deliveryWindow: DeliveryWindow;
  pickupWindow: DeliveryWindow;
  pickupDate: string;
  /** Checkout-ready helper selection, or null when help is off. */
  helpers: HelperInput | null;
}

export type FieldErrors = Partial<Record<keyof BookingFormValues, string>>;

export interface StepValidationResult {
  valid: boolean;
  errors: FieldErrors;
}

const BOOKING_DRAFT_STORAGE_KEY = "arkbins-booking-draft-v2";

export interface PersistedBookingDraft {
  step: BookingStep;
  highestStep: BookingStep;
  values: BookingFormValues;
  updatedAt: string;
}

// oxlint-disable-next-line no-control-regex -- strip control characters from form text
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/gu;
const HTML_BRACKETS_RE = /[<>]/gu;
const MULTI_SPACE_RE = /\s+/gu;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u;
const NAME_CHARS_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ' .-]+$/u;
const CITY_CHARS_RE = /^[A-Za-z', .-]{2,60}$/u;
const STREET_HAS_NUMBER_RE = /\d+/u;
const STREET_HAS_LETTER_RE = /[A-Za-z]{2,}/u;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;

export const sanitizeText = (value: string, maxLength = 120): string =>
  value
    .replaceAll(CONTROL_CHARS_RE, "")
    .replaceAll(HTML_BRACKETS_RE, "")
    .replaceAll(MULTI_SPACE_RE, " ")
    .trim()
    .slice(0, maxLength);

export const sanitizeName = (value: string): string => sanitizeText(value, 80);

export const sanitizeEmail = (value: string): string =>
  value
    .replaceAll(CONTROL_CHARS_RE, "")
    .replaceAll(HTML_BRACKETS_RE, "")
    .replaceAll(/\s+/gu, "")
    .toLowerCase()
    .slice(0, 120);

export const sanitizeAddress = (value: string): string =>
  sanitizeText(value, 120);

export const sanitizeUnit = (value: string): string => sanitizeText(value, 32);

export const sanitizeCity = (value: string): string => sanitizeText(value, 60);

export const sanitizeZip = (value: string): string =>
  value.replaceAll(/\D/gu, "").slice(0, 5);

export const sanitizeNotes = (value: string): string =>
  sanitizeText(value, 280);

export const sanitizeDiscountCode = (value: string): string =>
  value
    .replaceAll(/[^A-Za-z0-9_-]/gu, "")
    .toUpperCase()
    .slice(0, 24);

export const extractUsPhoneDigits = (value: string): string => {
  let digits = value.replaceAll(/\D/gu, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
};

export const formatUsPhone = (value: string): string => {
  const digits = extractUsPhoneDigits(value);
  if (digits.length === 0) {
    return "";
  }
  if (digits.length <= 3) {
    return `(${digits}`;
  }
  if (digits.length <= 6) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  }
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
};

export const isValidDeliveryWindow = (value: string): value is DeliveryWindow =>
  (DELIVERY_WINDOWS as readonly string[]).includes(value);

export const isValidArkansasZip = (zip: string): boolean => {
  const clean = sanitizeZip(zip);
  if (clean.length !== 5) {
    return false;
  }
  const num = Number(clean);
  return num >= 71_601 && num <= 72_959;
};

export const addDaysToIsoDate = (isoDate: string, days: number): string => {
  if (!ISO_DATE_RE.test(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

const ARKANSAS_TIME_ZONE = "America/Chicago";

/** Calendar date and minutes since midnight in Arkansas, where the fleet runs. */
export const getArkansasClock = (
  now = new Date()
): { date: string; minutes: number } => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: ARKANSAS_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
};

export const getTodayIsoDate = (now = new Date()): string =>
  getArkansasClock(now).date;

/**
 * Delivery windows that can still be booked on `isoDate`. Same-day delivery
 * keeps only windows that have not started yet in Arkansas time.
 */
export const getAvailableDeliveryWindows = (
  isoDate: string,
  now = new Date()
): DeliveryWindow[] => {
  const clock = getArkansasClock(now);
  if (isoDate < clock.date) {
    return [];
  }
  if (isoDate > clock.date) {
    return [...DELIVERY_WINDOWS];
  }
  return DELIVERY_WINDOWS.filter(
    (window) => windowStartMinutes(window) > clock.minutes
  );
};

/** Server window codes still open for delivery on `isoDate`, in Arkansas time. */
export const getAvailableDeliveryWindowCodes = (
  isoDate: string,
  now = new Date()
): DeliveryWindowCode[] =>
  getAvailableDeliveryWindows(isoDate, now).map(deliveryWindowCode);

/** Today while a delivery window is still open, otherwise tomorrow (Arkansas time). */
export const getMinDeliveryDate = (now = new Date()): string => {
  const today = getTodayIsoDate(now);
  return getAvailableDeliveryWindows(today, now).length > 0
    ? today
    : addDaysToIsoDate(today, 1);
};

export const getMaxDeliveryDate = (now = new Date()): string =>
  addDaysToIsoDate(getTodayIsoDate(now), 180);

// Default pick is tomorrow in Arkansas; same-day stays an explicit choice.
export const getDefaultDeliveryDate = (now = new Date()): string =>
  addDaysToIsoDate(getTodayIsoDate(now), 1);

/**
 * Moves a delivery date or window that is no longer bookable (an old tab, a
 * stale draft, or the clock passing midnight or a window start) to the next
 * bookable choice. Returns null when the current choice is still fine.
 */
export const reconcileDeliveryTiming = (
  values: Pick<BookingFormValues, "deliveryDate" | "deliveryWindow">,
  now = new Date()
): Pick<BookingFormValues, "deliveryDate" | "deliveryWindow"> | null => {
  const minDate = getMinDeliveryDate(now);
  const maxDate = getMaxDeliveryDate(now);
  const date =
    isIsoDateValid(values.deliveryDate) &&
    values.deliveryDate >= minDate &&
    values.deliveryDate <= maxDate
      ? values.deliveryDate
      : getDefaultDeliveryDate(now);
  const open = getAvailableDeliveryWindows(date, now);
  const preferredWindow = open.includes(DEFAULT_DELIVERY_WINDOW)
    ? DEFAULT_DELIVERY_WINDOW
    : open[0];
  const window =
    open.find((w) => w === values.deliveryWindow) ?? preferredWindow;
  if (date === values.deliveryDate && window === values.deliveryWindow) {
    return null;
  }
  return { deliveryDate: date, deliveryWindow: window };
};

export const isIsoDateValid = (isoDate: string): boolean => {
  if (!ISO_DATE_RE.test(isoDate)) {
    return false;
  }
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

export const formatReadableDate = (isoDate: string): string => {
  if (!isIsoDateValid(isoDate)) {
    return isoDate;
  }
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
};

const validateStreetAddress = (raw: string): string | null => {
  const clean = sanitizeAddress(raw);
  if (!clean) {
    return "Enter a street address.";
  }
  if (clean.length < 5) {
    return "Enter a complete street address.";
  }
  if (!STREET_HAS_NUMBER_RE.test(clean) || !STREET_HAS_LETTER_RE.test(clean)) {
    return "Include both a street number and street name (for example, 412 W Markham St).";
  }
  return null;
};

const validateCity = (raw: string): string | null => {
  const clean = sanitizeCity(raw);
  if (!clean) {
    return "Enter your city.";
  }
  if (!CITY_CHARS_RE.test(clean)) {
    return "Enter a valid city name.";
  }
  return null;
};

// oxlint-disable-next-line complexity -- collect all field errors for five steps
export const validateStep = (
  step: BookingStep,
  values: BookingFormValues,
  now = new Date()
): StepValidationResult => {
  const errors: FieldErrors = {};

  if (step === 1 && !isPackageKey(values.pkg)) {
    errors.pkg = "Choose a moving bin package.";
  }

  if (step === 2) {
    if (!isRentalDays(values.rentalDays)) {
      errors.rentalDays = "Choose a rental length (1 to 4 weeks or 30 days).";
    }
    const minDate = getMinDeliveryDate(now);
    const maxDate = getMaxDeliveryDate(now);
    if (!values.deliveryDate || !isIsoDateValid(values.deliveryDate)) {
      errors.deliveryDate = "Tap a delivery date on the calendar.";
    } else if (values.deliveryDate < minDate) {
      errors.deliveryDate = `Delivery must be on or after ${minDate}.`;
    } else if (values.deliveryDate > maxDate) {
      errors.deliveryDate = `Delivery must be within 180 days (on or before ${maxDate}).`;
    }

    if (!isValidDeliveryWindow(values.deliveryWindow)) {
      errors.deliveryWindow = "Choose a 2-hour delivery window.";
    } else if (
      !errors.deliveryDate &&
      !getAvailableDeliveryWindows(values.deliveryDate, now).includes(
        values.deliveryWindow
      )
    ) {
      errors.deliveryWindow =
        "That delivery window has already started. Choose a later window or day.";
    }
    if (!isValidDeliveryWindow(values.pickupWindow)) {
      errors.pickupWindow = "Choose a 2-hour pickup window.";
    }
  }

  if (step === 3) {
    const cleanName = sanitizeName(values.fullName);
    if (!cleanName) {
      errors.fullName = "Enter your full name.";
    } else if (!NAME_CHARS_RE.test(cleanName)) {
      errors.fullName = "Use letters, spaces, hyphens, or apostrophes only.";
    } else if (
      cleanName.split(" ").filter((part) => part.length >= 2).length < 2
    ) {
      errors.fullName = "Enter both your first and last name.";
    }

    const cleanEmail = sanitizeEmail(values.email);
    if (!cleanEmail) {
      errors.email = "Enter your email address.";
    } else if (!EMAIL_RE.test(cleanEmail)) {
      errors.email =
        "Enter a valid email address (for example, alex@example.com).";
    }

    const phoneDigits = extractUsPhoneDigits(values.phone);
    if (!phoneDigits) {
      errors.phone = "Enter a 10-digit mobile number for arrival texts.";
    } else if (
      phoneDigits.length !== 10 ||
      /^(?<digit>\d)\k<digit>{9}$/u.test(phoneDigits)
    ) {
      errors.phone = "Enter a valid 10-digit US mobile number.";
    }

    const deliveryStreetError = validateStreetAddress(values.deliveryStreet);
    if (deliveryStreetError) {
      errors.deliveryStreet = deliveryStreetError;
    } else if (!values.deliveryAddressVerified) {
      errors.deliveryStreet =
        "Select a matching address from the suggestions to check delivery distance.";
    }

    const deliveryCityError = validateCity(values.deliveryCity);
    if (deliveryCityError) {
      errors.deliveryCity = deliveryCityError;
    }

    if (
      !(values.deliveryAddressVerified && values.deliveryCity.includes(",")
        ? /^\d{5}$/u.test(values.deliveryZip)
        : isValidArkansasZip(values.deliveryZip))
    ) {
      errors.deliveryZip =
        "Enter a valid 5-digit Arkansas ZIP code (71601–72959) or select a verified out-of-state address.";
    }

    if (!values.samePickupAddress) {
      const pickupStreetError = validateStreetAddress(values.pickupStreet);
      if (pickupStreetError) {
        errors.pickupStreet = pickupStreetError;
      } else if (!values.pickupAddressVerified) {
        errors.pickupStreet =
          "Select a matching pickup address from the suggestions to check delivery distance.";
      }
      const pickupCityError = validateCity(values.pickupCity);
      if (pickupCityError) {
        errors.pickupCity = pickupCityError;
      }
      if (
        !(values.pickupAddressVerified && values.pickupCity.includes(",")
          ? /^\d{5}$/u.test(values.pickupZip)
          : isValidArkansasZip(values.pickupZip))
      ) {
        errors.pickupZip =
          "Enter a valid 5-digit Arkansas pickup ZIP code (71601–72959) or select a verified out-of-state address.";
      }
    }
  }

  if (step === 4) {
    if (
      !Number.isInteger(values.extraTenBins) ||
      values.extraTenBins < 0 ||
      values.extraTenBins > 6
    ) {
      errors.extraTenBins = "Extra bin packs must be between 0 and 6.";
    }
    if (
      !Number.isInteger(values.extraDollies) ||
      values.extraDollies < 0 ||
      values.extraDollies > 4
    ) {
      errors.extraDollies = "Extra dollies must be between 0 and 4.";
    }
    if (
      !Number.isInteger(values.blanketPacks) ||
      values.blanketPacks < 0 ||
      values.blanketPacks > 6
    ) {
      errors.blanketPacks = "Blanket packs must be between 0 and 6.";
    }
    if (
      !Number.isInteger(values.donationBins) ||
      values.donationBins < 1 ||
      values.donationBins > 4
    ) {
      errors.donationBins =
        "Every order includes 1 free red-lid donation bin (1 to 4 max).";
    }

    if (values.helperOn) {
      if (
        !Number.isInteger(values.helperCrew) ||
        values.helperCrew < HELPER_MIN_CREW ||
        values.helperCrew > HELPER_MAX_CREW
      ) {
        errors.helperCrew = `Choose between ${HELPER_MIN_CREW} and ${HELPER_MAX_CREW} helpers.`;
      }
      const minimumHours = helperMinHours(values.helperCrew);
      if (
        !Number.isInteger(values.helperHours) ||
        values.helperHours < HELPER_MIN_HOURS ||
        values.helperHours > HELPER_MAX_HOURS
      ) {
        errors.helperHours = `Choose between ${HELPER_MIN_HOURS} and ${HELPER_MAX_HOURS} hours.`;
      } else if (!errors.helperCrew && values.helperHours < minimumHours) {
        errors.helperHours = `At least ${minimumHours} hours for ${values.helperCrew} helpers.`;
      }
      if (values.helperDay === "other") {
        if (!isIsoDateValid(values.helperOtherDate)) {
          errors.helperOtherDate = "Choose the day for helper help.";
        } else if (values.helperOtherDate < values.deliveryDate) {
          errors.helperOtherDate =
            "Helper day must be on or after your drop-off date.";
        } else if (values.helperOtherDate > getMaxDeliveryDate(now)) {
          errors.helperOtherDate = `Helper day must be within 180 days (on or before ${getMaxDeliveryDate(now)}).`;
        }
        if (!isValidDeliveryWindow(values.helperOtherWindow)) {
          errors.helperOtherWindow = "Choose a 2-hour arrival window.";
        } else if (
          !errors.helperOtherDate &&
          !getAvailableDeliveryWindows(values.helperOtherDate, now).includes(
            values.helperOtherWindow
          )
        ) {
          errors.helperOtherWindow =
            "That arrival window has already started. Choose a later window or day.";
        }
      }
    }
  }

  if (step === 5) {
    if (!values.acceptedPolicy) {
      errors.acceptedPolicy =
        "Accept the rental agreement and non-refundable booking policy.";
    }

    const cleanSig = sanitizeName(values.eSignature);
    const cleanName = sanitizeName(values.fullName);
    if (!cleanSig) {
      errors.eSignature = "Type your full name to sign.";
    } else if (
      cleanName &&
      cleanSig.toLowerCase() !== cleanName.toLowerCase()
    ) {
      errors.eSignature = `Signature must match your full name (${cleanName}).`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
};

export const getFurthestValidStep = (
  values: BookingFormValues,
  now = new Date()
): BookingStep => {
  let maxAllowed: BookingStep = 1;
  for (const s of [1, 2, 3, 4] as const) {
    if (validateStep(s, values, now).valid) {
      maxAllowed = (s + 1) as BookingStep;
    } else {
      break;
    }
  }
  return maxAllowed;
};

export const sanitizeBookingPayload = (
  values: BookingFormValues
): SanitizedBookingPayload => {
  const deliveryWindow = isValidDeliveryWindow(values.deliveryWindow)
    ? values.deliveryWindow
    : DEFAULT_DELIVERY_WINDOW;
  const pickupWindow = isValidDeliveryWindow(values.pickupWindow)
    ? values.pickupWindow
    : DEFAULT_PICKUP_WINDOW;
  const deliveryStreet = sanitizeAddress(values.deliveryStreet);
  const deliveryUnit = sanitizeUnit(values.deliveryUnit);
  const deliveryCity = sanitizeCity(values.deliveryCity) || "Little Rock";
  const deliveryZip = sanitizeZip(values.deliveryZip);
  const pickupStreet = values.samePickupAddress
    ? deliveryStreet
    : sanitizeAddress(values.pickupStreet);
  const pickupUnit = values.samePickupAddress
    ? deliveryUnit
    : sanitizeUnit(values.pickupUnit);
  const pickupCity = values.samePickupAddress
    ? deliveryCity
    : sanitizeCity(values.pickupCity) || deliveryCity;
  const pickupZip = values.samePickupAddress
    ? deliveryZip
    : sanitizeZip(values.pickupZip);
  const rentalDays = isRentalDays(values.rentalDays)
    ? values.rentalDays
    : DEFAULT_RENTAL_DAYS;
  const donationBins = Math.max(
    1,
    Math.min(4, Math.trunc(values.donationBins))
  );
  const fallbackCrew = Math.max(
    HELPER_MIN_CREW,
    Math.min(HELPER_MAX_CREW, Math.trunc(values.helperCrew) || 2)
  );
  const { crew: helperCrew, hours: helperHours } = clampHelperSelection(
    values.helperCrew,
    values.helperHours,
    { crew: fallbackCrew, hours: HELPER_MIN_HOURS }
  );
  const helperOtherWindow = isValidDeliveryWindow(values.helperOtherWindow)
    ? values.helperOtherWindow
    : DEFAULT_DELIVERY_WINDOW;
  const helperOtherDate = isIsoDateValid(values.helperOtherDate)
    ? values.helperOtherDate
    : values.deliveryDate;
  const helpers: HelperInput | null = values.helperOn
    ? {
        crew: helperCrew,
        hours: helperHours,
        dayMode: values.helperDay === "other" ? "other" : "same",
        ...(values.helperDay === "other"
          ? {
              date: helperOtherDate,
              window: deliveryWindowCode(helperOtherWindow),
            }
          : {}),
      }
    : null;

  return {
    pkg: isPackageKey(values.pkg) ? values.pkg : "small-home",
    rentalDays,
    deliveryDate: values.deliveryDate,
    pickupDate: addDaysToIsoDate(values.deliveryDate, rentalDays),
    deliveryWindow,
    pickupWindow,
    fullName: sanitizeName(values.fullName),
    email: sanitizeEmail(values.email),
    phone: formatUsPhone(values.phone),
    deliveryStreet,
    deliveryUnit,
    deliveryCity,
    deliveryZip,
    deliveryAddressVerified: Boolean(values.deliveryAddressVerified),
    samePickupAddress: values.samePickupAddress,
    pickupStreet,
    pickupUnit,
    pickupCity,
    pickupZip,
    pickupAddressVerified: values.samePickupAddress
      ? Boolean(values.deliveryAddressVerified)
      : Boolean(values.pickupAddressVerified),
    notes: sanitizeNotes(values.notes),
    discountCode: sanitizeDiscountCode(values.discountCode),
    includeDonationTote: true,
    donationBins,
    extraTenBins: Math.max(0, Math.min(6, Math.trunc(values.extraTenBins))),
    extraDollies: Math.max(0, Math.min(4, Math.trunc(values.extraDollies))),
    blanketPacks: Math.max(0, Math.min(6, Math.trunc(values.blanketPacks))),
    outOfTownMove: Boolean(values.outOfTownMove),
    helperOn: Boolean(values.helperOn),
    helperCrew,
    helperHours,
    helperEdited: Boolean(values.helperEdited),
    helperDay: values.helperDay === "other" ? "other" : "same",
    helperOtherDate,
    helperOtherWindow,
    helperQueued: Boolean(values.helperQueued),
    helpers,
    acceptedPolicy: Boolean(values.acceptedPolicy),
    eSignature: sanitizeName(values.eSignature),
  };
};

export const validateFullBooking = (
  values: BookingFormValues,
  now = new Date()
): {
  valid: boolean;
  firstInvalidStep: BookingStep | null;
  errors: FieldErrors;
  sanitized: SanitizedBookingPayload | null;
} => {
  const allErrors: FieldErrors = {};
  let firstInvalidStep: BookingStep | null = null;

  for (const step of [1, 2, 3, 4, 5] as const) {
    const res = validateStep(step, values, now);
    if (!res.valid) {
      if (firstInvalidStep === null) {
        firstInvalidStep = step;
      }
      Object.assign(allErrors, res.errors);
    }
  }

  if (firstInvalidStep !== null) {
    return {
      valid: false,
      firstInvalidStep,
      errors: allErrors,
      sanitized: null,
    };
  }

  return {
    valid: true,
    firstInvalidStep: null,
    errors: {},
    sanitized: sanitizeBookingPayload(values),
  };
};

// A saved address only fills blank fields and is never treated as verified:
// the customer still confirms it with the address lookup before checkout.
export interface SavedAddress {
  street: string | null;
  unit: string | null;
  city: string | null;
  zip: string | null;
  phone: string | null;
}

// Keeps what the customer already typed; a blank field takes the saved value.
const fill = (current: string, next: string | null) =>
  current.trim() ? current : (next ?? "");

export const applySavedAddress = (
  values: BookingFormValues,
  saved: SavedAddress
): BookingFormValues => {
  const touched = Boolean(values.deliveryStreet.trim());
  return {
    ...values,
    phone: formatUsPhone(fill(values.phone, saved.phone)),
    ...(touched
      ? {}
      : {
          deliveryAddressVerified: false,
          deliveryCity: fill(values.deliveryCity, saved.city),
          deliveryStreet: saved.street ?? "",
          deliveryUnit: fill(values.deliveryUnit, saved.unit),
          deliveryZip: fill(values.deliveryZip, saved.zip),
        }),
  };
};

export const createInitialBookingValues = (
  pkg?: PackageKey,
  rentalDays?: RentalDays,
  initialHelpers = false
): BookingFormValues => {
  const selectedPkg = isPackageKey(pkg) ? pkg : "small-home";
  const recommendation = helperRecommendationFor(selectedPkg);
  const defaultDate = getDefaultDeliveryDate();
  return {
    pkg: selectedPkg,
    rentalDays: rentalDays ?? DEFAULT_RENTAL_DAYS,
    deliveryDate: defaultDate,
    deliveryWindow: DEFAULT_DELIVERY_WINDOW,
    pickupWindow: DEFAULT_PICKUP_WINDOW,
    fullName: "",
    email: "",
    phone: "",
    deliveryStreet: "",
    deliveryUnit: "",
    deliveryCity: "",
    deliveryZip: "",
    deliveryAddressVerified: false,
    samePickupAddress: false,
    pickupStreet: "",
    pickupUnit: "",
    pickupCity: "",
    pickupZip: "",
    pickupAddressVerified: false,
    notes: "",
    discountCode: "",
    includeDonationTote: true,
    donationBins: 1,
    extraTenBins: 0,
    extraDollies: 0,
    blanketPacks: 0,
    outOfTownMove: false,
    helperOn: initialHelpers,
    helperCrew: recommendation.crew,
    helperHours: recommendation.hours,
    helperEdited: false,
    helperDay: "same",
    helperOtherDate: addDaysToIsoDate(defaultDate, 1),
    helperOtherWindow: DEFAULT_DELIVERY_WINDOW,
    helperQueued: initialHelpers,
    acceptedPolicy: false,
    eSignature: "",
  };
};

// Drafts saved before lengths were kept in days hold `weeks` (2 to 4) instead.
const draftRentalDays = (
  values: Partial<BookingFormValues> & { weeks?: unknown }
): RentalDays | undefined => {
  if (isRentalDays(values.rentalDays)) {
    return values.rentalDays;
  }
  const legacy = typeof values.weeks === "number" ? values.weeks * 7 : null;
  return isRentalDays(legacy) ? legacy : undefined;
};

const storedIntInRange = (
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max
    ? value
    : fallback;

// Shared crew/hours clamp for drafts and outbound payloads: fall back to the
// recommended selection when a stored value is missing or out of range, then
// raise hours to the crew's minimum.
const clampHelperSelection = (
  crewValue: unknown,
  hoursValue: unknown,
  fallback: { crew: number; hours: number }
): { crew: number; hours: number } => {
  const crew = storedIntInRange(
    crewValue,
    HELPER_MIN_CREW,
    HELPER_MAX_CREW,
    fallback.crew
  );
  const hours = Math.max(
    helperMinHours(crew),
    storedIntInRange(
      hoursValue,
      HELPER_MIN_HOURS,
      HELPER_MAX_HOURS,
      fallback.hours
    )
  );
  return { crew, hours };
};

// Restore the helper day/window saved in a draft, falling back to the next day
// after drop-off and to the first window still open for that helper day.
const restoreHelperSchedule = (
  stored: Partial<BookingFormValues>,
  draftDeliveryDate: string,
  defaults: BookingFormValues,
  now: Date
): { helperOtherDate: string; helperOtherWindow: DeliveryWindow } => {
  const fallbackDate =
    draftDeliveryDate < getMaxDeliveryDate()
      ? addDaysToIsoDate(draftDeliveryDate, 1)
      : draftDeliveryDate;
  const helperOtherDate =
    typeof stored.helperOtherDate === "string" &&
    isIsoDateValid(stored.helperOtherDate) &&
    stored.helperOtherDate >= draftDeliveryDate &&
    stored.helperOtherDate <= getMaxDeliveryDate()
      ? stored.helperOtherDate
      : fallbackDate;
  const openWindows = getAvailableDeliveryWindows(helperOtherDate, now);
  const storedWindow =
    typeof stored.helperOtherWindow === "string" &&
    isValidDeliveryWindow(stored.helperOtherWindow)
      ? stored.helperOtherWindow
      : undefined;
  const fallbackHelperWindow = openWindows.includes(DEFAULT_DELIVERY_WINDOW)
    ? DEFAULT_DELIVERY_WINDOW
    : (openWindows[0] ?? defaults.helperOtherWindow);
  const helperOtherWindow =
    storedWindow && openWindows.includes(storedWindow)
      ? storedWindow
      : fallbackHelperWindow;
  return { helperOtherDate, helperOtherWindow };
};

export const loadBookingDraft = (): PersistedBookingDraft | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(BOOKING_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedBookingDraft>;
    if (!parsed.values || typeof parsed.step !== "number") {
      return null;
    }
    const now = new Date();
    const defaults = createInitialBookingValues();
    const storedValues = parsed.values;
    const { crew: helperCrew, hours: helperHours } = clampHelperSelection(
      storedValues.helperCrew,
      storedValues.helperHours,
      { crew: defaults.helperCrew, hours: defaults.helperHours }
    );
    const draftDeliveryDate =
      typeof storedValues.deliveryDate === "string" &&
      isIsoDateValid(storedValues.deliveryDate)
        ? storedValues.deliveryDate
        : defaults.deliveryDate;
    const { helperOtherDate, helperOtherWindow } = restoreHelperSchedule(
      storedValues,
      draftDeliveryDate,
      defaults,
      now
    );
    const merged: BookingFormValues = {
      ...defaults,
      ...storedValues,
      rentalDays: draftRentalDays(parsed.values) ?? defaults.rentalDays,
      includeDonationTote: true,
      donationBins:
        typeof parsed.values.donationBins === "number"
          ? Math.max(1, Math.min(4, Math.trunc(parsed.values.donationBins)))
          : 1,
      helperOn: Boolean(storedValues.helperOn),
      helperCrew,
      helperHours,
      helperEdited: Boolean(storedValues.helperEdited),
      helperDay: storedValues.helperDay === "other" ? "other" : "same",
      helperOtherDate,
      helperOtherWindow,
      helperQueued: Boolean(storedValues.helperQueued),
    };
    const maxAllowed = getFurthestValidStep(merged);
    const clampedStep = Math.min(
      Math.max(1, parsed.step),
      maxAllowed
    ) as BookingStep;
    return {
      step: clampedStep,
      highestStep: maxAllowed,
      values: merged,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
};

export const saveBookingDraft = (draft: PersistedBookingDraft): void => {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      BOOKING_DRAFT_STORAGE_KEY,
      JSON.stringify(draft)
    );
  } catch {
    // Ignore storage errors
  }
};

export const clearBookingDraft = (): void => {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(BOOKING_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
};
