// Pure rules for the crew screens (Pick & Load, Drop-off, one bin's record). They follow
// the website's field screens in apps/web/src/components/admin-field.tsx and the server
// checks in apps/server/src/dispatch.ts.
import type {
  Bin,
  Dispatch,
  FleetEvent,
  FleetStatus,
  FleetUnit,
  Order,
} from "@arkbins/api-client";

import { parseBinCodes, shortRef } from "@/lib/shared";

// Matches the server's VERIFY_COUNT: totes the driver scans at the door.
export const VERIFY_COUNT = 2;

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const clock = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
  timeZone: "America/Chicago",
});
export const stamp = (iso: string | null) =>
  iso ? clock.format(new Date(iso)) : "";

export interface AddResult {
  added: string[];
  alreadyOnOrder: string[];
  bins: Bin[];
  inUse: string[];
  overLimit: string[];
  unavailable: string[];
}

export const scanSummary = (result: AddResult) =>
  [
    result.added.length > 0 && `Loaded ${result.added.join(", ")}.`,
    result.alreadyOnOrder.length > 0 &&
      `Already scanned: ${result.alreadyOnOrder.join(", ")}.`,
    result.inUse.length > 0 &&
      `Out on another order: ${result.inUse.join(", ")}.`,
    result.unavailable.length > 0 &&
      `In the wash bay, on warranty hold or retired: ${result.unavailable.join(", ")}.`,
    result.overLimit.length > 0 &&
      `More than this order needs: ${result.overLimit.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");

type Pieces = Pick<Order, "totes" | "donationTotes" | "dollies">;

export const loadProgress = (order: Pieces, bins: Pick<Bin, "kind">[]) => {
  const totes = bins.filter((b) => b.kind === "tote").length;
  const donation = bins.length - totes;
  return {
    totes,
    donation,
    complete: totes >= order.totes && donation >= order.donationTotes,
  };
};

// What a door scan means for the drop-off checklist. Only codes already on the order count.
export const checkDropScan = (
  raw: string,
  live: ReadonlySet<string>,
  verified: string[]
) => {
  const codes = parseBinCodes(raw);
  if (codes.length === 0) {
    return { error: "That isn't an ArkBins sticker code.", verified };
  }
  const stray = codes.filter((c) => !live.has(c));
  if (stray.length > 0) {
    return {
      error: `${stray.join(", ")} isn't on this order. Check the stack.`,
      verified,
    };
  }
  return { error: "", verified: [...new Set([...verified, ...codes])] };
};

export const dropState = (
  dispatch: Pick<Dispatch, "enRouteAt" | "arrivedAt" | "hasProofPhoto">,
  liveCount: number,
  verifiedCount: number,
  contactless: boolean
) => {
  const required = Math.min(VERIFY_COUNT, liveCount);
  const scanDone = verifiedCount >= required;
  const photoDone = dispatch.hasProofPhoto;
  const canComplete =
    Boolean(dispatch.arrivedAt) && scanDone && (!contactless || photoDone);
  const hint = (() => {
    if (!dispatch.enRouteAt) {
      return "Start with \u201COn the way\u201D.";
    }
    if (!dispatch.arrivedAt) {
      return "Tap Arrived to unlock the scan.";
    }
    if (!scanDone) {
      return `Scan ${plural(required - verifiedCount, "more tote", "more totes")}.`;
    }
    return contactless && !photoDone
      ? "Take the drop-off photo to finish."
      : "Ready to complete.";
  })();
  return { required, scanDone, photoDone, canComplete, hint };
};

export const FLEET_STATUS_LABEL: Record<FleetStatus, string> = {
  available: "Available",
  retired: "Retired",
  sanitizing: "Wash bay",
  warranty: "Warranty hold",
};
export const FLEET_STATUSES = Object.keys(FLEET_STATUS_LABEL) as FleetStatus[];

export interface LiveUse {
  orderId: string;
  status: "booked" | "delivered";
  city: string;
  startDate: string;
  loaded: boolean;
}

export const unitLocation = (
  unit: Pick<FleetUnit, "status"> | null,
  live: LiveUse | null
) => {
  if (live) {
    if (live.status === "delivered") {
      return { label: "With customer", detail: live.city };
    }
    return live.loaded
      ? { label: "On the truck", detail: "Loaded for delivery" }
      : { label: "Assigned to order", detail: `Delivery ${live.startDate}` };
  }
  const where: Record<FleetStatus, { label: string; detail: string }> = {
    available: { label: "Warehouse shelf", detail: "Ready to rent" },
    retired: { label: "Retired", detail: "Out of service" },
    sanitizing: { label: "Wash bay", detail: "Waiting to be cleaned" },
    warranty: { label: "Warranty hold", detail: "Waiting on an exchange" },
  };
  return unit ? where[unit.status] : null;
};

const statusName = (value: unknown) =>
  FLEET_STATUS_LABEL[value as FleetStatus] ?? String(value);

export const eventSummary = (event: Pick<FleetEvent, "type" | "detail">) => {
  const d = event.detail ?? {};
  const order = typeof d.orderId === "string" ? shortRef(d.orderId) : "";
  switch (event.type) {
    case "intake": {
      return d.receiptRef
        ? `Registered into the fleet (receipt ${String(d.receiptRef)})`
        : "Registered into the fleet";
    }
    case "dispatch": {
      return `Scanned onto order ${order}`;
    }
    case "return": {
      return `Picked up from order ${order}, sent to the wash bay`;
    }
    case "sticker": {
      return `Sticker reprinted (Rev #${String(d.revision)})`;
    }
    case "status": {
      return `Status ${statusName(d.from)} to ${statusName(d.to)}`;
    }
    default: {
      if (typeof d.reprintReason === "string") {
        return `Reprint reason: ${d.reprintReason}`;
      }
      return d.note ? `Note: ${String(d.note)}` : "Note cleared";
    }
  }
};

export const binKind = (code: string) =>
  code.startsWith("DON") ? ("donation" as const) : ("tote" as const);
