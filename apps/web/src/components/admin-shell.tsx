// The original ArkBins operations shell (sidebar, top bar, mobile tab bar),
// driven by the signed-in admin instead of demo staff.
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { initials } from "../lib/order-display";
import { STICKER_SHEET_DEFAULTS } from "../lib/stickers";
import {
  AlertIcon,
  BinIcon,
  ClipboardIcon,
  GridIcon,
  QrIcon,
} from "./panel-icons";

export type AdminTab = "overview" | "orders" | "issues" | "inventory";

export const ADMIN_TAB_LABEL: Record<AdminTab, string> = {
  overview: "Overview",
  orders: "Orders & Dispatch",
  issues: "Issue Queue",
  inventory: "Inventory Ledger",
};

const navClass = (active: boolean) =>
  `admin-nav-item${active ? " active" : ""}`;
const tabClass = (active: boolean) =>
  `admin-mobile-tab${active ? " active" : ""}`;

interface AdminShellProps {
  activeTab: AdminTab;
  name: string;
  email: string;
  activeOrders?: number;
  openIssues?: number;
  // Replaces the tab name in the top bar on detail pages (pick & load, drop-off, a tote).
  breadcrumb?: string;
  // Crew logins see the field tools only: orders, issues and the pick and drop pages.
  crew?: boolean;
  onSignOut: () => void;
  children: ReactNode;
}

export const AdminShell = ({
  activeTab,
  name,
  email,
  activeOrders,
  openIssues,
  breadcrumb,
  crew = false,
  onSignOut,
  children,
}: AdminShellProps) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const close = () => setSidebarOpen(false);
  return (
    <div className="admin-shell ops-shell">
      <aside
        className={`admin-sidebar${sidebarOpen ? " open" : ""}`}
        aria-label="Admin Navigation"
      >
        <div className="admin-sidebar-head">
          <Link
            to="/admin"
            search={{ tab: crew ? "orders" : "overview" }}
            className="admin-brand"
            onClick={close}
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
              <span>Operations</span>
            </div>
          </Link>
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">Workspace</span>
          {!crew && (
            <Link
              to="/admin"
              search={{ tab: "overview" }}
              className={navClass(activeTab === "overview")}
              onClick={close}
            >
              <GridIcon />
              <span>Overview</span>
            </Link>
          )}
          <Link
            to="/admin"
            search={{ tab: "orders" }}
            className={navClass(activeTab === "orders")}
            onClick={close}
          >
            <ClipboardIcon />
            <span>Orders &amp; Dispatch</span>
            {activeOrders !== undefined && (
              <span className="admin-nav-count">{activeOrders}</span>
            )}
          </Link>
          <Link
            to="/admin/issues"
            className={navClass(activeTab === "issues")}
            onClick={close}
          >
            <AlertIcon />
            <span>Issue Queue</span>
            {openIssues !== undefined && openIssues > 0 && (
              <span className="admin-nav-count">{openIssues}</span>
            )}
          </Link>
          {!crew && (
            <>
              <Link
                to="/stickers"
                search={STICKER_SHEET_DEFAULTS}
                className="admin-nav-item"
                onClick={close}
              >
                <QrIcon />
                <span>Add Totes &amp; Stickers</span>
              </Link>
              <Link
                to="/admin"
                search={{ tab: "inventory" }}
                className={navClass(activeTab === "inventory")}
                onClick={close}
              >
                <BinIcon />
                <span>Inventory Ledger</span>
              </Link>
            </>
          )}
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">Shortcuts</span>
          <Link to="/" className="admin-nav-item" onClick={close}>
            <span>← Public Website</span>
          </Link>
          {!crew && (
            <Link to="/book" className="admin-nav-item" onClick={close}>
              <span>New Booking</span>
            </Link>
          )}
        </div>

        <div className="admin-sidebar-foot">
          <div className="customer-foot-stack">
            <div className="admin-user-chip">
              <span className="admin-avatar">{initials(name)}</span>
              <div className="min-w-0">
                <strong className="truncate-line">{name}</strong>
                <span className="truncate-line">
                  {crew ? "Crew" : "Admin"} · {email}
                </span>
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
            <button
              type="button"
              className="admin-sidebar-toggle"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              {sidebarOpen ? "Close" : "Menu"}
            </button>
            <span className="admin-breadcrumb">
              {crew ? "Crew" : "Admin"} /{" "}
              <strong>{breadcrumb ?? ADMIN_TAB_LABEL[activeTab]}</strong>
            </span>
          </div>
          {!crew && (
            <div className="admin-topbar-right">
              <Link
                to="/admin"
                search={{ tab: "inventory" }}
                hash="register-totes"
                onClick={close}
                className="btn btn-primary btn-sm"
              >
                + Add Totes
              </Link>
            </div>
          )}
        </header>

        <div className="admin-content">{children}</div>

        <nav
          className="admin-mobile-tabbar"
          aria-label="Operations Mobile Navigation"
        >
          {!crew && (
            <Link
              to="/admin"
              search={{ tab: "overview" }}
              className={tabClass(activeTab === "overview")}
            >
              <GridIcon size={18} />
              <span>Today</span>
            </Link>
          )}
          <Link
            to="/admin"
            search={{ tab: "orders" }}
            className={tabClass(activeTab === "orders")}
          >
            <ClipboardIcon size={18} />
            <span>Orders</span>
          </Link>
          {!crew && (
            <Link
              to="/stickers"
              search={STICKER_SHEET_DEFAULTS}
              className="admin-mobile-tab is-center-scan"
            >
              <QrIcon size={20} />
              <span>Stickers</span>
            </Link>
          )}
          <Link to="/admin/issues" className={tabClass(activeTab === "issues")}>
            <AlertIcon size={18} />
            <span>Issues</span>
          </Link>
          {!crew && (
            <Link
              to="/admin"
              search={{ tab: "inventory" }}
              className={tabClass(activeTab === "inventory")}
            >
              <BinIcon size={18} />
              <span>Ledger</span>
            </Link>
          )}
        </nav>
      </div>
    </div>
  );
};
