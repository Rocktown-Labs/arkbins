import { Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";

import {
  estimateMilesBetweenArkansasCities,
  formatFullAddressLine,
} from "../lib/address-lookup";
import {
  DELIVERY_WINDOWS,
  addDaysToIsoDate,
  createInitialBookingValues,
  formatReadableDate,
  formatUsPhone,
  getFurthestValidStep,
  sanitizeEmail,
  sanitizeName,
  sanitizeNotes,
  validateFullBooking,
  validateStep,
} from "../lib/booking-validation";
import type {
  BookingFormValues,
  BookingStep,
  FieldErrors,
} from "../lib/booking-validation";
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_WEEKS_OPTIONS,
  formatPackagePickerMeta,
} from "../lib/bundles";
import type { PackageKey, RentalWeeks } from "../lib/bundles";
import { kitFromPackage, GUEST_CITIES } from "../lib/guest-booking";
import { calculateOrderPricing, formatCurrency } from "../lib/tax";
import { AddressAutocompleteInput } from "./AddressAutocompleteInput";
import { RentalCalendar } from "./RentalCalendar";
import { authClient } from "./rentals";
import { TurnstileWidget } from "./turnstile-widget";

const STEP_META: { id: BookingStep; shortLabel: string; title: string }[] = [
  { id: 1, shortLabel: "Package", title: "Choose your package" },
  { id: 2, shortLabel: "Dates", title: "Pick your delivery day" },
  { id: 3, shortLabel: "Details", title: "Where should we deliver?" },
  { id: 4, shortLabel: "Extras", title: "Optional add-ons" },
  { id: 5, shortLabel: "Sign & Pay", title: "Review & sign agreement" },
];

const FIELD_ID_MAP: Partial<Record<keyof BookingFormValues, string>> = {
  fullName: "full-name",
  email: "email",
  phone: "phone",
  deliveryStreet: "delivery-street",
  deliveryCity: "delivery-city",
  deliveryZip: "delivery-zip",
  pickupStreet: "pickup-street",
  pickupCity: "pickup-city",
  pickupZip: "pickup-zip",
  acceptedPolicy: "accept-policy",
  eSignature: "e-signature",
};

interface BookingWizardProps {
  initialPackage?: PackageKey;
  initialStep?: BookingStep;
  embeddedInDashboard?: boolean;
  onCompletedInDashboard?: (orderRef: string) => void;
}

const focusFirstError = (fieldErrors: FieldErrors) => {
  const firstKey = Object.keys(fieldErrors)[0] as
    | keyof BookingFormValues
    | undefined;
  if (!firstKey) {
    return;
  }
  const id = FIELD_ID_MAP[firstKey];
  if (!id) {
    return;
  }
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`#${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  });
};

const validateCheckoutStep = (
  current: BookingStep,
  draft: BookingFormValues
) => {
  const result = validateStep(current, draft);
  if (
    current === 3 &&
    !result.errors.deliveryCity &&
    !GUEST_CITIES.some(
      (city) => city.toLowerCase() === draft.deliveryCity.trim().toLowerCase()
    )
  ) {
    return {
      valid: false,
      errors: {
        ...result.errors,
        deliveryCity: `Available cities: ${GUEST_CITIES.join(", ")}`,
      },
    };
  }
  return result;
};
// oxlint-disable-next-line complexity -- keep all five existing wizard panels in the same form.
export const BookingWizard = ({
  initialPackage,
  initialStep,
  embeddedInDashboard = false,
}: BookingWizardProps) => {
  const formTopRef = useRef<HTMLDivElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  const session = authClient.useSession().data?.user;
  const [token, setToken] = useState("");
  const [reset, setReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const attempt = useRef({ body: "", key: "" });
  const [step, setStep] = useState<BookingStep>(initialStep ?? 1);
  const [values, setValues] = useState<BookingFormValues>(() =>
    createInitialBookingValues(initialPackage)
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const furthestValidStep = useMemo(
    () => getFurthestValidStep(values),
    [values]
  );
  const activePkg = MOVE_PACKAGES[values.pkg];
  const pricing = calculateOrderPricing({
    pkg: values.pkg,
    weeks: values.weeks,
    city: values.deliveryCity || "Little Rock",
    extraTenBins: values.extraTenBins,
    extraDollies: values.extraDollies,
    blanketPacks: values.blanketPacks,
    donationBins: values.donationBins,
    outOfTownMove: values.outOfTownMove,
  });

  const taxKnown = values.deliveryCity.trim().toLowerCase() === "searcy";
  const tax =
    Math.round((Math.round(pricing.taxableSubtotal * 100) * 1125) / 10_000) /
    100;
  const due = formatCurrency(pricing.taxableSubtotal + (taxKnown ? tax : 0));
  const pickupDate = addDaysToIsoDate(values.deliveryDate, values.weeks * 7);
  const totalBins = activePkg.bins + values.extraTenBins * 10;
  const totalDollies = activePkg.dollies + values.extraDollies;
  const totalDonationBins = values.donationBins;

  const estimatedMoveMiles = useMemo(() => {
    if (
      values.samePickupAddress ||
      !values.deliveryCity ||
      !values.pickupCity
    ) {
      return null;
    }
    return estimateMilesBetweenArkansasCities(
      values.deliveryCity,
      values.pickupCity
    );
  }, [values.samePickupAddress, values.deliveryCity, values.pickupCity]);

  const updateField = <K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K]
  ) => {
    setValues((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "donationBins") {
        next.includeDonationTote = Number(value) > 0;
      }
      return next;
    });
    setErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      return { ...prev, [field]: undefined };
    });
  };

  const updateFields = (patch: Partial<BookingFormValues>) => {
    setValues((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(patch) as (keyof BookingFormValues)[]) {
        next[key] = undefined;
      }
      return next;
    });
  };

  const scrollToStepTop = () => {
    setMobileSummaryOpen(false);
    window.requestAnimationFrame(() => {
      formTopRef.current?.scrollIntoView({
        behavior: "instant" as ScrollBehavior,
        block: "start",
      });
      stepHeadingRef.current?.focus({ preventScroll: true });
    });
  };

  const handleNextStep = () => {
    const check = validateCheckoutStep(step, values);
    if (!check.valid) {
      setErrors(check.errors);
      focusFirstError(check.errors);
      return;
    }
    setErrors({});
    const next = Math.min(5, step + 1) as BookingStep;
    setFailure("");
    setStep(next);
    scrollToStepTop();
  };

  const handlePrevStep = () => {
    setErrors({});
    setStep((prev) => Math.max(1, prev - 1) as BookingStep);
    scrollToStepTop();
  };

  const handleStepJump = (target: BookingStep) => {
    if (target === step) {
      return;
    }
    if (target < step) {
      setErrors({});
      setStep(target);
      return;
    }
    for (let s = 1; s < target; s += 1) {
      const check = validateCheckoutStep(s as BookingStep, values);
      if (!check.valid) {
        setStep(s as BookingStep);
        setErrors(check.errors);
        focusFirstError(check.errors);
        return;
      }
    }
    setErrors({});
    setStep(target);
  };

  const submitBooking = async (body: string, key: string) => {
    try {
      const response = await fetch(
        `${
          import.meta.env.VITE_SERVER_URL || "http://localhost:3000"
        }/api/checkout`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
            ...(token ? { "cf-turnstile-response": token } : {}),
          },
          body,
        }
      );
      const data = await response.json();
      if (
        response.ok &&
        typeof data.checkoutUrl === "string" &&
        data.checkoutUrl.startsWith("https://checkout.stripe.com/")
      ) {
        location.assign(data.checkoutUrl);
        return;
      }
      setFailure(
        typeof data.error === "string"
          ? data.error
          : "Checkout unavailable. Please try again."
      );
    } catch {
      setFailure(
        "Unable to reach checkout. Check your connection and try again."
      );
    }
    setReset((n) => n + 1);
    setBusy(false);
    window.scrollTo({ top: 0 });
  };
  const handleReviewSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step < 5) {
      handleNextStep();
      return;
    }
    const result = validateFullBooking(values);
    if (!result.valid || !result.sanitized) {
      setErrors(result.errors);
      if (result.firstInvalidStep) {
        setStep(result.firstInvalidStep);
      }
      focusFirstError(result.errors);
      return;
    }
    setErrors({});
    if (busy) {
      return;
    }
    const v = result.sanitized;
    const city = GUEST_CITIES.find(
      (c) => c.toLowerCase() === v.deliveryCity.trim().toLowerCase()
    );
    if (!city) {
      setStep(3);
      setErrors({
        deliveryCity: `Available cities: ${GUEST_CITIES.join(", ")}`,
      });
      return;
    }
    if (v.deliveryWindow.startsWith("1:")) {
      setStep(2);
      setFailure("Choose an available time window.");
      return;
    }
    const body = JSON.stringify({
      email: v.email,
      kit: kitFromPackage(v.pkg),
      weeks: v.weeks,
      city,
      startDate: v.deliveryDate,
      deliveryWindow: ["08-10", "10-12", "12-14", "16-18"][
        DELIVERY_WINDOWS.indexOf(v.deliveryWindow)
      ],
      deliveryAddress: [v.deliveryStreet, v.deliveryUnit, city, v.deliveryZip]
        .filter(Boolean)
        .join(", "),
      pickupAddress: v.samePickupAddress
        ? undefined
        : [v.pickupStreet, v.pickupUnit, v.pickupCity, v.pickupZip]
            .filter(Boolean)
            .join(", "),
      contactPhone: v.phone,
      notes: v.notes || undefined,
      extras: {
        stacks: v.extraTenBins,
        dollies: v.extraDollies,
        donations: v.donationBins,
        blankets: v.blanketPacks,
        travel: v.outOfTownMove,
      },
      agreement: {
        name: v.fullName,
        signature: v.eSignature,
        pickup: v.pickupWindow,
        accepted: v.acceptedPolicy,
      },
    });
    if (attempt.current.body !== body) {
      attempt.current = { body, key: crypto.randomUUID() };
    }
    setBusy(true);
    setFailure("");
    void submitBooking(body, attempt.current.key);
  };
  const currentStepMeta = STEP_META[step - 1];
  const errorCount = Object.values(errors).filter(Boolean).length;
  return (
    <div
      ref={formTopRef}
      style={{ scrollMarginTop: embeddedInDashboard ? 88 : 16 }}
    >
      <form className="book-layout" onSubmit={handleReviewSubmit} noValidate>
        <div className="wizard-column">
          {step === 5 && (
            <div id="turnstile-slot">
              <TurnstileWidget
                action="checkout"
                serverUrl={
                  import.meta.env.VITE_SERVER_URL || "http://localhost:3000"
                }
                resetKey={reset}
                onToken={setToken}
              />
            </div>
          )}
          {failure && <p role="alert">{failure}</p>}
          <nav className="wizard-stepper" aria-label="Booking progress">
            {STEP_META.map((item) => {
              const isActive = item.id === step;
              const isDone = item.id < step && item.id < furthestValidStep;
              const canJump = item.id <= furthestValidStep;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!canJump}
                  aria-current={isActive ? "step" : undefined}
                  className={`wizard-step-btn${isActive ? " active" : ""}${isDone ? " done" : ""}`}
                  onClick={() => handleStepJump(item.id)}
                >
                  <span className="wizard-step-num">
                    {isDone ? "✓" : item.id}
                  </span>
                  <span className="wizard-step-label">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <div className="book-panel wizard-active-panel">
            <div className="wizard-panel-head">
              <h2 ref={stepHeadingRef} tabIndex={-1}>
                {step}. {currentStepMeta.title}
              </h2>
              <span className="wizard-step-counter">Step {step} of 5</span>
            </div>

            {errorCount > 0 && (
              <div className="wizard-error-banner" role="alert">
                <strong>
                  Please complete {errorCount} required{" "}
                  {errorCount === 1 ? "field" : "fields"} before continuing.
                </strong>
              </div>
            )}

            {step === 1 && (
              <div className="wizard-body">
                <div
                  className="pkg-radio-list"

                  aria-label="Choose package"
                >
                  {PACKAGE_ORDER.map((key) => {
                    const pkg = MOVE_PACKAGES[key];
                    const selected = values.pkg === key;
                    return (
                      <button
                        key={key}
                        type="button"

                        aria-pressed={selected}
                        className={`pkg-radio-row${selected ? " selected" : ""}`}
                        onClick={() => updateField("pkg", key)}
                      >
                        <span className="pkg-radio-dot" aria-hidden="true" />
                        <span className="pkg-radio-copy">
                          <span className="pkg-radio-title">{pkg.name}</span>
                          <span className="pkg-radio-meta">
                            {formatPackagePickerMeta(pkg)}
                          </span>
                        </span>
                        <span className="pkg-radio-price">
                          {formatCurrency(pkg.basePrice)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="field-hint">
                  Every package includes statewide Arkansas delivery and pickup,
                  a two-week rental, QR bin tracking in ArkBins, and 1 free
                  red-lid donation bin. Extra weeks: $49.99 each.
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="wizard-body">
                <div className="field-group" style={{ marginBottom: 18 }}>
                  <label htmlFor="rental-weeks">
                    How long do you need the bins?{" "}
                    <span className="req-star" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <select
                    id="rental-weeks"
                    value={values.weeks}
                    onChange={(e) =>
                      updateField(
                        "weeks",
                        Number(e.target.value) as RentalWeeks
                      )
                    }
                  >
                    {RENTAL_WEEKS_OPTIONS.filter((week) => week <= 3).map(
                      (w) => (
                        <option key={w} value={w}>
                          {w === 2
                            ? "Included rental (2 weeks)"
                            : `${w} weeks (+${formatCurrency((w - 2) * ADDON_PRICING.extraWeek)})`}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <RentalCalendar
                  deliveryDate={values.deliveryDate}
                  weeks={values.weeks}
                  onSelectDeliveryDate={(iso) =>
                    updateField("deliveryDate", iso)
                  }
                />
                {errors.deliveryDate && (
                  <p className="field-error" style={{ marginTop: 8 }}>
                    {errors.deliveryDate}
                  </p>
                )}

                <div className="field-grid-2" style={{ marginTop: 18 }}>
                  <div className="field-group">
                    <label htmlFor="delivery-window">
                      Delivery time window{" "}
                      <span className="req-star" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <select
                      id="delivery-window"
                      value={values.deliveryWindow}
                      onChange={(e) =>
                        updateField("deliveryWindow", e.target.value)
                      }
                    >
                      {DELIVERY_WINDOWS.filter((w) => !w.startsWith("1:")).map(
                        (w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="pickup-window">
                      Pickup time window{" "}
                      <span className="req-star" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <select
                      id="pickup-window"
                      value={values.pickupWindow}
                      onChange={(e) =>
                        updateField("pickupWindow", e.target.value)
                      }
                    >
                      {DELIVERY_WINDOWS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="field-hint">
                  Your package includes two full weeks. Extra weeks are $49.99
                  each, and you can extend anytime from your Customer Dashboard.
                </p>
              </div>
            )}

            {step === 3 && (
              <div className="wizard-body">
                <p className="required-legend">
                  Fields marked with <span className="req-star">*</span> are
                  required.
                </p>

                <div className="field-group" style={{ marginBottom: 14 }}>
                  <label htmlFor="full-name">
                    Full name{" "}
                    <span className="req-star" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    autoComplete="name"
                    required
                    placeholder="Alex Carter"
                    aria-invalid={Boolean(errors.fullName)}
                    value={values.fullName}
                    onChange={(e) => updateField("fullName", e.target.value)}
                    onBlur={() =>
                      updateField("fullName", sanitizeName(values.fullName))
                    }
                  />
                  {errors.fullName && (
                    <p className="field-error">{errors.fullName}</p>
                  )}
                </div>

                <div className="field-grid-2" style={{ marginBottom: 16 }}>
                  <div className="field-group">
                    <label htmlFor="email">
                      Email address{" "}
                      <span className="req-star" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="alex@example.com"
                      aria-invalid={Boolean(errors.email)}
                      value={values.email}
                      onChange={(e) => updateField("email", e.target.value)}
                      onBlur={() =>
                        updateField("email", sanitizeEmail(values.email))
                      }
                    />
                    {errors.email && (
                      <p className="field-error">{errors.email}</p>
                    )}
                  </div>

                  <div className="field-group">
                    <label htmlFor="phone">
                      Mobile number{" "}
                      <span className="req-star" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      required
                      placeholder="(501) 555-0148"
                      aria-invalid={Boolean(errors.phone)}
                      value={values.phone}
                      onChange={(e) =>
                        updateField("phone", formatUsPhone(e.target.value))
                      }
                    />
                    {errors.phone && (
                      <p className="field-error">{errors.phone}</p>
                    )}
                  </div>
                </div>

                <AddressAutocompleteInput
                  prefix="delivery"
                  streetLabel="Deliver bins to (where you are packing)"
                  streetPlaceholder="Start typing an Arkansas address (e.g. 412 W Markham)..."
                  street={values.deliveryStreet}
                  unit={values.deliveryUnit}
                  city={values.deliveryCity}
                  zip={values.deliveryZip}
                  verified={values.deliveryAddressVerified}
                  streetError={errors.deliveryStreet}
                  cityError={errors.deliveryCity}
                  zipError={errors.deliveryZip}
                  onChange={(patch) =>
                    updateFields({
                      ...(patch.street === undefined
                        ? {}
                        : { deliveryStreet: patch.street }),
                      ...(patch.unit === undefined
                        ? {}
                        : { deliveryUnit: patch.unit }),
                      ...(patch.city === undefined
                        ? {}
                        : { deliveryCity: patch.city }),
                      ...(patch.zip === undefined
                        ? {}
                        : { deliveryZip: patch.zip }),
                      ...(patch.verified === undefined
                        ? {}
                        : { deliveryAddressVerified: patch.verified }),
                    })
                  }
                />

                <label
                  className="checkbox-row"
                  style={{ marginTop: 16, marginBottom: 14 }}
                >
                  <input
                    type="checkbox"
                    checked={values.samePickupAddress}
                    onChange={(e) =>
                      updateField("samePickupAddress", e.target.checked)
                    }
                  />
                  <span>
                    <strong>Pick up from the same address</strong>
                    <br />
                    <span className="muted-inline">
                      Uncheck if we should pick up empty bins at your new
                      Arkansas address.
                    </span>
                  </span>
                </label>

                {!values.samePickupAddress && (
                  <div className="sub-address-block">
                    <AddressAutocompleteInput
                      prefix="pickup"
                      streetLabel="Pick up bins from (your new place)"
                      streetPlaceholder="Start typing your new Arkansas address..."
                      street={values.pickupStreet}
                      unit={values.pickupUnit}
                      city={values.pickupCity}
                      zip={values.pickupZip}
                      verified={values.pickupAddressVerified}
                      streetError={errors.pickupStreet}
                      cityError={errors.pickupCity}
                      zipError={errors.pickupZip}
                      onChange={(patch) =>
                        updateFields({
                          ...(patch.street === undefined
                            ? {}
                            : { pickupStreet: patch.street }),
                          ...(patch.unit === undefined
                            ? {}
                            : { pickupUnit: patch.unit }),
                          ...(patch.city === undefined
                            ? {}
                            : { pickupCity: patch.city }),
                          ...(patch.zip === undefined
                            ? {}
                            : { pickupZip: patch.zip }),
                          ...(patch.verified === undefined
                            ? {}
                            : { pickupAddressVerified: patch.verified }),
                        })
                      }
                    />

                    {estimatedMoveMiles !== null && estimatedMoveMiles > 50 && (
                      <div className="distance-flag-banner">
                        <span>
                          Estimated route:{" "}
                          <strong>~{estimatedMoveMiles} miles</strong> (
                          {values.deliveryCity} → {values.pickupCity}).
                          Long-distance pickup (+$100) applies to moves over 50
                          miles.
                        </span>
                        {!values.outOfTownMove && (
                          <button
                            type="button"
                            className="btn btn-outline-clean btn-sm"
                            onClick={() => updateField("outOfTownMove", true)}
                          >
                            Add Long-Distance Pickup
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="field-group" style={{ marginTop: 14 }}>
                  <label htmlFor="delivery-notes">
                    Gate code or porch instructions{" "}
                    <span className="muted-inline">(optional)</span>
                  </label>
                  <input
                    id="delivery-notes"
                    type="text"
                    placeholder="Gate code, elevator access, covered porch drop-off..."
                    value={values.notes}
                    onChange={(e) => updateField("notes", e.target.value)}
                    onBlur={() =>
                      updateField("notes", sanitizeNotes(values.notes))
                    }
                  />
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="wizard-body">
                <div className="extras-list">
                  <div className="extra-row">
                    <div>
                      <strong>Extra 10 Bins</strong>
                      <span>
                        {formatCurrency(ADDON_PRICING.extraTenBins)} per 10-bin
                        stack
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove 10 bins"
                        onClick={() =>
                          updateField(
                            "extraTenBins",
                            Math.max(0, values.extraTenBins - 1)
                          )
                        }
                      >
                        −
                      </button>
                      <span>{values.extraTenBins}</span>
                      <button
                        type="button"
                        aria-label="Add 10 bins"
                        onClick={() =>
                          updateField(
                            "extraTenBins",
                            Math.min(6, values.extraTenBins + 1)
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Extra Rolling Dolly</strong>
                      <span>
                        {formatCurrency(ADDON_PRICING.extraDolly)} each (
                        {activePkg.dollies} already included)
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove extra dolly"
                        onClick={() =>
                          updateField(
                            "extraDollies",
                            Math.max(0, values.extraDollies - 1)
                          )
                        }
                      >
                        −
                      </button>
                      <span>{values.extraDollies}</span>
                      <button
                        type="button"
                        aria-label="Add extra dolly"
                        onClick={() =>
                          updateField(
                            "extraDollies",
                            Math.min(4, values.extraDollies + 1)
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Extra Moving Blanket Pack (4 quilted)</strong>
                      <span>
                        {formatCurrency(ADDON_PRICING.blanketPack)} each
                        {activePkg.includesBlankets
                          ? " · Blankets already included in your package"
                          : ""}
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove blanket pack"
                        onClick={() =>
                          updateField(
                            "blanketPacks",
                            Math.max(0, values.blanketPacks - 1)
                          )
                        }
                      >
                        −
                      </button>
                      <span>{values.blanketPacks}</span>
                      <button
                        type="button"
                        aria-label="Add blanket pack"
                        onClick={() =>
                          updateField(
                            "blanketPacks",
                            Math.min(6, values.blanketPacks + 1)
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Red-Lid Donation Totes</strong>
                      <span>
                        1 free red donation tote included with every order · +
                        {formatCurrency(ADDON_PRICING.extraDonationBin)} each
                        additional · We drop off your donations locally at
                        pickup
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove red-lid donation bin"
                        disabled={values.donationBins <= 1}
                        onClick={() =>
                          updateField(
                            "donationBins",
                            Math.max(1, values.donationBins - 1)
                          )
                        }
                      >
                        −
                      </button>
                      <span>{values.donationBins}</span>
                      <button
                        type="button"
                        aria-label="Add red-lid donation bin"
                        disabled={values.donationBins >= 4}
                        onClick={() =>
                          updateField(
                            "donationBins",
                            Math.min(4, values.donationBins + 1)
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <label className="checkbox-row extra-check">
                    <input
                      type="checkbox"
                      checked={values.outOfTownMove}
                      onChange={(e) =>
                        updateField("outOfTownMove", e.target.checked)
                      }
                    />
                    <span>
                      <strong>
                        Cross-state / long-distance pickup (+$100)
                      </strong>
                      <br />
                      <span className="muted-inline">
                        Check this if your new pickup city is more than 50 miles
                        from your delivery city.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="stripe-promo-hint">
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    aria-hidden="true"
                  >
                    <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                    <circle cx="7" cy="7" r="1.5" />
                  </svg>
                  <span>Confirm the final amount on Stripe Checkout.</span>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="wizard-body">
                <div className="review-recap">
                  <div>
                    <span>Selected package</span>
                    <strong>
                      {activePkg.name} · {totalBins} bins, {totalDollies}{" "}
                      {totalDollies === 1 ? "dolly" : "dollies"}
                      {totalDonationBins > 0
                        ? `, ${totalDonationBins} red donation ${totalDonationBins === 1 ? "bin" : "bins"}`
                        : ""}
                    </strong>
                  </div>
                  <div>
                    <span>Drop-off date</span>
                    <strong>
                      {formatReadableDate(values.deliveryDate)} ·{" "}
                      {values.deliveryWindow}
                    </strong>
                  </div>
                  <div>
                    <span>Pickup date ({values.weeks} weeks)</span>
                    <strong>
                      {formatReadableDate(pickupDate)} · {values.pickupWindow}
                    </strong>
                  </div>
                  <div>
                    <span>Checkout amount</span>
                    <strong>{due}</strong>
                  </div>
                  <div>
                    <span>Refundable deposit</span>
                    <strong>$0.00 (no separate refundable deposit)</strong>
                  </div>
                  <div>
                    <span>Delivery address</span>
                    <strong>
                      {formatFullAddressLine({
                        street: values.deliveryStreet,
                        unit: values.deliveryUnit,
                        city: values.deliveryCity,
                        zip: values.deliveryZip,
                      })}
                    </strong>
                  </div>
                  {!values.samePickupAddress && (
                    <div>
                      <span>Pickup address</span>
                      <strong>
                        {formatFullAddressLine({
                          street: values.pickupStreet,
                          unit: values.pickupUnit,
                          city: values.pickupCity,
                          zip: values.pickupZip,
                        })}
                      </strong>
                    </div>
                  )}
                  <div>
                    <span>Contact</span>
                    <strong>
                      {sanitizeName(values.fullName)} ·{" "}
                      {formatUsPhone(values.phone)} ·{" "}
                      {sanitizeEmail(values.email)}
                    </strong>
                  </div>
                </div>

                <div
                  className="agreement-box"

                  aria-label="ArkBins Rental Agreement"
                >
                  <strong>ArkBins Arkansas Rental Agreement</strong>
                  <p>
                    1. <strong>Two-Week Rental &amp; Extensions:</strong> Your
                    package includes a 14-day rental period with statewide
                    delivery and pickup (subject to route availability). Extra
                    weeks are $49.99 each.
                  </p>
                  <p>
                    2. <strong>Payment, Deposits &amp; Cancellations:</strong>{" "}
                    Full payment is due at checkout ($0 refundable security
                    deposit). Because we hold bin inventory and schedule a truck
                    for your date, confirmed bookings are non-refundable.
                    Rescheduling is free with at least 48 hours&apos; notice,
                    subject to availability.
                  </p>
                  <p>
                    3. <strong>Equipment Care:</strong> Normal moving scuffs are
                    expected and never billed. Lost, unreturned, or destroyed
                    bins ($25 each), dollies ($40 each), or moving blankets ($15
                    each) are billed only if missing or damaged beyond normal
                    wear after pickup.
                  </p>
                </div>

                <label className="checkbox-row" style={{ marginBottom: 14 }}>
                  <input
                    id="accept-policy"
                    type="checkbox"
                    checked={values.acceptedPolicy}
                    onChange={(e) =>
                      updateField("acceptedPolicy", e.target.checked)
                    }
                  />
                  <span>
                    I agree to the{" "}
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
                  <p className="field-error" style={{ marginBottom: 12 }}>
                    {errors.acceptedPolicy}
                  </p>
                )}

                <div className="field-group">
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
                    placeholder={sanitizeName(values.fullName) || "Alex Carter"}
                    aria-invalid={Boolean(errors.eSignature)}
                    value={values.eSignature}
                    onChange={(e) => updateField("eSignature", e.target.value)}
                    onBlur={() =>
                      updateField("eSignature", sanitizeName(values.eSignature))
                    }
                  />
                  {errors.eSignature && (
                    <p className="field-error">{errors.eSignature}</p>
                  )}
                  <span className="field-hint">
                    Next you will complete payment on Stripe Checkout. No
                    password needed.
                  </span>
                </div>
              </div>
            )}

            <div className="wizard-nav-row">
              {step > 1 ? (
                <button
                  type="button"
                  className="btn btn-outline-clean"
                  onClick={handlePrevStep}
                >
                  ← Back
                </button>
              ) : (
                <Link
                  to={session ? "/dashboard" : "/"}
                  className="btn btn-outline-clean"
                >
                  {session ? "← Dashboard" : "← Home"}
                </Link>
              )}

              {step < 5 ? (
                <button
                  key="wizard-next-step-btn"
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={handleNextStep}
                >
                  Continue to {STEP_META[step].shortLabel} →
                </button>
              ) : (
                <button
                  key="wizard-submit-payment-btn"
                  type="submit"
                  disabled={busy}
                  className="btn btn-primary btn-lg"
                >
                  Continue to Stripe →
                </button>
              )}
            </div>
          </div>
        </div>

        <aside className="book-summary" aria-label="Order Summary">
          <h2>Order summary</h2>

          <div className="summary-gear-pills">
            <span>{totalBins} bins</span>
            <span>
              {totalDollies} {totalDollies === 1 ? "dolly" : "dollies"}
            </span>
            {totalDonationBins > 0 && (
              <span>
                {totalDonationBins} red{" "}
                {totalDonationBins === 1 ? "donation bin" : "donation bins"}
              </span>
            )}
          </div>

          <div className="summary-itemized-list">
            {pricing.lineItems.map((line) => (
              <div key={line.id} className="summary-line itemized">
                <div>
                  <span className="summary-item-title">{line.label}</span>
                  {line.detail && (
                    <span className="summary-item-sub">{line.detail}</span>
                  )}
                </div>
                <strong>
                  {line.isFree ? "Free" : formatCurrency(line.amount)}
                </strong>
              </div>
            ))}
          </div>

          <div className="summary-divider" />

          <div className="summary-line">
            <span>Subtotal</span>
            <strong>{formatCurrency(pricing.taxableSubtotal)}</strong>
          </div>

          <div className="summary-line">
            <span>Arkansas tax</span>
            <strong>
              {taxKnown ? formatCurrency(tax) : "At confirmation"}
            </strong>
          </div>

          <div className="summary-line">
            <span>Refundable deposit</span>
            <strong>$0.00</strong>
          </div>

          <div className="summary-total">
            <span>Due today</span>
            <strong>{due}</strong>
          </div>

          <p className="summary-stripe-note">
            Estimated total. Confirm the final amount at checkout.
          </p>

          <div className="summary-schedule">
            <div>
              <span>Drop-off</span>
              <strong>{formatReadableDate(values.deliveryDate)}</strong>
            </div>
            <div>
              <span>Pickup</span>
              <strong>{formatReadableDate(pickupDate)}</strong>
            </div>
          </div>

          {values.deliveryStreet && values.deliveryCity && (
            <div className="summary-address-mini">
              <span>Deliver to</span>
              <strong>
                {values.deliveryStreet}
                {values.deliveryUnit ? `, ${values.deliveryUnit}` : ""} ·{" "}
                {values.deliveryCity}, AR {values.deliveryZip}
              </strong>
            </div>
          )}
        </aside>
        <div
          className="mobile-book-summary-dock"
          aria-label="Order summary bar"
        >
          {mobileSummaryOpen && (
            <div className="mobile-book-summary-sheet">
              <div className="mobile-summary-sheet-head">
                <strong>Order summary</strong>
                <button
                  type="button"
                  className="login-text-btn"
                  onClick={() => setMobileSummaryOpen(false)}
                >
                  Done
                </button>
              </div>
              <div className="summary-gear-pills">
                <span>{totalBins} bins</span>
                <span>
                  {totalDollies} {totalDollies === 1 ? "dolly" : "dollies"}
                </span>
                {totalDonationBins > 0 && (
                  <span>
                    {totalDonationBins} red{" "}
                    {totalDonationBins === 1 ? "donation bin" : "donation bins"}
                  </span>
                )}
              </div>
              <div className="summary-itemized-list">
                {pricing.lineItems.map((line) => (
                  <div key={line.id} className="summary-line itemized">
                    <div>
                      <span className="summary-item-title">{line.label}</span>
                      {line.detail && (
                        <span className="summary-item-sub">{line.detail}</span>
                      )}
                    </div>
                    <strong>
                      {line.isFree ? "Free" : formatCurrency(line.amount)}
                    </strong>
                  </div>
                ))}
              </div>
              <div className="summary-divider" />
              <div className="summary-line">
                <span>Arkansas tax</span>
                <strong>
                  {taxKnown ? formatCurrency(tax) : "At confirmation"}
                </strong>
              </div>
              <div className="summary-line">
                <span>Drop-off → Pickup</span>
                <strong>
                  {formatReadableDate(values.deliveryDate)} →{" "}
                  {formatReadableDate(pickupDate)}
                </strong>
              </div>
            </div>
          )}
          <div className="mobile-book-summary-bar">
            <button
              type="button"
              className="mobile-summary-toggle"
              aria-expanded={mobileSummaryOpen}
              onClick={() => setMobileSummaryOpen((v) => !v)}
            >
              <span className="mobile-summary-meta">
                {totalBins} bins · {values.weeks} wks
              </span>
              <strong>
                {due} {mobileSummaryOpen ? "▾" : "▴"}
              </strong>
            </button>
            {step < 5 ? (
              <button
                key="dock-next-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleNextStep}
              >
                {STEP_META[step].shortLabel} →
              </button>
            ) : (
              <button
                key="dock-pay-btn"
                type="submit"
                disabled={busy}
                className="btn btn-primary"
              >
                Continue to Stripe →
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
