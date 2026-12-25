// Rules for the Step 4 rental agreement sheet: the customer scrolls to the end of
// the terms before signing, and the signature must match their full name.
import { sanitizeName } from "./shared";
import type { BookingFormValues } from "./shared";

/**
 * True once the reader is within `threshold` points of the end. A short agreement
 * (or a tall screen) that fits without scrolling counts as read, so nobody is trapped.
 */
export const hasScrolledToBottom = (
  offsetY: number,
  layoutHeight: number,
  contentHeight: number,
  threshold = 24
) =>
  layoutHeight > 0 &&
  contentHeight > 0 &&
  (contentHeight <= layoutHeight + threshold ||
    offsetY + layoutHeight >= contentHeight - threshold);

/** Same rule as the website's step 5 check: consent given and the name matches. */
export const isAgreementSigned = (
  values: Pick<BookingFormValues, "acceptedPolicy" | "eSignature" | "fullName">
) => {
  const sig = sanitizeName(values.eSignature);
  return (
    values.acceptedPolicy &&
    sig.length > 0 &&
    sig.toLowerCase() === sanitizeName(values.fullName).toLowerCase()
  );
};
