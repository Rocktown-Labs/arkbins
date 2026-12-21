// The original customer overview (stat cards, rental tickets, past moves),
// filled from the signed-in customer's live orders.
import { Link } from "@tanstack/react-router";

import type { Order } from "../../../server/src/orders";
import {
  customerStatus,
  formatCents,
  formatOrderDate,
  isActiveOrder,
  kitName,
  nextMilestone,
  pieceSummary,
  shortRef,
  windowText,
} from "../lib/order-display";

export const splitMoves = (orders: readonly Order[]) => ({
  active: orders
    .filter((o) => isActiveOrder(o.status))
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate)),
  past: orders.filter((o) => !isActiveOrder(o.status)),
});

const paidText = (o: Order) => {
  if (o.totalCents === null || o.status === "cancelled") {
    return "—";
  }
  return o.payment === "paid" ? formatCents(o.totalCents) : "Due";
};

const progressText = (o: Order) =>
  o.status === "booked"
    ? `Arrives ${formatOrderDate(o.startDate)} · ${windowText(o.deliveryWindow)}`
    : `Pickup ${formatOrderDate(o.endDate)}`;

export const RentalTicket = ({ order: o }: { order: Order }) => {
  const meta = customerStatus(o.status);
  return (
    <article className="rental-ticket-card">
      <Link
        to="/dashboard"
        search={{ tab: "rentals", order: o.id }}
        className="rental-ticket-main"
      >
        <div className="rental-ticket-top">
          <div className="rental-ticket-title-row">
            <span className="mono-val rental-ticket-ref">{shortRef(o.id)}</span>
            <span className={`status-chip ${meta.chip}`}>{meta.label}</span>
          </div>
          <span className="rental-ticket-chevron" aria-hidden="true">
            Open →
          </span>
        </div>
        <div className="rental-ticket-pkg">
          <strong>{kitName(o.kit)}</strong>
          <span>{pieceSummary(o)}</span>
        </div>
        <div className="rental-ticket-meta">
          <div>
            <span>Delivery</span>
            <strong>{formatOrderDate(o.startDate)}</strong>
          </div>
          <div>
            <span>Pickup</span>
            <strong>{formatOrderDate(o.endDate)}</strong>
          </div>
          <div>
            <span>Location</span>
            <strong>{o.city}</strong>
          </div>
          <div>
            <span>Paid</span>
            <strong>{paidText(o)}</strong>
          </div>
        </div>
        <div className="rental-ticket-progress">
          <div className="rental-ticket-progress-head">
            <span>{progressText(o)}</span>
            <span>{o.weeks === 1 ? "1 week" : `${o.weeks} weeks`}</span>
          </div>
        </div>
      </Link>
    </article>
  );
};

const PastMoveRow = ({ order: o }: { order: Order }) => {
  const meta = customerStatus(o.status);
  return (
    <Link
      to="/dashboard"
      search={{ tab: "rentals", order: o.id }}
      className="past-move-row"
    >
      <div className="past-move-main">
        <div className="past-move-top">
          <span className="mono-val past-move-ref">{shortRef(o.id)}</span>
          <strong className="past-move-pkg">{kitName(o.kit)}</strong>
        </div>
        <span className="past-move-meta">
          {formatOrderDate(o.startDate)} – {formatOrderDate(o.endDate)} ·{" "}
          {pieceSummary(o)} · {paidText(o)}
        </span>
      </div>
      <div className="past-move-right">
        <span className={`status-chip ${meta.chip}`}>{meta.label}</span>
        <span className="past-move-arrow" aria-hidden="true">
          →
        </span>
      </div>
    </Link>
  );
};

export const MoveLists = ({ orders }: { orders: readonly Order[] }) => {
  const { active, past } = splitMoves(orders);
  return (
    <>
      {active.length > 0 && (
        <div className="rental-ticket-stack">
          {active.map((o) => (
            <RentalTicket key={o.id} order={o} />
          ))}
        </div>
      )}
      {past.length > 0 && (
        <section className="past-moves-section">
          <div className="past-moves-head">
            <h2>Past Moves ({past.length})</h2>
          </div>
          <div className="past-moves-list">
            {past.map((o) => (
              <PastMoveRow key={o.id} order={o} />
            ))}
          </div>
        </section>
      )}
    </>
  );
};

const NoMoves = () => (
  <div className="admin-panel">
    <p>No rentals yet.</p>
    <Link
      to="/dashboard"
      search={{ tab: "new-rental" }}
      className="btn btn-primary btn-sm"
    >
      + Book a Rental
    </Link>
  </div>
);

const StatCards = ({
  orders,
  today,
}: {
  orders: readonly Order[];
  today: string;
}) => {
  const { active, past } = splitMoves(orders);
  // The soonest delivery or pickup across every active rental.
  const [milestone] = active
    .map((o) => nextMilestone(o, today))
    .toSorted((a, b) => a.date.localeCompare(b.date));
  const totes = active.reduce((sum, o) => sum + o.totes, 0);
  return (
    <section className="customer-stat-grid" aria-label="Move summary">
      <div className="customer-stat-card">
        <span className="customer-stat-label">Totes Reserved</span>
        <strong className="customer-stat-value">
          {active.length ? totes : "—"}
        </strong>
        <span className="customer-stat-sub">
          {active.length
            ? `${active.length} active rental(s)`
            : "No active rental"}
        </span>
      </div>
      <div className="customer-stat-card">
        <span className="customer-stat-label">
          {milestone ? milestone.label : "Next Move"}
        </span>
        <strong className="customer-stat-value">
          {milestone ? milestone.value : "Ready"}
        </strong>
        <span className="customer-stat-sub">
          {milestone ? formatOrderDate(milestone.date) : "Book when ready"}
        </span>
      </div>
      <div className="customer-stat-card">
        <span className="customer-stat-label">Moves</span>
        <strong className="customer-stat-value">{orders.length}</strong>
        <span className="customer-stat-sub">
          {active.length} active · {past.length} past
        </span>
      </div>
    </section>
  );
};

export const CustomerOverview = ({
  orders,
  name,
  today,
  ready,
}: {
  orders: readonly Order[];
  name: string;
  today: string;
  ready: boolean;
}) => (
  <>
    <div className="admin-page-head">
      <div>
        <h1>Welcome back, {name.split(/\s+/u)[0] || "there"}</h1>
      </div>
    </div>
    {ready && <StatCards orders={orders} today={today} />}
    {!ready && <p className="table-sub">Loading your rentals…</p>}
    {ready &&
      (orders.length === 0 ? <NoMoves /> : <MoveLists orders={orders} />)}
  </>
);
