import { useMemo, useState } from "react";

import {
  addDaysToIsoDate,
  formatReadableDate,
  getMaxDeliveryDate,
  getMinDeliveryDate,
} from "../lib/booking-validation";

interface RentalCalendarProps {
  deliveryDate: string;
  weeks: number;
  onSelectDeliveryDate: (isoDate: string) => void;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function parseIsoParts(iso: string): {
  year: number;
  month: number;
  day: number;
} {
  const [y, m, d] = iso.split("-").map(Number);
  return { year: y, month: m - 1, day: d };
}

function toIso(year: number, month: number, day: number): string {
  const m = String(month + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function RentalCalendar({
  deliveryDate,
  weeks,
  onSelectDeliveryDate,
}: RentalCalendarProps) {
  const minDate = getMinDeliveryDate();
  const maxDate = getMaxDeliveryDate();
  const pickupDate = addDaysToIsoDate(deliveryDate, weeks * 7);

  const initialParts = parseIsoParts(deliveryDate || minDate);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const monthLabel = useMemo(() => {
    const dt = new Date(Date.UTC(viewYear, viewMonth, 1));
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(dt);
  }, [viewYear, viewMonth]);

  const cells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();
    const list: { iso: string | null; day: number | null }[] = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      list.push({ iso: null, day: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      list.push({ iso: toIso(viewYear, viewMonth, day), day });
    }
    return list;
  }, [viewYear, viewMonth]);

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  return (
    <div className="cal-card">
      <div className="cal-header">
        <button
          type="button"
          className="cal-nav-btn"
          aria-label="Previous month"
          onClick={prevMonth}
        >
          ‹
        </button>
        <strong>{monthLabel}</strong>
        <button
          type="button"
          className="cal-nav-btn"
          aria-label="Next month"
          onClick={nextMonth}
        >
          ›
        </button>
      </div>

      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>

      <div className="cal-grid" role="grid" aria-label="Choose delivery date">
        {cells.map((cell, index) => {
          if (!cell.iso || !cell.day) {
            return <span key={`empty-${index}`} className="cal-empty" />;
          }

          // Past and out-of-range days are hidden, not greyed out.
          if (cell.iso < minDate || cell.iso > maxDate) {
            return <span key={cell.iso} className="cal-empty" />;
          }

          const isDelivery = cell.iso === deliveryDate;
          const isPickup = cell.iso === pickupDate;
          const isInRange = cell.iso > deliveryDate && cell.iso < pickupDate;

          const classes = ["cal-day"];
          if (disabled) {
            classes.push("is-disabled");
          }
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
              key={cell.iso}
              type="button"
              disabled={disabled}
              aria-pressed={isDelivery}
              aria-label={`${cell.iso}${isDelivery ? " (Delivery date)" : ""}${isPickup ? " (Pickup date)" : ""}`}
              className={classes.join(" ")}
              onClick={() => onSelectDeliveryDate(cell.iso!)}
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
}
