// The original ArkBins customer dashboard shell, driven by the signed-in
// account instead of the demo's local renter session.
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { initials } from "../lib/order-display";
import {
  ClipboardIcon,
  GridIcon,
  PlusCircleIcon,
  QrIcon,
  UserIcon,
} from "./panel-icons";

export type CustomerTab =
  | "overview"
  | "rentals"
  | "scan"
  | "new-rental"
  | "account";

export const CUSTOMER_TAB_LABEL: Record<CustomerTab, string> = {
  overview: "Overview",
  rentals: "My Rentals",
  scan: "Scan Totes",
  "new-rental": "Book a Rental",
  account: "Account",
};

const navClass = (active: boolean, extra = "") =>
  `admin-nav-item${extra}${active ? " active" : ""}`;

interface CustomerShellProps {
  activeTab: CustomerTab;
  name: string;
  email: string;
  rentalsCount?: number;
  hasActiveRental: boolean;
  onSignOut: () => void;
  children: ReactNode;
}

export const CustomerShell = ({
  activeTab,
  name,
  email,
  rentalsCount,
  hasActiveRental,
  onSignOut,
  children,
}: CustomerShellProps) => (
  <div className={`admin-shell customer-shell tab-${activeTab}`}>
    <aside className="admin-sidebar" aria-label="Customer Dashboard Navigation">
      <div className="admin-sidebar-head">
        <Link
          to="/dashboard"
          search={{ tab: "overview" }}
          className="admin-brand"
        >
          <img
            src="/assets/arkbins-tote-mark.svg"
            alt=""
            width={28}
            height={25}
            aria-hidden="true"
          />
          <div>
            <strong>ARKBINS</strong>
            <span>Customer Dashboard</span>
          </div>
        </Link>
      </div>

      <div className="admin-nav-group">
        <span className="admin-nav-label">My Move</span>
        <Link
          to="/dashboard"
          search={{ tab: "overview" }}
          className={navClass(activeTab === "overview")}
        >
          <GridIcon />
          <span>Overview</span>
        </Link>
        <Link
          to="/dashboard"
          search={{ tab: "rentals" }}
          className={navClass(activeTab === "rentals")}
        >
          <ClipboardIcon />
          <span className="wide-label">My Rentals</span>
          <span className="compact-label">Rentals</span>
          {rentalsCount !== undefined && (
            <span className="admin-nav-count">{rentalsCount}</span>
          )}
        </Link>
        <Link
          to="/dashboard"
          search={{ tab: "scan" }}
          className={navClass(
            activeTab === "scan",
            hasActiveRental
              ? " nav-slot-scan nav-center-primary"
              : " nav-slot-scan"
          )}
        >
          <QrIcon />
          <span className="wide-label">Scan Totes</span>
          <span className="compact-label">Scan QR</span>
        </Link>
      </div>

      <div className="admin-nav-group">
        <span className="admin-nav-label">Actions</span>
        <Link
          to="/dashboard"
          search={{ tab: "new-rental" }}
          className={navClass(
            activeTab === "new-rental",
            hasActiveRental
              ? " nav-slot-book"
              : " nav-slot-book nav-center-primary"
          )}
        >
          <PlusCircleIcon />
          <span className="wide-label">Book a Rental</span>
          <span className="compact-label">Book</span>
        </Link>
        <Link
          to="/dashboard"
          search={{ tab: "account" }}
          className={navClass(activeTab === "account")}
        >
          <UserIcon />
          <span className="wide-label">Account</span>
          <span className="compact-label">Account</span>
        </Link>
      </div>

      <div className="admin-sidebar-foot">
        <div className="customer-foot-stack">
          <div className="admin-user-chip">
            <span className="admin-avatar">{initials(name)}</span>
            <div className="min-w-0">
              <strong className="truncate-line">{name}</strong>
              <span className="truncate-line">{email}</span>
            </div>
          </div>
          <button
            type="button"
            className="customer-signout-btn"
            onClick={onSignOut}
          >
            Sign out
          </button>
        </div>
      </div>
    </aside>

    <div className="admin-main">
      <header className="admin-topbar">
        <div className="admin-topbar-left">
          {/* Phones show the nav as a bottom tab bar, except on Book, which returns here. */}
          {activeTab === "new-rental" && (
            <Link
              to="/dashboard"
              search={{ tab: "overview" }}
              className="customer-topbar-back"
            >
              ← Overview
            </Link>
          )}
          <span className="admin-breadcrumb">
            My Move / <strong>{CUSTOMER_TAB_LABEL[activeTab]}</strong>
          </span>
        </div>
      </header>
      <div className="admin-content">{children}</div>
    </div>
  </div>
);
