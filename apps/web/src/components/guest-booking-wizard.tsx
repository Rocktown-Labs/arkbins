import { useEffect, useRef, useState } from "react";

import {
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  formatPriceCompact,
} from "../lib/bundles";
import type { PackageKey } from "../lib/bundles";
import {
  GUEST_CITIES,
  GUEST_WEEKS,
  GUEST_WINDOWS,
  WINDOW_LABELS,
  addDays,
  emptyGuestBooking,
  initialGuestStep,
  kitFromPackage,
  validateGuestStep,
} from "../lib/guest-booking";
import type {
  GuestBookingValues,
  GuestFieldErrors,
  GuestStep,
} from "../lib/guest-booking";

const baseURL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

const STEPS: { id: GuestStep; label: string }[] = [
  { id: 1, label: "1. Package" },
  { id: 2, label: "2. Delivery & Pickup" },
  { id: 3, label: "3. Review & Checkout" },
];

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const RequiredMark = () => (
  <span className="required-mark" aria-hidden="true">
    *
  </span>
);

const FieldError = ({ message }: { message?: string }) =>
  message ? (
    <p className="field-error" role="alert">
      {message}
    </p>
  ) : null;

interface Quote {
  subtotalCents: number;
  taxCents: number | null;
  totalCents: number | null;
  totes: number;
}

const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );

const totalLabel = (quote: Quote | undefined) => {
  if (!quote) {
    return "—";
  }
  if (quote.totalCents === null) {
    return `${money(quote.subtotalCents)} + tax`;
  }
  return money(quote.totalCents);
};

// Stripe Tax calculates the tax for the customer's address at checkout.
const taxLabel = (quote: Quote | undefined) => {
  if (!quote || quote.taxCents === null) {
    return "added at checkout";
  }
  return money(quote.taxCents);
};

export const GuestBookingWizard = ({
  initialPackage,
  initialStep,
}: {
  initialPackage?: PackageKey;
  initialStep?: "dates";
}) => {
  const [step, setStep] = useState<GuestStep>(() =>
    initialGuestStep(initialPackage, initialStep)
  );
  const [values, setValues] = useState<GuestBookingValues>(() =>
    emptyGuestBooking(initialPackage)
  );
  const [errors, setErrors] = useState<GuestFieldErrors>({});
  const [quote, setQuote] = useState<Quote>();
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const bookingKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const kit = values.pkg ? kitFromPackage(values.pkg) : null;
  const pickupDate = values.startDate
    ? addDays(values.startDate, values.weeks * 7)
    : "";
  const extraWeeks = Math.max(0, values.weeks - 2);
  const selected = values.pkg ? MOVE_PACKAGES[values.pkg] : null;

  useEffect(() => {
    if (!kit || !values.city) {
      return;
    }
    const load = async () => {
      try {
        const response = await fetch(`${baseURL}/api/quote`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kit,
            weeks: values.weeks,
            city: values.city,
          }),
        });
        if (response.status !== 200) {
          return;
        }
        setQuote((await response.json()) as Quote);
      } catch {
        setQuote(undefined);
      }
    };
    void load();
  }, [kit, values.city, values.weeks]);

  const update = <K extends keyof GuestBookingValues>(
    key: K,
    value: GuestBookingValues[K]
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const goTo = (next: GuestStep) => {
    setErrors({});
    setFormError("");
    setStep(next);
  };

  const continueFrom = (current: GuestStep) => {
    const nextErrors = validateGuestStep(current, values, chicagoToday());
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    goTo((current + 1) as GuestStep);
  };

  const checkout = async () => {
    const nextErrors = validateGuestStep(3, values, chicagoToday());
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !kit || !values.city) {
      return;
    }
    const json = {
      email: values.email.trim(),
      kit,
      weeks: values.weeks,
      city: values.city,
      startDate: values.startDate,
      deliveryWindow: values.deliveryWindow,
      contactPhone: values.phone.trim(),
      deliveryAddress: values.deliveryAddress.trim(),
      pickupAddress: values.pickupAddress.trim() || undefined,
      notes: values.notes.trim() || undefined,
    };
    const fingerprint = JSON.stringify(json);
    const previous = bookingKey.current;
    const attempt =
      previous && previous.fingerprint === fingerprint
        ? previous
        : { fingerprint, key: crypto.randomUUID() };
    bookingKey.current = attempt;
    setBusy(true);
    try {
      const response = await fetch(`${baseURL}/api/checkout`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attempt.key,
        },
        body: JSON.stringify(json),
      });
      const body: unknown = await response.json().catch(() => null);
      if (
        response.status === 201 &&
        typeof body === "object" &&
        body !== null &&
        "checkoutUrl" in body &&
        typeof body.checkoutUrl === "string"
      ) {
        location.assign(body.checkoutUrl);
        return;
      }
      const reason =
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "string"
          ? body.error
          : "Online checkout is temporarily unavailable. Please check back shortly.";
      setFormError(reason);
    } catch {
      setFormError(
        "Online checkout is temporarily unavailable. Please check back shortly."
      );
    }
    setBusy(false);
  };

  return (
    <div className="wizard-column guest-wizard" data-step={step}>
      <ol
        className="wizard-stepper guest-wizard-stepper"
        aria-label="Booking steps"
      >
        {STEPS.map((item) => {
          const done = item.id < step;
          const active = item.id === step;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`wizard-step-btn${active ? " active" : ""}${done ? " done" : ""}`}
                disabled={item.id > step}
                onClick={() => {
                  if (item.id < step) {
                    goTo(item.id);
                  }
                }}
              >
                <span className="wizard-step-num">{item.id}</span>
                <span className="wizard-step-label">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <section className="guest-step" aria-labelledby="step-package-title">
          <div className="wizard-panel-head">
            <h2 id="step-package-title">Choose your package</h2>
            <p className="wizard-step-counter">Step 1 of 3</p>
          </div>
          <fieldset className="guest-package-grid">
            <legend>
              Package
              <RequiredMark />
            </legend>
            {PACKAGE_ORDER.map((key) => {
              const pkg = MOVE_PACKAGES[key];
              return (
                <label key={key} className="guest-package-card">
                  <input
                    type="radio"
                    name="package"
                    value={key}
                    checked={values.pkg === key}
                    onChange={() => update("pkg", key)}
                  />
                  <span>
                    <strong>{pkg.name}</strong>
                    <span>
                      {formatPriceCompact(pkg.basePrice)} · {pkg.tagline}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <FieldError message={errors.pkg} />
          <label>
            Rental length
            <RequiredMark />
            <select
              value={values.weeks}
              onChange={(event) =>
                update(
                  "weeks",
                  Number(event.target.value) as GuestBookingValues["weeks"]
                )
              }
            >
              {GUEST_WEEKS.map((weeks) => (
                <option key={weeks} value={weeks}>
                  {weeks} week{weeks === 1 ? "" : "s"}
                  {weeks > 2 ? " · extra weeks $49.99" : ""}
                </option>
              ))}
            </select>
          </label>
          <FieldError message={errors.weeks} />
          <div className="wizard-nav-row">
            <span />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => continueFrom(1)}
            >
              Continue
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="guest-step" aria-labelledby="step-delivery-title">
          <div className="wizard-panel-head">
            <h2 id="step-delivery-title">Delivery and pickup</h2>
            <p className="wizard-step-counter">Step 2 of 3</p>
          </div>
          {selected && (
            <p>
              {selected.name} · {formatPriceCompact(selected.basePrice)} ·{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => goTo(1)}
              >
                Change package
              </button>
            </p>
          )}
          <label>
            Delivery date
            <RequiredMark />
            <input
              type="date"
              value={values.startDate}
              onChange={(event) => update("startDate", event.target.value)}
            />
          </label>
          <FieldError message={errors.startDate} />
          <p>Pickup date · {pickupDate || "choose a delivery date"}</p>
          <label>
            Delivery window · Central time
            <RequiredMark />
            <select
              value={values.deliveryWindow}
              onChange={(event) =>
                update(
                  "deliveryWindow",
                  event.target.value as GuestBookingValues["deliveryWindow"]
                )
              }
            >
              <option value="">Choose a window</option>
              {GUEST_WINDOWS.map((window) => (
                <option key={window} value={window}>
                  {WINDOW_LABELS[window]}
                </option>
              ))}
            </select>
          </label>
          <FieldError message={errors.deliveryWindow} />
          <label>
            City
            <RequiredMark />
            <select
              value={values.city}
              onChange={(event) =>
                update("city", event.target.value as GuestBookingValues["city"])
              }
            >
              <option value="">Choose a city</option>
              {GUEST_CITIES.map((city) => (
                <option key={city}>{city}</option>
              ))}
            </select>
          </label>
          <FieldError message={errors.city} />
          <label>
            Delivery address
            <RequiredMark />
            <input
              value={values.deliveryAddress}
              minLength={5}
              maxLength={200}
              onChange={(event) =>
                update("deliveryAddress", event.target.value)
              }
            />
          </label>
          <FieldError message={errors.deliveryAddress} />
          <label>
            Pickup address if different
            <input
              value={values.pickupAddress}
              maxLength={200}
              onChange={(event) => update("pickupAddress", event.target.value)}
            />
          </label>
          <FieldError message={errors.pickupAddress} />
          <div className="wizard-nav-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => goTo(1)}
            >
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => continueFrom(2)}
            >
              Continue
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="guest-step" aria-labelledby="step-review-title">
          <div className="wizard-panel-head">
            <h2 id="step-review-title">Review and checkout</h2>
            <p className="wizard-step-counter">Step 3 of 3</p>
          </div>
          <div className="book-price-breakdown">
            <p>
              {selected?.name} · {values.weeks} week
              {values.weeks === 1 ? "" : "s"}
            </p>
            <p>
              Kit subtotal ·{" "}
              {quote ? money(quote.subtotalCents - extraWeeks * 4999) : "—"}
            </p>
            {extraWeeks > 0 && <p>Extra weeks · {money(extraWeeks * 4999)}</p>}
            <p>Tax · {taxLabel(quote)}</p>
            <p>Total · {totalLabel(quote)}</p>
          </div>
          <label>
            Email
            <RequiredMark />
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={values.email}
              onChange={(event) => update("email", event.target.value)}
            />
          </label>
          <FieldError message={errors.email} />
          <label>
            Phone
            <RequiredMark />
            <input
              type="tel"
              autoComplete="tel"
              placeholder="e.g. 501-555-0100"
              value={values.phone}
              onChange={(event) => update("phone", event.target.value)}
            />
          </label>
          <FieldError message={errors.phone} />
          <label>
            Notes (optional)
            <input
              value={values.notes}
              maxLength={500}
              onChange={(event) => update("notes", event.target.value)}
            />
          </label>
          <div id="turnstile-slot" data-turnstile-slot="checkout" />
          {formError && <p role="alert">{formError}</p>}
          <div className="wizard-nav-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => goTo(2)}
            >
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                void checkout();
              }}
            >
              Checkout
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
