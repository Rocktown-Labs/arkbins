// First booking step: a guided accordion, top to bottom:
// 1 Length, 2 Bins (priced for that length), 3 Date, 4 Times.
// Finishing a section opens the next one. The wizard's Continue button validates
// package and dates together before Details.
import { useState } from "react";

import { openWindows, useAvailability } from "../lib/availability";
import {
  DELIVERY_WINDOWS,
  formatReadableDate,
  getMinDeliveryDate,
} from "../lib/booking-validation";
import type { BookingFormValues, FieldErrors } from "../lib/booking-validation";
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_DAYS_OPTIONS,
  extraWeeksFor,
  formatPackagePickerMeta,
  formatRentalLength,
  getPackagePrice,
} from "../lib/bundles";
import type { RentalDays } from "../lib/bundles";
import { kitFromPackage } from "../lib/guest-booking";
import { shortWindowLabel } from "../lib/packing-help";
import { formatCurrency } from "../lib/tax";
import { RentalCalendar } from "./rental-calendar";

export type PlannerSection = 1 | 2 | 3 | 4;

export interface BookPlannerProps {
  values: BookingFormValues;
  errors: FieldErrors;
  now: Date;
  pickupDate: string;
  deliveryWindowOptions: string[];
  timingNotice: string;
  openSection?: PlannerSection;
  touchedSections?: ReadonlySet<PlannerSection>;
  onOpenSection?: (section: PlannerSection) => void;
  onCompleteSection?: (section: PlannerSection, next?: PlannerSection) => void;
  prompt?: string;
  onField: <K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K]
  ) => void;
}

const lengthNote = (days: RentalDays) => {
  if (days === 7) {
    return "Short move";
  }
  if (days === 14) {
    return "Most popular";
  }
  if (days === 30) {
    return "2 days free";
  }
  return `+${formatCurrency(extraWeeksFor(days) * ADDON_PRICING.extraWeek)}`;
};

/** "10:00 AM – 12:00 PM" → "10 AM–12 PM", "8:00 AM – 10:00 AM" → "8–10 AM" (display only). */
export const shortWindow = shortWindowLabel;

/**
 * Length choices: 4 weeks already covers a 30-day move, so 30 days is left out.
 * A 30-day rental that arrives from a link is kept as is (never silently
 * shortened) and shown as its own pill.
 */
export const plannerLengths = (current: RentalDays) =>
  RENTAL_DAYS_OPTIONS.filter((d) => d !== 30 || current === 30);

// Steps 1 and 2 of the wizard validate these; any of them can block Continue.
const PLANNER_ERROR_FIELDS = [
  "pkg",
  "rentalDays",
  "deliveryDate",
  "deliveryWindow",
  "pickupWindow",
] as const;

const useAccordion = (
  openSection?: PlannerSection,
  touchedSections?: ReadonlySet<PlannerSection>,
  onOpenSection?: (section: PlannerSection) => void,
  onCompleteSection?: (section: PlannerSection, next?: PlannerSection) => void
) => {
  const [localOpen, setLocalOpen] = useState<PlannerSection>(1);
  const [localTouched, setLocalTouched] = useState<Set<PlannerSection>>(
    () => new Set()
  );
  const open = openSection ?? localOpen;
  const touched = touchedSections ?? localTouched;
  const setOpen = (s: PlannerSection) => {
    if (onOpenSection) {
      onOpenSection(s);
    } else {
      setLocalOpen(s);
    }
  };
  const touch = (s: PlannerSection) => {
    if (onCompleteSection) {
      onCompleteSection(s);
    } else {
      setLocalTouched((prev) => new Set(prev).add(s));
    }
  };
  const done = (s: PlannerSection, next: PlannerSection) => {
    if (onCompleteSection) {
      onCompleteSection(s, next);
    } else {
      setLocalTouched((prev) => new Set(prev).add(s));
      setLocalOpen(next);
    }
  };
  return { done, open, setOpen, touch, touched };
};

type Accordion = ReturnType<typeof useAccordion>;

const AccordionHead = ({
  accordion,
  section,
  title,
  summary,
  placeholder,
}: {
  accordion: Accordion;
  section: PlannerSection;
  title: string;
  summary: string;
  placeholder: string;
}) => {
  const { open, setOpen, touched } = accordion;
  const isDone = touched.has(section);
  return (
    <button
      type="button"
      className="book-acc-head"
      aria-expanded={open === section}
      onClick={() => setOpen(section)}
    >
      <span className={`book-acc-num${isDone ? " is-done" : ""}`}>
        {isDone ? "✓" : section}
      </span>
      <span className="book-acc-title">{title}</span>
      <span className={`book-acc-summary${isDone ? "" : " is-placeholder"}`}>
        {isDone ? summary : placeholder}
      </span>
      <span className="book-acc-edit">
        {isDone && open !== section ? "Edit" : ""}
      </span>
    </button>
  );
};

export const BookPlanner = ({
  values,
  errors,
  now,
  pickupDate,
  deliveryWindowOptions,
  timingNotice,
  openSection,
  touchedSections,
  onOpenSection,
  onCompleteSection,
  prompt,
  onField,
}: BookPlannerProps) => {
  const accordion = useAccordion(
    openSection,
    touchedSections,
    onOpenSection,
    onCompleteSection
  );
  const { open, done, touch, touched } = accordion;
  // With Times open, its window errors show under the selects instead.
  const topErrors = PLANNER_ERROR_FIELDS.filter(
    (field) =>
      errors[field] &&
      !(open === 4 && (field === "deliveryWindow" || field === "pickupWindow"))
  );
  const pkg = MOVE_PACKAGES[values.pkg];
  const lengths = plannerLengths(values.rentalDays);
  const availability = useAvailability(
    kitFromPackage(values.pkg),
    values.rentalDays,
    getMinDeliveryDate(now)
  );
  const dayFull = touched.has(3) && availability.full.has(values.deliveryDate);
  const roomy = new Set(
    openWindows(availability, values.deliveryDate, deliveryWindowOptions)
  );

  return (
    <div className="book-acc">
      {/* Errors, step prompts, and timing notes stay visible whichever section is open. */}
      {prompt && (
        <p className="field-error" role="alert">
          {prompt}
        </p>
      )}
      {topErrors.map((field) => (
        <p key={field} className="field-error">
          {errors[field]}
        </p>
      ))}
      {timingNotice && <output className="field-hint">{timingNotice}</output>}
      {dayFull && (
        <p className="field-error">
          {formatReadableDate(values.deliveryDate)} is fully booked for this
          kit. Pick another delivery day.
        </p>
      )}

      <section className={`book-acc-sec${open === 1 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={1}
          title="Length"
          summary={formatRentalLength(values.rentalDays)}
          placeholder="Choose length"
        />
        {open === 1 && (
          <fieldset className="book-acc-body">
            <legend className="book-acc-hint">
              How long do you need the bins?
            </legend>
            <div className={`book-length-pills cols-${lengths.length}`}>
              {lengths.map((d) => {
                const active = touched.has(1) && values.rentalDays === d;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={active}
                    className={`book-length-pill${active ? " is-on" : ""}`}
                    onClick={() => {
                      onField("rentalDays", d);
                      done(1, 2);
                    }}
                  >
                    <strong>{formatRentalLength(d)}</strong>
                    <small>{lengthNote(d)}</small>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
      </section>

      <section className={`book-acc-sec${open === 2 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={2}
          title="Bins"
          summary={`${pkg.name} · ${formatCurrency(getPackagePrice(values.pkg, values.rentalDays))}`}
          placeholder="Choose bins"
        />
        {open === 2 && (
          <fieldset className="book-acc-body">
            <legend className="book-acc-hint">
              Prices for {formatRentalLength(values.rentalDays)}
            </legend>
            <div className="pkg-radio-list">
              {PACKAGE_ORDER.map((key) => {
                const p = MOVE_PACKAGES[key];
                const selected = touched.has(2) && values.pkg === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    className={`pkg-radio-row${selected ? " selected" : ""}`}
                    onClick={() => {
                      onField("pkg", key);
                      done(2, 3);
                    }}
                  >
                    <span className="pkg-radio-dot" aria-hidden="true" />
                    <span className="pkg-radio-copy">
                      <span className="pkg-radio-title">{p.name}</span>
                      <span className="pkg-radio-meta">
                        {formatPackagePickerMeta(p)}
                      </span>
                    </span>
                    <span className="pkg-radio-price book-price-stack">
                      {formatCurrency(getPackagePrice(key, values.rentalDays))}
                      <small>{formatRentalLength(values.rentalDays)}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
      </section>

      <section className={`book-acc-sec${open === 3 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={3}
          title="Date"
          summary={`${formatReadableDate(values.deliveryDate)} → ${formatReadableDate(pickupDate)}`}
          placeholder="Choose date"
        />
        {open === 3 && (
          <div className="book-acc-body">
            <RentalCalendar
              deliveryDate={values.deliveryDate}
              rentalDays={values.rentalDays}
              hasSelection={touched.has(3)}
              now={now}
              fullDays={availability.full}
              onSelectDeliveryDate={(iso) => {
                onField("deliveryDate", iso);
                done(3, 4);
              }}
            />
          </div>
        )}
      </section>

      <section className={`book-acc-sec${open === 4 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={4}
          title="Times"
          summary={`Delivery ${shortWindow(values.deliveryWindow)} · pickup ${shortWindow(values.pickupWindow)}`}
          placeholder="Choose times"
        />
        {open === 4 && (
          <div className="book-acc-body">
            <p className="book-acc-hint">
              Delivery &amp; pickup run daily, Monday–Sunday, 6 AM – 8 PM
              Central.
            </p>
            <div className="book-times">
              <div className="field-group">
                <label htmlFor="delivery-window">Delivery time</label>
                <select
                  id="delivery-window"
                  value={values.deliveryWindow}
                  aria-invalid={Boolean(errors.deliveryWindow)}
                  aria-describedby={
                    errors.deliveryWindow ? "delivery-window-error" : undefined
                  }
                  onChange={(e) => {
                    onField("deliveryWindow", e.target.value);
                    touch(4);
                  }}
                >
                  {deliveryWindowOptions.map((w) => (
                    <option
                      disabled={!(dayFull || roomy.has(w))}
                      key={w}
                      value={w}
                    >
                      {shortWindow(w)}
                      {dayFull || roomy.has(w) ? "" : " (full)"}
                    </option>
                  ))}
                </select>
                {errors.deliveryWindow && (
                  <p id="delivery-window-error" className="field-error">
                    {errors.deliveryWindow}
                  </p>
                )}
              </div>
              <div className="field-group">
                <label htmlFor="pickup-window">Pickup time</label>
                <select
                  id="pickup-window"
                  value={values.pickupWindow}
                  aria-invalid={Boolean(errors.pickupWindow)}
                  aria-describedby={
                    errors.pickupWindow ? "pickup-window-error" : undefined
                  }
                  onChange={(e) => {
                    onField("pickupWindow", e.target.value);
                    touch(4);
                  }}
                >
                  {DELIVERY_WINDOWS.map((w) => (
                    <option key={w} value={w}>
                      {shortWindow(w)}
                    </option>
                  ))}
                </select>
                {errors.pickupWindow && (
                  <p id="pickup-window-error" className="field-error">
                    {errors.pickupWindow}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
