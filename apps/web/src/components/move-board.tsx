import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import type { Bin, Helper, Move, MoveSummary } from "../../../server/src/moves";
import {
  addScannedCode,
  binStatusLabel,
  groupBinsByRoom,
  nextBinStatus,
  packedCount,
  parseBinCodes,
  browserStorage,
  clearInviteToken,
  inviteTokenFromHash,
  peekInviteToken,
  safeStorage,
  saveInviteToken,
  scanNote,
  withoutCodes,
} from "../lib/move-api";
import { BinPhotos } from "./bin-photos";
import { QrCameraScanner } from "./QrCameraScanner";

const baseURL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

interface Result<T> {
  ok: boolean;
  status: number;
  body: T & { error?: string };
}

const request = async <T,>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<Result<T>> => {
  const response = await fetch(`${baseURL}/api${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    method,
  });
  const parsed = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  return { body: parsed, ok: response.ok, status: response.status };
};

const failure = (result: Result<unknown>, fallback: string) =>
  typeof result.body.error === "string" ? result.body.error : fallback;

const orderPath = (orderId: string) => `/orders/${encodeURIComponent(orderId)}`;

interface AddResult {
  added: string[];
  alreadyOnOrder: string[];
  bins: Bin[];
  inUse: string[];
  overLimit: string[];
  unavailable?: string[];
}

const addSummary = (result: AddResult) =>
  [
    result.added.length && `Added ${result.added.join(", ")}.`,
    result.alreadyOnOrder.length &&
      `Already on this move: ${result.alreadyOnOrder.join(", ")}.`,
    result.inUse.length &&
      `In use on another move: ${result.inUse.join(", ")}.`,
    result.overLimit.length &&
      `Over the number of totes on this order: ${result.overLimit.join(", ")}.`,
    result.unavailable?.length &&
      `Not available to rent right now: ${result.unavailable.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");

const AddBins = ({
  orderId,
  onAdded,
}: {
  orderId: string;
  onAdded: (bins: Bin[]) => void;
}) => {
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const codes = parseBinCodes(draft);
    if (!codes.length) {
      setNote("Enter sticker codes like BIN-001 or DON-01.");
      return;
    }
    setBusy(true);
    try {
      const result = await request<AddResult>(
        `${orderPath(orderId)}/bins`,
        "POST",
        { codes }
      );
      if (result.ok) {
        onAdded(result.body.bins);
        setNote(addSummary(result.body) || "Nothing changed.");
        setDraft((prev) => withoutCodes(prev, codes));
      } else {
        setNote(failure(result, "Couldn’t add those bins. Try again."));
      }
    } catch {
      setNote("Couldn’t add those bins. Try again.");
    }
    setBusy(false);
  };
  return (
    <form className="add-bins" onSubmit={submit}>
      <label>
        Add bins by sticker code
        <textarea
          placeholder="BIN-001, BIN-002, DON-01"
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <button className="btn btn-primary" disabled={busy} type="submit">
        Add bins
      </button>
      <button type="button" onClick={() => setScanning((on) => !on)}>
        {scanning ? "Done scanning" : "Scan stickers with camera"}
      </button>
      {scanning && (
        <QrCameraScanner
          autoStart
          compact
          cooldownMs={800}
          title="Scan bin stickers"
          onClose={() => setScanning(false)}
          onScan={(raw) => {
            setNote(scanNote(draft, raw));
            setDraft((prev) => addScannedCode(prev, raw));
          }}
        />
      )}
      {note && <output>{note}</output>}
    </form>
  );
};

export const BinCard = ({
  bin,
  canRemove,
  members,
  onChange,
  onRemove,
  orderId,
  rooms,
}: {
  bin: Bin;
  canRemove: boolean;
  members: Move["members"];
  onChange: (patch: Partial<Bin>) => Promise<boolean>;
  onRemove?: () => Promise<void>;
  orderId: string;
  rooms: string[];
}) => {
  const [item, setItem] = useState("");
  const next = nextBinStatus(bin.status);
  const addItem = async (event: FormEvent) => {
    event.preventDefault();
    const name = item.trim();
    if (!name) {
      return;
    }
    const saved = await onChange({
      items: [
        ...bin.items,
        { id: crypto.randomUUID(), name: name.slice(0, 80), quantity: 1 },
      ],
    });
    if (saved) {
      setItem("");
    }
  };
  return (
    <article aria-label={bin.code} className="bin-card">
      <header>
        <strong>{bin.code}</strong>
        {bin.kind === "donation" && <span> · Donation</span>}
        {bin.label && <span> · {bin.label}</span>}
      </header>
      <button type="button" onClick={() => onChange({ status: next })}>
        {binStatusLabel[bin.status]} → {binStatusLabel[next]}
      </button>
      <label>
        Room
        <select
          value={bin.room ?? ""}
          onChange={(event) => onChange({ room: event.target.value || null })}
        >
          <option value="">Unassigned</option>
          {bin.room && !rooms.includes(bin.room) && (
            <option value={bin.room}>{bin.room}</option>
          )}
          {rooms.map((room) => (
            <option key={room} value={room}>
              {room}
            </option>
          ))}
        </select>
      </label>
      <label>
        Packer
        <select
          value={bin.assigneeId ?? ""}
          onChange={(event) =>
            onChange({ assigneeId: event.target.value || null })
          }
        >
          <option value="">Anyone</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      <ul>
        {bin.items.map((entry) => (
          <li key={entry.id}>
            {entry.name}
            {entry.quantity > 1 && ` ×${entry.quantity}`}{" "}
            <button
              aria-label={`Remove ${entry.name}`}
              type="button"
              onClick={() =>
                onChange({
                  items: bin.items.filter((other) => other.id !== entry.id),
                })
              }
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={addItem}>
        <input
          aria-label={`Add item to ${bin.code}`}
          maxLength={80}
          placeholder="Add an item"
          value={item}
          onChange={(event) => setItem(event.target.value)}
        />
        <button type="submit">Add</button>
      </form>
      <BinPhotos code={bin.code} orderId={orderId} />
      {canRemove && onRemove && (
        <button type="button" onClick={onRemove}>
          Remove bin
        </button>
      )}
    </article>
  );
};

interface InviteResult {
  helper: Helper;
  inviteUrl: string;
  sent: false;
}

const helperState: Record<Helper["state"], string> = {
  expired: "Link expired",
  invited: "Invited",
  joined: "Joined",
  revoked: "Removed",
};

export const HelperInvites = ({
  helpers,
  members,
  orderId,
  onChange,
}: {
  helpers: Helper[];
  members: Move["members"];
  orderId: string;
  onChange: () => void;
}) => {
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [memberId, setMemberId] = useState("");
  const [link, setLink] = useState<{
    helperId: string;
    name: string;
    url: string;
  }>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (
    send: () => Promise<Result<InviteResult | Helper>>,
    helperId = ""
  ) => {
    setBusy(true);
    setNote("");
    try {
      const result = await send();
      if (!result.ok) {
        setNote(failure(result, "That didn’t work. Try again."));
      } else if ("inviteUrl" in result.body) {
        const { helper, inviteUrl } = result.body;
        setLink({ helperId: helper.id, name: helper.name, url: inviteUrl });
      } else if (helperId) {
        // A removed helper's link no longer works; stop offering it.
        setLink((current) =>
          current?.helperId === helperId ? undefined : current
        );
      }
      onChange();
    } catch {
      setNote("That didn’t work. Try again.");
    }
    setBusy(false);
  };
  const invite = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setNote("Add the helper’s name.");
      return;
    }
    void run(async () => {
      const result = await request<InviteResult>(
        `${orderPath(orderId)}/helpers`,
        "POST",
        {
          contact: contact.trim() || undefined,
          memberId: memberId || undefined,
          name: name.trim(),
        }
      );
      if (result.ok) {
        setName("");
        setContact("");
        setMemberId("");
      }
      return result;
    });
  };
  const copy = async () => {
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link.url);
      setNote("Link copied.");
    } catch {
      setNote("Copy failed. Select the link and copy it.");
    }
  };
  return (
    <section aria-label="Helpers" className="helper-invites">
      <h4>Helpers</h4>
      <p>
        Invite friends to pack with you. We never message anyone for you: copy
        the link and send it yourself. Each link works once, for 7 days.
      </p>
      <form onSubmit={invite}>
        <label>
          Name
          <input
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          Phone or email (optional, only for you)
          <input
            maxLength={254}
            value={contact}
            onChange={(event) => setContact(event.target.value)}
          />
        </label>
        {members.length > 0 && (
          <label>
            Matches household member
            <select
              value={memberId}
              onChange={(event) => setMemberId(event.target.value)}
            >
              <option value="">None</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="btn btn-primary" disabled={busy} type="submit">
          Create invite link
        </button>
      </form>
      {link && (
        <div className="invite-link">
          <p>
            Invite link for {link.name}. It is shown only now; make a new one if
            you lose it.
          </p>
          <input aria-label="Invite link" readOnly value={link.url} />
          <button type="button" onClick={copy}>
            Copy invite link
          </button>
        </div>
      )}
      {note && <p role="alert">{note}</p>}
      <ul>
        {helpers.map((helper) => (
          <li key={helper.id}>
            {helper.name} · {helperState[helper.state]}
            {helper.contact && ` · ${helper.contact}`}
            {(helper.state === "invited" || helper.state === "expired") && (
              <button
                disabled={busy}
                type="button"
                onClick={() =>
                  run(() =>
                    request<InviteResult>(
                      `${orderPath(orderId)}/helpers/${encodeURIComponent(helper.id)}/link`,
                      "POST"
                    )
                  )
                }
              >
                New link
              </button>
            )}
            {helper.state !== "revoked" && (
              <button
                disabled={busy}
                type="button"
                onClick={() =>
                  run(
                    () =>
                      request<Helper>(
                        `${orderPath(orderId)}/helpers/${encodeURIComponent(helper.id)}`,
                        "DELETE"
                      ),
                    helper.id
                  )
                }
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export const MoveBoard = ({ orderId }: { orderId: string }) => {
  const [move, setMove] = useState<Move>();
  const [error, setError] = useState("");
  const [bulkRoom, setBulkRoom] = useState("");
  const apply = useCallback((result: Result<Move>) => {
    if (result.ok) {
      setMove(result.body);
      setError("");
    } else {
      setError(failure(result, "Unable to open this move."));
    }
    return null;
  }, []);
  const load = useCallback(
    (isCurrent: () => boolean = () => true) =>
      request<Move>(`${orderPath(orderId)}/move`)
        .then((result) => isCurrent() && apply(result))
        .catch(
          () => isCurrent() && setError("Couldn’t load this move. Try again.")
        ),
    [apply, orderId]
  );
  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => {
      current = false;
    };
  }, [load]);
  if (!move) {
    return error ? <p role="alert">{error}</p> : <p>Loading bins…</p>;
  }
  // Functional updates: several saves can be in flight, and each must merge into the latest bins.
  const editBins = (change: (bins: Bin[]) => Bin[]) =>
    setMove((prev) => prev && { ...prev, bins: change(prev.bins) });
  const setBins = (bins: Bin[]) => editBins(() => bins);
  const replaceBin = (bin: Bin) =>
    editBins((bins) => bins.map((b) => (b.code === bin.code ? bin : b)));
  const update = async (bin: Bin, patch: Partial<Bin>) => {
    try {
      const result = await request<Bin & { bin?: Bin }>(
        `${orderPath(orderId)}/bins/${encodeURIComponent(bin.code)}`,
        "PATCH",
        { ...patch, expectedUpdatedAt: bin.updatedAt }
      );
      if (result.ok) {
        replaceBin(result.body);
        setError("");
        return true;
      }
      if (result.body.bin) {
        replaceBin(result.body.bin);
      }
      setError(failure(result, "Couldn’t save that bin."));
    } catch {
      setError("Couldn’t save that bin. Try again.");
    }
    return false;
  };
  const remove = async (bin: Bin) => {
    try {
      const result = await request(
        `${orderPath(orderId)}/bins/${encodeURIComponent(bin.code)}`,
        "DELETE"
      );
      if (result.ok) {
        editBins((bins) => bins.filter((b) => b.code !== bin.code));
      } else {
        setError(failure(result, "Couldn’t remove that bin."));
      }
    } catch {
      setError("Couldn’t remove that bin. Try again.");
    }
  };
  const unassigned = move.bins.filter((bin) => !bin.room);
  const assignAll = async () => {
    if (!bulkRoom || !unassigned.length) {
      return;
    }
    try {
      const result = await request<{ bins: Bin[] }>(
        `${orderPath(orderId)}/bins`,
        "PATCH",
        { codes: unassigned.map((bin) => bin.code), room: bulkRoom }
      );
      if (result.ok) {
        setBins(result.body.bins);
      } else {
        setError(failure(result, "Couldn’t assign those bins."));
      }
    } catch {
      setError("Couldn’t assign those bins. Try again.");
    }
  };
  const { order, role } = move;
  const canAdd =
    role === "admin"
      ? order.status === "booked" || order.status === "delivered"
      : order.status === "delivered";
  const canRemove = role !== "helper";
  return (
    <section aria-label="Bin board" className="move-board">
      <h3>
        Bins · {packedCount(move.bins)} of {move.bins.length} packed
      </h3>
      {role === "helper" && move.me && (
        <p>Helping as {move.me.name}. You can update bins and items.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {canAdd ? (
        <AddBins orderId={order.id} onAdded={setBins} />
      ) : (
        <p>You can add bin stickers once your totes are delivered.</p>
      )}
      {unassigned.length > 0 && move.rooms.length > 0 && (
        <div className="bulk-room">
          <label>
            Room for all {unassigned.length} unassigned bins
            <select
              value={bulkRoom}
              onChange={(event) => setBulkRoom(event.target.value)}
            >
              <option value="">Choose a room</option>
              {move.rooms.map((room) => (
                <option key={room} value={room}>
                  {room}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!bulkRoom} type="button" onClick={assignAll}>
            Assign all
          </button>
        </div>
      )}
      {groupBinsByRoom(move.bins, move.rooms)
        .filter((group) => group.bins.length)
        .map((group) => (
          <section aria-label={group.room} key={group.room}>
            <h4>{group.room}</h4>
            {group.bins.map((bin) => (
              <BinCard
                bin={bin}
                canRemove={canRemove}
                key={bin.code}
                members={move.members}
                orderId={order.id}
                rooms={move.rooms}
                onChange={(patch) => update(bin, patch)}
                onRemove={() => remove(bin)}
              />
            ))}
          </section>
        ))}
      {move.helpers && role === "owner" && (
        <HelperInvites
          helpers={move.helpers}
          members={move.members}
          orderId={order.id}
          onChange={load}
        />
      )}
    </section>
  );
};

type HelpingMove = MoveSummary & { helperName: string };

// Admins manage every move from the order list, so only customers load this.
export const HelpingList = ({ enabled }: { enabled: boolean }) => {
  const [moves, setMoves] = useState<HelpingMove[]>([]);
  const [open, setOpen] = useState("");
  useEffect(() => {
    if (!enabled) {
      return;
    }
    request<HelpingMove[]>("/helping")
      .then((result) => {
        if (result.ok && Array.isArray(result.body)) {
          setMoves(result.body);
        }
        return null;
      })
      .catch(() => null);
  }, [enabled]);
  if (!enabled || !moves.length) {
    return null;
  }
  return (
    <section aria-label="Moves you’re helping with">
      <h2>Moves you’re helping with</h2>
      {moves.map((move) => (
        <div key={move.id}>
          <p>
            {move.city} · {move.startDate} to {move.endDate} · as{" "}
            {move.helperName}
          </p>
          <button
            type="button"
            onClick={() => setOpen(open === move.id ? "" : move.id)}
          >
            {open === move.id ? "Hide bins" : "Open bins"}
          </button>
          {open === move.id && <MoveBoard orderId={move.id} />}
        </div>
      ))}
    </section>
  );
};

interface LookupFound {
  bin: Bin;
  code: string;
  orderId: string;
  role: string;
}
interface LookupMissing {
  claimable: MoveSummary[];
  code: string;
}

export const BinLookup = ({ code }: { code: string }) => {
  const [found, setFound] = useState<LookupFound>();
  const [missing, setMissing] = useState<LookupMissing>();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const apply = useCallback((result: Result<LookupFound & LookupMissing>) => {
    if (result.ok) {
      setFound(result.body);
      setMissing(undefined);
    } else if (result.status === 404) {
      setFound(undefined);
      setMissing(result.body);
      setError(failure(result, "Bin not on your moves yet"));
    } else {
      setError(failure(result, "Couldn’t look up that bin."));
    }
    return null;
  }, []);
  const lookup = useCallback(
    () =>
      request<LookupFound & LookupMissing>(`/bins/${encodeURIComponent(code)}`),
    [code]
  );
  useEffect(() => {
    lookup()
      .then(apply)
      .catch(() => setError("Couldn’t look up that bin. Try again."));
  }, [apply, lookup]);
  const claim = async (orderId: string, binCode: string) => {
    try {
      const result = await request<AddResult>(
        `${orderPath(orderId)}/bins`,
        "POST",
        { codes: [binCode] }
      );
      if (result.ok && result.body.added.length) {
        setError("");
        apply(await lookup());
      } else {
        setNote(
          result.ok
            ? addSummary(result.body)
            : failure(result, "Couldn’t add this bin.")
        );
      }
    } catch {
      setNote("Couldn’t add this bin. Try again.");
    }
  };
  if (found) {
    return (
      <section aria-label="Bin lookup">
        <h1>{found.code}</h1>
        <BinSummary bin={found.bin} />
        <a href="/dashboard">Open my move</a>
      </section>
    );
  }
  return (
    <section aria-label="Bin lookup">
      <h1>{missing?.code ?? code}</h1>
      {error && <p role="alert">{error}</p>}
      {missing?.claimable.map((move) => (
        <button
          key={move.id}
          type="button"
          onClick={() => claim(move.id, missing.code)}
        >
          Add to {move.city} move ({move.startDate})
        </button>
      ))}
      {note && <output>{note}</output>}
      <a href="/dashboard">Back to my moves</a>
    </section>
  );
};

const BinSummary = ({ bin }: { bin: Bin }) => (
  <div>
    <p>
      {binStatusLabel[bin.status]}
      {bin.room && ` · ${bin.room}`}
      {bin.label && ` · ${bin.label}`}
    </p>
    {bin.items.length > 0 ? (
      <ul>
        {bin.items.map((item) => (
          <li key={item.id}>
            {item.name}
            {item.quantity > 1 && ` ×${item.quantity}`}
          </li>
        ))}
      </ul>
    ) : (
      <p>No items listed yet.</p>
    )}
  </div>
);

const missingInvite =
  "This invite link is missing or was already opened. Ask for a new link.";

export const JoinInvite = () => {
  // Read once on first render: the fragment if it is still there, else the token stashed before
  // the sign-in redirect.
  const [state, setState] = useState(() => {
    const token =
      typeof window === "undefined"
        ? ""
        : inviteTokenFromHash(location.hash) ||
          peekInviteToken(safeStorage(browserStorage()));
    return {
      done: !token,
      text: token ? "Joining…" : missingInvite,
      token,
    };
  });
  const { token } = state;
  // StrictMode runs effects twice in development; the token must be sent only once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    const storage = safeStorage(browserStorage());
    if (location.hash) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    if (!token) {
      clearInviteToken(storage);
      return;
    }
    request<{ alreadyJoined?: boolean }>("/invites/accept", "POST", { token })
      .then((result) => {
        let text = failure(result, "Couldn’t join this move. Try again.");
        if (result.ok) {
          text = result.body.alreadyJoined
            ? "You’re already helping with this move."
            : "You’re in. You can now help pack and track bins.";
        }
        // A server error may not have used the token, so keep it for a refresh.
        if (result.status < 500) {
          clearInviteToken(storage);
        } else {
          saveInviteToken(storage, token);
        }
        setState({ done: true, text, token });
        return null;
      })
      .catch(() => {
        saveInviteToken(storage, token);
        setState({
          done: true,
          text: "Couldn’t reach ArkBins. Refresh this page to try again.",
          token,
        });
      });
  }, [token]);
  return (
    <section aria-label="Join a move">
      <h1>Join a move</h1>
      <output>{state.text}</output>
      {state.done && <a href="/dashboard">Go to my moves</a>}
    </section>
  );
};
