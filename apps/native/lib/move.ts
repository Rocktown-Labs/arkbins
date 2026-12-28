// The customer's move, as pure rules the Move, Bins, Search and Talk screens share: which order
// is active, bins grouped by room, search with highlights, spoken lists turned into items, and
// the activity feed. No React Native imports, so bun tests cover every rule.
import type { Bin, Move, Order } from "@arkbins/api-client";

export type BinItem = Bin["items"][number];
export type Helper = NonNullable<Move["helpers"]>[number];
export type Member = Move["members"][number];

const DAY_MS = 86_400_000;
export const DONATIONS = "Donations";
export const NO_ROOM = "No room yet";

/** Quick-add rooms on setup step 2 (prototype screen 4), in the order shown. */
export const ROOM_PRESETS = [
  "Kitchen",
  "Living room",
  "Primary bedroom",
  "Bathroom",
  "Bedroom 2",
  "Office",
  "Garage",
  "Closet",
] as const;

/** Helper avatar colours, the same set the website's setup wizard uses. */
export const MEMBER_PALETTE = [
  "#103F36",
  "#548674",
  "#D86234",
  "#8B6B3E",
  "#2E5B6B",
  "#6D4C5B",
] as const;

/** Roles a helper can carry on setup step 1. "Label only" means no invite is sent. */
export const HELPER_ROLES = [
  "Partner",
  "Roommate",
  "Child",
  "Label only",
] as const;

/** A sorted copy. Hermes has no Array#toSorted, so this copies, then sorts the copy. */
export const sortedCopy = <T>(
  list: readonly T[],
  compare: (a: T, b: T) => number
): T[] => {
  const copy = [...list];
  // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is missing on Hermes; `copy` is fresh.
  copy.sort(compare);
  return copy;
};

const ACTIVE: ReadonlySet<Order["status"]> = new Set(["booked", "delivered"]);

/**
 * The move the app opens on: a delivered order (packing has started) first, else the
 * soonest booked one. Null when nothing is active.
 */
export const activeOrder = <T extends Pick<Order, "status" | "startDate">>(
  orders: readonly T[]
): T | null => {
  const live = orders.filter((o) => ACTIVE.has(o.status));
  const rank = (o: T) => (o.status === "delivered" ? 0 : 1);
  const sorted = sortedCopy(
    live,
    (a, b) => rank(a) - rank(b) || a.startDate.localeCompare(b.startDate)
  );
  return sorted[0] ?? null;
};

const isoDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const today = (now: Date) =>
  Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

/** Whole days from today to the pickup date; 0 on pickup day, never negative. */
export const daysLeft = (endDate: string, now = new Date()) =>
  Math.max(0, Math.round((isoDay(endDate) - today(now)) / DAY_MS));

/** "Jordan Lee" → "JL", "kim" → "K". */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

export const firstName = (name: string | undefined | null) =>
  name?.trim().split(/\s+/u)[0] ?? "";

export const itemCount = (bin: Pick<Bin, "items">) =>
  bin.items.reduce((sum, item) => sum + item.quantity, 0);

export interface BinCounts {
  /** Stickers on the order (totes and donation bins). */
  labeled: number;
  /** Totes and donation bins the order rents. */
  rented: number;
  packed: number;
  empty: number;
  items: number;
}

export const binCounts = (
  bins: readonly Bin[],
  order: Pick<Move["order"], "totes" | "donationTotes">
): BinCounts => ({
  labeled: bins.length,
  rented: order.totes + order.donationTotes,
  packed: bins.filter((b) => b.status === "packed").length,
  empty: bins.filter((b) => b.items.length === 0).length,
  items: bins.reduce((sum, b) => sum + itemCount(b), 0),
});

export type BinFilter = "all" | "packed" | "empty";

export const filterBins = (bins: readonly Bin[], filter: BinFilter) => {
  if (filter === "packed") {
    return bins.filter((b) => b.status === "packed");
  }
  if (filter === "empty") {
    return bins.filter((b) => b.items.length === 0);
  }
  return [...bins];
};

export interface RoomGroup {
  room: string;
  donation: boolean;
  bins: Bin[];
}

/**
 * One row per room for the Bins tab: rooms in setup order, then rooms only bins mention,
 * then totes with no room, and Donations last. Empty setup rooms stay so a room can be filled.
 */
export const binsByRoom = (
  bins: readonly Bin[],
  rooms: readonly string[],
  { keepEmpty = true }: { keepEmpty?: boolean } = {}
): RoomGroup[] => {
  const totes = bins.filter((b) => b.kind === "tote");
  const donations = bins.filter((b) => b.kind === "donation");
  // Setup saves Donations with the rooms; it always gets its own group at the end.
  const named = [
    ...new Set(rooms.map((r) => r.trim()).filter((r) => r && r !== DONATIONS)),
  ];
  const extra = sortedCopy(
    [
      ...new Set(
        totes.map((b) => b.room).filter((r): r is string => Boolean(r))
      ),
    ].filter((r) => !named.includes(r)),
    (a, b) => a.localeCompare(b)
  );
  const groups: RoomGroup[] = [...named, ...extra].map((room) => ({
    room,
    donation: false,
    bins: totes.filter((b) => b.room === room),
  }));
  const unroomed = totes.filter((b) => !b.room);
  if (unroomed.length) {
    groups.push({ room: NO_ROOM, donation: false, bins: unroomed });
  }
  groups.push({ room: DONATIONS, donation: true, bins: donations });
  return keepEmpty ? groups : groups.filter((g) => g.bins.length > 0);
};

// ---------------------------------------------------------------------------
// Search (prototype screen 10): words in item names, rooms, labels and codes.
// ---------------------------------------------------------------------------
export interface Segment {
  text: string;
  hit: boolean;
}

const words = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .map((w) => w.trim())
    .filter(Boolean);

/** Splits text into plain and matched runs, for bold highlights. */
export const highlight = (text: string, query: string): Segment[] => {
  const terms = words(query);
  if (!(terms.length && text)) {
    return [{ text, hit: false }];
  }
  const lower = text.toLowerCase();
  const marks = Array.from({ length: text.length }, () => false);
  for (const term of terms) {
    let at = lower.indexOf(term);
    while (at !== -1) {
      marks.fill(true, at, at + term.length);
      at = lower.indexOf(term, at + term.length);
    }
  }
  const segments: Segment[] = [];
  for (const [i, char] of [...text].entries()) {
    const hit = marks[i] ?? false;
    const last = segments.at(-1);
    if (last && last.hit === hit) {
      last.text += char;
    } else {
      segments.push({ text: char, hit });
    }
  }
  return segments;
};

const matchesAll = (text: string, terms: readonly string[]) => {
  const lower = text.toLowerCase();
  return terms.every((t) => lower.includes(t));
};

export interface SearchHit {
  bin: Bin;
  /** True when the code, room or label matched (every item then counts). */
  binMatch: boolean;
  items: BinItem[];
}

export const searchMove = (bins: readonly Bin[], query: string) => {
  const terms = words(query);
  if (!terms.length) {
    return { hits: [] as SearchHit[], bins: 0, items: 0 };
  }
  const hits: SearchHit[] = [];
  for (const bin of bins) {
    const about = [bin.code, bin.room ?? "", bin.label ?? ""].join(" ");
    const binMatch = matchesAll(about, terms);
    const items = bin.items.filter((item) =>
      matchesAll(`${item.name} ${about}`, terms)
    );
    if (binMatch || items.length) {
      hits.push({ bin, binMatch, items: binMatch ? bin.items : items });
    }
  }
  return {
    hits,
    bins: hits.length,
    items: hits.reduce((sum, h) => sum + h.items.length, 0),
  };
};

// ---------------------------------------------------------------------------
// Talk (prototype screen 8): "six mugs, a cutting board and two sharp knives" → items.
// ---------------------------------------------------------------------------
const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  pair: 2,
  couple: 2,
  three: 3,
  few: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  dozen: 12,
  fifteen: 15,
  twenty: 20,
};
const SHARP = /\b(?:sharp|knife|knives|scissors|blades?|razors?|saws?)\b/iu;
const FRAGILE =
  /\b(?:fragile|glass(?:es|ware)?|ceramics?|china|porcelain|mirrors?|vases?|crystal)\b/iu;
const CARE_WORDS = /\b(?:sharp|fragile)\b/giu;
const SPLIT = /\s*(?:,|;|\.|\n|\band also\b|\band\b|\bplus\b)\s*/iu;
const FILLER =
  /^(?:(?:i(?:'m| am)? (?:packing|packed|put|have|got)|there(?:'s| is| are)|some|the|of)\s+)+/iu;
const LEADING_OF = /^of\s+/iu;
const MAX_QTY = 999;
const MAX_NAME = 100;

export interface ParsedItem {
  name: string;
  quantity: number;
  care?: "fragile" | "sharp";
}

const sentenceCase = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const parsePart = (raw: string): ParsedItem | null => {
  let rest = raw.trim().replace(FILLER, "");
  let quantity = 1;
  const digits = /^(?<count>\d{1,4})\s*(?:x\s+)?/iu.exec(rest);
  if (digits) {
    quantity = Number(digits.groups?.count);
    rest = rest.slice(digits[0].length);
  } else {
    const [first = ""] = rest.split(/\s+/u);
    const value = NUMBER_WORDS[first.toLowerCase()];
    if (value !== undefined) {
      quantity = value;
      rest = rest.slice(first.length).trim();
      // "a couple of", "a dozen", "a pair of"
      const [next = ""] = rest.split(/\s+/u);
      const after = NUMBER_WORDS[next.toLowerCase()];
      if (first.toLowerCase().startsWith("a") && after && after > 1) {
        quantity = after;
        rest = rest.slice(next.length).trim();
      }
    }
  }
  rest = rest.replace(LEADING_OF, "");
  let care: ParsedItem["care"];
  if (SHARP.test(rest)) {
    care = "sharp";
  } else if (FRAGILE.test(rest)) {
    care = "fragile";
  }
  const name = rest.replaceAll(CARE_WORDS, "").replaceAll(/\s+/gu, " ").trim();
  if (!name) {
    return null;
  }
  return {
    name: sentenceCase(name).slice(0, MAX_NAME),
    quantity: Math.min(MAX_QTY, Math.max(1, quantity)),
    ...(care ? { care } : {}),
  };
};

export const parseSpoken = (text: string): ParsedItem[] =>
  text
    .split(SPLIT)
    .map(parsePart)
    .filter((item): item is ParsedItem => item !== null);

/** Adds new items to a bin's list; the same name raises its quantity instead of repeating. */
export const mergeItems = (
  current: readonly BinItem[],
  added: readonly (ParsedItem & {
    source?: BinItem["source"];
    photoId?: string;
  })[],
  makeId: () => string
): BinItem[] => {
  const next = current.map((item) => ({ ...item }));
  for (const item of added) {
    const same = next.find(
      (i) => i.name.toLowerCase() === item.name.toLowerCase()
    );
    if (same) {
      same.quantity = Math.min(MAX_QTY, same.quantity + item.quantity);
      same.care ??= item.care;
    } else {
      next.push({ id: makeId(), ...item });
    }
  }
  return next;
};

// ---------------------------------------------------------------------------
// Notifications (prototype screen 5a), built from what the move already records.
// ---------------------------------------------------------------------------
export interface Activity {
  id: string;
  kind: "joined" | "invited" | "packed" | "pickup" | "delivered";
  title: string;
  sub: string;
  at: string;
}

const PICKUP_SOON_DAYS = 2;

export const activityFeed = (
  move: Pick<Move, "bins" | "helpers" | "order">,
  now = new Date()
): Activity[] => {
  const feed: Activity[] = [];
  for (const h of move.helpers ?? []) {
    if (h.state === "joined" && h.acceptedAt) {
      feed.push({
        id: `joined-${h.id}`,
        kind: "joined",
        title: `${h.name} joined your move`,
        sub: "They can scan bins and add items now.",
        at: h.acceptedAt,
      });
    } else if (h.state === "invited") {
      feed.push({
        id: `invited-${h.id}`,
        kind: "invited",
        title: `Invite ready for ${h.name}`,
        sub: "Waiting for them to open the link.",
        at: h.createdAt,
      });
    }
  }
  for (const bin of move.bins) {
    if (bin.status === "packed") {
      const n = itemCount(bin);
      feed.push({
        id: `packed-${bin.code}-${bin.updatedAt}`,
        kind: "packed",
        title: `${bin.code} packed`,
        sub: `${bin.room ?? "No room"} · ${n} ${n === 1 ? "item" : "items"}`,
        at: bin.updatedAt,
      });
    }
  }
  const left = daysLeft(move.order.endDate, now);
  if (move.order.status === "delivered" && left <= PICKUP_SOON_DAYS) {
    feed.push({
      id: `pickup-${move.order.endDate}`,
      kind: "pickup",
      title:
        left === 0
          ? "Pickup is today"
          : `Pickup in ${left} ${left === 1 ? "day" : "days"}`,
      sub: "Stack packed totes by the door for the crew.",
      at: new Date(today(now)).toISOString(),
    });
  }
  return sortedCopy(feed, (a, b) => b.at.localeCompare(a.at));
};

export const isToday = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
};

/** "2m", "3h", "Yesterday", "Dec 21". */
export const ago = (iso: string, now = new Date()) => {
  const ms = now.getTime() - Date.parse(iso);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) {
    return "Now";
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (isToday(iso, now)) {
    return `${Math.floor(minutes / 60)}h`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isToday(iso, yesterday)) {
    return "Yesterday";
  }
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
};

export const unreadCount = (feed: readonly Activity[], seenAt: string | null) =>
  feed.filter((a) => !seenAt || a.at > seenAt).length;

const UNDERSCORES = /_/gu;

/** "missing_tote" becomes "Missing tote" for issue tags. */
export const issueLabel = (category: string) => {
  const spaced = category.replaceAll(UNDERSCORES, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};
