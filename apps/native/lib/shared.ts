// Booking, pricing and display rules shared with the website. These modules are pure
// TypeScript (no DOM, no Vite env), so the app reuses them instead of copying them.
// Keep imports to the pure files below: payments-mode.ts and auth-client.ts read
// import.meta.env and must not be pulled into the native bundle.
export {
  DELIVERY_WINDOWS,
  addDaysToIsoDate,
  createInitialBookingValues,
  deliveryWindowCode,
  formatReadableDate,
  formatUsPhone,
  getAvailableDeliveryWindows,
  getMaxDeliveryDate,
  getMinDeliveryDate,
  reconcileDeliveryTiming,
  sanitizeName,
  validateFullBooking,
  validateStep,
} from "../../web/src/lib/booking-validation";
export type {
  BookingFormValues,
  BookingStep,
  DeliveryWindow,
  FieldErrors,
  SanitizedBookingPayload,
} from "../../web/src/lib/booking-validation";
export {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  LONG_DISTANCE_FREE_MILES,
  RENTAL_DAYS_OPTIONS,
  REPLACEMENT_FEES,
  formatPackagePickerMeta,
  formatPriceCompact,
  formatRentalLength,
  getPackagePrice,
} from "../../web/src/lib/bundles";
export type { PackageKey, RentalDays } from "../../web/src/lib/bundles";
export { calculateOrderPricing, formatCurrency } from "../../web/src/lib/tax";
export { kitFromPackage } from "../../web/src/lib/guest-booking";
export { formatFullAddressLine } from "../../web/src/lib/address-lookup";
export { parseBinCodes } from "../../web/src/lib/move-api";
export {
  adminStatus,
  customerStatus,
  formatCents,
  formatOrderDate,
  kitName,
  mapsHref,
  pieceSummary,
  shortRef,
  windowText,
} from "../../web/src/lib/order-display";
export { stickerUrl } from "../../web/src/lib/stickers";
export {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_LABEL,
  cityState,
  gearFor,
  helperCountLabel,
  helperLaborTotal,
  helperLine,
  helperMinHours,
  helperRecommendationFor,
  isOutOfStateCity,
  packageShortName,
  shortWindowLabel,
} from "../../web/src/lib/packing-help";
export type {
  HelperDayMode,
  HelperInput,
} from "../../web/src/lib/packing-help";
