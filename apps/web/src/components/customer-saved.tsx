// Customer extras backed by the live API: packing progress per open order and the saved
// delivery address and phone used to pre-fill the next booking.
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import type {
  CustomerProfile,
  OrderProgress,
} from "../../../server/src/dispatch";
import { failure, request } from "../lib/api-request";
import { formatUsPhone, sanitizeZip } from "../lib/booking-validation";
import type { ProgressMap } from "./customer-overview";

// Packing progress keyed by order id. Stays undefined until loaded or when it cannot load.
export const useProgress = (enabled: boolean): ProgressMap | undefined => {
  const [progress, setProgress] = useState<ProgressMap>();
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    request<{ progress?: OrderProgress[] }>("/me/progress")
      .then((r) => {
        if (active && r.ok && Array.isArray(r.body.progress)) {
          setProgress(
            Object.fromEntries(r.body.progress.map((p) => [p.orderId, p]))
          );
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [enabled]);
  return progress;
};

interface Draft {
  street: string;
  unit: string;
  city: string;
  zip: string;
  phone: string;
}

const toDraft = (p: CustomerProfile): Draft => ({
  city: p.city ?? "",
  phone: p.phone ?? "",
  street: p.street ?? "",
  unit: p.unit ?? "",
  zip: p.zip ?? "",
});

const FIELDS: readonly [keyof Draft, string, number][] = [
  ["street", "Street address", 120],
  ["unit", "Apt / unit", 40],
  ["city", "City", 60],
  ["zip", "ZIP code", 5],
  ["phone", "Phone", 20],
];

const EMPTY_PROFILE: CustomerProfile = {
  city: null,
  phone: null,
  street: null,
  unit: null,
  updatedAt: null,
  zip: null,
};

// Same cleanup the booking form uses, so a saved value always passes the server check.
const cleanField = (key: keyof Draft, value: string) => {
  if (key === "zip") {
    return sanitizeZip(value);
  }
  if (key === "phone") {
    return formatUsPhone(value);
  }
  return value;
};

export const SavedAddressPanel = () => {
  const [draft, setDraft] = useState<Draft>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<{ profile?: CustomerProfile }>("/me/profile")
      .then((r) => {
        if (!active) {
          return null;
        }
        // A failed read leaves the form hidden, so saving can't overwrite an address we never saw.
        if (r.ok) {
          setDraft(toDraft(r.body.profile ?? EMPTY_PROFILE));
        } else {
          setMessage(failure(r, "Could not load your saved address"));
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) {
      return;
    }
    setBusy(true);
    setMessage("");
    const r = await request<{ profile?: CustomerProfile }>(
      "/me/profile",
      "PUT",
      draft
    );
    setBusy(false);
    if (r.ok && r.body.profile) {
      setDraft(toDraft(r.body.profile));
      setMessage("Saved. We'll fill this in on your next booking.");
    } else {
      setMessage(failure(r, "Could not save, check the address and phone"));
    }
  };

  return (
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2>Saved address</h2>
      </div>
      <p className="table-sub">
        Pre-fills your next booking. You still confirm the address before
        checkout.
      </p>
      {draft ? (
        <form className="admin-stack" onSubmit={handleSubmit}>
          {FIELDS.map(([key, label, max]) => (
            <label key={key} className="table-sub saved-field">
              {label}
              <input
                className="rapid-scan-input"
                maxLength={max}
                inputMode={key === "zip" ? "numeric" : undefined}
                value={draft[key]}
                onChange={(e) => {
                  setDraft({
                    ...draft,
                    [key]: cleanField(key, e.target.value),
                  });
                  setMessage("");
                }}
              />
            </label>
          ))}
          <div className="admin-head-actions">
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busy}
            >
              {busy ? "Saving…" : "Save address"}
            </button>
          </div>
        </form>
      ) : (
        !message && <p className="table-sub">Loading…</p>
      )}
      {message && (
        <output className="table-sub saved-message">{message}</output>
      )}
    </div>
  );
};
