import { hc } from "hono/client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import type { AppType } from "../../../server/src/index";
import { parseToteCount, toteSummary } from "../lib/tote-ledger";
import type { ToteFlow } from "../lib/tote-ledger";

const baseURL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";
const { api } = hc<AppType>(baseURL, { init: { credentials: "include" } });

const STAT_LABELS: [keyof ToteFlow, string][] = [
  ["physical", "On shelf"],
  ["planned", "Planned, not received"],
  ["received", "Received to date"],
  ["peak", "Peak demand, 90 days"],
  ["shortfall", "Beyond shelf"],
  ["coveredByPlanned", "Covered by planned"],
  ["uncovered", "Uncovered"],
];

// The server answers with `{ totes }` on success and `{ error }` otherwise.
const statusMessage = (status: number): string => {
  if (status === 401 || status === 403) {
    return "Your admin session cannot change totes. Sign in again.";
  }
  if (status === 429) {
    return "Too many tries. Wait a moment and try again.";
  }
  return "Could not update totes. Try again.";
};

const flowFrom = (body: unknown): ToteFlow | null =>
  body && typeof body === "object" && "totes" in body
    ? (body as { totes: ToteFlow }).totes
    : null;

// Admin-only: physical stock vs planned supply, the exact shortfall, and receipts that move
// planned totes onto the shelf. Each receipt gets its own id so a double click counts once.
export const ToteLedger = () => {
  const [flow, setFlow] = useState<ToteFlow | null>(null);
  const [planned, setPlanned] = useState("");
  const [received, setReceived] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const receiptId = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await api.admin.inventory.$get();
        const next = flowFrom(await response.json());
        if (active && next) {
          setFlow(next);
          setPlanned(String(next.planned));
        } else if (active) {
          setError("Could not load totes.");
        }
      } catch {
        if (active) {
          setError("Could not load totes.");
        }
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  // Runs one ledger write. Returns the new totes, or null when the server or network refused.
  const write = async (request: () => Promise<Response>) => {
    setBusy(true);
    setError("");
    let next: ToteFlow | null = null;
    let message = "Could not update totes. Try again.";
    try {
      const response = await request();
      if (response.ok) {
        next = flowFrom(await response.json());
      } else {
        message = statusMessage(response.status);
      }
    } catch {
      next = null;
    }
    setBusy(false);
    if (next) {
      setFlow(next);
      setPlanned(String(next.planned));
    } else {
      setError(message);
    }
    return next;
  };

  const savePlan = (event: FormEvent) => {
    event.preventDefault();
    const outstanding = parseToteCount(planned);
    if (outstanding === null) {
      setError("Enter a whole number of totes (0 or more).");
      return;
    }
    write(() => api.admin.totes.plan.$patch({ json: { outstanding } }));
  };

  const record = async (event: FormEvent) => {
    event.preventDefault();
    const totes = parseToteCount(received, 10_000);
    if (totes === null || totes < 1) {
      setError("Enter how many totes arrived (1 or more).");
      return;
    }
    const next = await write(() =>
      api.admin.totes.receipts.$post({ json: { id: receiptId.current, totes } })
    );
    if (next) {
      receiptId.current = crypto.randomUUID();
      setReceived("");
    }
  };

  if (!flow) {
    return error ? (
      <p className="tote-ledger-note" data-tone="bad">
        {error}
      </p>
    ) : null;
  }
  const summary = toteSummary(flow);

  return (
    <section className="tote-ledger" aria-labelledby="tote-ledger-title">
      <h2 id="tote-ledger-title">Totes</h2>
      <dl className="tote-ledger-stats">
        {STAT_LABELS.map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{flow[key]}</dd>
          </div>
        ))}
      </dl>
      <p className="tote-ledger-note" data-tone={summary.tone}>
        {summary.text}
      </p>
      <form className="tote-ledger-form" onSubmit={savePlan}>
        <label>
          Planned totes on order
          <input
            inputMode="numeric"
            value={planned}
            onChange={(e) => setPlanned(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>
          Save plan
        </button>
      </form>
      <form className="tote-ledger-form" onSubmit={record}>
        <label>
          Totes received
          <input
            inputMode="numeric"
            value={received}
            onChange={(e) => setReceived(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>
          Record receipt
        </button>
      </form>
      {error && (
        <p className="tote-ledger-note" data-tone="bad">
          {error}
        </p>
      )}
    </section>
  );
};

// Keeps the admin check out of the Workspace branch count.
export const AdminToteLedger = ({ admin }: { admin: boolean }) =>
  admin ? <ToteLedger /> : null;
