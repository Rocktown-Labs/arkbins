// Field and fleet screens of the admin panel, ported from the demo onto the real API:
// Pick & Load (/admin/orders/:id/scan), Drop-Off (/admin/orders/:id/drop), one tote's record
// (/admin/bins/:code), the fleet table on the inventory tab, and the driver roster.
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import { canonicalBinCode } from "../../../server/src/bin-code";
import type {
  Dispatch,
  FleetEvent,
  FleetStatus,
  FleetSummary,
  FleetUnit,
  StaffMember,
} from "../../../server/src/dispatch";
import type { Bin } from "../../../server/src/moves";
import type { Order } from "../../../server/src/orders";
import { failure, request } from "../lib/api-request";
import { baseURL } from "../lib/auth-client";
import { parseBinCodes } from "../lib/move-api";
import { kitName, mapsHref, shortRef, windowText } from "../lib/order-display";
import { QrCameraScanner } from "./QrCameraScanner";
import { SlideToConfirm } from "./SlideToConfirm";
import { StickerDecal } from "./sticker-sheet";

// Matches the server's VERIFY_COUNT: totes the driver scans at the door.
export const VERIFY_COUNT = 1;

const enc = encodeURIComponent;

const clock = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
  timeZone: "America/Chicago",
});
export const stamp = (iso: string | null) =>
  iso ? clock.format(new Date(iso)) : "";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

// ---------- Shared order loading ----------

interface FieldData {
  order: Order;
  bins: Bin[];
  dispatch: Dispatch;
}

const useFieldOrder = (orderId: string) => {
  const [data, setData] = useState<FieldData>();
  const [state, setState] = useState<"loading" | "ready" | "missing">(
    "loading"
  );
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const id = enc(orderId);
    Promise.all([
      request<Order>(`/orders/${id}`),
      request<{ bins: Bin[] }>(`/orders/${id}/move`),
      request<{ dispatch: Dispatch }>(`/admin/orders/${id}/dispatch`),
    ])
      .then(([order, move, dispatch]) => {
        if (!active) {
          return null;
        }
        if (order.status === 404) {
          setState("missing");
          return null;
        }
        if (!(order.ok && move.ok && dispatch.ok)) {
          setError(failure(order.ok ? move : order, "Couldn’t load the order"));
          return null;
        }
        setData({
          bins: move.body.bins,
          dispatch: dispatch.body.dispatch,
          order: order.body,
        });
        setState("ready");
        return null;
      })
      .catch(() => active && setError("Couldn’t load the order"));
    return () => {
      active = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- version is the reload trigger.
  }, [orderId, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const patch = useCallback(
    (next: Partial<FieldData>) =>
      setData((current) => (current ? { ...current, ...next } : current)),
    []
  );
  return { data, error, patch, reload, setError, state };
};

const OrderMissing = ({ orderId }: { orderId: string }) => (
  <div className="admin-panel">
    <h2>Order not found</h2>
    <p className="field-hint">No order matches {orderId}.</p>
    <Link
      to="/admin"
      search={{ tab: "orders" }}
      className="btn btn-outline-clean"
    >
      ← Back to Orders
    </Link>
  </div>
);

const BackToOrder = ({ order }: { order: Order }) => (
  <Link
    to="/admin"
    search={{ q: order.id, tab: "orders" }}
    className="back-link"
  >
    ← Back to Order {shortRef(order.id)}
  </Link>
);

const ProgressCard = ({
  label,
  done,
  total,
  hint,
}: {
  label: string;
  done: number;
  total: number;
  hint: string;
}) => (
  <div className="scan-progress-card">
    <div className="scan-progress-head">
      <span>{label}</span>
      <strong className="mono-val">
        {done} / {total}
      </strong>
    </div>
    <div className="entity-progress-track">
      <div
        className="entity-progress-fill"
        style={{
          width: `${Math.min(100, Math.round((done / Math.max(1, total)) * 100))}%`,
        }}
      />
    </div>
    <small>{hint}</small>
  </div>
);

interface AddResult {
  added: string[];
  alreadyOnOrder: string[];
  bins: Bin[];
  inUse: string[];
  overLimit: string[];
  unavailable: string[];
}

export const scanSummary = (result: AddResult) =>
  [
    result.added.length && `Loaded ${result.added.join(", ")}.`,
    result.alreadyOnOrder.length &&
      `Already scanned: ${result.alreadyOnOrder.join(", ")}.`,
    result.inUse.length && `Out on another order: ${result.inUse.join(", ")}.`,
    result.unavailable.length &&
      `In the wash bay, on warranty hold or retired: ${result.unavailable.join(", ")}.`,
    result.overLimit.length &&
      `More than this order needs: ${result.overLimit.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");

// ---------- Pick & Load ----------

// oxlint-disable-next-line complexity -- one phone screen walks scan, dolly and load.
export const PickLoadPage = ({ orderId }: { orderId: string }) => {
  const field = useFieldOrder(orderId);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState("");
  const [dollies, setDollies] = useState(false);
  const [busy, setBusy] = useState(false);
  if (field.state === "missing") {
    return <OrderMissing orderId={orderId} />;
  }
  if (!field.data) {
    return (
      <p className={field.error ? "field-error" : "field-hint"}>
        {field.error || "Loading order…"}
      </p>
    );
  }
  const { order, bins, dispatch } = field.data;
  const id = enc(order.id);
  const totes = bins.filter((b) => b.kind === "tote").length;
  const donation = bins.length - totes;
  const complete = totes >= order.totes && donation >= order.donationTotes;
  const loaded = Boolean(dispatch.loadedAt);
  const open = order.status === "booked";
  const scan = async (raw: string) => {
    const codes = parseBinCodes(raw);
    if (!codes.length) {
      setFeedback("That isn’t an ArkBins sticker code.");
      return;
    }
    // One scan at a time: each reply replaces the list, so overlapping replies could drop a tote.
    // A camera scan has no draft to retry from, so say which codes still need scanning.
    if (busy) {
      setFeedback(
        `Still saving the last scan. Scan ${codes.join(", ")} again.`
      );
      return;
    }
    setBusy(true);
    const result = await request<AddResult>(`/orders/${id}/bins`, "POST", {
      codes,
    });
    setBusy(false);
    if (!result.ok) {
      setFeedback(failure(result, "Couldn’t add those codes"));
      return;
    }
    setDraft("");
    setFeedback(scanSummary(result.body));
    field.patch({ bins: result.body.bins });
  };
  const remove = async (code: string) => {
    setBusy(true);
    const result = await request(`/orders/${id}/bins/${enc(code)}`, "DELETE");
    setBusy(false);
    if (!result.ok) {
      setFeedback(failure(result, `Couldn’t remove ${code}`));
      return;
    }
    setFeedback(`Removed ${code}.`);
    field.patch({ bins: bins.filter((b) => b.code !== code) });
  };
  const step = async (next: "loaded" | "unloaded") => {
    setBusy(true);
    const result = await request<{ dispatch: Dispatch }>(
      `/admin/orders/${id}/dispatch`,
      "POST",
      next === "loaded"
        ? { dolliesLoaded: dollies ? order.dollies : 0, step: next }
        : { step: next }
    );
    setBusy(false);
    if (!result.ok) {
      setFeedback(failure(result, "Couldn’t save the load"));
      return;
    }
    setFeedback(next === "loaded" ? "Truck loaded." : "Load reopened.");
    field.patch({ dispatch: result.body.dispatch });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) {
      scan(draft);
    }
  };
  return (
    <div className="admin-stack">
      <div className="item-detail-topbar">
        <BackToOrder order={order} />
        <span
          className={`status-chip status-${loaded ? "loaded" : "scheduled"}`}
        >
          Step 1: Warehouse Pick &amp; Load
        </span>
      </div>
      <div className="admin-page-head">
        <div>
          <h1>
            Pick &amp; Load · {shortRef(order.id)}
            {order.payment === "test" && (
              <span className="test-order-badge">Test order</span>
            )}
          </h1>
          <p>
            <strong>{order.email}</strong> · {order.deliveryAddress} ·{" "}
            {kitName(order.kit)}
          </p>
        </div>
      </div>
      {field.error && <p className="field-error">{field.error}</p>}
      {!open && (
        <div className="admin-panel">
          <h2>Nothing to load</h2>
          <p className="field-hint">
            This order is {order.status.replace("_", " ")}. Pick &amp; Load is
            for orders waiting for delivery.
          </p>
        </div>
      )}
      <div className="scan-progress-grid">
        <ProgressCard
          label="27-Gal Moving Totes"
          done={totes}
          total={order.totes}
          hint={`${plural(Math.max(0, order.totes - totes), "tote", "totes")} left to scan`}
        />
        {order.donationTotes > 0 && (
          <ProgressCard
            label="Red Donation Tote"
            done={donation}
            total={order.donationTotes}
            hint={
              donation >= order.donationTotes ? "Scanned" : "Scan the red tote"
            }
          />
        )}
        <div className="scan-progress-card">
          <div className="scan-progress-head">
            <span>Rolling Dollies</span>
            <strong className="mono-val">
              {loaded || dollies ? order.dollies : 0} / {order.dollies}
            </strong>
          </div>
          <label className="field-check">
            <input
              type="checkbox"
              checked={loaded || dollies}
              disabled={loaded || !open}
              onChange={(e) => setDollies(e.target.checked)}
            />{" "}
            All {plural(order.dollies, "dolly", "dollies")} on the truck
          </label>
          <small>Dollies have no sticker, so confirm the count by hand.</small>
        </div>
      </div>
      {open && !loaded && (
        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2>Scan Tote QR Stickers</h2>
              <p>
                Point your phone camera at each tote sticker as you load it onto
                the truck, or type the code.
              </p>
            </div>
          </div>
          <QrCameraScanner
            title={`Camera · Pick & Load (${shortRef(order.id)})`}
            subtitle="Each scan is added to this order and checked against the fleet."
            onScan={(raw) => scan(raw)}
          />
          <div className="manual-scan-divider">
            <span>or use a Bluetooth scanner / type the code</span>
          </div>
          <form className="rapid-scan-form" onSubmit={submit}>
            <label htmlFor="order-scan-input" className="visually-hidden">
              Scan QR code or type tote ID
            </label>
            <input
              id="order-scan-input"
              type="text"
              className="rapid-scan-input"
              placeholder="Focus & scan QR sticker (e.g. BIN-145, DON-04)..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Scan
            </button>
          </form>
        </div>
      )}
      {feedback && (
        <output className="field-hint field-status">{feedback}</output>
      )}
      {open && (
        <div className="scan-commit-bar is-sticky-scan-bar">
          {loaded ? (
            <>
              <span className="status-chip status-loaded">
                Loaded {stamp(dispatch.loadedAt)}
              </span>
              <Link
                to="/admin/orders/$orderId/drop"
                params={{ orderId: order.id }}
                className="btn btn-primary"
              >
                Go to Drop-Off →
              </Link>
              {!dispatch.enRouteAt && (
                <button
                  type="button"
                  className="btn btn-outline-clean"
                  disabled={busy}
                  onClick={() => step("unloaded")}
                >
                  Reopen load
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !complete || !dollies}
              onClick={() => step("loaded")}
            >
              Confirm Loaded ({bins.length}/{order.totes + order.donationTotes})
              →
            </button>
          )}
        </div>
      )}
      <div className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Scanned For This Order ({bins.length})</h2>
            <p>Tap × to remove a mistaken scan.</p>
          </div>
        </div>
        {bins.length === 0 ? (
          <p className="field-hint">Nothing scanned yet.</p>
        ) : (
          <div className="session-feed-list bounded-scroll-list">
            {bins.map((bin) => (
              <div key={bin.code} className="scan-item-pill">
                <Link
                  to="/admin/bins/$binId"
                  params={{ binId: bin.code }}
                  className="mono-val"
                >
                  {bin.code}
                </Link>
                {open && !loaded && (
                  <button
                    type="button"
                    className="pill-remove-btn"
                    aria-label={`Remove ${bin.code}`}
                    disabled={busy}
                    onClick={() => remove(bin.code)}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------- Drop-Off ----------

const ProofPhoto = ({ orderId }: { orderId: string }) => {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let url = "";
    let active = true;
    fetch(`${baseURL}/api/admin/orders/${enc(orderId)}/dropoff/photo`, {
      credentials: "include",
    })
      .then(async (r) => {
        if (r.ok && active) {
          url = URL.createObjectURL(await r.blob());
          setSrc(url);
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [orderId]);
  return src ? (
    <img src={src} alt="Drop-off spot" className="field-photo-preview" />
  ) : null;
};

const DropDone = ({
  order,
  dispatch,
}: {
  order: Order;
  dispatch: Dispatch;
}) => (
  <div className="admin-panel">
    <h2>Drop-off already recorded</h2>
    <p className="field-hint">
      {shortRef(order.id)} is {order.status.replace("_", " ")}
      {dispatch.droppedAt ? `, dropped off ${stamp(dispatch.droppedAt)}` : ""}.
    </p>
    {dispatch.droppedAt && (
      <dl className="field-proof">
        <dt>Handoff</dt>
        <dd>
          {dispatch.handoff === "contactless"
            ? "Contactless"
            : "Handed to customer"}
        </dd>
        <dt>Totes verified</dt>
        <dd className="mono-val">
          {dispatch.verifiedCodes.join(", ") || "None"}
        </dd>
        {dispatch.proofNote && (
          <>
            <dt>Note</dt>
            <dd>{dispatch.proofNote}</dd>
          </>
        )}
      </dl>
    )}
    {dispatch.hasProofPhoto && <ProofPhoto orderId={order.id} />}
    <BackToOrder order={order} />
  </div>
);

const photoLabel = (photoDone: boolean, contactless: boolean) => {
  if (photoDone) {
    return "Retake photo";
  }
  return contactless
    ? "Take photo of drop spot (required)"
    : "Take photo (optional)";
};

// oxlint-disable-next-line complexity -- one phone screen walks arrive, scan, photo and finish.
export const DropOffPage = ({ orderId }: { orderId: string }) => {
  const field = useFieldOrder(orderId);
  const [draft, setDraft] = useState("");
  const [verified, setVerified] = useState<string[]>([]);
  const [scanError, setScanError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [contactless, setContactless] = useState(true);
  const [preview, setPreview] = useState("");
  const [note, setNote] = useState("");
  const [doorCode, setDoorCode] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      if (preview) {
        URL.revokeObjectURL(preview);
      }
    },
    [preview]
  );
  if (field.state === "missing") {
    return <OrderMissing orderId={orderId} />;
  }
  if (!field.data) {
    return (
      <p className={field.error ? "field-error" : "field-hint"}>
        {field.error || "Loading order…"}
      </p>
    );
  }
  const { order, bins, dispatch } = field.data;
  if (order.status !== "booked" || dispatch.droppedAt) {
    return <DropDone order={order} dispatch={dispatch} />;
  }
  const id = enc(order.id);
  if (!dispatch.loadedAt) {
    return (
      <div className="admin-panel">
        <h2>Load the truck first</h2>
        <p className="field-hint">
          Drop-off opens once every tote for {shortRef(order.id)} is scanned
          onto the truck.
        </p>
        <Link
          to="/admin/orders/$orderId/scan"
          params={{ orderId: order.id }}
          className="btn btn-primary"
        >
          Open Pick &amp; Load →
        </Link>
      </div>
    );
  }
  const live = new Set(bins.map((b) => b.code));
  const required = Math.min(VERIFY_COUNT, live.size);
  const scanDone = verified.length >= required;
  const photoDone = dispatch.hasProofPhoto;
  // The customer's receiving choice decides the proof. Older orders keep the toggle.
  const method = dispatch.receiveMethod;
  const leaveIt =
    method === "contactless" ||
    (method !== "code" && method !== "scan" && contactless);
  const codeDone = method !== "code" || /^\d{4}$/u.test(doorCode);
  const canComplete =
    Boolean(dispatch.arrivedAt) &&
    method !== "scan" &&
    scanDone &&
    codeDone &&
    (!leaveIt || photoDone);
  const step = async (next: "en_route" | "arrived") => {
    setBusy(true);
    field.setError("");
    const result = await request<{ dispatch: Dispatch }>(
      `/admin/orders/${id}/dispatch`,
      "POST",
      { step: next }
    );
    setBusy(false);
    if (!result.ok) {
      field.setError(failure(result, "Couldn’t save that step"));
      return;
    }
    field.patch({ dispatch: result.body.dispatch });
  };
  const check = (raw: string) => {
    const codes = parseBinCodes(raw);
    const stray = codes.filter((c) => !live.has(c));
    if (!codes.length) {
      setScanError("That isn’t an ArkBins sticker code.");
      return;
    }
    if (stray.length) {
      setScanError(`${stray.join(", ")} isn’t on this order. Check the stack.`);
      return;
    }
    setScanError("");
    setDraft("");
    setVerified((current) => [...new Set([...current, ...codes])]);
  };
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(
        `${baseURL}/api/admin/orders/${id}/dropoff/photo`,
        {
          body: file,
          credentials: "include",
          headers: { "Content-Type": file.type },
          method: "POST",
        }
      );
      const body = (await response.json().catch(() => ({}))) as {
        dispatch?: Dispatch;
        error?: string;
      };
      if (!(response.ok && body.dispatch)) {
        field.setError(body.error ?? "Couldn’t upload the photo");
        setBusy(false);
        return;
      }
      field.setError("");
      setPreview(URL.createObjectURL(file));
      field.patch({ dispatch: body.dispatch });
    } catch {
      field.setError("Couldn’t upload the photo");
    }
    setBusy(false);
  };
  const complete = async () => {
    setBusy(true);
    field.setError("");
    const result = await request<{ dispatch: Dispatch }>(
      `/admin/orders/${id}/dropoff`,
      "POST",
      {
        handoff: leaveIt ? "contactless" : "handed",
        note: note.trim() || null,
        verifiedCodes: verified,
        ...(method === "code" ? { code: doorCode } : {}),
      }
    );
    setBusy(false);
    if (!result.ok) {
      field.setError(failure(result, "Couldn’t complete the drop-off"));
      return;
    }
    field.reload();
  };
  const hint = (() => {
    if (method === "scan") {
      return "Finish this one in the ArkBins app.";
    }
    if (!dispatch.enRouteAt) {
      return "Start with “On the way”.";
    }
    if (!dispatch.arrivedAt) {
      return "Slide to arrive to unlock the scan.";
    }
    if (!scanDone) {
      const left = required - verified.length;
      return `Scan ${plural(left, "more tote", "more totes")}.`;
    }
    if (!codeDone) {
      return "Enter the customer’s 4-digit code.";
    }
    return "Take the drop-off photo to finish.";
  })();
  return (
    <div className="field-drop">
      <header className="field-drop-head">
        <BackToOrder order={order} />
        <a
          href={mapsHref(order.deliveryAddress)}
          target="_blank"
          rel="noreferrer"
          className="btn btn-outline-clean btn-sm"
        >
          Maps ↗
        </a>
      </header>
      <div className="field-drop-summary">
        {order.payment === "test" && (
          <span className="test-order-badge">Test order · do not deliver</span>
        )}
        <strong>{order.email}</strong>
        <span>{order.deliveryAddress}</span>
        <span className="table-sub">
          Window {windowText(order.deliveryWindow)}
        </span>
        {order.contactPhone && (
          <a href={`tel:${order.contactPhone}`} className="ops-map-link">
            Call {order.contactPhone}
          </a>
        )}
      </div>
      {field.error && (
        <p className="field-error" role="alert">
          {field.error}
        </p>
      )}
      <section className={`field-step${dispatch.enRouteAt ? " is-done" : ""}`}>
        <div className="field-step-head">
          <span className="field-step-num">1</span>
          <strong>On the way</strong>
          {dispatch.enRouteAt && (
            <span className="field-step-time">{stamp(dispatch.enRouteAt)}</span>
          )}
        </div>
        {!dispatch.enRouteAt && (
          <button
            type="button"
            className="btn btn-outline-clean btn-block"
            disabled={busy}
            onClick={() => step("en_route")}
          >
            Tap when leaving
          </button>
        )}
      </section>
      <section className={`field-step${dispatch.arrivedAt ? " is-done" : ""}`}>
        <div className="field-step-head">
          <span className="field-step-num">2</span>
          <strong>Arrived</strong>
          {dispatch.arrivedAt && (
            <span className="field-step-time">{stamp(dispatch.arrivedAt)}</span>
          )}
        </div>
        {!dispatch.arrivedAt && (
          <SlideToConfirm
            label="Slide to arrive"
            onConfirm={() => step("arrived")}
            disabled={busy || !dispatch.enRouteAt}
          />
        )}
      </section>
      <section className={`field-step${scanDone ? " is-done" : ""}`}>
        <div className="field-step-head">
          <span className="field-step-num">3</span>
          <strong>Scan {plural(required, "tote", "totes")}</strong>
          <span className="field-step-time">
            {Math.min(verified.length, required)}/{required}
          </span>
        </div>
        <div className="field-chips">
          {verified.map((code) => (
            <span key={code} className="field-chip">
              {code}
            </span>
          ))}
        </div>
        <form
          className="field-scan-row"
          onSubmit={(e) => {
            e.preventDefault();
            check(draft);
          }}
        >
          <input
            type="text"
            className="rapid-scan-input"
            aria-label="Tote code"
            placeholder="Type or scan a tote code"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={!dispatch.arrivedAt}
          />
          <button
            type="submit"
            className="btn btn-outline-clean"
            disabled={!dispatch.arrivedAt || !draft.trim()}
          >
            Add
          </button>
        </form>
        <button
          type="button"
          className="btn btn-outline-clean btn-block"
          onClick={() => setCameraOn((v) => !v)}
          disabled={!dispatch.arrivedAt}
        >
          {cameraOn ? "Close camera" : "Scan with camera"}
        </button>
        {cameraOn && (
          <div className="field-camera">
            <QrCameraScanner
              title="Scan totes"
              subtitle="Point at any tote sticker. Each scan is checked against this order."
              compact
              autoStart
              onScan={(raw) => check(raw)}
            />
          </div>
        )}
        {scanError && <p className="field-error">{scanError}</p>}
      </section>
      <section
        className={`field-step${photoDone && leaveIt ? " is-done" : ""}`}
      >
        <div className="field-step-head">
          <span className="field-step-num">4</span>
          <strong>Proof</strong>
        </div>
        {method === "contactless" && (
          <p className="field-hint">
            The customer chose contactless. Leave the totes and take a photo.
          </p>
        )}
        {method === "scan" && (
          <p className="field-hint">
            The customer chose to scan at the door. They scan the QR on your
            phone in the ArkBins app, so finish this drop-off there.
          </p>
        )}
        {method === "code" && (
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="rapid-scan-input"
            aria-label="Customer’s 4-digit code"
            placeholder="Customer’s 4-digit code"
            value={doorCode}
            onChange={(e) =>
              setDoorCode(e.target.value.replaceAll(/\D/gu, "").slice(0, 4))
            }
            disabled={!dispatch.arrivedAt}
          />
        )}
        {!method && (
          <div className="seg-control">
            <button
              type="button"
              aria-pressed={contactless}
              className={`seg-btn${contactless ? " active" : ""}`}
              onClick={() => setContactless(true)}
            >
              Contactless
            </button>
            <button
              type="button"
              aria-pressed={!contactless}
              className={`seg-btn${contactless ? "" : " active"}`}
              onClick={() => setContactless(false)}
            >
              Handed to customer
            </button>
          </div>
        )}
        <label className="field-photo">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={upload}
            disabled={busy || !dispatch.arrivedAt}
          />
          <span>{photoLabel(photoDone, leaveIt)}</span>
        </label>
        {preview ? (
          <img
            src={preview}
            alt="Drop-off spot"
            className="field-photo-preview"
          />
        ) : (
          photoDone && <ProofPhoto orderId={order.id} />
        )}
        <textarea
          className="rapid-scan-input"
          aria-label="Drop-off note"
          placeholder="Note (optional): porch, gate, left by side door"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
        />
      </section>
      <div className="field-complete">
        {!canComplete && <p className="field-hint">{hint}</p>}
        <SlideToConfirm
          label="Slide to complete drop-off"
          onConfirm={complete}
          disabled={busy || !canComplete}
          tone="light"
        />
      </div>
    </div>
  );
};

// ---------- One tote ----------

export const FLEET_STATUS_LABEL: Record<FleetStatus, string> = {
  available: "Available",
  retired: "Retired",
  sanitizing: "Wash bay",
  warranty: "Warranty hold",
};

const STICKER_REASONS = [
  "Scratched or torn decal",
  "Peeling after pressure wash",
  "Faded / unscannable QR code",
  "Lid swapped or re-labeled",
];

interface Live {
  orderId: string;
  status: "booked" | "delivered";
  email: string;
  city: string;
  startDate: string;
  endDate: string;
  room: string | null;
  binStatus: string;
  loaded: boolean;
}
interface UnitRecord {
  code: string;
  unit: FleetUnit | null;
  live: Live | null;
  events: FleetEvent[];
}

export const eventSummary = (event: FleetEvent) => {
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
      return `Status ${FLEET_STATUS_LABEL[d.from as FleetStatus] ?? String(d.from)} → ${FLEET_STATUS_LABEL[d.to as FleetStatus] ?? String(d.to)}`;
    }
    default: {
      if (typeof d.reprintReason === "string") {
        return `Reprint reason: ${d.reprintReason}`;
      }
      return d.note ? `Note: ${String(d.note)}` : "Note cleared";
    }
  }
};

const unitLocation = (record: UnitRecord) => {
  const { live, unit } = record;
  if (live) {
    if (live.status === "delivered") {
      return { detail: live.city, label: "With customer" };
    }
    return live.loaded
      ? { detail: "Loaded for delivery", label: "On the truck" }
      : { detail: `Delivery ${live.startDate}`, label: "Assigned to order" };
  }
  const where: Record<FleetStatus, { label: string; detail: string }> = {
    available: { detail: "Ready to rent", label: "Warehouse shelf" },
    retired: { detail: "Out of service", label: "Retired" },
    sanitizing: { detail: "Waiting to be cleaned", label: "Wash bay" },
    warranty: { detail: "Waiting on an exchange", label: "Warranty hold" },
  };
  return unit ? where[unit.status] : null;
};

const kindOf = (code: string) =>
  code.startsWith("DON") ? ("donation" as const) : ("tote" as const);

// oxlint-disable-next-line complexity -- status, warranty and history for one tote on one page.
export const FleetUnitPage = ({ binId }: { binId: string }) => {
  const code = canonicalBinCode(binId);
  const [record, setRecord] = useState<UnitRecord>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(STICKER_REASONS[0] ?? "");
  const [noteDraft, setNoteDraft] = useState("");
  const [receipt, setReceipt] = useState<string>();
  const [purchased, setPurchased] = useState<string>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!code) {
      return;
    }
    let active = true;
    request<UnitRecord>(`/admin/fleet/${enc(code)}`)
      .then((r) => {
        if (!active) {
          return null;
        }
        if (r.ok) {
          setRecord(r.body);
        } else {
          setError(failure(r, "Couldn’t load this tote"));
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- version is the reload trigger.
  }, [code, version]);
  if (!code) {
    return (
      <div className="admin-panel">
        <h2>Item {binId} not found</h2>
        <p className="field-hint">ArkBins codes look like BIN-001 or DON-01.</p>
        <Link
          to="/admin"
          search={{ tab: "inventory" }}
          className="btn btn-outline-clean"
        >
          ← Back to Inventory
        </Link>
      </div>
    );
  }
  if (!record) {
    return (
      <p className={error ? "field-error" : "field-hint"}>
        {error || "Loading tote…"}
      </p>
    );
  }
  const refresh = () => setVersion((v) => v + 1);
  const send = async (
    path: string,
    method: string,
    body: unknown,
    done: string
  ) => {
    setBusy(true);
    const result = await request(path, method, body);
    setBusy(false);
    if (!result.ok) {
      setError(failure(result, "Couldn’t save that change"));
      refresh();
      return false;
    }
    setError("");
    setNotice(done);
    refresh();
    return true;
  };
  const { unit, live, events } = record;
  const kind = kindOf(code);
  const n = Number(code.slice(4));
  const where = unitLocation(record);
  if (!unit) {
    return (
      <div className="admin-stack">
        <div className="admin-panel">
          <h2>{code} isn’t in the fleet yet</h2>
          <p className="field-hint">
            {live
              ? `It is on order ${shortRef(live.orderId)} but was never registered, so it has no history or wash-bay tracking.`
              : "Register it to track its status, sticker revisions and warranty record."}
          </p>
          {error && <p className="field-error">{error}</p>}
          <div className="move-app-actions">
            <Link
              to="/admin"
              search={{ tab: "inventory" }}
              className="btn btn-outline-clean"
            >
              ← Back to Inventory
            </Link>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                send(
                  "/admin/fleet",
                  "POST",
                  { from: n, kind, to: n },
                  `${code} registered.`
                )
              }
            >
              Register {code}
            </button>
          </div>
        </div>
      </div>
    );
  }
  const setStatus = (status: FleetStatus) =>
    send(
      `/admin/fleet/${enc(code)}`,
      "PATCH",
      { expectedUpdatedAt: unit.updatedAt, status },
      `Status set to ${FLEET_STATUS_LABEL[status]}.`
    );
  const saveRecord = (e: FormEvent) => {
    e.preventDefault();
    send(
      `/admin/fleet/${enc(code)}`,
      "PATCH",
      {
        expectedUpdatedAt: unit.updatedAt,
        purchasedOn: (purchased ?? unit.purchasedOn) || null,
        receiptRef: receipt ?? unit.receiptRef,
      },
      "Purchase record saved."
    );
  };
  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteDraft.trim()) {
      return;
    }
    const ok = await send(
      `/admin/fleet/${enc(code)}`,
      "PATCH",
      { note: noteDraft.trim() },
      "Note added."
    );
    if (ok) {
      setNoteDraft("");
    }
  };
  return (
    <div className="admin-stack">
      <div className="item-detail-topbar">
        <Link to="/admin" search={{ tab: "inventory" }} className="back-link">
          ← Back to Inventory Ledger
        </Link>
      </div>
      <div className="admin-panel item-hero-panel">
        <div className="item-hero-info">
          <div className="item-hero-title-row">
            <h1 className="mono-val">{code}</h1>
            <span
              className={`status-chip status-${live ? "out" : unit.status}`}
            >
              {live ? "Out" : FLEET_STATUS_LABEL[unit.status]}
            </span>
          </div>
          <p className="item-hero-sub">
            {kind === "donation" ? "Red donation tote" : "27-gal moving tote"} ·{" "}
            {plural(unit.turns, "completed rental", "completed rentals")}
          </p>
          {where && (
            <div className="item-location-pill">
              <span>Current Location:</span>
              <strong>{where.label}</strong>
              <span className="table-sub">({where.detail})</span>
              {live && (
                <Link
                  to="/admin"
                  search={{ q: live.orderId, tab: "orders" }}
                  className="ledger-link-btn"
                >
                  Open Order {shortRef(live.orderId)} →
                </Link>
              )}
            </div>
          )}
          <div className="item-status-controls">
            <span className="item-control-label">Set status:</span>
            {(["available", "sanitizing", "warranty", "retired"] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={unit.status === st}
                  className={`status-control-btn${unit.status === st ? " active" : ""}`}
                  disabled={busy || Boolean(live) || unit.status === st}
                  onClick={() => setStatus(st)}
                >
                  {FLEET_STATUS_LABEL[st]}
                </button>
              )
            )}
          </div>
          {live && (
            <p className="field-hint">
              Status changes unlock after this tote is picked up.
            </p>
          )}
          {notice && (
            <output className="field-hint field-status">{notice}</output>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="item-hero-sticker">
          <StickerDecal sticker={{ code, kind }} inches={1.4} />
          <span className="table-sub">Sticker Rev #{unit.stickerRevision}</span>
        </div>
      </div>
      <div className="admin-intake-grid">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2>Replace / Reprint Sticker</h2>
              <p>
                Keeps ID <strong className="mono-val">{code}</strong> and bumps
                the sticker revision in the history.
              </p>
            </div>
          </div>
          <div className="field-group">
            <label htmlFor="sticker-replace-reason">
              Reason for replacement
            </label>
            <select
              id="sticker-replace-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              {STICKER_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="move-app-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                send(
                  `/admin/fleet/${enc(code)}/reprint`,
                  "POST",
                  { reason },
                  `Sticker Rev #${unit.stickerRevision + 1} recorded.`
                )
              }
            >
              Record Replacement Sticker (Rev #{unit.stickerRevision + 1})
            </button>
            {kind === "tote" && (
              <Link
                to="/stickers"
                search={{ count: 1, don: 0, start: code, target: "live" }}
                className="btn btn-outline-clean"
              >
                Print sticker
              </Link>
            )}
          </div>
        </div>
        <form className="admin-panel" onSubmit={saveRecord}>
          <div className="admin-panel-head">
            <div>
              <h2>Purchase &amp; Warranty Record</h2>
              <p>Kept for warranty exchanges.</p>
            </div>
          </div>
          <div className="field-grid-2">
            <div className="field-group">
              <label htmlFor="item-receipt-ref">Receipt / Batch Ref</label>
              <input
                id="item-receipt-ref"
                type="text"
                maxLength={80}
                value={receipt ?? unit.receiptRef ?? ""}
                onChange={(e) => setReceipt(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label htmlFor="item-purchase-date">Purchase Date</label>
              <input
                id="item-purchase-date"
                type="date"
                value={purchased ?? unit.purchasedOn ?? ""}
                onChange={(e) => setPurchased(e.target.value)}
              />
            </div>
          </div>
          <div className="move-app-actions">
            <button
              type="submit"
              className="btn btn-outline-clean"
              disabled={busy}
            >
              Save Record
            </button>
            {unit.status !== "warranty" && !live && (
              <button
                type="button"
                className="ledger-link-btn"
                disabled={busy}
                onClick={() => setStatus("warranty")}
              >
                Flag for Warranty Exchange
              </button>
            )}
          </div>
        </form>
      </div>
      <div className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Notes &amp; Activity History</h2>
            <p>Every registration, delivery, return, status change and note.</p>
          </div>
        </div>
        {unit.note && (
          <div className="item-pinned-note">
            <strong>Latest note:</strong> {unit.note}
          </div>
        )}
        <form className="rapid-scan-form" onSubmit={addNote}>
          <label htmlFor="item-note-input" className="visually-hidden">
            Add operator note
          </label>
          <input
            id="item-note-input"
            type="text"
            className="rapid-scan-input"
            maxLength={500}
            placeholder="Log a damage note, lid swap, or warranty update..."
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-outline-clean"
            disabled={busy}
          >
            Add Note
          </button>
        </form>
        <ul className="item-timeline">
          {events.map((ev) => (
            <li key={ev.id}>
              <span
                className={`timeline-dot dot-${ev.type === "status" && ev.detail?.to === "warranty" ? "warranty" : ev.type}`}
                aria-hidden="true"
              />
              <div className="timeline-body">
                <p>{eventSummary(ev)}</p>
                <span>{stamp(ev.createdAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

// ---------- Fleet table (inventory tab) ----------

export const FLEET_FILTERS = [
  ["", "All"],
  ["available", "On shelf"],
  ["out", "Out"],
  ["sanitizing", "Wash bay"],
  ["warranty", "Warranty"],
  ["retired", "Retired"],
] as const;
export type FleetFilter = (typeof FLEET_FILTERS)[number][0];
export const fleetFilterFrom = (raw: unknown): FleetFilter =>
  FLEET_FILTERS.some(([value]) => value === raw) ? (raw as FleetFilter) : "";

interface FleetList {
  summary: FleetSummary;
  units: FleetUnit[];
  truncated: boolean;
}

const unitWhere = (unit: FleetUnit) => {
  if (unit.orderId) {
    if (unit.orderStatus === "delivered") {
      return "With customer";
    }
    return unit.loaded ? "On the truck" : "Assigned";
  }
  return FLEET_STATUS_LABEL[unit.status];
};

const RegisterTotes = ({ onDone }: { onDone: (text: string) => void }) => {
  const [kind, setKind] = useState<"tote" | "donation">("tote");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [receipt, setReceipt] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const result = await request<{
      added: string[];
      alreadyRegistered: string[];
    }>("/admin/fleet", "POST", {
      from: Number(from),
      kind,
      purchasedOn: date || null,
      receiptRef: receipt || null,
      to: Number(to || from),
    });
    setBusy(false);
    if (!result.ok) {
      setError(failure(result, "Couldn’t register those codes"));
      return;
    }
    setError("");
    setFrom("");
    setTo("");
    const { added, alreadyRegistered } = result.body;
    onDone(
      [
        `Registered ${plural(added.length, "code", "codes")}.`,
        alreadyRegistered.length &&
          `${plural(alreadyRegistered.length, "code was", "codes were")} already in the fleet.`,
      ]
        .filter(Boolean)
        .join(" ")
    );
  };
  return (
    <form id="register-totes" className="admin-panel" onSubmit={submit}>
      <div className="admin-panel-head">
        <div>
          <h2>Register Totes</h2>
          <p>Add a printed sticker range to the fleet (up to 200 at a time).</p>
        </div>
      </div>
      <div className="field-grid-2">
        <div className="field-group">
          <label htmlFor="fleet-kind">Type</label>
          <select
            id="fleet-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as "tote" | "donation")}
          >
            <option value="tote">Moving tote (BIN)</option>
            <option value="donation">Donation tote (DON)</option>
          </select>
        </div>
        <div className="field-group">
          <label htmlFor="fleet-from">From number</label>
          <input
            id="fleet-from"
            type="number"
            min={1}
            max={kind === "tote" ? 999 : 99}
            required
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="fleet-to">To number</label>
          <input
            id="fleet-to"
            type="number"
            min={1}
            max={kind === "tote" ? 999 : 99}
            value={to}
            placeholder={from || "Same as from"}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="fleet-receipt">Receipt / Batch Ref</label>
          <input
            id="fleet-receipt"
            type="text"
            maxLength={80}
            value={receipt}
            onChange={(e) => setReceipt(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="fleet-date">Purchase Date</label>
          <input
            id="fleet-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </div>
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        Register Codes
      </button>
    </form>
  );
};

export const FleetPanel = ({ filter }: { filter: FleetFilter }) => {
  const [list, setList] = useState<FleetList>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    request<FleetList>(`/admin/fleet${filter ? `?status=${enc(filter)}` : ""}`)
      .then((r) => {
        if (active) {
          if (r.ok) {
            setError("");
            setList(r.body);
          } else {
            setError(failure(r, "Couldn’t load the fleet"));
          }
        }
        return null;
      })
      .catch(() => null);
    return () => {
      active = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- version is the reload trigger.
  }, [filter, version]);
  const refresh = (text: string) => {
    setNotice(text);
    setVersion((v) => v + 1);
  };
  const cleaned = async () => {
    setBusy(true);
    setError("");
    const result = await request<{ cleaned: string[] }>(
      "/admin/fleet/cleaned",
      "POST",
      {}
    );
    setBusy(false);
    if (!result.ok) {
      setError(failure(result, "Couldn’t update the wash bay"));
      return;
    }
    refresh(
      `${plural(result.body.cleaned.length, "tote", "totes")} back on the shelf.`
    );
  };
  const s = list?.summary;
  return (
    <div className="admin-stack">
      <div className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Fleet</h2>
            <p>Every registered tote, where it is and what state it’s in.</p>
          </div>
          {Boolean(s?.sanitizing) && (
            <button
              type="button"
              className="btn btn-outline-clean btn-sm"
              disabled={busy}
              onClick={cleaned}
            >
              Mark wash bay cleaned ({s?.sanitizing})
            </button>
          )}
        </div>
        {s && (
          <dl className="tote-ledger-stats">
            <div>
              <dt>Registered</dt>
              <dd>{s.registered}</dd>
            </div>
            <div>
              <dt>On shelf</dt>
              <dd>{s.inWarehouse}</dd>
            </div>
            <div>
              <dt>On truck</dt>
              <dd>{s.onTruck}</dd>
            </div>
            <div>
              <dt>With customers</dt>
              <dd>{s.withCustomers}</dd>
            </div>
            <div>
              <dt>Wash bay</dt>
              <dd>{s.sanitizing}</dd>
            </div>
            <div>
              <dt>Warranty</dt>
              <dd>{s.warranty}</dd>
            </div>
          </dl>
        )}
        <fieldset className="ledger-filters">
          <legend className="visually-hidden">Filter the fleet</legend>
          {FLEET_FILTERS.map(([value, text]) => (
            <Link
              key={value || "all"}
              to="/admin"
              search={{ fleet: value || undefined, tab: "inventory" }}
              // Without exact, the router marks "All" active on every filter because its search is a subset.
              activeOptions={{ exact: true }}
              aria-current={filter === value ? "true" : undefined}
              className={`member-chip sm${filter === value ? " active" : ""}`}
            >
              {text}
            </Link>
          ))}
        </fieldset>
        {notice && (
          <output className="field-hint field-status">{notice}</output>
        )}
        {error && <p className="field-error">{error}</p>}
        {list && !list.units.length && (
          <p className="table-sub">
            {s?.registered
              ? "No totes match this filter."
              : "No totes registered yet. Register a printed sticker range below."}
          </p>
        )}
        {list && list.units.length > 0 && (
          <div className="admin-table-wrap bounded-scroll-list">
            <table className="admin-table fleet-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Status</th>
                  <th>Where</th>
                  <th>Rentals</th>
                  <th>Sticker</th>
                </tr>
              </thead>
              <tbody>
                {list.units.map((unit) => (
                  <tr key={unit.code}>
                    <td>
                      <Link
                        to="/admin/bins/$binId"
                        params={{ binId: unit.code }}
                        className="mono-val"
                      >
                        {unit.code}
                      </Link>
                    </td>
                    <td>
                      <span
                        className={`status-chip status-${unit.orderId ? "out" : unit.status}`}
                      >
                        {unit.orderId ? "Out" : FLEET_STATUS_LABEL[unit.status]}
                      </span>
                    </td>
                    <td>
                      {unitWhere(unit)}
                      {unit.orderId && (
                        <span className="table-sub">
                          {" "}
                          · {shortRef(unit.orderId)}
                        </span>
                      )}
                    </td>
                    <td>{unit.turns}</td>
                    <td>Rev #{unit.stickerRevision}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.truncated && (
              <p className="table-sub">
                Showing the first 500. Filter to narrow the list.
              </p>
            )}
          </div>
        )}
      </div>
      <RegisterTotes onDone={refresh} />
    </div>
  );
};

// ---------- Driver roster ----------

export const DriverRoster = ({
  staff,
  onChanged,
}: {
  staff: readonly StaffMember[];
  onChanged: () => void;
}) => {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const result = await request("/admin/staff", "POST", {
      name,
      phone: phone || null,
      vehicle: vehicle || null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(failure(result, "Couldn’t add the driver"));
      return;
    }
    setError("");
    setName("");
    setPhone("");
    setVehicle("");
    onChanged();
  };
  const toggle = async (member: StaffMember) => {
    setBusy(true);
    const result = await request(`/admin/staff/${enc(member.id)}`, "PATCH", {
      active: !member.active,
    });
    setBusy(false);
    if (!result.ok) {
      setError(failure(result, "Couldn’t update the driver"));
      return;
    }
    setError("");
    onChanged();
  };
  return (
    <div className="admin-panel">
      <div className="admin-panel-head">
        <div>
          <h2>Drivers</h2>
          <p>Assign a driver to each delivery from the schedule above.</p>
        </div>
      </div>
      {staff.length === 0 && (
        <p className="table-sub">No drivers yet. Add your first one below.</p>
      )}
      {staff.length > 0 && (
        <ul className="driver-roster">
          {staff.map((member) => (
            <li key={member.id} className={member.active ? "" : "is-inactive"}>
              <div>
                <strong>{member.name}</strong>
                <span className="table-sub">
                  {[member.vehicle, member.phone].filter(Boolean).join(" · ") ||
                    "No vehicle or phone saved"}
                  {member.active ? "" : " · Inactive"}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-outline-clean btn-sm"
                disabled={busy}
                onClick={() => toggle(member)}
              >
                {member.active ? "Deactivate" : "Reactivate"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="driver-add-form" onSubmit={add}>
        <input
          className="rapid-scan-input"
          aria-label="Driver name"
          placeholder="Driver name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="rapid-scan-input"
          aria-label="Driver phone"
          placeholder="Phone (optional)"
          maxLength={30}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <input
          className="rapid-scan-input"
          aria-label="Vehicle"
          placeholder="Vehicle (optional)"
          maxLength={60}
          value={vehicle}
          onChange={(e) => setVehicle(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Add driver
        </button>
      </form>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
};
