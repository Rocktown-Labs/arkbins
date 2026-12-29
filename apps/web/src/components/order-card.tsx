// One order, laid out like the customer rental tickets: a header line, a fact grid and a
// tidy action row. Ops (Orders & Dispatch) and customers (rental page) share it.
import { createApiClient } from "@arkbins/api-client";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import type { Issue, Order } from "../../../server/src/orders";
import { baseURL } from "../lib/auth-client";
import { PACKAGE_TO_KIT } from "../lib/booking-kit";
import { isRentalDays } from "../lib/bundles";
import type { PackageKey } from "../lib/bundles";
import {
  adminStatus,
  customerStatus,
  formatCents,
  formatOrderDate,
  kitName,
  mapsHref,
  pieceSummary,
  shortRef,
  windowText,
} from "../lib/order-display";
import { OrderBilling } from "./order-billing";

const { api } = createApiClient(baseURL, { init: { credentials: "include" } });

// Resolves true when the server accepted the change.
export type Change = (send: () => Promise<Response>) => Promise<boolean>;

export const ISSUE_CATEGORIES = [
  "delivery",
  "pickup",
  "missing_tote",
  "damaged_tote",
  "billing",
  "other",
] as const;
export const ISSUE_LABEL: Record<(typeof ISSUE_CATEGORIES)[number], string> = {
  billing: "Billing",
  damaged_tote: "Damaged tote",
  delivery: "Delivery",
  missing_tote: "Missing tote",
  other: "Something else",
  pickup: "Pickup",
};
const WINDOWS = ["08-10", "10-12", "12-14", "14-16", "16-18"] as const;
// Customers can move a booking up to this many days before delivery (server: RESCHEDULE_NOTICE_DAYS).
const NOTICE_DAYS = 2;
const DAY_MS = 86_400_000;

export const humanize = (value: string) => value.replaceAll("_", " ");
export const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
const plusDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
const money = (cents: number) => formatCents(cents);

// Mark delivered stays locked until the order's start date (Chicago time).
const deliveryOpensOn = (order: Order) =>
  order.status === "booked" && order.startDate > chicagoToday()
    ? order.startDate
    : null;
// Delivered but not picked up after the return date (Chicago time).
export const isOverdue = (order: Order) =>
  order.status === "delivered" && order.endDate < chicagoToday();
const nextStep = (order: Order) => {
  if (order.status === "booked") {
    return { expectedStatus: "booked", label: "Mark delivered" } as const;
  }
  if (order.status === "delivered") {
    return { expectedStatus: "delivered", label: "Mark picked up" } as const;
  }
  return null;
};
const lateDaysFor = (order: Order) =>
  Math.round((Date.parse(chicagoToday()) - Date.parse(order.endDate)) / DAY_MS);

// ---------- Booking notes ----------

interface BookingNotes {
  agreement?: { name?: string; pickup?: string; accepted?: boolean };
  extras?: {
    stacks?: number;
    dollies?: number;
    blankets?: number;
    donations?: number;
    travel?: boolean;
  };
  notes?: string;
}
const EXTRA_LABELS = [
  ["stacks", "extra stack of 10 totes", "extra stacks of 10 totes"],
  ["dollies", "extra dolly", "extra dollies"],
  ["blankets", "blanket pack", "blanket packs"],
  ["donations", "red donation tote", "red donation totes"],
] as const;

const parseNotes = (notes: string): BookingNotes | null => {
  try {
    const value: unknown = JSON.parse(notes);
    return value && typeof value === "object" ? (value as BookingNotes) : null;
  } catch {
    return null;
  }
};

// Checkout saves the signed agreement and extras as JSON in notes; show them as words.
export const readNotes = (notes: string | null) => {
  if (!notes) {
    return { extras: [], note: "", pickup: "", signedBy: "" };
  }
  const parsed = parseNotes(notes);
  if (!parsed) {
    return { extras: [], note: notes, pickup: "", signedBy: "" };
  }
  const extras: string[] = EXTRA_LABELS.flatMap(([key, one, many]) => {
    const n = Number(parsed.extras?.[key] ?? 0);
    return n > 0 ? [`${n} ${n === 1 ? one : many}`] : [];
  });
  if (parsed.extras?.travel) {
    extras.push("Out-of-town move");
  }
  const signed = parsed.agreement?.accepted ? parsed.agreement.name : "";
  return {
    extras,
    note: typeof parsed.notes === "string" ? parsed.notes : "",
    pickup: parsed.agreement?.pickup ?? "",
    signedBy: signed ?? "",
  };
};

const helperText = (helpers: NonNullable<Order["helpers"]>) =>
  `${helpers.crew} helper${helpers.crew === 1 ? "" : "s"} · ${helpers.hours} hrs · ${formatOrderDate(helpers.date)}, ${windowText(helpers.window)}`;

const paymentText = (o: Order) => {
  if (o.payment === "test") {
    return "Test order · no charge";
  }
  return o.payment === "paid" ? "Paid" : "Unpaid";
};

const priceText = (o: Order) =>
  o.totalCents === null
    ? `${money(o.subtotalCents)} + tax`
    : money(o.totalCents);

// ---------- Late pickup ----------

// Late pickup: the admin says who caused it. Only 'customer' adds the extra-week price per
// started week late; the server computes and records the fee.
const LatePickup = ({
  order,
  busy,
  change,
}: {
  order: Order;
  busy: boolean;
  change: Change;
}) => {
  // Charging is a second click: a misclick on the fee button bills the customer.
  const [confirming, setConfirming] = useState(false);
  const send = (lateReason: NonNullable<Order["lateReason"]>) =>
    change(() =>
      api.orders[":id"].$patch({
        param: { id: order.id },
        json: { action: "advance", expectedStatus: "delivered", lateReason },
      })
    );
  // The day count is a hint from this page's clock; the server sets the recorded fee.
  return (
    <div className="oc-panel">
      <p className="oc-panel-title">
        Pickup is about {lateDaysFor(order)} day(s) late. Who caused it?
      </p>
      <div className="oc-actions">
        {confirming ? (
          <>
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              type="button"
              onClick={() => send("customer")}
            >
              Confirm late fee
            </button>
            <button
              className="btn btn-outline-clean btn-sm"
              disabled={busy}
              type="button"
              onClick={() => setConfirming(false)}
            >
              Back
            </button>
          </>
        ) : (
          <button
            className="btn btn-outline-clean btn-sm"
            disabled={busy}
            type="button"
            onClick={() => setConfirming(true)}
          >
            Customer wasn&rsquo;t ready · late fee
          </button>
        )}
        <button
          className="btn btn-outline-clean btn-sm"
          disabled={busy}
          type="button"
          onClick={() => send("arkbins")}
        >
          We were late · no fee
        </button>
      </div>
      {confirming && (
        <p className="oc-hint">
          One extra week&rsquo;s price per started week late.
        </p>
      )}
    </div>
  );
};

// ---------- Reschedule and cancel ----------

const ReschedulePanel = ({
  order,
  admin,
  busy,
  change,
  onClose,
}: {
  order: Order;
  admin: boolean;
  busy: boolean;
  change: Change;
  onClose: () => void;
}) => {
  const [date, setDate] = useState(order.startDate);
  const [slot, setSlot] = useState<(typeof WINDOWS)[number]>(
    order.deliveryWindow
  );
  const today = chicagoToday();
  const earliest = admin ? today : plusDays(today, NOTICE_DAYS);
  const pickup = plusDays(date, order.days);
  return (
    <form
      className="oc-panel"
      onSubmit={(e) => {
        e.preventDefault();
        void change(() =>
          api.orders[":id"].$patch({
            param: { id: order.id },
            json: {
              action: "reschedule",
              deliveryWindow: slot,
              startDate: date,
            },
          })
        );
      }}
    >
      <p className="oc-panel-title">Move delivery</p>
      <div className="oc-form-row">
        <label className="oc-field">
          <span>New delivery day</span>
          <input
            required
            min={earliest}
            name="startDate"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="oc-field">
          <span>Window</span>
          <select
            name="deliveryWindow"
            value={slot}
            onChange={(e) =>
              setSlot(e.target.value as (typeof WINDOWS)[number])
            }
          >
            {WINDOWS.map((w) => (
              <option key={w} value={w}>
                {windowText(w)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="oc-hint">
        Pickup moves with it to {formatOrderDate(pickup)}. Same price and rental
        length.
        {admin
          ? " The customer gets an email and a phone notification."
          : ` Moves are free up to ${NOTICE_DAYS} days before delivery.`}
      </p>
      <div className="oc-actions">
        <button
          className="btn btn-primary btn-sm"
          disabled={busy}
          type="submit"
        >
          Save new date
        </button>
        <button
          className="btn btn-outline-clean btn-sm"
          disabled={busy}
          type="button"
          onClick={onClose}
        >
          Keep current date
        </button>
      </div>
    </form>
  );
};

const cancelNote = (order: Order, admin: boolean) => {
  if (order.payment === "test") {
    return "This is a test order, so nothing was charged.";
  }
  if (admin) {
    return "Cancelling frees the totes for other bookings. Any refund is issued in Stripe.";
  }
  return "Paid bookings are non-refundable because we hold totes and a truck for your date. Moving the date is free instead, with 48 hours’ notice.";
};

const CancelPanel = ({
  order,
  admin,
  busy,
  change,
  onClose,
  onMove,
}: {
  order: Order;
  admin: boolean;
  busy: boolean;
  change: Change;
  onClose: () => void;
  onMove?: () => void;
}) => (
  <form
    className="oc-panel oc-panel-warn"
    onSubmit={(e) => {
      e.preventDefault();
      const reason = String(
        new FormData(e.currentTarget).get("reason") ?? ""
      ).trim();
      void change(() =>
        api.orders[":id"].$patch({
          param: { id: order.id },
          json: {
            action: "cancel",
            ...(reason.length >= 3 ? { reason } : {}),
          },
        })
      );
    }}
  >
    <p className="oc-panel-title">Cancel this booking?</p>
    <p className="oc-hint">{cancelNote(order, admin)}</p>
    <label className="oc-field">
      <span>Reason (optional)</span>
      <input maxLength={300} name="reason" placeholder="Plans changed" />
    </label>
    <div className="oc-actions">
      <button className="btn btn-danger btn-sm" disabled={busy} type="submit">
        Cancel booking
      </button>
      {onMove && (
        <button
          className="btn btn-outline-clean btn-sm"
          disabled={busy}
          type="button"
          onClick={onMove}
        >
          Move the date instead
        </button>
      )}
      <button
        className="btn btn-outline-clean btn-sm"
        disabled={busy}
        type="button"
        onClick={onClose}
      >
        Keep booking
      </button>
    </div>
  </form>
);

// ---------- Issues ----------

const ReportIssue = ({
  orderId,
  busy,
  change,
  onClose,
}: {
  orderId: string;
  busy: boolean;
  change: Change;
  onClose: () => void;
}) => (
  <form
    className="oc-panel"
    onSubmit={(e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      void change(() =>
        api.orders[":id"].issues.$post({
          param: { id: orderId },
          json: {
            category: data.get("category") as Issue["category"],
            description: String(data.get("description")),
            binCode: String(data.get("binCode")) || undefined,
          },
        })
      );
    }}
  >
    <p className="oc-panel-title">Report a problem</p>
    <div className="oc-form-row">
      <label className="oc-field">
        <span>What is it about?</span>
        <select name="category">
          {ISSUE_CATEGORIES.map((k) => (
            <option key={k} value={k}>
              {ISSUE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="oc-field">
        <span>Tote sticker (optional)</span>
        <input
          name="binCode"
          pattern="BIN-[0-9]{3}|DON-[0-9]{2}"
          placeholder="BIN-042"
        />
      </label>
    </div>
    <label className="oc-field">
      <span>What happened?</span>
      <textarea
        required
        minLength={3}
        maxLength={1000}
        name="description"
        rows={3}
      />
    </label>
    <div className="oc-actions">
      <button className="btn btn-primary btn-sm" disabled={busy} type="submit">
        Send report
      </button>
      <button
        className="btn btn-outline-clean btn-sm"
        disabled={busy}
        type="button"
        onClick={onClose}
      >
        Close
      </button>
    </div>
  </form>
);

const IssueRow = ({
  issue: i,
  admin,
  busy,
  change,
}: {
  issue: Issue;
  admin: boolean;
  busy: boolean;
  change: Change;
}) => (
  <li className="oc-issue">
    <div className="oc-issue-head">
      <strong>{ISSUE_LABEL[i.category]}</strong>
      {i.binCode && <span className="mono-val">{i.binCode}</span>}
      <span
        className={`status-chip ${i.status === "open" ? "status-out" : "status-returned"}`}
      >
        {i.status === "open" ? "Open" : "Resolved"}
      </span>
      <span className="oc-muted">
        {formatOrderDate(i.createdAt.slice(0, 10))}
      </span>
    </div>
    <p>{i.description}</p>
    {i.resolution && <p className="oc-muted">Resolution: {i.resolution}</p>}
    {admin && i.status === "open" && (
      <form
        className="oc-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          const resolution = String(
            new FormData(e.currentTarget).get("resolution")
          );
          void change(() =>
            api.issues[":id"].$patch({
              param: { id: i.id },
              json: { action: "resolve", resolution },
            })
          );
        }}
      >
        <label className="visually-hidden" htmlFor={`resolve-${i.id}`}>
          Resolution
        </label>
        <input
          id={`resolve-${i.id}`}
          required
          minLength={3}
          name="resolution"
          placeholder="What we did about it"
        />
        <button
          className="btn btn-outline-clean btn-sm"
          disabled={busy}
          type="submit"
        >
          Resolve
        </button>
      </form>
    )}
    {admin && i.status === "resolved" && (
      <button
        className="oc-link"
        disabled={busy}
        type="button"
        onClick={() =>
          change(() =>
            api.issues[":id"].$patch({
              param: { id: i.id },
              json: { action: "reopen" },
            })
          )
        }
      >
        Reopen
      </button>
    )}
  </li>
);

// ---------- Card ----------

type Panel = "" | "move" | "cancel" | "report" | "receipt";

const Fact = ({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) => (
  <div className={wide ? "oc-fact oc-fact-wide" : "oc-fact"}>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const OrderFacts = ({ order: o, admin }: { order: Order; admin: boolean }) => {
  const notes = readNotes(o.notes);
  const pickupAt = o.pickupAddress || o.deliveryAddress;
  return (
    <dl className="oc-facts">
      <Fact label="Delivery">
        {formatOrderDate(o.startDate)}
        <small>{windowText(o.deliveryWindow)}</small>
      </Fact>
      <Fact label="Pickup">
        {formatOrderDate(o.endDate)}
        <small>{notes.pickup || windowText(o.deliveryWindow)}</small>
      </Fact>
      <Fact label="Total">
        {priceText(o)}
        <small>{paymentText(o)}</small>
      </Fact>
      <Fact label="Contact">
        <a href={`tel:${o.contactPhone}`}>{o.contactPhone}</a>
        {admin && <small className="oc-ellipsis">{o.email}</small>}
      </Fact>
      <Fact wide label="Address">
        <a
          href={mapsHref(o.deliveryAddress)}
          rel="noopener noreferrer"
          target="_blank"
        >
          {o.deliveryAddress}
        </a>
        {pickupAt !== o.deliveryAddress && <small>Pickup at {pickupAt}</small>}
      </Fact>
      {o.helpers && (
        <Fact wide label="Packing help">
          {helperText(o.helpers)}
        </Fact>
      )}
      {notes.extras.length > 0 && (
        <Fact wide label="Extras">
          {notes.extras.join(" · ")}
        </Fact>
      )}
      {notes.note && (
        <Fact wide label="Notes">
          {notes.note}
        </Fact>
      )}
      {admin && notes.signedBy && (
        <Fact wide label="Agreement">
          Signed by {notes.signedBy}
        </Fact>
      )}
      {o.cancelReason && (
        <Fact wide label="Cancelled because">
          {o.cancelReason}
        </Fact>
      )}
    </dl>
  );
};

const lateText = (o: Order) => {
  if (o.lateReason === "customer") {
    return `Picked up ${o.lateDays} day(s) late · customer wasn't ready · late fee ${money(o.lateFeeCents)} before tax, included in the total.`;
  }
  return `Picked up ${o.lateDays} day(s) late · ArkBins was late, so no fee.`;
};

const overdueText = (o: Order, admin: boolean) =>
  admin
    ? `Overdue: the return date, ${formatOrderDate(o.endDate)}, has passed and the totes are still out.`
    : `Your return date, ${formatOrderDate(o.endDate)}, has passed and pickup is still open. We’ll reach out to schedule it. A late fee applies only if the totes aren’t ready when we arrive.`;

const AdvanceButton = ({
  order: o,
  busy,
  change,
}: {
  order: Order;
  busy: boolean;
  change: Change;
}) => {
  const step = nextStep(o);
  const opensOn = deliveryOpensOn(o);
  if (!step) {
    return null;
  }
  return (
    <>
      <button
        className="btn btn-primary btn-sm"
        disabled={busy || opensOn !== null}
        type="button"
        onClick={() =>
          change(() =>
            api.orders[":id"].$patch({
              param: { id: o.id },
              json: { action: "advance", expectedStatus: step.expectedStatus },
            })
          )
        }
      >
        {step.label}
      </button>
      {opensOn && (
        <span className="oc-hint">Opens {formatOrderDate(opensOn)}</span>
      )}
    </>
  );
};

const canMove = (o: Order, admin: boolean) =>
  o.status === "booked" &&
  (admin || o.startDate >= plusDays(chicagoToday(), NOTICE_DAYS));

const CardHead = ({
  order: o,
  admin,
  openIssues,
}: {
  order: Order;
  admin: boolean;
  openIssues: number;
}) => {
  const meta = admin ? adminStatus(o.status) : customerStatus(o.status);
  return (
    <header className="oc-head">
      <div className="oc-title">
        <span className="mono-val oc-ref">{shortRef(o.id)}</span>
        <span className={`status-chip ${meta.chip}`}>{meta.label}</span>
        {isOverdue(o) && (
          <span className="status-chip status-overdue">Overdue</span>
        )}
        {openIssues > 0 && (
          <span className="status-chip status-warranty">
            {openIssues} open issue{openIssues === 1 ? "" : "s"}
          </span>
        )}
        {o.payment === "test" && (
          <span className="test-order-badge">Test order</span>
        )}
      </div>
      <div className="oc-pkg">
        <strong>{kitName(o.kit)}</strong>
        <span>
          {pieceSummary(o)} · {o.city}
        </span>
      </div>
    </header>
  );
};

const FieldLinks = ({ orderId }: { orderId: string }) => (
  <>
    <Link
      className="oc-link"
      params={{ orderId }}
      to="/admin/orders/$orderId/scan"
    >
      Pick &amp; Load
    </Link>
    <Link
      className="oc-link"
      params={{ orderId }}
      to="/admin/orders/$orderId/drop"
    >
      Drop-off
    </Link>
  </>
);

// "Book another" starts the planner with this order's kit and rental length, so a
// property manager booking unit after unit only changes dates and addresses.
const packageForKit = (kit: Order["kit"]) =>
  (Object.keys(PACKAGE_TO_KIT) as PackageKey[]).find(
    (key) => PACKAGE_TO_KIT[key] === kit
  );

const BookAnother = ({ order }: { order: Order }) => (
  <Link
    className="btn btn-outline-clean btn-sm"
    search={{
      days: isRentalDays(order.days) ? order.days : undefined,
      package: packageForKit(order.kit),
    }}
    to="/book"
  >
    Book another
  </Link>
);

const ReceiptLine = ({
  label,
  cents,
  strong = false,
}: {
  label: string;
  cents: number;
  strong?: boolean;
}) => (
  <div
    className={strong ? "oc-receipt-line oc-receipt-total" : "oc-receipt-line"}
  >
    <dt>{label}</dt>
    <dd>{money(cents)}</dd>
  </div>
);

// A printable receipt built only from what the order already records.
const Receipt = ({
  order: o,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) => (
  <section aria-label="Receipt" className="oc-panel oc-receipt">
    <div className="oc-receipt-head">
      <strong>ArkBins receipt</strong>
      <span className="mono-val">Order {shortRef(o.id)}</span>
    </div>
    <p className="oc-muted">
      Booked {formatOrderDate(o.createdAt.slice(0, 10))} · {kitName(o.kit)} ·{" "}
      {pieceSummary(o)}
    </p>
    <p className="oc-muted">
      {formatOrderDate(o.startDate)} to {formatOrderDate(o.endDate)} ·{" "}
      {o.deliveryAddress}
    </p>
    <dl className="oc-receipt-lines">
      {o.laborCents > 0 && (
        <ReceiptLine cents={o.laborCents} label="Packing help (included)" />
      )}
      {o.lateFeeCents > 0 && (
        <ReceiptLine cents={o.lateFeeCents} label="Late fee (included)" />
      )}
      <ReceiptLine cents={o.subtotalCents} label="Subtotal" />
      {o.taxCents !== null && <ReceiptLine cents={o.taxCents} label="Tax" />}
      {o.totalCents !== null && (
        <ReceiptLine cents={o.totalCents} label="Total" strong />
      )}
    </dl>
    <p className="oc-muted">{paymentText(o)}</p>
    <div className="oc-actions oc-receipt-actions">
      <button
        className="btn btn-primary btn-sm"
        onClick={() => window.print()}
        type="button"
      >
        Print or save PDF
      </button>
      <button className="oc-link" onClick={onClose} type="button">
        Close
      </button>
    </div>
  </section>
);

const CardActions = ({
  order: o,
  admin,
  busy,
  change,
  movable,
  cancellable,
  panel,
  toggle,
}: {
  order: Order;
  admin: boolean;
  busy: boolean;
  change: Change;
  movable: boolean;
  cancellable: boolean;
  panel: Panel;
  toggle: (next: Panel) => void;
}) => (
  <div className="oc-actions">
    {admin && !isOverdue(o) && (
      <AdvanceButton busy={busy} change={change} order={o} />
    )}
    {movable && (
      <button
        aria-expanded={panel === "move"}
        className="btn btn-outline-clean btn-sm"
        type="button"
        onClick={() => toggle("move")}
      >
        Move date
      </button>
    )}
    {!admin && (
      <button
        aria-expanded={panel === "receipt"}
        className="btn btn-outline-clean btn-sm"
        type="button"
        onClick={() => toggle("receipt")}
      >
        Receipt
      </button>
    )}
    {!admin && <BookAnother order={o} />}
    <button
      aria-expanded={panel === "report"}
      className="btn btn-outline-clean btn-sm"
      type="button"
      onClick={() => toggle("report")}
    >
      Report a problem
    </button>
    {admin && o.status === "booked" && <FieldLinks orderId={o.id} />}
    {cancellable && (
      <button
        aria-expanded={panel === "cancel"}
        className="oc-link oc-link-danger"
        type="button"
        onClick={() => toggle("cancel")}
      >
        Cancel booking
      </button>
    )}
  </div>
);

const CardIssues = ({
  mine,
  admin,
  busy,
  change,
}: {
  mine: Issue[];
  admin: boolean;
  busy: boolean;
  change: Change;
}) => {
  const open = mine.filter((i) => i.status === "open").length;
  if (mine.length === 0) {
    return null;
  }
  return (
    <details className="oc-section" open={open > 0}>
      <summary>
        Issues · {open} open of {mine.length}
      </summary>
      <ul className="oc-issues">
        {mine.map((i) => (
          <IssueRow
            admin={admin}
            busy={busy}
            change={change}
            issue={i}
            key={i.id}
          />
        ))}
      </ul>
    </details>
  );
};

export const OrderCard = ({
  order: o,
  admin,
  busy,
  change,
  crew = false,
  issues,
}: {
  order: Order;
  admin: boolean;
  busy: boolean;
  change: Change;
  // Crew can deliver and pick up but not cancel or move bookings.
  crew?: boolean;
  issues: Issue[];
}) => {
  const [panel, setPanel] = useState<Panel>("");
  const overdue = isOverdue(o);
  const mine = issues.filter((i) => i.orderId === o.id);
  const openIssues = mine.filter((i) => i.status === "open").length;
  const movable = !crew && canMove(o, admin);
  const tooLateToMove = !(admin || movable || crew) && o.status === "booked";
  const close = () => setPanel("");
  const toggle = (next: Panel) => setPanel(panel === next ? "" : next);
  // A successful action closes its panel; a refused one keeps the form and shows the error.
  const act: Change = async (send) => {
    const ok = await change(send);
    if (ok) {
      setPanel("");
    }
    return ok;
  };
  return (
    <article className="oc-card" id={`order-${o.id}`}>
      <CardHead admin={admin} openIssues={openIssues} order={o} />
      {overdue && (
        <p className="oc-note oc-note-warn">{overdueText(o, admin)}</p>
      )}
      {o.lateDays !== null && <p className="oc-note">{lateText(o)}</p>}
      <OrderFacts admin={admin} order={o} />
      {admin && overdue && <LatePickup busy={busy} change={act} order={o} />}
      <CardActions
        admin={admin}
        busy={busy}
        cancellable={!crew && o.status === "booked"}
        change={act}
        movable={movable}
        order={o}
        panel={panel}
        toggle={toggle}
      />
      {tooLateToMove && (
        <p className="oc-hint">
          Delivery is less than {NOTICE_DAYS} days away. To move it, call or
          email ArkBins.
        </p>
      )}
      {panel === "move" && (
        <ReschedulePanel
          admin={admin}
          busy={busy}
          change={act}
          order={o}
          onClose={close}
        />
      )}
      {panel === "cancel" && (
        <CancelPanel
          admin={admin}
          busy={busy}
          change={act}
          order={o}
          onClose={close}
          onMove={movable ? () => setPanel("move") : undefined}
        />
      )}
      {panel === "receipt" && <Receipt order={o} onClose={close} />}
      {panel === "report" && (
        <ReportIssue busy={busy} change={act} orderId={o.id} onClose={close} />
      )}
      <OrderBilling admin={admin} order={o} />
      <CardIssues admin={admin} busy={busy} change={change} mine={mine} />
    </article>
  );
};
