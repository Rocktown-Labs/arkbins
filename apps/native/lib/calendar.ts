// Month grid for the native date pickers. Dates are plain "YYYY-MM-DD" strings (the
// booking form's format) and the math runs in UTC, so the device time zone never
// shifts a day.

/** "YYYY-MM" for the month that holds `iso`. */
export const monthOf = (iso: string) => iso.slice(0, 7);

const parts = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { y, m };
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Moves a "YYYY-MM" month by `delta` months. */
export const addMonths = (month: string, delta: number) => {
  const { y, m } = parts(month);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-12" -> "December 2026". */
export const monthLabel = (month: string) => {
  const { y, m } = parts(month);
  return `${MONTHS[m - 1]} ${y}`;
};

export const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

/**
 * Weeks of the month, Sunday first. Days outside the month are null, so every
 * week has 7 cells and the grid lines up.
 */
export const monthGrid = (month: string): (string | null)[][] => {
  const { y, m } = parts(month);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d += 1) {
    cells.push(`${month}-${pad(d)}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
};

/** True when `iso` is inside the bookable range (both ends included). */
export const isBookable = (iso: string, minDate?: string, maxDate?: string) =>
  (!minDate || iso >= minDate) && (!maxDate || iso <= maxDate);

/**
 * The month grid with days before `firstShown` and after `lastShown` turned into
 * blanks, and weeks left empty dropped (web RentalCalendar rule), so past days
 * never show at all.
 */
export const visibleWeeks = (
  month: string,
  firstShown?: string,
  lastShown?: string
): (string | null)[][] =>
  monthGrid(month)
    .map((week) =>
      week.map((iso) =>
        iso && isBookable(iso, firstShown, lastShown) ? iso : null
      )
    )
    .filter((week) => week.some(Boolean));

/** Previous and next month buttons stay off once the range ends. */
export const canShowMonth = (
  month: string,
  minDate?: string,
  maxDate?: string
) =>
  (!minDate || month >= monthOf(minDate)) &&
  (!maxDate || month <= monthOf(maxDate));

/** True for days strictly between a start and an end (the rental span). */
export const isBetween = (iso: string, start?: string, end?: string) =>
  Boolean(start && end && iso > start && iso < end);
