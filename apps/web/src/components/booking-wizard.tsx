import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";

import { formatFullAddressLine } from "../lib/address-lookup";
import { request as apiRequest } from "../lib/api-request";
import { authClient } from "../lib/auth-client";
import {
  DELIVERY_WINDOWS,
  addDaysToIsoDate,
  deliveryWindowCode,
  getAvailableDeliveryWindows,
  reconcileDeliveryTiming,
  applySavedAddress,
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
  SavedAddress,
} from "../lib/booking-validation";
import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  REFUNDABLE_DEPOSIT,
  RENTAL_DAYS_OPTIONS,
  formatOrderLabel,
  formatPackagePickerMeta,
  formatPriceCompact,
  formatRentalLength,
  getPackagePrice,
  rentalLengthOptionLabel,
} from "../lib/bundles";
import type { PackageKey, RentalDays } from "../lib/bundles";
import { kitFromPackage } from "../lib/guest-booking";
import { calculateOrderPricing, formatCurrency } from "../lib/tax";
import { useNow } from "../lib/use-now";
import { AddressAutocompleteInput } from "./address-autocomplete-input";
import { BookingReviewStep } from "./booking-review-step";
import { BookPlanner } from "./prototype/book-flow-variants";
import type { BookVariant, PlannerStage } from "./prototype/book-flow-variants";
import { RentalCalendar } from "./rental-calendar";
import { TestCardNotice } from "./test-card-notice";
import { TurnstileWidget } from "./turnstile-widget";

const STEP_META: { id: BookingStep; shortLabel: string; title: string }[] = [
  { id: 1, shortLabel: "Package", title: "Choose your package" },
  { id: 2, shortLabel: "Dates", title: "Pick your delivery day" },
  { id: 3, shortLabel: "Details", title: "Where should we deliver?" },
  { id: 4, shortLabel: "Extras", title: "Optional add-ons" },
  { id: 5, shortLabel: "Sign & Pay", title: "Review & sign agreement" },
];

// PROTOTYPE: with a ?variant, steps 1 and 2 merge into one "Bins & dates" step.
const MERGED_STEP_META: {
  id: BookingStep;
  shortLabel: string;
  title: string;
}[] = [
  { id: 1, shortLabel: "Bins & dates", title: "Choose bins & dates" },
  ...STEP_META.slice(2),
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
  initialRentalDays?: RentalDays;
  initialStep?: BookingStep;
  embeddedInDashboard?: boolean;
  onCompletedInDashboard?: (orderRef: string) => void;
  /** PROTOTYPE: merged first-step layout. Undefined keeps the original 5 steps. */
  variant?: BookVariant;
}

const rentalLengthHint = (days: RentalDays) => {
  const extraWeek = formatCurrency(ADDON_PRICING.extraWeek);
  if (days === 7) {
    return `Your 1-week rental is 7 days. Need more time? Extend from your Customer Dashboard for ${extraWeek} a week.`;
  }
  if (days === 14) {
    return `Your package includes two full weeks. Extra weeks are ${extraWeek} each, and you can extend anytime from your Customer Dashboard.`;
  }
  if (days === 30) {
    return `Your 30-day rental is priced the same as 4 weeks, so days 29 and 30 are free. You can extend anytime from your Customer Dashboard for ${extraWeek} a week.`;
  }
  return `Your ${formatRentalLength(days)} rental includes the extra weeks in the price below. You can extend anytime from your Customer Dashboard for ${extraWeek} a week.`;
};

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

// oxlint-disable-next-line complexity -- keep all five existing wizard panels in the same form.
export const BookingWizard = ({
  initialPackage,
  initialRentalDays,
  initialStep,
  embeddedInDashboard = false,
  variant,
}: BookingWizardProps) => {
  const merged = Boolean(variant);
  const [plannerStage, setPlannerStage] = useState<PlannerStage>("when");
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
    createInitialBookingValues(initialPackage, initialRentalDays)
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  // A signed-in customer's saved address fills the blank contact fields once.
  const sessionId = session?.id;
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    let active = true;
    apiRequest<{ profile?: SavedAddress }>("/me/profile")
      .then((r) => {
        if (active && r.ok && r.body.profile) {
          const saved = r.body.profile;
          setValues((prev) => applySavedAddress(prev, saved));
          // The fill replaces blank fields, so errors recorded for them no longer apply.
          setErrors(
            ({
              phone: _phone,
              deliveryStreet: _street,
              deliveryUnit: _unit,
              deliveryCity: _city,
              deliveryZip: _zip,
              ...rest
            }) => rest
          );
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [sessionId]);
  // Ticks every minute so same-day windows and the calendar roll over in an open tab.
  const now = useNow();
  const [timingNotice, setTimingNotice] = useState("");
  // Adjusting state during render (not in an effect) is React's pattern for
  // state that must follow other state: an elapsed date or window moves on.
  const timingPatch = reconcileDeliveryTiming(
    {
      deliveryDate: values.deliveryDate,
      deliveryWindow: values.deliveryWindow,
    },
    now
  );
  if (timingPatch) {
    setValues((prev) => ({ ...prev, ...timingPatch }));
    setErrors((prev) =>
      prev.deliveryDate || prev.deliveryWindow
        ? { ...prev, deliveryDate: undefined, deliveryWindow: undefined }
        : prev
    );
    setTimingNotice(
      timingPatch.deliveryDate === values.deliveryDate
        ? `Delivery window moved to ${timingPatch.deliveryWindow}, the next one still open today.`
        : `Your delivery date is no longer available, so we moved it to ${formatReadableDate(timingPatch.deliveryDate)}.`
    );
  }
  const deliveryWindowOptions = getAvailableDeliveryWindows(
    values.deliveryDate,
    now
  );
  const furthestValidStep = useMemo(
    () => getFurthestValidStep(values),
    [values]
  );
  const activePkg = MOVE_PACKAGES[values.pkg];
  const pricing = calculateOrderPricing({
    pkg: values.pkg,
    rentalDays: values.rentalDays,
    city: values.deliveryCity || "Little Rock",
    extraTenBins: values.extraTenBins,
    extraDollies: values.extraDollies,
    blanketPacks: values.blanketPacks,
    donationBins: values.donationBins,
    outOfTownMove: values.outOfTownMove && !values.samePickupAddress,
  });

  const pickupDate = addDaysToIsoDate(values.deliveryDate, values.rentalDays);
  const totalBins = activePkg.bins + values.extraTenBins * 10;
  const totalDollies = activePkg.dollies + values.extraDollies;
  const totalDonationBins = values.donationBins;

  const delivery = formatFullAddressLine({
    street: values.deliveryStreet,
    unit: values.deliveryUnit,
    city: values.deliveryCity,
    zip: values.deliveryZip,
  });
  const pickup = values.samePickupAddress
    ? undefined
    : formatFullAddressLine({
        street: values.pickupStreet,
        unit: values.pickupUnit,
        city: values.pickupCity,
        zip: values.pickupZip,
      });
  const request =
    values.deliveryAddressVerified &&
    (values.samePickupAddress || values.pickupAddressVerified)
      ? JSON.stringify({ delivery, pickup })
      : "";
  const [route, setRoute] = useState<{
    request: string;
    travel: boolean;
    miles: number;
    city: string;
    taxRateBps: number | null;
  }>();
  const [retry, setRetry] = useState(0);
  const [routeError, setRouteError] = useState("");
  const ready =
    !routeError &&
    route &&
    request === route.request &&
    route.travel === values.outOfTownMove;
  const taxRate = ready ? route.taxRateBps : null;
  const taxKnown = taxRate !== null;
  const canCheckout = taxKnown && !busy;
  const tax =
    Math.round(
      (Math.round(pricing.taxableSubtotal * 100) * (taxRate ?? 0)) / 10_000
    ) / 100;
  const due = formatCurrency(pricing.taxableSubtotal + tax);
  const taxLabel = taxKnown ? formatCurrency(tax) : "Not calculated";
  useEffect(() => {
    if (!request) {
      return;
    }
    const controller = new AbortController();
    const check = async () => {
      setRouteError("");
      try {
        const r = await fetch(
          `${
            import.meta.env.VITE_SERVER_URL || "http://localhost:3000"
          }/api/move-route`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: request,
            signal: controller.signal,
          }
        );
        if (!r.ok) {
          setRouteError("Check the street number and ZIP or try again.");
          return;
        }
        const data = z
          .object({
            travel: z.boolean(),
            miles: z.number().nonnegative(),
            city: z.string().min(1),
            taxRateBps: z.number().int().nonnegative().nullish(),
          })
          .parse(await r.json());
        if (!controller.signal.aborted) {
          setRoute({ ...data, request, taxRateBps: data.taxRateBps ?? null });
          setValues((v) => ({ ...v, outOfTownMove: data.travel }));
        }
      } catch {
        if (!controller.signal.aborted) {
          setRouteError(
            "Could not confirm this route. Select the address again."
          );
        }
      }
    };
    const timer = setTimeout(
      () => {
        void check();
      },
      retry ? 150 : 250
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, retry]);
  const validateCheckoutStep = (
    current: BookingStep,
    draft: BookingFormValues
  ) => {
    if (current === 3 && !ready) {
      return {
        valid: false,
        errors: {
          deliveryStreet:
            (request && routeError) ||
            "Select a matching address and wait for the route check.",
        },
      };
    }
    return validateStep(current, draft);
  };
  const updateField = <K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K]
  ) => {
    // The timing note explains an automatic move; a customer's own pick replaces it.
    if (field === "deliveryDate" || field === "deliveryWindow") {
      setTimingNotice("");
    }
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
    if (merged && step <= 2) {
      if (variant === "B" && plannerStage === "when") {
        const dates = validateStep(2, values);
        if (!dates.valid) {
          setErrors(dates.errors);
          return;
        }
        setErrors({});
        setPlannerStage("what");
        scrollToStepTop();
        return;
      }
      for (const s of [1, 2] as BookingStep[]) {
        const check = validateStep(s, values);
        if (!check.valid) {
          setErrors(check.errors);
          if (variant === "B" && s === 2) {
            setPlannerStage("when");
          }
          return;
        }
      }
      setErrors({});
      setFailure("");
      setStep(3);
      scrollToStepTop();
      return;
    }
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
    if (merged && step <= 3) {
      if (step <= 2 && variant === "B") {
        setPlannerStage("when");
      }
      setStep(1);
      scrollToStepTop();
      return;
    }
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
    if (!ready) {
      setStep(3);
      return;
    }
    if (!taxKnown) {
      return;
    }
    const { city } = route;
    const body = JSON.stringify({
      email: v.email,
      kit: kitFromPackage(v.pkg),
      days: v.rentalDays,
      city,
      startDate: v.deliveryDate,
      deliveryWindow: deliveryWindowCode(v.deliveryWindow),
      deliveryAddress: delivery,
      pickupAddress: pickup,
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
  const stepMeta = merged ? MERGED_STEP_META : STEP_META;
  const shownStep = merged && step <= 2 ? 1 : step;
  const shownIndex = stepMeta.findIndex((m) => m.id === shownStep);
  const currentStepMeta = stepMeta[shownIndex];
  const showPlanner = merged && step <= 2;
  let nextLabel = STEP_META[Math.min(step, 4)].shortLabel;
  if (showPlanner) {
    nextLabel =
      variant === "B" && plannerStage === "when" ? "Choose bins" : "Details";
  }
  const showBack = merged
    ? step > 2 || (variant === "B" && plannerStage === "what")
    : step > 1;
  const ownCta = showPlanner && variant !== "A";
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
          <nav
            className={`wizard-stepper${merged ? " proto-stepper-4" : ""}`}
            aria-label="Booking progress"
          >
            {stepMeta.map((item, index) => {
              const isActive = item.id === shownStep;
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
                    {isDone ? "✓" : index + 1}
                  </span>
                  <span className="wizard-step-label">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <div className="book-panel wizard-active-panel">
            <div className="wizard-panel-head">
              <h2 ref={stepHeadingRef} tabIndex={-1}>
                {shownIndex + 1}. {currentStepMeta.title}
              </h2>
              <span className="wizard-step-counter">
                Step {shownIndex + 1} of {stepMeta.length}
              </span>
            </div>

            {step === 5 && !taxKnown && (
              <div className="wizard-error-banner" role="alert">
                {ready
                  ? "Online checkout is open only where ArkBins has a verified tax rate (Searcy for now). We don't guess tax for other cities, so contact ArkBins to book this address."
                  : "Return to Details to verify your delivery address before checkout."}
              </div>
            )}

            {errorCount > 0 && (
              <div className="wizard-error-banner" role="alert">
                <strong>
                  Please complete {errorCount} required{" "}
                  {errorCount === 1 ? "field" : "fields"} before continuing.
                </strong>
              </div>
            )}

            {showPlanner && variant && (
              <div className="wizard-body">
                <BookPlanner
                  variant={variant}
                  values={values}
                  errors={errors}
                  now={now}
                  pickupDate={pickupDate}
                  deliveryWindowOptions={deliveryWindowOptions}
                  timingNotice={timingNotice}
                  stage={plannerStage}
                  onStage={setPlannerStage}
                  onField={updateField}
                  onContinue={handleNextStep}
                />
              </div>
            )}

            {!merged && step === 1 && (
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
                          {formatCurrency(
                            getPackagePrice(key, values.rentalDays)
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="field-hint">
                  Prices shown are for a {formatRentalLength(values.rentalDays)}{" "}
                  rental. You can change the length on the next step. Every
                  package includes priority scheduling, delivery and pickup, QR
                  bin tracking in ArkBins, and 1 free red-lid donation bin.
                  Extra weeks: {formatCurrency(ADDON_PRICING.extraWeek)} each.
                </p>
              </div>
            )}

            {!merged && step === 2 && (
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
                    value={values.rentalDays}
                    onChange={(e) =>
                      updateField(
                        "rentalDays",
                        Number(e.target.value) as RentalDays
                      )
                    }
                  >
                    {RENTAL_DAYS_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {rentalLengthOptionLabel(values.pkg, d)}
                      </option>
                    ))}
                  </select>
                </div>

                <RentalCalendar
                  deliveryDate={values.deliveryDate}
                  rentalDays={values.rentalDays}
                  now={now}
                  onSelectDeliveryDate={(iso) =>
                    updateField("deliveryDate", iso)
                  }
                />
                {errors.deliveryDate && (
                  <p className="field-error" style={{ marginTop: 8 }}>
                    {errors.deliveryDate}
                  </p>
                )}
                {timingNotice && (
                  <output className="field-hint">{timingNotice}</output>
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
                      {deliveryWindowOptions.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                    {errors.deliveryWindow && (
                      <p className="field-error">{errors.deliveryWindow}</p>
                    )}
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
                  {rentalLengthHint(values.rentalDays)}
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

                <div
                  className="field-grid-2 contact-fields"
                  style={{ marginBottom: 16 }}
                >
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
                  streetLabel="Delivery address"
                  streetPlaceholder="Street and city or ZIP"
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
                      address.
                    </span>
                  </span>
                </label>

                {!values.samePickupAddress && (
                  <div className="sub-address-block">
                    <AddressAutocompleteInput
                      prefix="pickup"
                      streetLabel="Pickup address"
                      streetPlaceholder="Street and city or ZIP"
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
                  </div>
                )}
                <p aria-live="polite">
                  {ready
                    ? (pickup
                        ? `${route.miles.toFixed(1)} driving miles. `
                        : "") +
                      (route.travel
                        ? `${formatPriceCompact(ADDON_PRICING.outOfTownMove)} pickup fee included for routes over ${LONG_DISTANCE_FREE_MILES} miles.`
                        : "No long-distance fee.")
                    : (request && routeError) ||
                      (request
                        ? "Checking driving distance…"
                        : "Select an address from the suggestions.")}
                </p>
                {routeError && request && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setRetry((x) => x + 1)}
                  >
                    Retry address check
                  </button>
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

                  {values.outOfTownMove && (
                    <p>
                      Long-distance pickup ·{" "}
                      {formatPriceCompact(ADDON_PRICING.outOfTownMove)} included
                    </p>
                  )}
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
                  <span>Confirm the final amount at checkout.</span>
                </div>
              </div>
            )}

            {step === 5 && <TestCardNotice />}

            {step === 5 && (
              <BookingReviewStep
                values={values}
                orderLabel={formatOrderLabel(
                  activePkg,
                  totalBins,
                  totalDollies,
                  totalDonationBins
                )}
                dueLabel={
                  taxKnown ? `Due today ${due}` : `${due} before Arkansas tax`
                }
                pickupDate={pickupDate}
                deposit={REFUNDABLE_DEPOSIT}
                errors={errors}
                onAcceptChange={(accepted) =>
                  updateField("acceptedPolicy", accepted)
                }
                onSignatureChange={(signature) =>
                  updateField("eSignature", signature)
                }
                onEditStep={(target) => {
                  handleStepJump(target);
                  scrollToStepTop();
                }}
              />
            )}

            <div
              className={`wizard-nav-row${ownCta ? " proto-nav-back-only" : ""}`}
            >
              {showBack ? (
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
                  Continue to {nextLabel} →
                </button>
              ) : (
                <button
                  key="wizard-submit-payment-btn"
                  type="submit"
                  disabled={!canCheckout}
                  className="btn btn-primary btn-lg"
                >
                  Continue to checkout →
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
            <strong>{taxLabel}</strong>
          </div>

          {REFUNDABLE_DEPOSIT > 0 && (
            <div className="summary-line">
              <span>Refundable deposit (held separately)</span>
              <strong>{formatCurrency(REFUNDABLE_DEPOSIT)}</strong>
            </div>
          )}

          <div className="summary-total">
            <span>{taxKnown ? "Due today" : "Before tax"}</span>
            <strong>{due}</strong>
          </div>

          {taxKnown && (
            <p className="summary-stripe-note">
              Estimated total. Confirm the final amount at checkout.
            </p>
          )}

          {step < 5 && (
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
          )}

          {step < 5 && values.deliveryStreet && values.deliveryCity && (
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
                <strong>{taxLabel}</strong>
              </div>
              {REFUNDABLE_DEPOSIT > 0 && (
                <div className="summary-line">
                  <span>Refundable deposit (held separately)</span>
                  <strong>{formatCurrency(REFUNDABLE_DEPOSIT)}</strong>
                </div>
              )}
              {step < 5 && (
                <div className="summary-line">
                  <span>Drop-off → Pickup</span>
                  <strong>
                    {formatReadableDate(values.deliveryDate)} →{" "}
                    {formatReadableDate(pickupDate)}
                  </strong>
                </div>
              )}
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
                {totalBins} bins · {formatRentalLength(values.rentalDays)}
              </span>
              <strong>
                {due}
                {!taxKnown && " before tax"} {mobileSummaryOpen ? "▾" : "▴"}
              </strong>
            </button>
            {step < 5 ? (
              <button
                key="dock-next-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleNextStep}
              >
                {nextLabel} →
              </button>
            ) : (
              <button
                key="dock-pay-btn"
                type="submit"
                disabled={!canCheckout}
                className="btn btn-primary"
              >
                Continue to checkout →
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
