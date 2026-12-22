// The original ArkBins operations shell (sidebar, top bar, mobile tab bar),
// driven by the signed-in admin instead of demo staff.
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { initials } from "../lib/order-display";

export type AdminTab = "overview" | "orders" | "issues" | "inventory";

export const ADMIN_TAB_LABEL: Record<AdminTab, string> = {
  overview: "Overview",
  orders: "Orders & Dispatch",
  issues: "Issue Queue",
  inventory: "Inventory Ledger",
};

const GridIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
  >
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </svg>
);

const ClipboardIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
  >
    <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
    <rect x="9" y="3" width="6" height="4" rx="1" />
    <path d="M9 12h6M9 16h4" />
  </svg>
);

const AlertIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
  >
    <path d="M12 3 2 20h20L12 3Z" />
    <path d="M12 10v4M12 17h.01" />
  </svg>
);

const BinIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
  >
    <path d="M4 7h16l-1.3 11.2A2 2 0 0 1 16.7 20H7.3a2 2 0 0 1-2-1.8L4 7Z" />
    <path d="M3 7l1.2-3h15.6L21 7" />
  </svg>
);

const QrIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
  >
    <rect x="3" y="3" width="6" height="6" rx="1" />
    <rect x="15" y="3" width="6" height="6" rx="1" />
    <rect x="3" y="15" width="6" height="6" rx="1" />
    <path d="M15 15h2v2h-2zM19 19h2v2h-2zM19 15h2M15 19v2" />
  </svg>
);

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
  onSignOut: () => void;
  children: ReactNode;
}

export const AdminShell = ({
  activeTab,
  name,
  email,
  activeOrders,
  openIssues,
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
            search={{ tab: "overview" }}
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
          <Link
            to="/admin"
            search={{ tab: "overview" }}
            className={navClass(activeTab === "overview")}
            onClick={close}
          >
            <GridIcon />
            <span>Overview</span>
          </Link>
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
          <a href="/stickers" className="admin-nav-item">
            <QrIcon />
            <span>Add Totes &amp; Stickers</span>
          </a>
          <Link
            to="/admin"
            search={{ tab: "inventory" }}
            className={navClass(activeTab === "inventory")}
            onClick={close}
          >
            <BinIcon />
            <span>Inventory Ledger</span>
          </Link>
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">Shortcuts</span>
          <Link to="/" className="admin-nav-item">
            <span>← Public Website</span>
          </Link>
          <Link to="/book" className="admin-nav-item">
            <span>New Booking</span>
          </Link>
        </div>

        <div className="admin-sidebar-foot">
          <div className="customer-foot-stack">
            <div className="admin-user-chip">
              <span className="admin-avatar">{initials(name)}</span>
              <div className="min-w-0">
                <strong className="truncate-line">{name}</strong>
                <span className="truncate-line">Admin · {email}</span>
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
              Admin / <strong>{ADMIN_TAB_LABEL[activeTab]}</strong>
            </span>
          </div>
          <div className="admin-topbar-right">
            <a href="/stickers" className="btn btn-primary btn-sm">
              + Add Totes
            </a>
          </div>
        </header>

        <div className="admin-content">{children}</div>

        <nav
          className="admin-mobile-tabbar"
          aria-label="Operations Mobile Navigation"
        >
          <Link
            to="/admin"
            search={{ tab: "overview" }}
            className={tabClass(activeTab === "overview")}
          >
            <GridIcon size={18} />
            <span>Today</span>
          </Link>
          <Link
            to="/admin"
            search={{ tab: "orders" }}
            className={tabClass(activeTab === "orders")}
          >
            <ClipboardIcon size={18} />
            <span>Orders</span>
          </Link>
          <a href="/stickers" className="admin-mobile-tab is-center-scan">
            <QrIcon size={20} />
            <span>Stickers</span>
          </a>
          <Link to="/admin/issues" className={tabClass(activeTab === "issues")}>
            <AlertIcon size={18} />
            <span>Issues</span>
          </Link>
          <Link
            to="/admin"
            search={{ tab: "inventory" }}
            className={tabClass(activeTab === "inventory")}
          >
            <BinIcon size={18} />
            <span>Ledger</span>
          </Link>
        </nav>
      </div>
    </div>
  );
};
