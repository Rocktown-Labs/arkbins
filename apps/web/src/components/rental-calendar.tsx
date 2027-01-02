import { useState } from "react";
import type { ReactNode } from "react";

import {
  addDaysToIsoDate,
  formatReadableDate,
  getMaxDeliveryDate,
  getMinDeliveryDate,
  getTodayIsoDate,
} from "../lib/booking-validation";
import type { RentalDays } from "../lib/bundles";
import { formatRentalLength } from "../lib/bundles";

interface RentalCalendarProps {
  deliveryDate: string;
  rentalDays: RentalDays;
  /** False before the customer taps a date so nothing appears pre-selected. */
  hasSelection?: boolean;
  /** Current time, refreshed by the caller so the calendar rolls over at midnight. */
  now: Date;
  /** Days already booked out for this kit; shown greyed out and not selectable. */
  fullDays?: ReadonlySet<string>;
  onSelectDeliveryDate: (isoDate: string) => void;
}

const NO_FULL_DAYS: ReadonlySet<string> = new Set();

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

interface CalendarCell {
  key: string;
  iso: string | null;
  day: number | null;
  /** False for days shown only because the rental runs through them. */
  bookable: boolean;
}

const parseIsoParts = (
  iso: string
): {
  year: number;
  month: number;
} => {
  const [y, m] = iso.split("-").map(Number);
  return { year: y, month: m - 1 };
};

const toIso = (year: number, month: number, day: number): string => {
  const m = String(month + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
};

const monthIndex = (year: number, month: number) => year * 12 + month;

const monthLabelFor = (index: number) =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Math.floor(index / 12), index % 12, 1)));

const monthNameFor = (index: number) =>
  new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(Math.floor(index / 12), index % 12, 1))
  );

const isoMonthIndex = (iso: string) => {
  const parts = parseIsoParts(iso);
  return monthIndex(parts.year, parts.month);
};

/** "4 weeks · 28 days", "1 week · 7 days" or "30 days". */
export const rentalDurationLabel = (days: RentalDays): string =>
  days % 7 === 0
    ? `${formatRentalLength(days)} · ${days} days`
    : `${days} days`;

/**
 * Days of one month laid out in Sunday-first weeks. Days from `minDate` to
 * `maxDate` are bookable; days after `maxDate` up to `lastShown` are shown
 * but not bookable, so a rental that ends past the booking horizon still
 * renders. Other days become blanks so weekday columns stay aligned, and weeks
 * with nothing to show are dropped.
 */
export const buildMonthWeeks = (
  year: number,
  month: number,
  minDate: string,
  maxDate: string,
  lastShown: string = maxDate
): CalendarCell[][] => {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ key: `lead-${i}`, iso: null, day: null, bookable: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = toIso(year, month, day);
    const bookable = iso >= minDate && iso <= maxDate;
    const shown = bookable || (iso > maxDate && iso <= lastShown);
    cells.push({
      key: iso,
      iso: shown ? iso : null,
      day: shown ? day : null,
      bookable,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({
      key: `trail-${cells.length}`,
      iso: null,
      day: null,
      bookable: false,
    });
  }
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    if (week.some((cell) => cell.iso)) {
      weeks.push(week);
    }
  }
  return weeks;
};

interface MonthGridProps {
  index: number;
  className: string;
  minDate: string;
  maxDate: string;
  lastShown: string;
  deliveryDate: string;
  pickupDate: string;
  todayIso: string | null;
  fullDays: ReadonlySet<string>;
  onSelectDeliveryDate: (isoDate: string) => void;
}

// Base classes for a visible day: the rental's own days keep their colours.
const dayClasses = (
  isDelivery: boolean,
  isPickup: boolean,
  isInRange: boolean
) =>
  [
    "cal-day",
    isDelivery && "is-delivery",
    isPickup && "is-pickup",
    isInRange && "is-range",
  ].filter((name): name is string => Boolean(name));

const MonthGrid = ({
  index,
  className,
  minDate,
  maxDate,
  lastShown,
  deliveryDate,
  pickupDate,
  todayIso,
  fullDays,
  onSelectDeliveryDate,
}: MonthGridProps) => {
  const label = monthLabelFor(index);
  const weeks = buildMonthWeeks(
    Math.floor(index / 12),
    index % 12,
    minDate,
    maxDate,
    lastShown
  );
  return (
    <section className={className} aria-label={label}>
      <strong className="cal-month-label">{label}</strong>
      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="cal-grid">
        {weeks.flat().map((cell) => {
          if (!cell.iso || !cell.day) {
            return <span key={cell.key} className="cal-empty" />;
          }
          const { iso } = cell;
          const isDelivery = Boolean(deliveryDate) && iso === deliveryDate;
          const isPickup = Boolean(pickupDate) && iso === pickupDate;
          const isInRange =
            Boolean(deliveryDate) &&
            Boolean(pickupDate) &&
            iso > deliveryDate &&
            iso < pickupDate;
          if (!(cell.bookable || isInRange || isPickup)) {
            return <span key={cell.key} className="cal-empty" />;
          }

          const classes = dayClasses(isDelivery, isPickup, isInRange);
          let tag: ReactNode = null;
          if (isDelivery) {
            tag = <small className="cal-day-tag">Delivery</small>;
          } else if (isPickup) {
            tag = <small className="cal-day-tag">Pickup</small>;
          }
          const name = `${formatReadableDate(iso)}${iso === todayIso ? " (today)" : ""}${isDelivery ? " (Delivery date)" : ""}${isPickup ? " (Pickup date)" : ""}`;

          // A full day stays visible but can't start a rental. Days inside the chosen
          // rental keep their range colour.
          const full =
            cell.bookable &&
            !(isDelivery || isInRange || isPickup) &&
            fullDays.has(iso);
          if (full) {
            classes.push("is-full");
            return (
              <span
                key={iso}
                className={classes.join(" ")}
                title={`${name} (Full)`}
              >
                <span className="cal-day-num">{cell.day}</span>
                <small className="cal-day-tag">Full</small>
              </span>
            );
          }
          if (!cell.bookable) {
            classes.push("is-locked");
            return (
              <span key={iso} className={classes.join(" ")} title={name}>
                <span className="cal-day-num">{cell.day}</span>
                {tag}
              </span>
            );
          }
          return (
            <button
              key={iso}
              type="button"
              aria-pressed={isDelivery}
              aria-label={name}
              className={classes.join(" ")}
              onClick={() => onSelectDeliveryDate(iso)}
            >
              <span className="cal-day-num">{cell.day}</span>
              {tag}
            </button>
          );
        })}
      </div>
    </section>
  );
};

export const RentalCalendar = ({
  deliveryDate,
  rentalDays,
  hasSelection = true,
  now,
  fullDays = NO_FULL_DAYS,
  onSelectDeliveryDate,
}: RentalCalendarProps) => {
  const minDate = getMinDeliveryDate(now);
  const maxDate = getMaxDeliveryDate(now);
  // The first bookable day is labelled "today" only when same-day is still open.
  const todayIso = minDate === getTodayIsoDate(now) ? minDate : null;
  const pickupDate = addDaysToIsoDate(deliveryDate, rentalDays);
  // The rental may end after the booking horizon; keep its pickup visible.
  const lastShown =
    hasSelection && pickupDate > maxDate ? pickupDate : maxDate;
  const minMonth = isoMonthIndex(minDate);
  const maxMonth = isoMonthIndex(lastShown);

  const [viewMonthIndex, setViewMonthIndex] = useState(
    isoMonthIndex(
      hasSelection && deliveryDate && deliveryDate >= minDate
        ? deliveryDate
        : minDate
    )
  );
  // Never show a month that is entirely in the past, even after a rollover.
  const shown = Math.min(Math.max(viewMonthIndex, minMonth), maxMonth);
  const hasNext = shown < maxMonth;
  const pickupMonth = isoMonthIndex(pickupDate);
  // One month shows on phones and two on wider screens; say where the rental
  // continues when its pickup falls past what is on screen.
  const continuesPast = hasSelection && pickupMonth > shown;

  const gridProps = {
    minDate,
    maxDate,
    lastShown,
    deliveryDate: hasSelection ? deliveryDate : "",
    pickupDate: hasSelection ? pickupDate : "",
    todayIso,
    fullDays,
    onSelectDeliveryDate,
  };

  return (
    <div className="cal-card">
      <p className="cal-duration" aria-live="polite">
        <strong>{rentalDurationLabel(rentalDays)}</strong>
        <span>
          {hasSelection
            ? `${formatReadableDate(deliveryDate)} → ${formatReadableDate(pickupDate)}`
            : "Tap a delivery date below"}
        </span>
      </p>

      <div className="cal-header">
        <button
          type="button"
          className="cal-nav-btn"
          aria-label="Previous month"
          disabled={shown <= minMonth}
          onClick={() => setViewMonthIndex(shown - 1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="cal-nav-btn"
          aria-label="Next month"
          disabled={!hasNext}
          onClick={() => setViewMonthIndex(shown + 1)}
        >
          ›
        </button>
      </div>

      <div className="cal-months">
        <MonthGrid index={shown} className="cal-month" {...gridProps} />
        {hasNext && (
          <MonthGrid
            index={shown + 1}
            className="cal-month cal-month-next"
            {...gridProps}
          />
        )}
      </div>

      {continuesPast && (
        <button
          type="button"
          className={`cal-continues${pickupMonth === shown + 1 ? " is-next-month" : ""}`}
          onClick={() => setViewMonthIndex(pickupMonth)}
        >
          Rental continues into {monthNameFor(pickupMonth)}. Pickup{" "}
          {formatReadableDate(pickupDate)} ›
        </button>
      )}

      <div className="cal-legend">
        <span>
          <i className="leg-dot leg-delivery" /> Delivery
        </span>
        <span>
          <i className="leg-dot leg-range" /> You have the bins
        </span>
        <span>
          <i className="leg-dot leg-pickup" /> Pickup
        </span>
        {fullDays.size > 0 && (
          <span>
            <i className="leg-dot leg-full" /> Full
          </span>
        )}
      </div>

      {hasSelection && (
        <div className="cal-selected-bar">
          <div>
            <span>Delivery</span>
            <strong>{formatReadableDate(deliveryDate)}</strong>
          </div>
          <span className="cal-arrow" aria-hidden="true">
            →
          </span>
          <div>
            <span>Pickup ({formatRentalLength(rentalDays)})</span>
            <strong>{formatReadableDate(pickupDate)}</strong>
          </div>
        </div>
      )}
    </div>
  );
};
