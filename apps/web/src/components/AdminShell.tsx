import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  DEFAULT_ADMIN_STAFF,
  type AdminBinKind,
  type AdminStaffMember,
} from '../lib/admin-store'
import { getCanonicalStickerUrl, getQrMatrix } from '../lib/qr'

export type AdminTab = 'overview' | 'intake' | 'orders' | 'inventory'

interface AdminShellProps {
  activeTab: AdminTab
  breadcrumb: ReactNode
  nextBinCode: string
  activeOrdersCount: number
  totalInventoryCount: number
  toast?: string | null
  staff?: AdminStaffMember[]
  activeOperator?: AdminStaffMember
  onSwitchOperator?: (staffId: string) => void
  demoToolsEnabled?: boolean
  onToggleDemoTools?: (enabled: boolean) => void
  primaryScanOrderRef?: string | null
  children: ReactNode
}

export function RealQrSvg({
  value,
  size = 64,
  fg = '#103F36',
  bg = '#FFFFFF',
}: {
  value: string
  size?: number
  fg?: string
  bg?: string
}) {
  const matrix = getQrMatrix(value)
  const quiet = 2
  const viewSize = matrix.size + quiet * 2

  return (
    <svg
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      width={size}
      height={size}
      className="sticker-qr"
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${value}`}
    >
      <rect width={viewSize} height={viewSize} rx={1.5} fill={bg} />
      {matrix.data.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect
              key={`${r}-${c}`}
              x={c + quiet}
              y={r + quiet}
              width={1}
              height={1}
              fill={fg}
            />
          ) : null,
        ),
      )}
    </svg>
  )
}

export function QrStickerPreview({
  code,
  kind,
  revision,
  qrSize = 68,
}: {
  code: string
  kind: AdminBinKind
  revision?: number
  qrSize?: number
}) {
  const qrUrl = getCanonicalStickerUrl(code)

  return (
    <div className={`qr-sticker-card${kind === 'donation' ? ' is-donation' : ''}`}>
      <div className="qr-sticker-left">
        <div className="qr-sticker-brand">
          <img
            src={
              kind === 'donation'
                ? '/assets/arkbins-donation-mark.svg'
                : '/assets/arkbins-tote-mark-dark.svg'
            }
            alt=""
            width={20}
            height={17}
            aria-hidden="true"
          />
          <span>ARKBINS</span>
          {revision && revision > 1 && <span className="qr-rev-tag">REV {revision}</span>}
        </div>
        <strong className="qr-sticker-code">{code}</strong>
        <span className="qr-sticker-sub">
          {kind === 'donation'
            ? 'DONATION · SCAN QR'
            : kind === 'dolly'
              ? 'DOLLY · SCAN QR'
              : 'SCAN TO PACK / TRACK'}
        </span>
      </div>
      <RealQrSvg value={qrUrl} size={qrSize} />
    </div>
  )
}

export function AdminShell({
  activeTab,
  breadcrumb,
  nextBinCode,
  activeOrdersCount,
  totalInventoryCount,
  toast,
  staff = DEFAULT_ADMIN_STAFF,
  activeOperator = DEFAULT_ADMIN_STAFF[0],
  onSwitchOperator,
  demoToolsEnabled = false,
  onToggleDemoTools,
  primaryScanOrderRef,
  children,
}: AdminShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const isDriver = activeOperator.role === 'driver'

  return (
    <div className={`admin-shell ops-shell${isDriver ? ' is-driver-role' : ''}`}>
      <aside
        className={`admin-sidebar${sidebarOpen ? ' open' : ''}`}
        aria-label="Admin Navigation"
      >
        <div className="admin-sidebar-head">
          <Link to="/admin" search={{ tab: 'overview' }} className="admin-brand" onClick={() => setSidebarOpen(false)}>
            <img
              src="/assets/arkbins-tote-mark.svg"
              alt=""
              width={28}
              height={25}
              aria-hidden="true"
            />
            <div>
              <strong>ARKBINS</strong>
              <span>{isDriver ? 'Driver Dispatch' : 'Operations'}</span>
            </div>
          </Link>
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">{isDriver ? 'My Shift' : 'Workspace'}</span>
          <Link
            to="/admin"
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
            <span>{isDriver ? 'My Route' : 'Overview'}</span>
          </Link>

          <Link
            to="/admin"
            search={{ tab: 'orders' }}
            className={`admin-nav-item${activeTab === 'orders' ? ' active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="1" />
              <path d="M9 12h6M9 16h4" />
            </svg>
            <span>{isDriver ? 'Assigned Orders' : 'Orders & Dispatch'}</span>
            <span className="admin-nav-count">{activeOrdersCount}</span>
          </Link>

          {!isDriver && (
            <>
              <Link
                to="/admin"
                search={{ tab: 'intake' }}
                className={`admin-nav-item${activeTab === 'intake' ? ' active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <rect x="3" y="3" width="6" height="6" rx="1" />
                  <rect x="15" y="3" width="6" height="6" rx="1" />
                  <rect x="3" y="15" width="6" height="6" rx="1" />
                  <path d="M15 15h2v2h-2zM19 19h2v2h-2zM19 15h2M15 19v2" />
                </svg>
                <span>Add Totes &amp; Stickers</span>
              </Link>

              <Link
                to="/admin"
                search={{ tab: 'inventory' }}
                className={`admin-nav-item${activeTab === 'inventory' ? ' active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M4 7h16l-1.3 11.2A2 2 0 0 1 16.7 20H7.3a2 2 0 0 1-2-1.8L4 7Z" />
                  <path d="M3 7l1.2-3h15.6L21 7" />
                </svg>
                <span>Inventory Ledger</span>
                <span className="admin-nav-count">{totalInventoryCount}</span>
              </Link>
            </>
          )}
        </div>

        <div className="admin-nav-group">
          <span className="admin-nav-label">Shortcuts</span>
          <Link to="/" className="admin-nav-item">
            <span>← Public Website</span>
          </Link>
          {!isDriver && (
            <Link to="/dashboard" search={{ tab: 'overview' }} className="admin-nav-item">
              <span>Customer Dashboard</span>
            </Link>
          )}
        </div>

        <div className="admin-sidebar-foot">
          <div className="admin-user-chip">
            <span className="admin-avatar">{activeOperator.initials}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              {onSwitchOperator ? (
                <select
                  aria-label="Active operator role"
                  className="admin-role-select"
                  value={activeOperator.id}
                  onChange={(e) => onSwitchOperator(e.target.value)}
                >
                  {staff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name} ({member.role === 'owner' ? 'Owner' : 'Driver'})
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <strong>{activeOperator.name}</strong>
                  <span>{isDriver ? 'Driver' : 'Owner'}</span>
                </>
              )}
              {activeOperator.vehicle && (
                <span className="admin-vehicle-sub">{activeOperator.vehicle}</span>
              )}
            </div>
          </div>

          {onToggleDemoTools && (
            <label className="admin-demo-toggle">
              <input
                type="checkbox"
                checked={demoToolsEnabled}
                onChange={(e) => onToggleDemoTools(e.target.checked)}
              />
              <span>Show 1-tap demo helpers</span>
            </label>
          )}
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <span className="admin-breadcrumb">{breadcrumb}</span>
          </div>

          <div className="admin-topbar-right">
            {onSwitchOperator && (
              <select
                aria-label="Switch active staff role"
                className="admin-topbar-role-select"
                value={activeOperator.id}
                onChange={(e) => onSwitchOperator(e.target.value)}
              >
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.role === 'owner' ? 'Owner' : member.name.split(' ')[0]} ·{' '}
                    {member.role === 'owner' ? 'Admin' : 'Driver'}
                  </option>
                ))}
              </select>
            )}
            {!isDriver && activeTab !== 'intake' && (
              <>
                <span className="admin-next-seq">
                  Next: <strong>{nextBinCode}</strong>
                </span>
                <Link to="/admin" search={{ tab: 'intake' }} className="btn btn-primary btn-sm">
                  + Add Totes
                </Link>
              </>
            )}
          </div>
        </header>

        {toast && (
          <div className="admin-toast" role="status">
            {toast}
          </div>
        )}

        <div className="admin-content">{children}</div>

        <nav className="admin-mobile-tabbar" aria-label="Operations Mobile Navigation">
          <Link
            to="/admin"
            search={{ tab: 'overview' }}
            className={`admin-mobile-tab${activeTab === 'overview' ? ' active' : ''}`}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <span>{isDriver ? 'Route' : 'Today'}</span>
          </Link>

          <Link
            to="/admin"
            search={{ tab: 'orders' }}
            className={`admin-mobile-tab${activeTab === 'orders' ? ' active' : ''}`}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="1" />
              <path d="M9 12h6M9 16h4" />
            </svg>
            <span>Orders</span>
          </Link>

          {primaryScanOrderRef ? (
            <Link
              to="/admin/orders/$orderId/scan"
              params={{ orderId: primaryScanOrderRef }}
              className="admin-mobile-tab is-center-scan"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="6" height="6" rx="1" />
                <rect x="15" y="3" width="6" height="6" rx="1" />
                <rect x="3" y="15" width="6" height="6" rx="1" />
                <path d="M15 15h2v2h-2zM19 19h2v2h-2zM19 15h2M15 19v2" />
              </svg>
              <span>Scan</span>
            </Link>
          ) : (
            <Link
              to="/admin"
              search={{ tab: 'orders' }}
              className="admin-mobile-tab is-center-scan"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="6" height="6" rx="1" />
                <rect x="15" y="3" width="6" height="6" rx="1" />
                <rect x="3" y="15" width="6" height="6" rx="1" />
                <path d="M15 15h2v2h-2zM19 19h2v2h-2zM19 15h2M15 19v2" />
              </svg>
              <span>Scan</span>
            </Link>
          )}

          {!isDriver && (
            <>
              <Link
                to="/admin"
                search={{ tab: 'inventory' }}
                className={`admin-mobile-tab${activeTab === 'inventory' ? ' active' : ''}`}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M4 7h16l-1.3 11.2A2 2 0 0 1 16.7 20H7.3a2 2 0 0 1-2-1.8L4 7Z" />
                  <path d="M3 7l1.2-3h15.6L21 7" />
                </svg>
                <span>Fleet</span>
              </Link>

              <Link
                to="/admin"
                search={{ tab: 'intake' }}
                className={`admin-mobile-tab${activeTab === 'intake' ? ' active' : ''}`}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Intake</span>
              </Link>
            </>
          )}
        </nav>
      </div>
    </div>
  )
}
