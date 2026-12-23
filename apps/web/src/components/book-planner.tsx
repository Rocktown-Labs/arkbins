// First booking step: a guided accordion, top to bottom:
// 1 Length, 2 Bins (priced for that length), 3 Date, 4 Times.
// Finishing a section opens the next one. The wizard's Continue button validates
// package and dates together before Details.
import { useId, useState } from "react";

import {
  DELIVERY_WINDOWS,
  formatReadableDate,
} from "../lib/booking-validation";
import type { BookingFormValues, FieldErrors } from "../lib/booking-validation";
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_DAYS_OPTIONS,
  formatPackagePickerMeta,
  formatRentalLength,
  getPackagePrice,
} from "../lib/bundles";
import type { RentalDays } from "../lib/bundles";
import { formatCurrency } from "../lib/tax";
import { RentalCalendar } from "./rental-calendar";

export interface BookPlannerProps {
  values: BookingFormValues;
  errors: FieldErrors;
  now: Date;
  pickupDate: string;
  deliveryWindowOptions: string[];
  timingNotice: string;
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
  return `+${formatCurrency(ADDON_PRICING.extraWeek * (days / 7 - 2))}`;
};

/** "10:00 AM – 12:00 PM" → "10 AM–12 PM", "8:00 AM – 10:00 AM" → "8–10 AM" (display only). */
export const shortWindow = (label: string) => {
  const [from = "", to = ""] = label.replaceAll(":00", "").split(" – ");
  if (!(from && to)) {
    return label;
  }
  const [fromHour, fromPart] = from.split(" ");
  return fromPart === to.split(" ")[1] ? `${fromHour}–${to}` : `${from}–${to}`;
};

/**
 * Length choices: 4 weeks already covers a 30-day move, so 30 days is left out.
 * A 30-day rental that arrives from a link is kept as is (never silently
 * shortened) and shown as its own pill.
 */
export const plannerLengths = (current: RentalDays) =>
  RENTAL_DAYS_OPTIONS.filter((d) => d !== 30 || current === 30);

type Section = 1 | 2 | 3 | 4;

const useAccordion = () => {
  const [open, setOpen] = useState<Section>(1);
  const [touched, setTouched] = useState<Set<Section>>(() => new Set());
  const baseId = useId();
  const panelId = (s: Section) => `${baseId}-panel-${s}`;
  const done = (s: Section, next: Section) => {
    setTouched((prev) => new Set(prev).add(s));
    setOpen(next);
  };
  return { done, open, panelId, setOpen, touched };
};

type Accordion = ReturnType<typeof useAccordion>;

const AccordionHead = ({
  accordion,
  section,
  title,
  summary,
}: {
  accordion: Accordion;
  section: Section;
  title: string;
  summary: string;
}) => {
  const { open, setOpen, touched } = accordion;
  const isDone = touched.has(section);
  return (
    <button
      type="button"
      className="book-acc-head"
      aria-expanded={open === section}
      aria-controls={accordion.panelId(section)}
      onClick={() => setOpen(section)}
    >
      <span className={`book-acc-num${isDone ? " is-done" : ""}`}>
        {isDone ? "✓" : section}
      </span>
      <span className="book-acc-title">{title}</span>
      <span className="book-acc-summary">{summary}</span>
      <span className="book-acc-edit">{open === section ? "" : "Edit"}</span>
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
  onField,
}: BookPlannerProps) => {
  const accordion = useAccordion();
  const { open, done } = accordion;
  const pkg = MOVE_PACKAGES[values.pkg];
  const lengths = plannerLengths(values.rentalDays);

  return (
    <div className="book-acc">
      {/* Date errors and automatic timing notes stay visible whichever section is open. */}
      {errors.deliveryDate && (
        <p className="field-error">{errors.deliveryDate}</p>
      )}
      {timingNotice && <output className="field-hint">{timingNotice}</output>}
      {errors.deliveryWindow && open !== 4 && (
        <p className="field-error">{errors.deliveryWindow}</p>
      )}

      <section className={`book-acc-sec${open === 1 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={1}
          title="Length"
          summary={formatRentalLength(values.rentalDays)}
        />
        {open === 1 && (
          <div id={accordion.panelId(1)} className="book-acc-body">
            <p className="book-acc-hint">How long do you need the bins?</p>
            <div className={`book-length-pills cols-${lengths.length}`}>
              {lengths.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={values.rentalDays === d}
                  className={`book-length-pill${values.rentalDays === d ? " is-on" : ""}`}
                  onClick={() => {
                    onField("rentalDays", d);
                    done(1, 2);
                  }}
                >
                  <strong>{formatRentalLength(d)}</strong>
                  <small>{lengthNote(d)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className={`book-acc-sec${open === 2 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={2}
          title="Bins"
          summary={`${pkg.name} · ${formatCurrency(getPackagePrice(values.pkg, values.rentalDays))}`}
        />
        {open === 2 && (
          <div id={accordion.panelId(2)} className="book-acc-body">
            <p className="book-acc-hint">
              Prices for {formatRentalLength(values.rentalDays)}
            </p>
            <div className="pkg-radio-list">
              {PACKAGE_ORDER.map((key) => {
                const p = MOVE_PACKAGES[key];
                const selected = values.pkg === key;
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
          </div>
        )}
      </section>

      <section className={`book-acc-sec${open === 3 ? " is-open" : ""}`}>
        <AccordionHead
          accordion={accordion}
          section={3}
          title="Date"
          summary={`${formatReadableDate(values.deliveryDate)} → ${formatReadableDate(pickupDate)}`}
        />
        {open === 3 && (
          <div id={accordion.panelId(3)} className="book-acc-body">
            <RentalCalendar
              deliveryDate={values.deliveryDate}
              rentalDays={values.rentalDays}
              now={now}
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
        />
        {open === 4 && (
          <div id={accordion.panelId(4)} className="book-acc-body">
            <div className="book-times">
              <div className="field-group">
                <label htmlFor="delivery-window">Delivery time</label>
                <select
                  id="delivery-window"
                  value={values.deliveryWindow}
                  onChange={(e) => onField("deliveryWindow", e.target.value)}
                >
                  {deliveryWindowOptions.map((w) => (
                    <option key={w} value={w}>
                      {shortWindow(w)}
                    </option>
                  ))}
                </select>
                {errors.deliveryWindow && (
                  <p className="field-error">{errors.deliveryWindow}</p>
                )}
              </div>
              <div className="field-group">
                <label htmlFor="pickup-window">Pickup time</label>
                <select
                  id="pickup-window"
                  value={values.pickupWindow}
                  onChange={(e) => onField("pickupWindow", e.target.value)}
                >
                  {DELIVERY_WINDOWS.map((w) => (
                    <option key={w} value={w}>
                      {shortWindow(w)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
