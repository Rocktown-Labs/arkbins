import { Link } from "@tanstack/react-router";

import { cityState } from "../lib/address-format";
import { formatReadableDate, sanitizeName } from "../lib/booking-validation";
import type {
  BookingFormValues,
  BookingStep,
  FieldErrors,
} from "../lib/booking-validation";
import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  REPLACEMENT_FEES,
  formatPriceCompact,
  formatRentalLength,
} from "../lib/bundles";
import {
  gearFor,
  helperCountLabel,
  shortWindowLabel,
} from "../lib/packing-help";
import { formatCurrency } from "../lib/tax";

/** Wizard panels the recap edit pills send the customer back to. */
export const REVIEW_EDIT_STEP = {
  order: 1,
  schedule: 2,
  details: 3,
  helpers: 4,
} as const satisfies Record<string, BookingStep>;

interface BookingReviewStepProps {
  values: BookingFormValues;
  pickupDate: string;
  /** Pre-tax order total (bin rental + extras + labor), before Stripe Tax. */
  due: number;
  deposit: number;
  errors: FieldErrors;
  onAcceptChange: (accepted: boolean) => void;
  onSignatureChange: (signature: string) => void;
  onEditStep: (step: BookingStep) => void;
}

const describedBy = (...ids: (string | false)[]) =>
  ids.filter(Boolean).join(" ") || undefined;

// oxlint-disable-next-line complexity -- one review pass renders move pass, agreement and signature together.
// When the helpers come: the drop-off day, or the day and window the customer picked.
export const helperWhenText = (values: BookingFormValues) =>
  values.helperDay === "other"
    ? `${formatReadableDate(values.helperOtherDate)} · ${shortWindowLabel(values.helperOtherWindow)}`
    : `drop-off day (${formatReadableDate(values.deliveryDate)})`;

export const BookingReviewStep = ({
  values,
  pickupDate,
  due,
  deposit,
  errors,
  onAcceptChange,
  onSignatureChange,
  onEditStep,
}: BookingReviewStepProps) => {
  const hasDeposit = deposit > 0;
  const activePkg = MOVE_PACKAGES[values.pkg];
  const { bins: totalBins, dollies: totalDollies } = gearFor(values);
  const longDistance = values.outOfTownMove;
  const helperWhen = helperWhenText(values);
  const deliveryCityLine = values.deliveryAddressVerified
    ? `${cityState(values.deliveryCity)} ${values.deliveryZip}`
    : "Select delivery address in Step 3";
  const pickupCityLine = values.pickupAddressVerified
    ? `${cityState(values.pickupCity)} ${values.pickupZip}`
    : "Select pickup address in Step 3";

  return (
    <div className="wizard-body review-step">
      <section className="yb" aria-labelledby="review-recap-title">
        <div className="yb-head">
          <div className="yb-top">
            <span className="yb-eyebrow" id="review-recap-title">
              Your booking
            </span>
            <button
              type="button"
              className="yb-edit"
              aria-label="Edit order"
              onClick={() => onEditStep(REVIEW_EDIT_STEP.order)}
            >
              Edit
            </button>
          </div>
          <div className="yb-title">
            <h3>{activePkg.name}</h3>
            <b className="yb-total">
              {formatCurrency(due)}
              <small> + tax</small>
            </b>
          </div>
          <p className="yb-package-detail">
            {totalBins} bins · {totalDollies}{" "}
            {totalDollies === 1 ? "dolly" : "dollies"} ·{" "}
            {formatRentalLength(values.rentalDays)}
          </p>
          {longDistance && (
            <p className="yb-package-detail">
              Distance fee: {formatCurrency(ADDON_PRICING.outOfTownMove)} · stop
              over {LONG_DISTANCE_FREE_MILES} mi from Searcy
            </p>
          )}
        </div>

        {values.helperOn && (
          <div className="yb-help">
            <i className="yb-dot" aria-hidden="true" />
            <div className="yb-help-t">
              <strong>Packing &amp; Loading Help</strong>
              <span>Labor only · {helperWhen}</span>
            </div>
            <div className="yb-help-r">
              <b>
                {helperCountLabel(values.helperCrew)} × {values.helperHours} hrs
              </b>
              <button
                type="button"
                className="yb-edit"
                aria-label="Edit packing and loading help"
                onClick={() => onEditStep(REVIEW_EDIT_STEP.helpers)}
              >
                Edit
              </button>
            </div>
          </div>
        )}

        <div className="yb-band">
          <div className="yb-bar">
            <span className="yb-bl">Drop-off &amp; pickup</span>
            <button
              type="button"
              className="yb-edit"
              aria-label="Edit dates"
              onClick={() => onEditStep(REVIEW_EDIT_STEP.schedule)}
            >
              Edit dates
            </button>
            <button
              type="button"
              className="yb-edit"
              aria-label="Edit addresses"
              onClick={() => onEditStep(REVIEW_EDIT_STEP.details)}
            >
              Edit addresses
            </button>
          </div>
          <div className="yb-sched">
            <div className="yb-cell">
              <span className="yb-lab">Drop-off</span>
              <strong>
                {formatReadableDate(values.deliveryDate)} ·{" "}
                {shortWindowLabel(values.deliveryWindow)}
              </strong>
              <span>
                {values.deliveryStreet}
                {values.deliveryUnit ? `, ${values.deliveryUnit}` : ""}
              </span>
              <span>{deliveryCityLine}</span>
            </div>
            <div className="yb-cell">
              <span className="yb-lab">Pickup</span>
              <strong>
                {formatReadableDate(pickupDate)} ·{" "}
                {shortWindowLabel(values.pickupWindow)}
              </strong>
              {values.samePickupAddress ? (
                <span>Same as drop-off</span>
              ) : (
                <>
                  <span>
                    {values.pickupStreet}
                    {values.pickupUnit ? `, ${values.pickupUnit}` : ""}
                  </span>
                  <span>{pickupCityLine}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <details className="agreement">
        <summary className="review-section-title">
          Read rental agreement
        </summary>
        <ol className="agreement-terms">
          <li>
            <h4>Rental period and extensions</h4>
            <p>
              Your rental period is {formatRentalLength(values.rentalDays)} (
              {values.rentalDays === 30
                ? "priced as 4 weeks"
                : `${values.rentalDays} days`}
              ), from drop-off on {formatReadableDate(values.deliveryDate)} to
              pickup on {formatReadableDate(pickupDate)}, with delivery and
              pickup as shown in your booking. Extra weeks are{" "}
              {formatCurrency(ADDON_PRICING.extraWeek)} each.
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
          {values.helperOn && (
            <li>
              <h4>Packing and loading help (labor only, no truck)</h4>
              <p>
                ArkBins helpers (available nationwide) provide labor only: they
                pack your home and load your bins and furniture into your
                vehicle. ArkBins does not provide a truck, does not drive, and
                helpers do not haul in their personal cars, including filled
                red-lid donation bins. You bring and drive the SUV, truck, or
                container and are responsible for securing the load. Pianos,
                safes, and other very heavy items are excluded.
              </p>
            </li>
          )}
        </ol>
      </details>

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
            I agree to the rental agreement,{" "}
            <Link to="/terms" className="auth-inline-link">
              Terms of Service
            </Link>
            ,{" "}
            <Link to="/privacy" className="auth-inline-link">
              Privacy Policy
            </Link>
            , and non-refundable booking policy.{" "}
            {values.helperOn && (
              <>
                I also understand ArkBins provides labor-only help with no
                moving truck, that helpers never drive my vehicle or carry my
                belongings (including filled red-lid donation bins) in their
                personal cars, and that I am responsible for securing the load
                before driving.{" "}
              </>
            )}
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
            Your typed name is your electronic signature.
          </span>
        </div>
      </fieldset>
    </div>
  );
};
