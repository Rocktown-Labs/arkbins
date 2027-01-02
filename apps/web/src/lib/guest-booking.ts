import { PACKAGE_TO_KIT } from "./booking-kit";
import type { KitId } from "./booking-kit";
import { isPackageKey } from "./bundles";
import type { PackageKey } from "./bundles";

export const GUEST_WINDOWS = [
  "06-08",
  "08-10",
  "10-12",
  "12-14",
  "14-16",
  "16-18",
  "18-20",
] as const;
export type GuestWindow = (typeof GUEST_WINDOWS)[number];

export const GUEST_CITIES = [
  "Searcy",
  "Beebe",
  "Cabot",
  "Conway",
  "Little Rock",
  "Jonesboro",
] as const;
export type GuestCity = (typeof GUEST_CITIES)[number];

export const GUEST_WEEKS = [1, 2, 3] as const;
export type GuestWeeks = (typeof GUEST_WEEKS)[number];

export type GuestStep = 1 | 2 | 3;

export interface GuestBookingValues {
  pkg: PackageKey | "";
  weeks: GuestWeeks;
  startDate: string;
  deliveryWindow: GuestWindow | "";
  city: GuestCity | "";
  deliveryAddress: string;
  pickupAddress: string;
  email: string;
  phone: string;
  notes: string;
}

export type GuestFieldErrors = Partial<
  Record<keyof GuestBookingValues, string>
>;

export const WINDOW_LABELS: Record<GuestWindow, string> = {
  "06-08": "6–8 AM",
  "08-10": "8–10 AM",
  "10-12": "10 AM–12 PM",
  "12-14": "12–2 PM",
  "14-16": "2–4 PM",
  "16-18": "4–6 PM",
  "18-20": "6–8 PM",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const PHONE_PATTERN = /^\+?[\d\s().-]{7,20}$/u;

export const kitFromPackage = (pkg: PackageKey): KitId => PACKAGE_TO_KIT[pkg];

export const initialGuestStep = (
  pkg: PackageKey | undefined,
  step: "dates" | undefined
): GuestStep => (pkg && step === "dates" ? 2 : 1);

export const emptyGuestBooking = (pkg?: PackageKey): GuestBookingValues => ({
  pkg: pkg ?? "",
  weeks: 2,
  startDate: "",
  deliveryWindow: "",
  city: "",
  deliveryAddress: "",
  pickupAddress: "",
  email: "",
  phone: "",
  notes: "",
});

export const addDays = (start: string, days: number) => {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const validateGuestStep = (
  step: GuestStep,
  values: GuestBookingValues,
  today: string
): GuestFieldErrors => {
  const errors: GuestFieldErrors = {};
  if (step === 1) {
    if (!isPackageKey(values.pkg)) {
      errors.pkg = "Choose a package to continue.";
    }
    if (!GUEST_WEEKS.includes(values.weeks)) {
      errors.weeks = "Choose a rental length.";
    }
    return errors;
  }
  if (step === 2) {
    if (!values.startDate) {
      errors.startDate = "Choose a delivery date.";
    } else if (values.startDate < today) {
      errors.startDate = "Delivery date must be today or later.";
    }
    if (!values.deliveryWindow) {
      errors.deliveryWindow = "Choose a delivery window.";
    }
    if (!values.city) {
      errors.city = "Choose a service city.";
    }
    if (values.deliveryAddress.trim().length < 5) {
      errors.deliveryAddress =
        "Enter a delivery address of at least 5 characters.";
    }
    if (values.pickupAddress.trim() && values.pickupAddress.trim().length < 5) {
      errors.pickupAddress =
        "Pickup address must be at least 5 characters, or leave it blank.";
    }
    return errors;
  }
  if (!EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (!PHONE_PATTERN.test(values.phone.trim())) {
    errors.phone = "Enter a valid phone number.";
  }
  return errors;
};

export const firstInvalidStep = (
  values: GuestBookingValues,
  today: string
): GuestStep | null => {
  for (const step of [1, 2, 3] as const) {
    if (Object.keys(validateGuestStep(step, values, today)).length > 0) {
      return step;
    }
  }
  return null;
};
