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

/**
 * Error for a typed signature, or "" when it is fine. Same wording and blank-name
 * guard as the website's step 5 check.
 */
export const signatureError = (signature: string, fullName: string) => {
  const sig = sanitizeName(signature);
  const name = sanitizeName(fullName);
  if (!sig) {
    return "Type your full name to sign.";
  }
  if (name && sig.toLowerCase() !== name.toLowerCase()) {
    return `Signature must match your full name (${name}).`;
  }
  return "";
};

/** Consent given and the signature matches a non-blank full name. */
export const isAgreementSigned = (
  values: Pick<BookingFormValues, "acceptedPolicy" | "eSignature" | "fullName">
) =>
  values.acceptedPolicy &&
  sanitizeName(values.fullName).length > 0 &&
  signatureError(values.eSignature, values.fullName) === "";
