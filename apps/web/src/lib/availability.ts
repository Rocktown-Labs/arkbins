// Which delivery days are already full for a kit and rental length. The server is the
// authority (checkout re-checks every booking); this only greys out days in the picker.
import { useEffect, useState } from "react";

import { baseURL } from "./auth-client";
import { addDaysToIsoDate, deliveryWindowCode } from "./booking-validation";
import type { DeliveryWindow } from "./booking-validation";

// The server answers at most 42 days per call (MAX_CALENDAR_DAYS).
const PAGE_DAYS = 42;
const PAGES = 2;

export interface DayAvailability {
  date: string;
  open: boolean;
  reason: "past" | "totes" | "dollies" | "donation" | "crew" | null;
  windows: string[];
}

export interface Availability {
  // Days that can't take this booking (no stock or no crew time), keyed by ISO date.
  full: ReadonlySet<string>;
  // Open delivery window codes ("08-10") for each day the server answered.
  windows: ReadonlyMap<string, readonly string[]>;
}

const EMPTY: Availability = { full: new Set(), windows: new Map() };

const readPage = async (
  from: string,
  kit: string,
  days: number,
  signal: AbortSignal
): Promise<DayAvailability[]> => {
  const query = new URLSearchParams({
    count: String(PAGE_DAYS),
    days: String(days),
    from,
    kit,
  });
  const r = await fetch(`${baseURL}/api/availability/days?${query}`, {
    signal,
  });
  if (!r.ok) {
    return [];
  }
  const body: unknown = await r.json();
  if (body && typeof body === "object" && "days" in body) {
    return Array.isArray(body.days) ? (body.days as DayAvailability[]) : [];
  }
  return [];
};

const toAvailability = (rows: DayAvailability[]): Availability => {
  const full = new Set<string>();
  const windows = new Map<string, readonly string[]>();
  for (const row of rows) {
    if (row.reason !== null && row.reason !== "past") {
      full.add(row.date);
    }
    windows.set(row.date, row.windows);
  }
  return { full, windows };
};

export const useAvailability = (
  kit: string,
  days: number,
  from: string
): Availability => {
  const [state, setState] = useState<Availability>(EMPTY);
  useEffect(() => {
    const controller = new AbortController();
    const starts = Array.from({ length: PAGES }, (_, i) =>
      addDaysToIsoDate(from, i * PAGE_DAYS)
    );
    Promise.all(
      starts.map((start) => readPage(start, kit, days, controller.signal))
    )
      .then((pages) => {
        setState(toAvailability(pages.flat()));
        return null;
      })
      // Offline or blocked: show every day open; checkout still has the final say.
      .catch(() => null);
    return () => controller.abort();
  }, [kit, days, from]);
  return state;
};

// The delivery windows from `options` the server still has room for on `date`.
// Days the server didn't answer keep every option.
export const openWindows = (
  availability: Availability,
  date: string,
  options: readonly string[]
) => {
  const codes = availability.windows.get(date);
  if (!codes) {
    return [...options];
  }
  return options.filter((label) =>
    codes.includes(deliveryWindowCode(label as DeliveryWindow))
  );
};
