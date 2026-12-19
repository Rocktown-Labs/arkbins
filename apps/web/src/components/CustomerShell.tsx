import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { clearRenterSession, type RenterSession } from '../lib/auth-store'
import { makeMemberInitials } from '../lib/move-store'

export type CustomerTab =
  | 'overview'
  | 'rentals'
  | 'scan'
  | 'new-rental'
  | 'account'

interface CustomerShellProps {
  activeTab: CustomerTab
  breadcrumb: ReactNode
  session: RenterSession
  rentalsCount: number
  hasActiveRental?: boolean
  activeOrderRef?: string
  toast?: string | null
  children: ReactNode
}

export function CustomerShell({
  activeTab,
  breadcrumb,
  session,
  rentalsCount,
  hasActiveRental = true,
  activeOrderRef,
  toast,
  children,
}: CustomerShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const navigate = useNavigate()
  const currentOrderRef = activeOrderRef || session.orderRef
  const orderSearchParam = currentOrderRef ? { order: currentOrderRef } : {}

  function handleSignOut() {
    clearRenterSession()
    setSidebarOpen(false)
    void navigate({ to: '/' })
  }

  return (
    <div className={`admin-shell customer-shell tab-${activeTab}`}>
      <aside
        className={`admin-sidebar${sidebarOpen ? ' open' : ''}`}
        aria-label="Customer Dashboard Navigation"
      >
        <div className="admin-sidebar-head">
          <Link
            to="/dashboard"
            search={{ tab: 'overview' }}
            className="admin-brand"
            onClick={() => setSidebarOpen(false)}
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
            search={{ tab: 'overview' }}
            className={`admin-nav-item${activeTab === 'overview' ? ' active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <span>Overview</span>
          </Link>

          <Link
            to="/dashboard"
            search={{ tab: 'rentals' }}
            className={`admin-nav-item${activeTab === 'rentals' ? ' active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="1" />
              <path d="M9 12h6M9 16h4" />
            </svg>
            <span className="wide-label">My Rentals</span><span className="compact-label">Rentals</span>
            <span className="admin-nav-count">{rentalsCount}</span>
          </Link>

          <Link
            to="/dashboard"
            search={{ tab: 'scan', ...orderSearchParam }}
            className={`admin-nav-item nav-slot-scan${activeTab === 'scan' ? ' active' : ''}${hasActiveRental ? ' nav-center-primary' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <rect x="3" y="3" width="6" height="6" rx="1" />
              <rect x="15" y="3" width="6" height="6" rx="1" />
              <rect x="3" y="15" width="6" height="6" rx="1" />
              <path d="M15 15h2v2h-2zM19 19h2v2h-2zM19 15h2M15 19v2" />
            </svg>
            <span className="wide-label">Scan Totes</span><span className="compact-label">Scan QR</span>
          </Link>
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">Actions</span>
          <Link
            to="/dashboard"
            search={{ tab: 'new-rental' }}
            className={`admin-nav-item nav-slot-book${activeTab === 'new-rental' ? ' active' : ''}${!hasActiveRental ? ' nav-center-primary' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v8M8 12h8" />
            </svg>
            <span className="wide-label">Book a Rental</span><span className="compact-label">Book</span>
          </Link>

          <Link
            to="/dashboard"
            search={{ tab: 'account' }}
            className={`admin-nav-item${activeTab === 'account' ? ' active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 20a7 7 0 0 1 14 0" />
            </svg>
            <span className="wide-label">Account</span><span className="compact-label">Account</span>
          </Link>
        </div>

        <div className="admin-sidebar-foot">
          <div className="customer-foot-stack">
            <div className="admin-user-chip">
              <span className="admin-avatar">{makeMemberInitials(session.name)}</span>
              <div style={{ minWidth: 0 }}>
                <strong className="truncate-line">{session.name}</strong>
                <span className="truncate-line">{session.email}</span>
              </div>
            </div>
            <button
              type="button"
              className="customer-signout-btn"
              onClick={handleSignOut}
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            {activeTab === 'new-rental' ? (
              <Link
                to="/dashboard"
                search={{ tab: 'overview' }}
                className="customer-topbar-back"
              >
                ← Overview
              </Link>
            ) : (
              <button
                type="button"
                className="admin-sidebar-toggle"
                onClick={() => setSidebarOpen((v) => !v)}
              >
                {sidebarOpen ? 'Close' : 'Menu'}
              </button>
            )}
            <span className="admin-breadcrumb">{breadcrumb}</span>
          </div>

        </header>

        {toast && (
          <div className="admin-toast" role="status">
            {toast}
          </div>
        )}

        <div className="admin-content">{children}</div>
      </div>
    </div>
  )
}
