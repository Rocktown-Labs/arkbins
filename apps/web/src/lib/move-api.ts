// Pure helpers for the move board, bin lookup and helper invites. No React, no network.
import type { Bin, BinStatus } from "../../../server/src/moves";

export const binStatusOrder: BinStatus[] = [
  "empty",
  "packing",
  "packed",
  "unpacked",
];

export const binStatusLabel: Record<BinStatus, string> = {
  empty: "Empty",
  packed: "Packed",
  packing: "Packing",
  unpacked: "Unpacked",
};

export const nextBinStatus = (status: BinStatus): BinStatus =>
  binStatusOrder[(binStatusOrder.indexOf(status) + 1) % binStatusOrder.length];

const UNASSIGNED = "Unassigned";

// Rooms in the customer's order, then any room only a bin knows about, then unassigned bins.
export const groupBinsByRoom = (bins: Bin[], rooms: string[]) => {
  const groups = new Map<string, Bin[]>(rooms.map((room) => [room, []]));
  for (const bin of bins) {
    const key = bin.room ?? UNASSIGNED;
    groups.set(key, [...(groups.get(key) ?? []), bin]);
  }
  const unassigned = groups.get(UNASSIGNED);
  groups.delete(UNASSIGNED);
  if (unassigned?.length) {
    groups.set(UNASSIGNED, unassigned);
  }
  return [...groups].map(([room, list]) => ({
    bins: list.toSorted((a, b) => a.code.localeCompare(b.code)),
    room,
  }));
};

// Accepts pasted lists ("BIN-001, bin 2\nDON-01"), scanned URLs and bare sticker codes.
export const parseBinCodes = (raw: string) => {
  const codes: string[] = [];
  for (const part of raw.split(/[\s,;]+/u)) {
    const path = part.split(/[?#]/u)[0] ?? "";
    const last = path.split("/").findLast(Boolean) ?? "";
    const match = /^(?<kind>BIN|DON)-?(?<digits>\d{1,3})$/iu.exec(last);
    const kind = match?.groups?.kind?.toUpperCase();
    const value = Number(match?.groups?.digits);
    if (!kind || !value) {
      continue;
    }
    const width = kind === "DON" ? 2 : 3;
    if (String(value).length > width) {
      continue;
    }
    const code = `${kind}-${String(value).padStart(width, "0")}`;
    if (!codes.includes(code)) {
      codes.push(code);
    }
  }
  return codes;
};

// A camera scan adds its sticker code to the typed list once; anything that is not a sticker
// QR (a website, a shop barcode) leaves the list as it was.
export const addScannedCode = (draft: string, scanned: string) => {
  const [code] = parseBinCodes(scanned);
  if (!code || parseBinCodes(draft).includes(code)) {
    return draft;
  }
  return draft.trim() ? `${draft.trim()}, ${code}` : code;
};

export const scanNote = (draft: string, scanned: string) => {
  const [code] = parseBinCodes(scanned);
  if (!code) {
    return "That QR code isn’t an ArkBins sticker.";
  }
  return parseBinCodes(draft).includes(code)
    ? `${code} is already in the list.`
    : `Added ${code} to the list.`;
};

// Codes scanned while a submit is in flight must survive it, so drop only what was sent.
export const withoutCodes = (draft: string, sent: string[]) =>
  parseBinCodes(draft)
    .filter((code) => !sent.includes(code))
    .join(", ");

export const packedCount = (bins: Bin[]) =>
  bins.filter((bin) => bin.status === "packed" || bin.status === "unpacked")
    .length;

export const JOIN_PATH = "/join";
const INVITE_KEY = "arkbins.invite";
const tokenPattern = /^[\w-]{43}$/u;

export const inviteTokenFromHash = (hash: string) => {
  const token = new URLSearchParams(hash.replace(/^#/u, "")).get("t") ?? "";
  return tokenPattern.test(token) ? token : "";
};

// The invite token lives in the URL fragment, which a sign-in redirect drops. Copy it to local
// storage first (a magic sign-in link can open a new tab); JoinInvite strips the fragment from the
// address bar once it has the token. It is single use and ignored after an hour.
const INVITE_TTL_MS = 60 * 60 * 1000;

export const stashInviteToken = (
  hash: string,
  storage: Pick<Storage, "setItem">,
  now = Date.now()
) => {
  const token = inviteTokenFromHash(hash);
  if (token) {
    saveInviteToken(storage, token, now);
  }
  return token;
};

export const saveInviteToken = (
  storage: Pick<Storage, "setItem">,
  token: string,
  now = Date.now()
) => storage.setItem(INVITE_KEY, JSON.stringify({ at: now, token }));

// localStorage can be missing or throw on access (private mode, storage blocked).
export const browserStorage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

const noStorage: Pick<Storage, "getItem" | "removeItem" | "setItem"> = {
  getItem: () => null,
  removeItem: () => null,
  setItem: () => null,
};

// Never let a storage failure break the page: fall back to not remembering.
export const safeStorage = (
  storage: Pick<Storage, "getItem" | "removeItem" | "setItem"> | null
): Pick<Storage, "getItem" | "removeItem" | "setItem"> =>
  storage
    ? {
        getItem: (key) => {
          try {
            return storage.getItem(key);
          } catch {
            return null;
          }
        },
        removeItem: (key) => {
          try {
            storage.removeItem(key);
          } catch {
            // Ignore: nothing else to clean up.
          }
        },
        setItem: (key, value) => {
          try {
            storage.setItem(key, value);
          } catch {
            // Ignore: the token is simply not kept across the sign-in redirect.
          }
        },
      }
    : noStorage;

export const peekInviteToken = (
  storage: Pick<Storage, "getItem">,
  now = Date.now()
) => {
  try {
    const { at, token } = JSON.parse(storage.getItem(INVITE_KEY) ?? "null") as {
      at: number;
      token: string;
    };
    const fresh = now - at >= 0 && now - at < INVITE_TTL_MS;
    return fresh && tokenPattern.test(token) ? token : "";
  } catch {
    return "";
  }
};

export const clearInviteToken = (storage: Pick<Storage, "removeItem">) =>
  storage.removeItem(INVITE_KEY);

export const binCodeFromPath = (path: string) => {
  const match = /^\/(?:q|bin)\/(?<code>[^/]+)\/?$/u.exec(path);
  try {
    return decodeURIComponent(match?.groups?.code ?? "");
  } catch {
    return "";
  }
};
