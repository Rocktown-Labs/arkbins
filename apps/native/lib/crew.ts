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
  PickupState,
  ReceiveMethod,
} from "@arkbins/api-client";

import { sortedCopy } from "@/lib/move";
import { parseBinCodes, shortRef } from "@/lib/shared";

// Matches the server's VERIFY_COUNT: totes the driver scans at the door.
export const VERIFY_COUNT = 1;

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

// What the door needs: only the customer's choice is shown. Orders booked before the choice
// existed go contactless (scan one tote, photo the spot), which the server accepts for them.
export type DoorMethod = ReceiveMethod;
export const doorMethod = (receiveMethod: ReceiveMethod | null): DoorMethod =>
  receiveMethod ?? "contactless";

export const CODE_PATTERN = /^\d{4}$/u;

// The step strip for each choice. Contactless: scan a tote, photo. Code: scan a tote, get their
// code. Scan: knock and show the door pass; the customer scans it and a tote themselves.
export const dropSteps = (method: DoorMethod) => {
  const middle = {
    contactless: [
      { key: "scan", label: "Scan" },
      { key: "proof", label: "Photo" },
    ],
    code: [
      { key: "scan", label: "Scan" },
      { key: "proof", label: "Code" },
    ],
    scan: [
      { key: "scan", label: "Knock" },
      { key: "proof", label: "Customer scans" },
    ],
  }[method];
  return [
    { key: "way", label: "On way" },
    { key: "arrived", label: "Arrived" },
    ...middle,
    { key: "done", label: "Done" },
  ];
};

export const DOOR_PASS_PREFIX = "ARKBINS-DOOR:";
export const doorPassQr = (pass: string) => `${DOOR_PASS_PREFIX}${pass}`;

export const dropState = (
  dispatch: Pick<
    Dispatch,
    "enRouteAt" | "arrivedAt" | "hasProofPhoto" | "customerReceivedAt"
  >,
  liveCount: number,
  verifiedCount: number,
  method: DoorMethod,
  // 'code' handoff: true once the server said the code the customer read out matches.
  codeOk = false
) => {
  // For a scan handoff the customer's own tote scan stands in for the crew's.
  const required = method === "scan" ? 0 : Math.min(VERIFY_COUNT, liveCount);
  const scanDone = verifiedCount >= required;
  const photoDone = dispatch.hasProofPhoto;
  const proofDone = {
    contactless: photoDone,
    code: codeOk,
    scan: Boolean(dispatch.customerReceivedAt),
  }[method];
  const canComplete = Boolean(dispatch.arrivedAt) && scanDone && proofDone;
  const hint = (() => {
    if (!dispatch.enRouteAt) {
      return "Start with \u201COn the way\u201D.";
    }
    if (!dispatch.arrivedAt) {
      return "Slide to arrive when you're at the door.";
    }
    if (!scanDone) {
      return `Scan ${plural(required - verifiedCount, "tote", "totes")} from the stack.`;
    }
    if (proofDone) {
      return "Ready to finish.";
    }
    return {
      contactless: "Take the drop-off photo to finish.",
      code: "Ask the customer for their 4-digit code.",
      scan: "Knock. The customer scans your phone, then one tote.",
    }[method];
  })();
  // Shown on the locked finish slide, so the crew always sees what unlocks it.
  const lock = (() => {
    if (!scanDone) {
      return "Scan a tote to unlock";
    }
    return {
      contactless: "Take the photo to unlock",
      code: "Enter their code to unlock",
      scan: "Waiting for the customer",
    }[method];
  })();
  return { required, scanDone, photoDone, proofDone, canComplete, hint, lock };
};

// The handoff at the door as an accordion: the step being worked on is open, a finished one
// folds to a line, and the next one waits closed until the one before it is done.
export type PanelState = "done" | "open" | "locked";
export type PanelKey = "scan" | "photo" | "code" | "pass" | "tote";

const stage = (done: boolean, ready: boolean): PanelState => {
  if (done) {
    return "done";
  }
  return ready ? "open" : "locked";
};

export const handoffPanels = (
  method: DoorMethod,
  d: Pick<
    Dispatch,
    "doorPassScannedAt" | "customerReceivedAt" | "hasProofPhoto"
  >,
  scanDone: boolean,
  codeOk: boolean
): { key: PanelKey; state: PanelState }[] => {
  if (method === "scan") {
    const received = Boolean(d.customerReceivedAt);
    const passDone = received || Boolean(d.doorPassScannedAt);
    return [
      { key: "pass", state: stage(passDone, true) },
      { key: "tote", state: stage(received, passDone) },
    ];
  }
  const proof = method === "code" ? codeOk : d.hasProofPhoto;
  return [
    { key: "scan", state: stage(scanDone, true) },
    {
      key: method === "code" ? "code" : "photo",
      state: stage(scanDone && proof, scanDone),
    },
  ];
};

// What is still out at the customer's on a pickup. Only scanned totes count as returned.
export const pickupGap = (
  p: Pick<
    PickupState,
    "totes" | "donationTotes" | "scannedTotes" | "scannedDonation"
  >
) => {
  const missingTotes = Math.max(p.totes - p.scannedTotes, 0);
  const missingDonation = Math.max(p.donationTotes - p.scannedDonation, 0);
  const missing = missingTotes + missingDonation;
  return { missingTotes, missingDonation, missing, complete: missing === 0 };
};

export const missingText = (gap: ReturnType<typeof pickupGap>) =>
  [
    gap.missingTotes > 0 && plural(gap.missingTotes, "tote", "totes"),
    gap.missingDonation > 0 &&
      plural(gap.missingDonation, "red donation tote", "red donation totes"),
  ]
    .filter(Boolean)
    .join(" and ");

// A pickup with 80 totes can't list every row. The screen shows one big count, the totes
// still out (sorted, so the crew can read stickers off the stack), and any strays.
export const pickupBoard = (
  bins: Pick<PickupState["bins"][number], "code" | "kind" | "pickedUpAt">[],
  pending: ReadonlySet<string> = new Set()
) => {
  const back = (b: (typeof bins)[number]) =>
    Boolean(b.pickedUpAt) || pending.has(b.code);
  const left = bins.filter((b) => !back(b)).map((b) => b.code);
  const kinds = (kind: "tote" | "donation") => {
    const all = bins.filter((b) => b.kind === kind);
    return { total: all.length, back: all.filter(back).length };
  };
  return {
    total: bins.length,
    back: bins.length - left.length,
    left: sortedCopy(left, (a, b) => a.localeCompare(b)),
    totes: kinds("tote"),
    donation: kinds("donation"),
  };
};

// The "View all" sheet: every tote on the order as a tile, totes before red donation bins.
export type ToteView = "out" | "back" | "all";
export interface ToteTile {
  code: string;
  kind: "tote" | "donation";
  state: "back" | "saving" | "out";
}

const tileState = (
  b: Pick<PickupState["bins"][number], "code" | "pickedUpAt">,
  pending: ReadonlySet<string>
): ToteTile["state"] => {
  if (b.pickedUpAt) {
    return "back";
  }
  return pending.has(b.code) ? "saving" : "out";
};

export const toteTiles = (
  bins: Pick<PickupState["bins"][number], "code" | "kind" | "pickedUpAt">[],
  pending: ReadonlySet<string> = new Set()
): ToteTile[] =>
  sortedCopy(
    bins.map((b) => ({
      code: b.code,
      kind: b.kind,
      state: tileState(b, pending),
    })),
    (a, b) =>
      a.kind === b.kind
        ? a.code.localeCompare(b.code)
        : Number(a.kind === "donation") - Number(b.kind === "donation")
  );

const DASH = /-/gu;

// "42", "bin042" and "BIN-042" all find BIN-042.
export const filterTiles = (
  tiles: readonly ToteTile[],
  view: ToteView,
  query = ""
) => {
  const q = query.trim().toUpperCase().replaceAll(DASH, "");
  const inView = (t: ToteTile) => {
    if (view === "all") {
      return true;
    }
    return view === "back" ? t.state !== "out" : t.state === "out";
  };
  return tiles.filter(
    (t) => inView(t) && (!q || t.code.replaceAll(DASH, "").includes(q))
  );
};

// A continuous sweep reads the same sticker many times. Only new codes on the order go to the
// server; repeats are ignored quietly and codes from another order are reported once.
export const sortScan = (
  raw: string,
  onOrder: ReadonlySet<string>,
  seen: ReadonlySet<string>
) => {
  const codes = parseBinCodes(raw);
  return {
    valid: codes.length > 0,
    fresh: codes.filter((c) => onOrder.has(c) && !seen.has(c)),
    stray: codes.filter((c) => !(onOrder.has(c) || seen.has(c))),
  };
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
