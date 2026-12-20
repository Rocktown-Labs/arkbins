import { useState } from "react";

import {
  addDaysToIsoDate,
  formatReadableDate,
  getMaxDeliveryDate,
  getMinDeliveryDate,
  getTodayIsoDate,
} from "../lib/booking-validation";

interface RentalCalendarProps {
  deliveryDate: string;
  weeks: number;
  /** Current time, refreshed by the caller so the calendar rolls over at midnight. */
  now: Date;
  onSelectDeliveryDate: (isoDate: string) => void;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

interface CalendarCell {
  key: string;
  iso: string | null;
  day: number | null;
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

/**
 * Bookable days of one month laid out in Sunday-first weeks. Days before
 * `minDate` or after `maxDate` become blanks so weekday columns stay aligned,
 * and weeks with no bookable day are dropped.
 */
export const buildMonthWeeks = (
  year: number,
  month: number,
  minDate: string,
  maxDate: string
): CalendarCell[][] => {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ key: `lead-${i}`, iso: null, day: null });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = toIso(year, month, day);
    const open = iso >= minDate && iso <= maxDate;
    cells.push({ key: iso, iso: open ? iso : null, day: open ? day : null });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ key: `trail-${cells.length}`, iso: null, day: null });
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

export const RentalCalendar = ({
  deliveryDate,
  weeks,
  now,
  onSelectDeliveryDate,
}: RentalCalendarProps) => {
  const minDate = getMinDeliveryDate(now);
  const maxDate = getMaxDeliveryDate(now);
  // The first bookable day is labelled "today" only when same-day is still open.
  const todayIso = minDate === getTodayIsoDate(now) ? minDate : null;
  const pickupDate = addDaysToIsoDate(deliveryDate, weeks * 7);
  const min = parseIsoParts(minDate);
  const max = parseIsoParts(maxDate);
  const minMonth = monthIndex(min.year, min.month);
  const maxMonth = monthIndex(max.year, max.month);

  const initialParts = parseIsoParts(
    deliveryDate && deliveryDate >= minDate ? deliveryDate : minDate
  );
  const [viewMonthIndex, setViewMonthIndex] = useState(
    monthIndex(initialParts.year, initialParts.month)
  );
  // Never show a month that is entirely in the past, even after a rollover.
  const shown = Math.min(Math.max(viewMonthIndex, minMonth), maxMonth);
  const viewYear = Math.floor(shown / 12);
  const viewMonth = shown % 12;

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(viewYear, viewMonth, 1)));
  const monthWeeks = buildMonthWeeks(viewYear, viewMonth, minDate, maxDate);

  return (
    <div className="cal-card">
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
        <strong>{monthLabel}</strong>
        <button
          type="button"
          className="cal-nav-btn"
          aria-label="Next month"
          disabled={shown >= maxMonth}
          onClick={() => setViewMonthIndex(shown + 1)}
        >
          ›
        </button>
      </div>

      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>

      <div className="cal-grid">
        {monthWeeks.flat().map((cell) => {
          if (!cell.iso || !cell.day) {
            return <span key={cell.key} className="cal-empty" />;
          }
          const { iso } = cell;
          const isDelivery = iso === deliveryDate;
          const isPickup = iso === pickupDate;
          const isInRange = iso > deliveryDate && iso < pickupDate;

          const classes = ["cal-day"];
          if (isDelivery) {
            classes.push("is-delivery");
          }
          if (isPickup) {
            classes.push("is-pickup");
          }
          if (isInRange) {
            classes.push("is-range");
          }

          return (
            <button
              key={iso}
              type="button"
              aria-pressed={isDelivery}
              aria-label={`${formatReadableDate(iso)}${iso === todayIso ? " (today)" : ""}${isDelivery ? " (Delivery date)" : ""}${isPickup ? " (Pickup date)" : ""}`}
              className={classes.join(" ")}
              onClick={() => onSelectDeliveryDate(iso)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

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
      </div>

      <div className="cal-selected-bar">
        <div>
          <span>Delivery</span>
          <strong>{formatReadableDate(deliveryDate)}</strong>
        </div>
        <span className="cal-arrow" aria-hidden="true">
          →
        </span>
        <div>
          <span>Pickup ({weeks} weeks)</span>
          <strong>{formatReadableDate(pickupDate)}</strong>
        </div>
      </div>
    </div>
  );
};
