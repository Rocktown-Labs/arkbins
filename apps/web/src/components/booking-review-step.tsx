import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { formatFullAddressLine } from "../lib/address-lookup";
import {
  formatReadableDate,
  formatUsPhone,
  sanitizeEmail,
  sanitizeName,
} from "../lib/booking-validation";
import type {
  BookingFormValues,
  BookingStep,
  FieldErrors,
} from "../lib/booking-validation";
import {
  ADDON_PRICING,
  REPLACEMENT_FEES,
  formatPriceCompact,
  formatRentalLength,
} from "../lib/bundles";
import { formatCurrency } from "../lib/tax";

/** Wizard panels the recap rows send the customer back to. */
export const REVIEW_EDIT_STEP = {
  order: 1,
  schedule: 2,
  details: 3,
} as const satisfies Record<string, BookingStep>;

interface BookingReviewStepProps {
  values: BookingFormValues;
  orderLabel: string;
  dueLabel: string;
  pickupDate: string;
  deposit: number;
  errors: FieldErrors;
  onAcceptChange: (accepted: boolean) => void;
  onSignatureChange: (signature: string) => void;
  onEditStep: (step: BookingStep) => void;
}

const describedBy = (...ids: (string | false)[]) =>
  ids.filter(Boolean).join(" ") || undefined;

interface RecapRowProps {
  label: string;
  children: ReactNode;
  editLabel?: string;
  onEdit?: () => void;
}

const RecapRow = ({ label, children, editLabel, onEdit }: RecapRowProps) => (
  <div className="review-recap-row">
    <dt>{label}</dt>
    <dd>
      <span className="review-recap-value">{children}</span>
      {onEdit && (
        <button
          type="button"
          className="review-edit-btn"
          aria-label={editLabel}
          onClick={onEdit}
        >
          Edit
        </button>
      )}
    </dd>
  </div>
);

export const BookingReviewStep = ({
  values,
  orderLabel,
  dueLabel,
  pickupDate,
  deposit,
  errors,
  onAcceptChange,
  onSignatureChange,
  onEditStep,
}: BookingReviewStepProps) => {
  const hasDeposit = deposit > 0;
  const deliveryAddress = formatFullAddressLine({
    street: values.deliveryStreet,
    unit: values.deliveryUnit,
    city: values.deliveryCity,
    zip: values.deliveryZip,
  });
  const pickupAddress = values.samePickupAddress
    ? undefined
    : formatFullAddressLine({
        street: values.pickupStreet,
        unit: values.pickupUnit,
        city: values.pickupCity,
        zip: values.pickupZip,
      });

  return (
    <div className="wizard-body review-step">
      <section className="review-recap" aria-labelledby="review-recap-title">
        <h3 id="review-recap-title" className="review-section-title">
          Your booking
        </h3>
        <dl className="review-recap-list">
          <RecapRow
            label="Order"
            editLabel="Edit order"
            onEdit={() => onEditStep(REVIEW_EDIT_STEP.order)}
          >
            <span>{orderLabel}</span>
            <span>{dueLabel}</span>
          </RecapRow>
          <RecapRow
            label="Schedule"
            editLabel="Edit schedule"
            onEdit={() => onEditStep(REVIEW_EDIT_STEP.schedule)}
          >
            <span>
              Drop-off {formatReadableDate(values.deliveryDate)} ·{" "}
              {values.deliveryWindow}
            </span>
            <span>
              Pickup {formatReadableDate(pickupDate)} · {values.pickupWindow} (
              {formatRentalLength(values.rentalDays)})
            </span>
          </RecapRow>
          <RecapRow
            label={pickupAddress ? "Addresses" : "Address"}
            editLabel="Edit address"
            onEdit={() => onEditStep(REVIEW_EDIT_STEP.details)}
          >
            <span>
              {pickupAddress ? "Drop-off: " : ""}
              {deliveryAddress}
            </span>
            {pickupAddress && <span>Pickup: {pickupAddress}</span>}
          </RecapRow>
          <RecapRow
            label="Contact"
            editLabel="Edit contact"
            onEdit={() => onEditStep(REVIEW_EDIT_STEP.details)}
          >
            <span>{sanitizeName(values.fullName)}</span>
            <span>
              {formatUsPhone(values.phone)} · {sanitizeEmail(values.email)}
            </span>
          </RecapRow>
          {hasDeposit && (
            <RecapRow label="Deposit">
              <span>{formatCurrency(deposit)} refundable</span>
            </RecapRow>
          )}
        </dl>
      </section>

      <section className="agreement" aria-labelledby="agreement-title">
        <h3 id="agreement-title" className="review-section-title">
          ArkBins Arkansas Rental Agreement
        </h3>
        <ol className="agreement-terms">
          <li>
            <h4>Rental period and extensions</h4>
            <p>
              Your rental period is {formatRentalLength(values.rentalDays)} (
              {values.rentalDays === 30
                ? "priced as 4 weeks"
                : `${values.rentalDays} days`}
              ), from drop-off on {formatReadableDate(values.deliveryDate)} to
              pickup on {formatReadableDate(pickupDate)}, with statewide
              delivery and pickup (subject to route availability). Extra weeks
              are {formatCurrency(ADDON_PRICING.extraWeek)} each.
            </p>
          </li>
          <li>
            <h4>Payment and cancellations</h4>
            <p>
              Full payment is due at checkout
              {hasDeposit
                ? `, plus a ${formatCurrency(deposit)} refundable security deposit`
                : ""}
              . Because we hold bin inventory and schedule a truck for your
              date, <strong>confirmed bookings are non-refundable</strong>.
              Rescheduling is free with at least 48 hours’ notice, subject to
              availability.
            </p>
          </li>
          <li>
            <h4>Equipment care</h4>
            <p>
              Normal moving scuffs are expected and never billed. Lost,
              unreturned, or destroyed bins (
              {formatPriceCompact(REPLACEMENT_FEES.bin)} each), dollies (
              {formatPriceCompact(REPLACEMENT_FEES.dolly)} each), or moving
              blankets ({formatPriceCompact(REPLACEMENT_FEES.blanket)} each) are
              billed only if missing or damaged beyond normal wear after pickup.
            </p>
          </li>
        </ol>
      </section>

      <fieldset className="sign-panel">
        <legend className="review-section-title">Agree and sign</legend>

        <label className="checkbox-row sign-consent" htmlFor="accept-policy">
          <input
            id="accept-policy"
            type="checkbox"
            required
            checked={values.acceptedPolicy}
            aria-invalid={Boolean(errors.acceptedPolicy)}
            aria-describedby={describedBy(
              Boolean(errors.acceptedPolicy) && "accept-policy-error"
            )}
            onChange={(e) => onAcceptChange(e.target.checked)}
          />
          <span>
            I have read the agreement above and agree to the{" "}
            <Link to="/terms" className="auth-inline-link">
              Terms of Service
            </Link>
            ,{" "}
            <Link to="/privacy" className="auth-inline-link">
              Privacy Policy
            </Link>
            , and non-refundable booking policy.{" "}
            <span className="req-star" aria-hidden="true">
              *
            </span>
          </span>
        </label>
        {errors.acceptedPolicy && (
          <p id="accept-policy-error" className="field-error">
            {errors.acceptedPolicy}
          </p>
        )}

        <div className="field-group sign-field">
          <label htmlFor="e-signature">
            Type your full name to sign{" "}
            <span className="req-star" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="e-signature"
            type="text"
            required
            autoComplete="name"
            placeholder={sanitizeName(values.fullName) || "Alex Carter"}
            aria-invalid={Boolean(errors.eSignature)}
            aria-describedby={describedBy(
              "e-signature-hint",
              Boolean(errors.eSignature) && "e-signature-error"
            )}
            value={values.eSignature}
            onChange={(e) => onSignatureChange(e.target.value)}
            onBlur={() => onSignatureChange(sanitizeName(values.eSignature))}
          />
          {errors.eSignature && (
            <p id="e-signature-error" className="field-error">
              {errors.eSignature}
            </p>
          )}
          <span id="e-signature-hint" className="field-hint">
            Your typed name is your electronic signature. Next you will pay on a
            secure checkout page. No password needed.
          </span>
        </div>
      </fieldset>
    </div>
  );
};
