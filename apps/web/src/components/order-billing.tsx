import { createApiClient } from "@arkbins/api-client";
import type { InferResponseType } from "@arkbins/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

import type { Order } from "../../../server/src/orders";
import { baseURL } from "../lib/auth-client";
import { ADDON_PRICING } from "../lib/bundles";

const { api } = createApiClient(baseURL, {
  init: { credentials: "include" },
});
type Charge = InferResponseType<
  (typeof api.orders)[":id"]["charges"]["$get"],
  200
>[number];

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
// Same price list the booking page uses, kept in step with the server.
const EXTRA_WEEK = `$${ADDON_PRICING.extraWeek.toFixed(2)}`;

const errorText = async (response: Response, fallback: string) => {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : fallback;
  } catch {
    return fallback;
  }
};

// One-shot banner after Stripe sends the customer back.
const returnNote = (orderId: string) => {
  if (typeof window === "undefined") {
    return "";
  }
  const query = new URLSearchParams(window.location.search);
  if (query.get("order") !== orderId) {
    return "";
  }
  if (query.get("extended") === "1") {
    return "Payment received. Your extra week is booked and the pickup date above moves with it. If it still shows the old date, refresh in a minute.";
  }
  if (query.get("charge") === "paid") {
    return "Payment received. Thanks for settling up.";
  }
  return "";
};

const returnedFromPay = (orderId: string) => {
  if (typeof window === "undefined") {
    return false;
  }
  const query = new URLSearchParams(window.location.search);
  return query.get("order") === orderId && query.get("charge") === "paid";
};

const chargeLabel = (charge: Charge) => {
  const what = charge.kind === "missing" ? "Missing tote" : "Damaged tote";
  return charge.binCode ? `${what} ${charge.binCode}` : what;
};

const fetchCharges = async (orderId: string) => {
  try {
    const response = await api.orders[":id"].charges.$get({
      param: { id: orderId },
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

// Charges only exist once totes were delivered, so other orders skip the call.
const useCharges = (orderId: string, enabled: boolean) => {
  const [charges, setCharges] = useState<Charge[]>([]);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Stripe sends the customer back before its webhook may land, so re-read
    // a few times while a charge still shows as open.
    let tries = returnedFromPay(orderId) ? 5 : 0;
    const read = async () => {
      const list = await fetchCharges(orderId);
      if (!live) {
        return;
      }
      if (list) {
        setCharges(list);
      }
      if (tries > 0 && list?.some((c) => c.status === "open")) {
        tries -= 1;
        timer = setTimeout(() => {
          void read();
        }, 2000);
      }
    };
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [orderId, enabled]);
  const reload = useCallback(async () => {
    const list = await fetchCharges(orderId);
    if (list) {
      setCharges(list);
    }
  }, [orderId]);
  // Hide anything read earlier once the order no longer takes charges.
  return { charges: enabled ? charges : [], reload };
};

const ChargeList = ({
  admin,
  charges,
  onWaive,
}: {
  admin: boolean;
  charges: Charge[];
  onWaive: (id: string) => void;
}) =>
  charges.length > 0 ? (
    <ul className="order-charges">
      {charges.map((charge) => (
        <li key={charge.id}>
          <span>
            <strong>{chargeLabel(charge)}</strong> · {charge.description} ·{" "}
            {money(charge.totalCents ?? charge.amountCents)}
            {charge.status === "open" ? " plus tax" : ""} · {charge.status}
          </span>
          {charge.status === "open" && charge.payUrl && !admin && (
            <a className="btn btn-primary btn-sm" href={charge.payUrl}>
              Pay now
            </a>
          )}
          {charge.status === "open" && admin && (
            <button
              className="btn btn-outline-clean btn-sm"
              type="button"
              onClick={() => onWaive(charge.id)}
            >
              Waive
            </button>
          )}
        </li>
      ))}
    </ul>
  ) : null;

const AddWeek = ({ order }: { order: Order }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const extend = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await api.orders[":id"].extend.$post({
        param: { id: order.id },
        json: { weeks: 1 },
      });
      if (response.ok) {
        const body = await response.json();
        window.location.assign(body.checkoutUrl);
        return;
      }
      setError(await errorText(response, "Could not start the payment."));
    } catch {
      setError("Could not reach ArkBins. Check your connection and try again.");
    }
    setBusy(false);
  };
  return (
    <div className="order-add-week">
      <button
        className="btn btn-primary btn-sm"
        disabled={busy}
        type="button"
        onClick={() => {
          void extend();
        }}
      >
        {busy ? "Opening checkout…" : `Add a week · ${EXTRA_WEEK} + tax`}
      </button>
      <small>Keeps your totes 7 more days. Pickup moves to a week later.</small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
};

const RaiseCharge = ({
  orderId,
  onDone,
}: {
  orderId: string;
  onDone: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) {
    return (
      <button
        className="btn btn-outline-clean btn-sm"
        type="button"
        onClick={() => setOpen(true)}
      >
        Charge for damage or a missing tote
      </button>
    );
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const dollars = Number(form.get("amount"));
    setBusy(true);
    setError("");
    let response: Response;
    try {
      response = await api.admin.orders[":id"].charges.$post({
        param: { id: orderId },
        json: {
          kind: form.get("kind") === "missing" ? "missing" : "damage",
          binCode: String(form.get("binCode") ?? ""),
          description: String(form.get("description") ?? ""),
          amountCents: Math.round(dollars * 100),
        },
      });
    } catch {
      setBusy(false);
      setError("Could not reach ArkBins. Check your connection and try again.");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      setError(await errorText(response, "Could not save the charge."));
      return;
    }
    setOpen(false);
    onDone();
  };
  return (
    <form
      className="order-charge-form"
      onSubmit={(e) => {
        void submit(e);
      }}
    >
      <label>
        Type
        <select name="kind" defaultValue="damage">
          <option value="damage">Damaged tote</option>
          <option value="missing">Missing tote</option>
        </select>
      </label>
      <label>
        Tote code
        <input name="binCode" placeholder="AB-0142" maxLength={40} />
      </label>
      <label>
        What we found
        <input name="description" required maxLength={500} />
      </label>
      <label>
        Amount before tax ($)
        <input
          name="amount"
          type="number"
          min="1"
          max="1000"
          step="0.01"
          required
        />
      </label>
      <p>The customer gets an email with a pay link right away.</p>
      <div>
        <button
          className="btn btn-primary btn-sm"
          disabled={busy}
          type="submit"
        >
          {busy ? "Saving…" : "Send charge"}
        </button>{" "}
        <button
          className="btn btn-outline-clean btn-sm"
          type="button"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
};

// Extra weeks and damage charges on an order card.
export const OrderBilling = ({
  order,
  admin,
}: {
  order: Order;
  admin: boolean;
}) => {
  const totesOut = order.status === "delivered" || order.status === "picked_up";
  const { charges, reload } = useCharges(order.id, totesOut);
  const note = useMemo(() => returnNote(order.id), [order.id]);
  const [error, setError] = useState("");
  const active = order.status === "booked" || order.status === "delivered";
  const waive = async (id: string) => {
    setError("");
    let response: Response;
    try {
      response = await api.admin.charges[":id"].$patch({
        param: { id },
        json: { action: "waive" },
      });
    } catch {
      setError("Could not reach ArkBins. Check your connection and try again.");
      return;
    }
    if (!response.ok) {
      setError(await errorText(response, "Could not waive the charge."));
      return;
    }
    await reload();
  };
  return (
    <div className="order-billing">
      {note && active && <output>{note}</output>}
      {!admin && active && <AddWeek order={order} />}
      <ChargeList
        admin={admin}
        charges={charges}
        onWaive={(id) => {
          void waive(id);
        }}
      />
      {admin && totesOut && (
        <RaiseCharge
          orderId={order.id}
          onDone={() => {
            void reload();
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
};
