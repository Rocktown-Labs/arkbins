// The original Operations overview (KPI cards, quick locate, dispatch schedule, drivers),
// filled from live orders, capacity, health checks, the fleet registry and dispatch rows.
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { canonicalBinCode } from "../../../server/src/bin-code";
import type {
  Dispatch,
  FleetSummary,
  StaffMember,
} from "../../../server/src/dispatch";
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
import { STICKER_SHEET_DEFAULTS } from "../lib/stickers";
import { DriverRoster } from "./admin-field";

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

type Action =
  | { kind: "scan" | "drop"; label: string; primary: true }
  | { kind: "order"; label: string; primary: boolean };

// Due deliveries go through the field flow: Pick & Load until the truck is loaded, then Drop-Off.
export const actionFor = (
  o: Order,
  today: string,
  dispatch?: Dispatch
): Action => {
  if (o.status === "booked") {
    if (o.startDate > today) {
      return { kind: "order", label: "View →", primary: false };
    }
    return dispatch?.loadedAt
      ? { kind: "drop", label: "Drop-Off →", primary: true }
      : { kind: "scan", label: "Pick & Load →", primary: true };
  }
  return o.endDate <= today
    ? { kind: "order", label: "Pick Up →", primary: true }
    : { kind: "order", label: "View →", primary: false };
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
  dispatch,
  mobile = false,
}: {
  order: Order;
  today: string;
  dispatch?: Dispatch;
  mobile?: boolean;
}) => {
  const action = actionFor(order, today, dispatch);
  const className =
    action.primary || mobile
      ? `btn ${action.primary ? "btn-primary" : "btn-outline-clean"} btn-sm`
      : "ledger-link-btn";
  if (action.kind === "scan") {
    return (
      <Link
        to="/admin/orders/$orderId/scan"
        params={{ orderId: order.id }}
        className={className}
      >
        {action.label}
      </Link>
    );
  }
  if (action.kind === "drop") {
    return (
      <Link
        to="/admin/orders/$orderId/drop"
        params={{ orderId: order.id }}
        className={className}
      >
        {action.label}
      </Link>
    );
  }
  return (
    <Link
      to="/admin"
      search={{ tab: "orders", q: order.id }}
      className={className}
    >
      {action.label}
    </Link>
  );
};

const DriverSelect = ({
  order,
  staff,
  dispatch,
  onAssign,
}: {
  order: Order;
  staff: readonly StaffMember[];
  dispatch?: Dispatch;
  onAssign: (orderId: string, driverId: string | null) => void;
}) => {
  const current = dispatch?.driverId ?? "";
  // An inactive driver stays listed on orders they already hold.
  const options = staff.filter((m) => m.active || m.id === current);
  return (
    <select
      className="driver-select"
      aria-label={`Driver for ${shortRef(order.id)}`}
      value={current}
      onChange={(e) => onAssign(order.id, e.target.value || null)}
    >
      <option value="">Unassigned</option>
      {options.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
  );
};

const warehouseCard = (
  tracked: FleetSummary | undefined,
  capacity: OverviewCapacity | undefined
) => {
  if (tracked) {
    return {
      detail: `+${tracked.donationInWarehouse} donation on the shelf`,
      value: tracked.inWarehouse,
    };
  }
  if (!capacity) {
    return { detail: "Free today", value: "—" };
  }
  const donation =
    capacity.freeDonationTotes === null
      ? "untracked"
      : `+${capacity.freeDonationTotes}`;
  return {
    detail: `${donation} donation · +${capacity.freeDollies} dollies`,
    value: capacity.freeTotes,
  };
};

const activeFleet = (
  tracked: FleetSummary | undefined,
  flow: OverviewFlow | undefined
) => {
  if (tracked) {
    return tracked.registered - tracked.retired;
  }
  return flow ? flow.physical : "—";
};

// Per-tote counts come from the fleet registry once totes are registered; until then the cards
// fall back to booking capacity, which counts totes but cannot say which ones are where.
const KpiGrid = ({
  orders,
  capacity,
  flow,
  health,
  fleet,
}: {
  orders: readonly Order[];
  capacity?: OverviewCapacity;
  flow?: OverviewFlow;
  health?: OverviewHealth;
  fleet?: FleetSummary;
}) => {
  const tracked = fleet && fleet.registered > 0 ? fleet : undefined;
  const warehouse = warehouseCard(tracked, capacity);
  return (
    <div className="admin-kpi-grid">
      <div className="admin-kpi-card">
        <span>In Warehouse</span>
        <strong>{warehouse.value}</strong>
        <small>{warehouse.detail}</small>
      </div>
      <div className="admin-kpi-card">
        <span>Out With Customers</span>
        <strong>{tracked ? tracked.withCustomers : piecesOut(orders)}</strong>
        <small>
          {tracked
            ? `${tracked.onTruck} on the truck · ${orders.length} active orders`
            : `${orders.length} active orders`}
        </small>
      </div>
      <Link
        to="/admin"
        search={{ fleet: "sanitizing", tab: "inventory" }}
        className="admin-kpi-card is-clickable-kpi"
      >
        <span>Wash Bay / Hold</span>
        <strong>{tracked ? tracked.sanitizing : "—"}</strong>
        <small>
          {tracked
            ? `cleaning · ${tracked.warranty} on warranty hold`
            : "Register totes to track"}
        </small>
      </Link>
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
        <strong>{activeFleet(tracked, flow)}</strong>
        <small>
          {flow
            ? `${flow.planned} planned · peak ${flow.peak} booked`
            : "Totes"}
        </small>
      </div>
    </div>
  );
};

// A tote code opens that tote's record; anything else searches orders.
const QuickLocate = ({ onLocate }: { onLocate: (q: string) => void }) => {
  const [value, setValue] = useState("");
  const navigate = useNavigate();
  return (
    <div className="admin-panel quick-locate-panel">
      <form
        className="rapid-scan-form"
        onSubmit={(e) => {
          e.preventDefault();
          const code = canonicalBinCode(value);
          if (code) {
            navigate({ params: { binId: code }, to: "/admin/bins/$binId" });
            return;
          }
          onLocate(value.trim());
        }}
      >
        <label htmlFor="overview-quick-locate" className="visually-hidden">
          Find a tote code, customer email or order ID
        </label>
        <input
          id="overview-quick-locate"
          type="search"
          className="rapid-scan-input"
          maxLength={100}
          placeholder="Tote code, customer email or order ID…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          Locate
        </button>
        <Link
          to="/stickers"
          search={STICKER_SHEET_DEFAULTS}
          className="btn btn-outline-clean"
        >
          Stickers
        </Link>
      </form>
    </div>
  );
};

interface Crew {
  staff: readonly StaffMember[];
  dispatch: Readonly<Record<string, Dispatch>>;
  handleAssign: (orderId: string, driverId: string | null) => void;
}

const DispatchTable = ({
  orders,
  today,
  crew,
}: {
  orders: readonly Order[];
  today: string;
  crew: Crew;
}) => (
  <div className="admin-table-wrap ops-desktop-only">
    <table className="admin-table">
      <thead>
        <tr>
          <th className="admin-col-order">Order</th>
          <th>Customer &amp; Stop</th>
          <th>Pieces</th>
          <th>Window</th>
          <th>Driver</th>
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
              <DriverSelect
                order={o}
                staff={crew.staff}
                dispatch={crew.dispatch[o.id]}
                onAssign={crew.handleAssign}
              />
            </td>
            <td>
              <StatusCell order={o} today={today} />
            </td>
            <td className="table-action-cell">
              <ActionLink
                order={o}
                today={today}
                dispatch={crew.dispatch[o.id]}
              />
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
  crew,
}: {
  orders: readonly Order[];
  today: string;
  crew: Crew;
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
        <DriverSelect
          order={o}
          staff={crew.staff}
          dispatch={crew.dispatch[o.id]}
          onAssign={crew.handleAssign}
        />
        <div className="ops-mobile-card-actions">
          <a
            href={mapsHref(o.deliveryAddress)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-outline-clean btn-sm"
          >
            Maps ↗
          </a>
          <ActionLink
            order={o}
            today={today}
            dispatch={crew.dispatch[o.id]}
            mobile
          />
        </div>
      </article>
    ))}
  </div>
);

// "" shows every stop, "none" the unassigned ones, anything else one driver's stops.
export const byAssignee = (
  orders: readonly Order[],
  dispatch: Readonly<Record<string, Dispatch>>,
  assignee: string
) =>
  assignee
    ? orders.filter((o) => (dispatch[o.id]?.driverId ?? "none") === assignee)
    : orders;

export const AdminOverview = ({
  orders,
  capacity,
  flow,
  health,
  fleet,
  staff,
  dispatch,
  today,
  ready,
  onLocate,
  onAssign,
  onStaffChanged,
}: {
  orders: readonly Order[];
  capacity?: OverviewCapacity;
  flow?: OverviewFlow;
  health?: OverviewHealth;
  fleet?: FleetSummary;
  staff: readonly StaffMember[];
  dispatch: Readonly<Record<string, Dispatch>>;
  today: string;
  ready: boolean;
  onLocate: (q: string) => void;
  onAssign: (orderId: string, driverId: string | null) => void;
  onStaffChanged: () => void;
}) => {
  const [assignee, setAssignee] = useState("");
  const all = dispatchOrders(orders);
  const stops = byAssignee(all, dispatch, assignee);
  const crew = { dispatch, handleAssign: onAssign, staff };
  const filters = [
    ["", "All"],
    ["none", "Unassigned"],
    ...staff.filter((m) => m.active).map((m) => [m.id, m.name] as const),
  ] as const;
  return (
    <div className="admin-stack">
      <div className="admin-page-head">
        <h1>Operations</h1>
      </div>
      <KpiGrid
        orders={all}
        capacity={capacity}
        flow={flow}
        health={health}
        fleet={fleet}
      />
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
        {staff.length > 0 && (
          <fieldset className="ledger-filters">
            <legend className="visually-hidden">Filter by driver</legend>
            {filters.map(([value, text]) => (
              <button
                key={value || "all"}
                type="button"
                aria-pressed={assignee === value}
                className={`member-chip sm${assignee === value ? " active" : ""}`}
                onClick={() => setAssignee(value)}
              >
                {text}
              </button>
            ))}
          </fieldset>
        )}
        {!ready && <p className="table-sub">Loading schedule…</p>}
        {ready && stops.length === 0 && (
          <p className="table-sub">
            {all.length
              ? "No stops for this driver."
              : "No upcoming deliveries or pickups."}
          </p>
        )}
        {ready && stops.length > 0 && (
          <>
            <DispatchTable orders={stops} today={today} crew={crew} />
            <DispatchCards orders={stops} today={today} crew={crew} />
          </>
        )}
      </div>
      <DriverRoster staff={staff} onChanged={onStaffChanged} />
    </div>
  );
};
