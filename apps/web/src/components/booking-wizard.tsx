import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";

import { cityState } from "../lib/address-format";
import { formatFullAddressLine } from "../lib/address-lookup";
import { request as apiRequest } from "../lib/api-request";
import { authClient } from "../lib/auth-client";
import {
  addDaysToIsoDate,
  clearBookingDraft,
  deliveryWindowCode,
  getAvailableDeliveryWindows,
  getMaxDeliveryDate,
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
  DeliveryWindow,
  FieldErrors,
  SavedAddress,
} from "../lib/booking-validation";
import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  REFUNDABLE_DEPOSIT,
  formatPriceCompact,
  formatRentalLength,
} from "../lib/bundles";
import type { PackageKey, RentalDays } from "../lib/bundles";
import { kitFromPackage } from "../lib/guest-booking";
import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  gearFor,
  helperCountLabel,
  helperLaborTotal,
  helperLine,
  helperMinHours,
  helperRecommendationFor,
  packageShortName,
  shortWindowLabel,
} from "../lib/packing-help";
import type { HelperDayMode } from "../lib/packing-help";
import { calculateOrderPricing, formatCurrency } from "../lib/tax";
import { useNow } from "../lib/use-now";
import { AddressAutocompleteInput } from "./address-autocomplete-input";
import { BookPlanner } from "./book-planner";
import type { PlannerSection } from "./book-planner";
import { BookingReviewStep, helperWhenText } from "./booking-review-step";
import { TestCardNotice } from "./test-card-notice";
import { TurnstileWidget } from "./turnstile-widget";

// Validation keeps five internal steps (1 package, 2 dates, 3 details, 4 extras,
// 5 sign & pay). The customer sees four: package and dates share one planner step.
// dockLabel is the one-word label the mobile bar's right button uses to reach
// that step ("Pay" on the last step submits instead).
const STEP_META: {
  id: BookingStep;
  shortLabel: string;
  dockLabel: string;
  title: string;
}[] = [
  {
    id: 1,
    shortLabel: "Bins & dates",
    dockLabel: "Bins",
    title: "Choose bins & dates",
  },
  {
    id: 3,
    shortLabel: "Details",
    dockLabel: "Details",
    title: "Where should we deliver?",
  },
  {
    id: 4,
    shortLabel: "Extras",
    dockLabel: "Extras",
    title: "Optional add-ons",
  },
  {
    id: 5,
    shortLabel: "Sign & Pay",
    dockLabel: "Sign",
    title: "Review & sign agreement",
  },
];

const SCHEDULE_FIELDS = new Set<keyof BookingFormValues>([
  "deliveryDate",
  "deliveryWindow",
  "pkg",
  "rentalDays",
]);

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
  helperOtherDate: "xh-date",
  helperOtherWindow: "xh-win",
  // Steppers clamp crew/hours today; these targets guard future free-form inputs.
  helperCrew: "xh-crew",
  helperHours: "xh-hours",
};

interface BookingWizardProps {
  initialPackage?: PackageKey;
  initialRentalDays?: RentalDays;
  initialStep?: BookingStep;
  /** Pre-enable Packing & Loading Help (e.g. from the homepage #helpers CTA). */
  initialHelpers?: boolean;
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

const buildInitialTouched = (
  initialPackage?: PackageKey,
  initialRentalDays?: RentalDays,
  initialStep?: BookingStep
): Set<PlannerSection> => {
  if ((initialStep ?? 1) >= 3) {
    return new Set<PlannerSection>([1, 2, 3, 4]);
  }
  const next = new Set<PlannerSection>();
  if (initialRentalDays !== undefined || initialStep === 2) {
    next.add(1);
  }
  if (initialPackage !== undefined) {
    next.add(2);
  }
  return next;
};

const buildInitialOpen = (
  initialPackage?: PackageKey,
  initialRentalDays?: RentalDays,
  initialStep?: BookingStep
): PlannerSection => {
  if (initialStep === 2 && initialPackage) {
    return 3;
  }
  if (initialRentalDays !== undefined && !initialPackage) {
    return 2;
  }
  return 1;
};

const routeStatusText = (input: {
  request: string;
  ready: boolean;
  route?: { travel: boolean; miles: number };
  routeError: string;
}): string => {
  if (!input.request || input.routeError) {
    return "";
  }
  if (!input.ready || !input.route) {
    return "Checking address…";
  }
  // Inside the free range there is nothing to tell the customer.
  if (!input.route.travel) {
    return "";
  }
  return `${input.route.miles.toFixed(1)} mi from Searcy for the farthest stop · +${formatPriceCompact(ADDON_PRICING.outOfTownMove)} distance fee (over ${LONG_DISTANCE_FREE_MILES} mi)`;
};

// oxlint-disable-next-line complexity -- keep all five existing wizard panels in the same form.
export const BookingWizard = ({
  initialPackage,
  initialRentalDays,
  initialStep,
  initialHelpers = false,
  embeddedInDashboard = false,
}: BookingWizardProps) => {
  const formTopRef = useRef<HTMLDivElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const skipProfilePrefill = useRef(false);

  const session = authClient.useSession().data?.user;
  const [token, setToken] = useState("");
  const [reset, setReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const attempt = useRef({ body: "", key: "" });
  const [step, setStep] = useState<BookingStep>(initialStep ?? 1);
  const [plannerOpen, setPlannerOpen] = useState<PlannerSection>(() =>
    buildInitialOpen(initialPackage, initialRentalDays, initialStep)
  );
  const [plannerTouched, setPlannerTouched] = useState<Set<PlannerSection>>(
    () => buildInitialTouched(initialPackage, initialRentalDays, initialStep)
  );
  const [plannerPrompt, setPlannerPrompt] = useState("");
  const [values, setValues] = useState<BookingFormValues>(() =>
    createInitialBookingValues(
      initialPackage,
      initialRentalDays,
      initialHelpers
    )
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  // A signed-in customer's saved address fills the blank contact fields once.
  const sessionId = session?.id;
  useEffect(() => {
    if (!sessionId || skipProfilePrefill.current) {
      return;
    }
    let active = true;
    apiRequest<{ profile?: SavedAddress }>("/me/profile")
      .then((r) => {
        if (active && !skipProfilePrefill.current && r.ok && r.body.profile) {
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
    setValues((prev) => {
      const next = { ...prev, ...timingPatch };
      if (
        next.helperDay === "other" &&
        next.helperOtherDate < next.deliveryDate
      ) {
        next.helperOtherDate = next.deliveryDate;
      }
      return next;
    });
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
  const helperWindowOptions = getAvailableDeliveryWindows(
    values.helperOtherDate,
    now
  );
  const helperWindowValue = helperWindowOptions.includes(
    values.helperOtherWindow
  )
    ? values.helperOtherWindow
    : (helperWindowOptions[0] ?? values.helperOtherWindow);
  // Keep the stored helper window in step with what the select shows. An elapsed
  // window (or a draft restored after its start time) otherwise leaves the select
  // displaying an open window while validation still rejects the stale one.
  if (
    values.helperOn &&
    values.helperDay === "other" &&
    helperWindowOptions.length > 0 &&
    helperWindowValue !== values.helperOtherWindow
  ) {
    setValues((prev) =>
      prev.helperDay === "other" && prev.helperOtherWindow !== helperWindowValue
        ? { ...prev, helperOtherWindow: helperWindowValue }
        : prev
    );
    setErrors((prev) =>
      prev.helperOtherWindow ? { ...prev, helperOtherWindow: undefined } : prev
    );
  }
  const furthestValidStep = useMemo(
    () => getFurthestValidStep(values),
    [values]
  );
  const binsConfirmed = plannerTouched.has(2);
  const dateConfirmed = plannerTouched.has(3);
  const plannerReady =
    plannerTouched.has(1) && plannerTouched.has(2) && plannerTouched.has(3);
  const effectiveFurthestStep: BookingStep = plannerReady
    ? furthestValidStep
    : 1;
  const hasProgress =
    plannerTouched.size > 0 ||
    step > 1 ||
    Boolean(
      values.fullName ||
        values.email ||
        values.phone ||
        values.deliveryStreet ||
        values.pickupStreet ||
        values.notes ||
        values.helperOn ||
        values.extraTenBins ||
        values.extraDollies ||
        values.blanketPacks ||
        values.donationBins > 1
    );
  const activePkg = MOVE_PACKAGES[values.pkg];
  const pickupDate = addDaysToIsoDate(values.deliveryDate, values.rentalDays);
  const { bins: totalBins } = gearFor(values);
  const helperRec = helperRecommendationFor(values.pkg);
  const helperMin = helperMinHours(values.helperCrew);
  const helperTotalDollars = helperLaborTotal(
    true,
    values.helperCrew,
    values.helperHours
  );
  const labor = helperLaborTotal(
    values.helperOn,
    values.helperCrew,
    values.helperHours
  );
  const helperPlanSuffix = values.helperEdited
    ? ""
    : ` for ${packageShortName(values.pkg)}`;
  // Off-state preview must show the selection toggleHelper will restore.
  const helperPreviewCrew = values.helperEdited
    ? values.helperCrew
    : helperRec.crew;
  const helperPreviewHours = values.helperEdited
    ? values.helperHours
    : helperRec.hours;
  const helperPriceLabel = values.helperOn
    ? `+${formatPriceCompact(helperTotalDollars)}${helperPlanSuffix} · ${helperCountLabel(values.helperCrew)} × ${values.helperHours} hrs`
    : `+${formatPriceCompact(helperLaborTotal(true, helperPreviewCrew, helperPreviewHours))} for ${packageShortName(values.pkg)} · ${helperCountLabel(helperPreviewCrew)} × ${helperPreviewHours} hrs`;
  const [helperOpen, setHelperOpen] = useState(true);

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
  const deliveryKey = values.deliveryAddressVerified
    ? formatFullAddressLine({
        street: values.deliveryStreet,
        city: values.deliveryCity,
        zip: values.deliveryZip,
      })
    : "";
  const request =
    values.deliveryAddressVerified &&
    (values.samePickupAddress || values.pickupAddressVerified)
      ? JSON.stringify({
          delivery: deliveryKey,
          pickup: values.samePickupAddress
            ? undefined
            : formatFullAddressLine({
                street: values.pickupStreet,
                city: values.pickupCity,
                zip: values.pickupZip,
              }),
        })
      : "";
  const [route, setRoute] = useState<{
    request: string;
    travel: boolean;
    miles: number;
    city: string;
  }>();
  const [validatedDelivery, setValidatedDelivery] = useState("");
  const [retry, setRetry] = useState(0);
  const [routeError, setRouteError] = useState("");
  const dropoffValidated = Boolean(
    values.deliveryAddressVerified &&
      deliveryKey &&
      (validatedDelivery === deliveryKey ||
        (!values.samePickupAddress && values.pickupAddressVerified))
  );
  const ready =
    !routeError &&
    route &&
    request === route.request &&
    route.travel === values.outOfTownMove;
  // Stripe Tax works out the tax for the customer's address at checkout, so checkout is
  // open for any address that passes the route check.
  const canCheckout = Boolean(ready) && !busy;
  const pricing = calculateOrderPricing({
    pkg: values.pkg,
    rentalDays: values.rentalDays,
    city: values.deliveryCity || "Little Rock",
    extraTenBins: values.extraTenBins,
    extraDollies: values.extraDollies,
    blanketPacks: values.blanketPacks,
    donationBins: values.donationBins,
    outOfTownMove: Boolean(ready && route.travel),
  });

  const preTaxTotal = pricing.taxableSubtotal + labor;
  const due = formatCurrency(preTaxTotal);
  const taxLabel = "Added at checkout";
  const taxRowLabel = "Tax";
  const routeStatus = routeStatusText({
    request,
    ready: Boolean(ready && route),
    route,
    routeError,
  });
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
          if (!controller.signal.aborted) {
            setRouteError("Couldn’t verify that address. Please try again.");
          }
          return;
        }
        const data = z
          .object({
            travel: z.boolean(),
            miles: z.number().nonnegative(),
            city: z.string().min(1),
          })
          .parse(await r.json());
        if (!controller.signal.aborted) {
          const parsedRequest = JSON.parse(request) as { delivery: string };
          setValidatedDelivery(parsedRequest.delivery);
          setRoute({ ...data, request });
          setValues((v) => ({ ...v, outOfTownMove: data.travel }));
        }
      } catch {
        if (!controller.signal.aborted) {
          setRouteError("Couldn’t verify that address. Please try again.");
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
    const base = validateStep(current, draft);
    if (!base.valid) {
      return base;
    }
    if (current === 3 && !ready) {
      if (request && routeError) {
        window.requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>("#routeErrorBanner")
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        return { valid: false, errors: {} };
      }
      return {
        valid: false,
        errors: {
          [!draft.samePickupAddress ? "pickupStreet" : "deliveryStreet"]:
            "Still verifying your address—try again in a moment.",
        },
      };
    }
    return base;
  };
  const updateField = <K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K]
  ) => {
    // The timing note explains an automatic move; a customer's own pick replaces it.
    if (field === "deliveryDate" || field === "deliveryWindow") {
      setTimingNotice("");
    }
    // A checkout refusal (for example, a full day) is about the old choice.
    if (SCHEDULE_FIELDS.has(field)) {
      setFailure("");
    }
    const availableHelperWindows =
      field === "helperOtherDate" &&
      typeof value === "string" &&
      values.helperDay === "other"
        ? getAvailableDeliveryWindows(value, now)
        : null;
    const adjustsHelperWindow = Boolean(
      availableHelperWindows?.length &&
      !availableHelperWindows.includes(values.helperOtherWindow)
    );
    setValues((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "donationBins") {
        next.includeDonationTote = Number(value) > 0;
      }
      if (field === "pkg" && !prev.helperEdited) {
        const rec = helperRecommendationFor(value as PackageKey);
        next.helperCrew = rec.crew;
        next.helperHours = rec.hours;
      }
      if (
        field === "deliveryDate" &&
        typeof value === "string" &&
        next.helperDay === "other" &&
        next.helperOtherDate < value
      ) {
        next.helperOtherDate = value;
      }
      if (
        availableHelperWindows &&
        typeof value === "string" &&
        next.helperDay === "other"
      ) {
        const [firstOpenWindow] = availableHelperWindows;
        if (
          firstOpenWindow &&
          !availableHelperWindows.includes(next.helperOtherWindow)
        ) {
          next.helperOtherWindow = firstOpenWindow;
        }
      }
      return next;
    });
    setErrors((prev) => {
      if (!prev[field] && !(adjustsHelperWindow && prev.helperOtherWindow)) {
        return prev;
      }
      return {
        ...prev,
        [field]: undefined,
        ...(adjustsHelperWindow ? { helperOtherWindow: undefined } : {}),
      };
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

  const stepHelperCrew = (delta: number) => {
    setValues((prev) => {
      const rec = helperRecommendationFor(prev.pkg);
      const crew = Math.max(
        HELPER_MIN_CREW,
        Math.min(HELPER_MAX_CREW, prev.helperCrew + delta)
      );
      const hours = Math.max(
        helperMinHours(crew),
        Math.min(HELPER_MAX_HOURS, prev.helperHours)
      );
      return {
        ...prev,
        helperCrew: crew,
        helperHours: hours,
        helperEdited: !(crew === rec.crew && hours === rec.hours),
        helperQueued: false,
      };
    });
    setErrors((prev) => ({
      ...prev,
      helperCrew: undefined,
      helperHours: undefined,
    }));
  };

  const stepHelperHours = (delta: number) => {
    setValues((prev) => {
      const rec = helperRecommendationFor(prev.pkg);
      const hours = Math.max(
        helperMinHours(prev.helperCrew),
        Math.min(HELPER_MAX_HOURS, prev.helperHours + delta)
      );
      return {
        ...prev,
        helperHours: hours,
        helperEdited: !(prev.helperCrew === rec.crew && hours === rec.hours),
        helperQueued: false,
      };
    });
    setErrors((prev) => ({ ...prev, helperHours: undefined }));
  };

  const toggleHelper = () => {
    setHelperOpen(!values.helperOn);
    setValues((prev) => {
      if (prev.helperOn) {
        return { ...prev, helperOn: false, helperQueued: false };
      }
      const rec = helperRecommendationFor(prev.pkg);
      const crew = prev.helperEdited ? prev.helperCrew : rec.crew;
      const hours = prev.helperEdited ? prev.helperHours : rec.hours;
      return {
        ...prev,
        helperOn: true,
        helperCrew: crew,
        helperHours: Math.max(helperMinHours(crew), hours),
        helperQueued: false,
      };
    });
    setErrors((prev) => ({
      ...prev,
      helperCrew: undefined,
      helperHours: undefined,
      helperOtherDate: undefined,
      helperOtherWindow: undefined,
    }));
  };

  const resetHelper = () => {
    setValues((prev) => {
      const rec = helperRecommendationFor(prev.pkg);
      return {
        ...prev,
        helperCrew: rec.crew,
        helperHours: rec.hours,
        helperEdited: false,
        helperQueued: false,
      };
    });
    setErrors((prev) => ({
      ...prev,
      helperCrew: undefined,
      helperHours: undefined,
    }));
  };

  const setHelperDay = (day: HelperDayMode) => {
    setValues((prev) => {
      if (day === "same") {
        return { ...prev, helperDay: "same", helperQueued: false };
      }
      let otherDate = prev.helperOtherDate;
      if (otherDate < prev.deliveryDate) {
        const maxDate = getMaxDeliveryDate(now);
        otherDate =
          prev.deliveryDate < maxDate
            ? addDaysToIsoDate(prev.deliveryDate, 1)
            : prev.deliveryDate;
      }
      const available = getAvailableDeliveryWindows(otherDate, now);
      const helperOtherWindow = available.includes(prev.helperOtherWindow)
        ? prev.helperOtherWindow
        : (available[0] ?? prev.helperOtherWindow);
      return {
        ...prev,
        helperDay: "other",
        helperOtherDate: otherDate,
        helperOtherWindow,
        helperQueued: false,
      };
    });
    setErrors((prev) => ({
      ...prev,
      helperDay: undefined,
      helperOtherDate: undefined,
      helperOtherWindow: undefined,
    }));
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

  const handleClearForm = () => {
    skipProfilePrefill.current = true;
    clearBookingDraft();
    setValues(createInitialBookingValues());
    setStep(1);
    setPlannerOpen(1);
    setPlannerTouched(new Set());
    setPlannerPrompt("");
    setErrors({});
    setRoute(undefined);
    setValidatedDelivery("");
    setRouteError("");
    setFailure("");
    setTimingNotice("");
    setHelperOpen(true);
    setMobileSummaryOpen(false);
    attempt.current = { body: "", key: "" };
    scrollToStepTop();
  };

  const handleNextStep = () => {
    // The planner covers package (1) and dates (2): require explicit choices before Details.
    if (step <= 2) {
      if (!plannerTouched.has(1)) {
        setPlannerOpen(1);
        setPlannerPrompt("Choose a rental length to continue.");
        return;
      }
      if (!plannerTouched.has(2)) {
        setPlannerOpen(2);
        setPlannerPrompt("Choose a bin package to continue.");
        return;
      }
      if (!plannerTouched.has(3)) {
        setPlannerOpen(3);
        setPlannerPrompt("Tap a delivery date on the calendar.");
        return;
      }
      setPlannerPrompt("");
      setPlannerTouched((prev) => new Set(prev).add(4));
      for (const s of [1, 2] as BookingStep[]) {
        const check = validateStep(s, values);
        if (!check.valid) {
          setErrors(check.errors);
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
    if (next === 4) {
      setValues((prev) =>
        prev.helperQueued ? { ...prev, helperQueued: false } : prev
      );
    }
    setStep(next);
    scrollToStepTop();
  };

  const handlePrevStep = () => {
    setErrors({});
    // Details returns to the planner (internal steps 1 and 2 share one screen).
    if (step === 3) {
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
    if (target > 2 && !plannerReady) {
      handleNextStep();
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
    if (target >= 4 && step < 4) {
      setValues((prev) =>
        prev.helperQueued ? { ...prev, helperQueued: false } : prev
      );
    }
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
      // Out of stock for those dates: send the customer back to the calendar.
      if (
        typeof data.code === "string" &&
        data.code.startsWith("insufficient_")
      ) {
        setStep(1);
      }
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
      ...(v.helpers ? { helpers: v.helpers } : {}),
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
  const showPlanner = step <= 2;
  const shownStep = showPlanner ? 1 : step;
  const shownIndex = STEP_META.findIndex((m) => m.id === shownStep);
  const currentStepMeta = STEP_META[shownIndex];
  const nextMeta = STEP_META[Math.min(shownIndex + 1, STEP_META.length - 1)];
  const nextLabel = nextMeta.shortLabel;
  const dockNextLabel = nextMeta.dockLabel;
  const nextButtonLabel =
    showPlanner && !plannerReady ? "Continue →" : `Continue to ${nextLabel} →`;
  const dockButtonLabel =
    showPlanner && !plannerReady ? "Next →" : `${dockNextLabel} →`;
  const showBack = !showPlanner;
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
            {STEP_META.map((item, index) => {
              const isActive = item.id === shownStep;
              const isDone =
                item.id < shownStep && item.id < effectiveFurthestStep;
              const canJump = item.id <= effectiveFurthestStep;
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
              <div className="wizard-panel-meta">
                {hasProgress && (
                  <button
                    type="button"
                    className="wizard-clear-btn"
                    onClick={handleClearForm}
                  >
                    Clear form
                  </button>
                )}
                <span className="wizard-step-counter">
                  Step {shownIndex + 1} of {STEP_META.length}
                </span>
              </div>
            </div>

            {step === 5 && !ready && (
              <div className="wizard-error-banner" role="alert">
                Return to Details to verify your delivery address before
                checkout.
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

            {showPlanner && (
              <div className="wizard-body">
                {values.helperQueued && values.helperOn && (
                  <output className="field-hint">
                    Packing &amp; Loading Help is queued. Review or change it in
                    the Extras step.
                  </output>
                )}
                <BookPlanner
                  values={values}
                  errors={errors}
                  now={now}
                  pickupDate={pickupDate}
                  deliveryWindowOptions={deliveryWindowOptions}
                  timingNotice={timingNotice}
                  openSection={plannerOpen}
                  touchedSections={plannerTouched}
                  prompt={plannerPrompt}
                  onOpenSection={(section) => {
                    setPlannerPrompt("");
                    setPlannerOpen(section);
                  }}
                  onCompleteSection={(section, next) => {
                    setPlannerPrompt("");
                    setPlannerTouched((prev) => new Set(prev).add(section));
                    if (next) {
                      setPlannerOpen(next);
                    }
                  }}
                  onField={updateField}
                />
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
                  streetLabel="Drop-off address"
                  streetPlaceholder="Street and city or ZIP"
                  street={values.deliveryStreet}
                  unit={values.deliveryUnit}
                  city={values.deliveryCity}
                  zip={values.deliveryZip}
                  verified={values.deliveryAddressVerified}
                  streetError={errors.deliveryStreet}
                  cityError={errors.deliveryCity}
                  zipError={errors.deliveryZip}
                  onChange={(patch) => {
                    const deliveryChanged =
                      patch.verified === false || patch.street !== undefined;
                    if (deliveryChanged) {
                      setRouteError("");
                      setValidatedDelivery("");
                    }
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
                    });
                    if (deliveryChanged) {
                      setErrors((prev) => ({
                        ...prev,
                        pickupStreet: undefined,
                        pickupCity: undefined,
                        pickupZip: undefined,
                      }));
                    }
                  }}
                />

                {dropoffValidated && (
                  <>
                    <label
                      className="checkbox-row"
                      style={{ marginTop: 16, marginBottom: 14 }}
                    >
                      <input
                        type="checkbox"
                        checked={values.samePickupAddress}
                        onChange={(e) => {
                          setRouteError("");
                          updateField("samePickupAddress", e.target.checked);
                          setErrors((prev) => ({
                            ...prev,
                            pickupStreet: undefined,
                            pickupCity: undefined,
                            pickupZip: undefined,
                          }));
                        }}
                      />
                      <span>
                        <strong>
                          Pick up empty bins from the drop-off address
                        </strong>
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
                          onChange={(patch) => {
                            if (
                              patch.verified === false ||
                              patch.street !== undefined
                            ) {
                              setRouteError("");
                            }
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
                            });
                          }}
                        />
                      </div>
                    )}
                  </>
                )}

                <p
                  id="routeStatus"
                  className="route-status"
                  aria-live="polite"
                  hidden={!routeStatus}
                >
                  {routeStatus}
                </p>
                {routeError && request && (
                  <div id="routeErrorBanner" className="route-err-banner">
                    <output className="route-err">{routeError}</output>
                    <button
                      type="button"
                      className="route-retry"
                      onClick={() => setRetry((x) => x + 1)}
                    >
                      Try again
                    </button>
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
                  <div className={`extra-help${values.helperOn ? " on" : ""}`}>
                    <div className="xh-top">
                      <strong>Packing &amp; Loading Help</strong>
                      <button
                        type="button"
                        className="xh-switch"
                        role="switch"
                        aria-checked={values.helperOn}
                        aria-label="Add Packing and Loading Help"
                        onClick={toggleHelper}
                      />
                    </div>
                    <span className="xh-sub">
                      Labor only · Available nationwide: pack your home and load
                      bins &amp; furniture into your vehicle. No truck.
                    </span>
                    <div className="xh-price">
                      <span>{helperPriceLabel}</span>
                      {values.helperOn && (
                        <span className="xh-when">
                          {helperWhenText(values)}
                        </span>
                      )}
                    </div>
                    {values.helperOn && (
                      <button
                        type="button"
                        className="yb-edit"
                        aria-expanded={helperOpen}
                        aria-controls="helper-plan"
                        onClick={() => setHelperOpen((open) => !open)}
                      >
                        {helperOpen
                          ? "Hide helper details"
                          : "Edit helper details"}
                      </button>
                    )}
                    {values.helperOn && (
                      <div
                        id="helper-plan"
                        className="xh-body"
                        hidden={
                          !helperOpen &&
                          !errors.helperOtherDate &&
                          !errors.helperOtherWindow &&
                          !errors.helperCrew &&
                          !errors.helperHours
                        }
                      >
                        <div className="xh-cells">
                          <div className="xh-cell" id="xh-crew" tabIndex={-1}>
                            <span>Helpers</span>
                            <div className="stepper-ctrl">
                              <button
                                type="button"
                                aria-label="Fewer helpers"
                                disabled={values.helperCrew <= HELPER_MIN_CREW}
                                onClick={() => stepHelperCrew(-1)}
                              >
                                −
                              </button>
                              <span>{values.helperCrew}</span>
                              <button
                                type="button"
                                aria-label="More helpers"
                                disabled={values.helperCrew >= HELPER_MAX_CREW}
                                onClick={() => stepHelperCrew(1)}
                              >
                                +
                              </button>
                            </div>
                            {/* Guard: steppers clamp crew/hours today. */}
                            {errors.helperCrew && (
                              <p className="field-error">{errors.helperCrew}</p>
                            )}
                          </div>
                          <div className="xh-cell" id="xh-hours" tabIndex={-1}>
                            <span>Hours</span>
                            <div className="stepper-ctrl">
                              <button
                                type="button"
                                aria-label="Fewer hours"
                                disabled={values.helperHours <= helperMin}
                                onClick={() => stepHelperHours(-1)}
                              >
                                −
                              </button>
                              <span>{values.helperHours}</span>
                              <button
                                type="button"
                                aria-label="More hours"
                                disabled={
                                  values.helperHours >= HELPER_MAX_HOURS
                                }
                                onClick={() => stepHelperHours(1)}
                              >
                                +
                              </button>
                            </div>
                            {errors.helperHours && (
                              <p className="field-error">
                                {errors.helperHours}
                              </p>
                            )}
                          </div>
                        </div>
                        <p className="xh-sum">
                          <strong>
                            {helperLine(values.helperCrew, values.helperHours)}{" "}
                            = {formatCurrency(labor)}
                          </strong>{" "}
                          · Recommended for {packageShortName(values.pkg)}
                          {values.helperEdited && (
                            <button
                              type="button"
                              className="linkbtn"
                              onClick={resetHelper}
                            >
                              Reset
                            </button>
                          )}
                        </p>
                        <fieldset className="xh-days">
                          <legend className="visually-hidden">
                            Helper day
                          </legend>
                          <button
                            type="button"
                            className="xh-day"
                            aria-pressed={values.helperDay === "same"}
                            onClick={() => setHelperDay("same")}
                          >
                            Same day as drop-off
                            <small>
                              {formatReadableDate(values.deliveryDate)}
                            </small>
                          </button>
                          <button
                            type="button"
                            className="xh-day"
                            aria-pressed={values.helperDay === "other"}
                            onClick={() => setHelperDay("other")}
                          >
                            Pick another day
                            <small>Choose date &amp; time</small>
                          </button>
                        </fieldset>
                        {values.helperDay === "other" && (
                          <div className="xh-other">
                            <div className="field-group">
                              <label htmlFor="xh-date">Day</label>
                              <input
                                id="xh-date"
                                type="date"
                                min={values.deliveryDate}
                                max={getMaxDeliveryDate(now)}
                                value={values.helperOtherDate}
                                aria-invalid={Boolean(errors.helperOtherDate)}
                                onChange={(e) =>
                                  updateField("helperOtherDate", e.target.value)
                                }
                              />
                              {errors.helperOtherDate && (
                                <p className="field-error">
                                  {errors.helperOtherDate}
                                </p>
                              )}
                            </div>
                            <div className="field-group">
                              <label htmlFor="xh-win">Arrival window</label>
                              <select
                                id="xh-win"
                                value={helperWindowValue}
                                aria-invalid={Boolean(errors.helperOtherWindow)}
                                onChange={(e) =>
                                  updateField(
                                    "helperOtherWindow",
                                    e.target.value as DeliveryWindow
                                  )
                                }
                              >
                                {helperWindowOptions.length === 0 && (
                                  <option value={helperWindowValue}>
                                    No windows left — choose a later day
                                  </option>
                                )}
                                {helperWindowOptions.map((label) => (
                                  <option key={label} value={label}>
                                    {shortWindowLabel(label)}
                                  </option>
                                ))}
                              </select>
                              {errors.helperOtherWindow && (
                                <p className="field-error">
                                  {errors.helperOtherWindow}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                        <p className="xh-note">
                          You bring and drive the SUV, truck, or container.
                          Helpers bring hands only.
                        </p>
                        <button
                          type="button"
                          className="btn btn-outline-clean xh-done"
                          onClick={() => setHelperOpen(false)}
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </div>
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
                </div>
              </div>
            )}

            {step === 5 && <TestCardNotice />}

            {step === 5 && (
              <BookingReviewStep
                values={values}
                pickupDate={pickupDate}
                due={preTaxTotal}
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

            <div className="wizard-nav-row">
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
                  {nextButtonLabel}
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

          {!binsConfirmed ? (
            <p className="summary-empty-state">
              Choose your rental length and bin package to see your price.
            </p>
          ) : (
            <>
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
                {values.helperOn && (
                  <div className="summary-line itemized sum-labor">
                    <div>
                      <span className="summary-item-title">
                        Packing &amp; Loading Help
                      </span>
                      <span className="summary-item-sub">
                        {helperLine(values.helperCrew, values.helperHours)} ·{" "}
                        {helperWhenText(values)}
                      </span>
                    </div>
                    <strong>{formatCurrency(labor)}</strong>
                  </div>
                )}
              </div>

              <div className="summary-divider" />

              <div className="summary-line">
                <span>{taxRowLabel}</span>
                <strong>{taxLabel}</strong>
              </div>

              {REFUNDABLE_DEPOSIT > 0 && (
                <div className="summary-line">
                  <span>Refundable deposit (held separately)</span>
                  <strong>{formatCurrency(REFUNDABLE_DEPOSIT)}</strong>
                </div>
              )}

              <div className="summary-total">
                <span>Subtotal</span>
                <strong>{due}</strong>
              </div>

              {step < 5 && dateConfirmed && (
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
                    {values.deliveryUnit ? `, ${values.deliveryUnit}` : ""}
                    {values.deliveryAddressVerified
                      ? ` · ${cityState(values.deliveryCity)} ${values.deliveryZip}`
                      : ""}
                  </strong>
                </div>
              )}
            </>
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
              {!binsConfirmed ? (
                <p className="summary-empty-state">
                  Choose your rental length and bin package to see your price.
                </p>
              ) : (
                <>
                  <div className="summary-itemized-list">
                    {pricing.lineItems.map((line) => (
                      <div key={line.id} className="summary-line itemized">
                        <div>
                          <span className="summary-item-title">
                            {line.label}
                          </span>
                          {line.detail && (
                            <span className="summary-item-sub">
                              {line.detail}
                            </span>
                          )}
                        </div>
                        <strong>
                          {line.isFree ? "Free" : formatCurrency(line.amount)}
                        </strong>
                      </div>
                    ))}
                    {values.helperOn && (
                      <div className="summary-line itemized sum-labor">
                        <div>
                          <span className="summary-item-title">
                            Packing &amp; Loading Help
                          </span>
                          <span className="summary-item-sub">
                            {helperLine(values.helperCrew, values.helperHours)}{" "}
                            · {helperWhenText(values)}
                          </span>
                        </div>
                        <strong>{formatCurrency(labor)}</strong>
                      </div>
                    )}
                  </div>
                  <div className="summary-divider" />
                  <div className="summary-line">
                    <span>{taxRowLabel}</span>
                    <strong>{taxLabel}</strong>
                  </div>
                  {REFUNDABLE_DEPOSIT > 0 && (
                    <div className="summary-line">
                      <span>Refundable deposit (held separately)</span>
                      <strong>{formatCurrency(REFUNDABLE_DEPOSIT)}</strong>
                    </div>
                  )}
                  {step < 5 && dateConfirmed && (
                    <div className="summary-line">
                      <span>Drop-off → Pickup</span>
                      <strong>
                        {formatReadableDate(values.deliveryDate)} →{" "}
                        {formatReadableDate(pickupDate)}
                      </strong>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <div className="mobile-book-summary-bar">
            {showBack ? (
              <button
                type="button"
                className="btn btn-outline-clean mobile-dock-back"
                onClick={handlePrevStep}
              >
                ← Back
              </button>
            ) : (
              <Link
                to={session ? "/dashboard" : "/"}
                className="btn btn-outline-clean mobile-dock-back"
              >
                {session ? "← Dashboard" : "← Home"}
              </Link>
            )}
            <button
              type="button"
              className="mobile-summary-toggle"
              aria-expanded={mobileSummaryOpen}
              onClick={() => setMobileSummaryOpen((v) => !v)}
            >
              {binsConfirmed ? (
                <>
                  <span className="mobile-summary-meta">
                    {totalBins} bins · {formatRentalLength(values.rentalDays)}
                  </span>
                  <strong>
                    {due} + tax {mobileSummaryOpen ? "▾" : "▴"}
                  </strong>
                </>
              ) : (
                <>
                  <span className="mobile-summary-meta">Step 1 of 4</span>
                  <strong>Choose bins {mobileSummaryOpen ? "▾" : "▴"}</strong>
                </>
              )}
            </button>
            {step < 5 ? (
              <button
                key="dock-next-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleNextStep}
              >
                {dockButtonLabel}
              </button>
            ) : (
              <button
                key="dock-pay-btn"
                type="submit"
                disabled={!canCheckout}
                className="btn btn-primary"
              >
                Pay
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
