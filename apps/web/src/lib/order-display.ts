import type { Order } from "../../../server/src/orders";
import { PACKAGE_TO_KIT } from "./booking-kit";
import type { KitId } from "./booking-kit";
// Display helpers that let the restored admin and customer panels show live
// orders with the same labels and chips as the original demo.
import { MOVE_PACKAGES } from "./bundles";
import type { PackageKey } from "./bundles";

// Derived from the server type so a new or renamed status fails to compile here.
export type LiveOrderStatus = Order["status"];

interface StatusMeta {
  label: string;
  // Existing demo chip classes: scheduled, out and returned.
  chip: string;
}

const ADMIN_STATUS: Record<LiveOrderStatus, StatusMeta> = {
  booked: { label: "Scheduled", chip: "status-scheduled" },
  delivered: { label: "With Customer", chip: "status-out" },
  picked_up: { label: "Returned", chip: "status-returned" },
  cancelled: { label: "Cancelled", chip: "status-cancelled" },
};

const CUSTOMER_STATUS: Record<LiveOrderStatus, StatusMeta> = {
  booked: { label: "Scheduled", chip: "status-scheduled" },
  delivered: { label: "Active Rental", chip: "status-out" },
  picked_up: { label: "Returned", chip: "status-returned" },
  cancelled: { label: "Cancelled", chip: "status-cancelled" },
};

export const adminStatus = (status: LiveOrderStatus) => ADMIN_STATUS[status];
export const customerStatus = (status: LiveOrderStatus) =>
  CUSTOMER_STATUS[status];

const KIT_NAME = Object.fromEntries(
  (Object.entries(PACKAGE_TO_KIT) as [PackageKey, KitId][]).map(
    ([pkg, kit]) => [kit, MOVE_PACKAGES[pkg].name]
  )
) as Record<KitId, string>;

export const kitName = (kit: KitId) => KIT_NAME[kit];

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const pieceSummary = (order: {
  totes: number;
  dollies: number;
  donationTotes: number;
}) =>
  [
    plural(order.totes, "tote", "totes"),
    plural(order.dollies, "dolly", "dollies"),
    order.donationTotes > 0 ? `${order.donationTotes} red donation` : "",
  ]
    .filter(Boolean)
    .join(" · ");

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// ISO calendar dates (2026-12-21) shown as "Dec 21, 2026" without a time zone shift.
export const formatOrderDate = (iso: string) =>
  shortDate.format(new Date(`${iso}T00:00:00Z`));

const WINDOW_TEXT: Record<string, string> = {
  "06-08": "6:00 AM – 8:00 AM",
  "08-10": "8:00 AM – 10:00 AM",
  "10-12": "10:00 AM – 12:00 PM",
  "12-14": "12:00 PM – 2:00 PM",
  "14-16": "2:00 PM – 4:00 PM",
  "16-18": "4:00 PM – 6:00 PM",
  "18-20": "6:00 PM – 8:00 PM",
};

export const windowText = (code: string) => WINDOW_TEXT[code] ?? code;

const DAY_MS = 86_400_000;

// Whole days from today (Arkansas date) to an ISO date; negative when it passed.
export const daysUntil = (iso: string, todayIso: string) =>
  Math.round((Date.parse(iso) - Date.parse(todayIso)) / DAY_MS);

export const isActiveOrder = (status: LiveOrderStatus) =>
  status === "booked" || status === "delivered";

// The next date the customer cares about: delivery while booked, pickup once delivered.
export const nextMilestone = (
  order: { status: LiveOrderStatus; startDate: string; endDate: string },
  todayIso: string
) => {
  const delivery = order.status === "booked";
  const date = delivery ? order.startDate : order.endDate;
  const days = daysUntil(date, todayIso);
  let value = `${days} days`;
  if (days === 0) {
    value = "Today";
  } else if (days === 1) {
    value = "Tomorrow";
  } else if (days < 0) {
    value = "Overdue";
  }
  return { label: delivery ? "Delivery" : "Pickup", value, date };
};

export const mapsHref = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export const initials = (name: string) =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";

// Order IDs are UUIDs; the first block is enough to recognise and search for an order.
export const shortRef = (id: string) => `#${id.slice(0, 8)}`;

export const formatCents = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
