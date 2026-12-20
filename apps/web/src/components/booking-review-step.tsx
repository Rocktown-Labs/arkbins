import { Link } from "@tanstack/react-router";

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
import { formatCurrency } from "../lib/tax";

interface BookingReviewStepProps {
  values: BookingFormValues;
  pickupDate: string;
  deposit: number;
  errors: FieldErrors;
  onAcceptChange: (accepted: boolean) => void;
  onSignatureChange: (signature: string) => void;
  onEditStep: (step: BookingStep) => void;
}

const describedBy = (...ids: (string | false)[]) =>
  ids.filter(Boolean).join(" ") || undefined;

export const BookingReviewStep = ({
  values,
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
          <div className="review-recap-row">
            <dt>Schedule</dt>
            <dd>
              <span>
                Drop-off {formatReadableDate(values.deliveryDate)} ·{" "}
                {values.deliveryWindow}
              </span>
              <span>
                Pickup {formatReadableDate(pickupDate)} · {values.pickupWindow}{" "}
                ({values.weeks} weeks)
              </span>
            </dd>
            <button
              type="button"
              className="review-edit-btn"
              aria-label="Edit schedule"
              onClick={() => onEditStep(2)}
            >
              Edit
            </button>
          </div>
          <div className="review-recap-row">
            <dt>{pickupAddress ? "Addresses" : "Address"}</dt>
            <dd>
              <span>
                {pickupAddress ? "Drop-off: " : ""}
                {deliveryAddress}
              </span>
              {pickupAddress && <span>Pickup: {pickupAddress}</span>}
            </dd>
            <button
              type="button"
              className="review-edit-btn"
              aria-label="Edit address"
              onClick={() => onEditStep(3)}
            >
              Edit
            </button>
          </div>
          <div className="review-recap-row">
            <dt>Contact</dt>
            <dd>
              <span>{sanitizeName(values.fullName)}</span>
              <span>
                {formatUsPhone(values.phone)} · {sanitizeEmail(values.email)}
              </span>
            </dd>
            <button
              type="button"
              className="review-edit-btn"
              aria-label="Edit contact"
              onClick={() => onEditStep(3)}
            >
              Edit
            </button>
          </div>
          {hasDeposit && (
            <div className="review-recap-row">
              <dt>Refundable deposit</dt>
              <dd>
                <span>{formatCurrency(deposit)}</span>
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section className="agreement" aria-labelledby="agreement-title">
        <h3 id="agreement-title" className="review-section-title">
          ArkBins Arkansas Rental Agreement
        </h3>
        <ol className="agreement-terms">
          <li>
            <h4>Two-week rental and extensions</h4>
            <p>
              Your package includes a 14-day rental period with statewide
              delivery and pickup (subject to route availability). Extra weeks
              are $49.99 each.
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
              unreturned, or destroyed bins ($25 each), dollies ($40 each), or
              moving blankets ($15 each) are billed only if missing or damaged
              beyond normal wear after pickup.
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
