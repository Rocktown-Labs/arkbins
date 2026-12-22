// The original Operations overview (KPI cards, quick locate, dispatch schedule),
// filled from live orders, capacity and health checks.
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Order } from "../../../server/src/orders";
import {
  adminStatus,
  formatOrderDate,
  kitName,
  mapsHref,
  pieceSummary,
  shortRef,
  windowText,
} from "../lib/order-display";

export interface OverviewCapacity {
  freeTotes: number;
  freeDollies: number;
  freeDonationTotes: number | null;
}

export interface OverviewFlow {
  physical: number;
  planned: number;
  peak: number;
}

export interface OverviewHealth {
  alerts: readonly unknown[];
  overduePickups: number;
  missedDeliveries: number;
  openIssues: number;
}

// The date that puts a stop on today's schedule: delivery while booked, pickup once out.
const stopDate = (o: Order) =>
  o.status === "booked" ? o.startDate : o.endDate;

export const dispatchOrders = (orders: readonly Order[]) =>
  orders
    .filter((o) => o.status === "booked" || o.status === "delivered")
    .toSorted((a, b) => stopDate(a).localeCompare(stopDate(b)));

const isLate = (o: Order, today: string) =>
  (o.status === "delivered" && o.endDate < today) ||
  (o.status === "booked" && o.startDate < today);

const actionFor = (o: Order, today: string) => {
  if (o.status === "booked") {
    return o.startDate <= today
      ? { label: "Mark Delivered →", primary: true }
      : { label: "View →", primary: false };
  }
  return o.endDate <= today
    ? { label: "Pick Up →", primary: true }
    : { label: "View →", primary: false };
};

const piecesOut = (orders: readonly Order[]) =>
  orders
    .filter((o) => o.status === "delivered")
    .reduce((sum, o) => sum + o.totes, 0);

const StatusCell = ({ order, today }: { order: Order; today: string }) => {
  const meta = adminStatus(order.status);
  return (
    <>
      <span className={`status-chip ${meta.chip}`}>{meta.label}</span>
      {isLate(order, today) && (
        <span className="status-chip status-overdue">Overdue</span>
      )}
    </>
  );
};

const ActionLink = ({
  order,
  today,
  mobile = false,
}: {
  order: Order;
  today: string;
  mobile?: boolean;
}) => {
  const action = actionFor(order, today);
  return (
    <Link
      to="/admin"
      search={{ tab: "orders", q: order.id }}
      className={
        action.primary || mobile
          ? `btn ${action.primary ? "btn-primary" : "btn-outline-clean"} btn-sm`
          : "ledger-link-btn"
      }
    >
      {action.label}
    </Link>
  );
};

const KpiGrid = ({
  orders,
  capacity,
  flow,
  health,
}: {
  orders: readonly Order[];
  capacity?: OverviewCapacity;
  flow?: OverviewFlow;
  health?: OverviewHealth;
}) => (
  <div className="admin-kpi-grid">
    <div className="admin-kpi-card">
      <span>In Warehouse</span>
      <strong>{capacity ? capacity.freeTotes : "—"}</strong>
      <small>
        {capacity
          ? `${capacity.freeDonationTotes === null ? "untracked" : `+${capacity.freeDonationTotes}`} donation · +${capacity.freeDollies} dollies`
          : "Free today"}
      </small>
    </div>
    <div className="admin-kpi-card">
      <span>Out With Customers</span>
      <strong>{piecesOut(orders)}</strong>
      <small>{orders.length} active orders</small>
    </div>
    <Link to="/admin/issues" className="admin-kpi-card is-clickable-kpi">
      <span>Needs Attention</span>
      <strong>{health ? health.alerts.length : "—"}</strong>
      <small>
        {health
          ? `${health.overduePickups} overdue · ${health.missedDeliveries} missed · ${health.openIssues} issues`
          : "Health check"}
      </small>
    </Link>
    <div className="admin-kpi-card">
      <span>Active Fleet</span>
      <strong>{flow ? flow.physical : "—"}</strong>
      <small>
        {flow ? `${flow.planned} planned · peak ${flow.peak} booked` : "Totes"}
      </small>
    </div>
  </div>
);

const QuickLocate = ({ onLocate }: { onLocate: (q: string) => void }) => {
  const [value, setValue] = useState("");
  return (
    <div className="admin-panel quick-locate-panel">
      <form
        className="rapid-scan-form"
        onSubmit={(e) => {
          e.preventDefault();
          onLocate(value.trim());
        }}
      >
        <label htmlFor="overview-quick-locate" className="visually-hidden">
          Find an order by customer email or order ID
        </label>
        <input
          id="overview-quick-locate"
          type="search"
          className="rapid-scan-input"
          maxLength={100}
          placeholder="Customer email or order ID…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          Locate
        </button>
        <a href="/stickers" className="btn btn-outline-clean">
          Stickers
        </a>
      </form>
    </div>
  );
};

const DispatchTable = ({
  orders,
  today,
}: {
  orders: readonly Order[];
  today: string;
}) => (
  <div className="admin-table-wrap ops-desktop-only">
    <table className="admin-table">
      <thead>
        <tr>
          <th className="admin-col-order">Order</th>
          <th>Customer &amp; Stop</th>
          <th>Pieces</th>
          <th>Window</th>
          <th>Status</th>
          <th className="table-action-cell">Action</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id}>
            <td className="nowrap-cell">
              <Link
                to="/admin"
                search={{ tab: "orders", q: o.id }}
                className="bin-id-link nowrap-cell"
              >
                {shortRef(o.id)}
              </Link>
            </td>
            <td>
              <strong>{o.email}</strong>
              <div className="table-sub">
                {o.city}{" "}
                <a
                  href={mapsHref(o.deliveryAddress)}
                  target="_blank"
                  rel="noreferrer"
                  className="ops-map-link"
                >
                  Maps ↗
                </a>
              </div>
            </td>
            <td>
              {kitName(o.kit)}
              <div className="table-sub">{pieceSummary(o)}</div>
            </td>
            <td>
              {formatOrderDate(stopDate(o))}
              <div className="table-sub">
                {o.status === "booked"
                  ? windowText(o.deliveryWindow)
                  : "Pickup"}
              </div>
            </td>
            <td>
              <StatusCell order={o} today={today} />
            </td>
            <td className="table-action-cell">
              <ActionLink order={o} today={today} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const DispatchCards = ({
  orders,
  today,
}: {
  orders: readonly Order[];
  today: string;
}) => (
  <div className="ops-mobile-cards">
    {orders.map((o) => (
      <article key={o.id} className="ops-mobile-card">
        <div className="ops-mobile-card-top">
          <div>
            <Link
              to="/admin"
              search={{ tab: "orders", q: o.id }}
              className="bin-id-link"
            >
              {shortRef(o.id)}
            </Link>
            <strong className="admin-kit-inline">{kitName(o.kit)}</strong>
          </div>
          <StatusCell order={o} today={today} />
        </div>
        <div className="ops-mobile-card-meta">
          <span>{o.deliveryAddress || o.city}</span>
          <span>
            {formatOrderDate(stopDate(o))}
            {o.status === "booked"
              ? ` · ${windowText(o.deliveryWindow)}`
              : " · Pickup"}
          </span>
          <span>
            {pieceSummary(o)} · {o.email}
          </span>
        </div>
        <div className="ops-mobile-card-actions">
          <a
            href={mapsHref(o.deliveryAddress)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-outline-clean btn-sm"
          >
            Maps ↗
          </a>
          <ActionLink order={o} today={today} mobile />
        </div>
      </article>
    ))}
  </div>
);

export const AdminOverview = ({
  orders,
  capacity,
  flow,
  health,
  today,
  ready,
  onLocate,
}: {
  orders: readonly Order[];
  capacity?: OverviewCapacity;
  flow?: OverviewFlow;
  health?: OverviewHealth;
  today: string;
  ready: boolean;
  onLocate: (q: string) => void;
}) => {
  const stops = dispatchOrders(orders);
  return (
    <div className="admin-stack">
      <div className="admin-page-head">
        <h1>Operations</h1>
      </div>
      <KpiGrid orders={stops} capacity={capacity} flow={flow} health={health} />
      <QuickLocate onLocate={onLocate} />
      <div className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Dispatch Schedule</h2>
          </div>
          <div className="ops-head-controls">
            <Link
              to="/admin"
              search={{ tab: "orders" }}
              className="btn btn-outline-clean btn-sm"
            >
              All Orders →
            </Link>
          </div>
        </div>
        {!ready && <p className="table-sub">Loading schedule…</p>}
        {ready && stops.length === 0 && (
          <p className="table-sub">No upcoming deliveries or pickups.</p>
        )}
        {ready && stops.length > 0 && (
          <>
            <DispatchTable orders={stops} today={today} />
            <DispatchCards orders={stops} today={today} />
          </>
        )}
      </div>
    </div>
  );
};
