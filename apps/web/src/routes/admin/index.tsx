import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { AdminShell, QrStickerPreview, RealQrSvg, type AdminTab } from '../../components/AdminShell'
import { QrCameraScanner } from '../../components/QrCameraScanner'
import { getCanonicalStickerUrl } from '../../lib/qr'
import { formatRangesCompact, summarizeAssignedRanges } from '../../lib/bin-ranges'
import {
  INITIAL_ADMIN_STATE,
  ITEM_TYPE_LIST,
  ITEM_TYPE_SPECS,
  activateStickersInState,
  addStaffMemberInState,
  assignOrderDriverInState,
  deactivateStickersInState,
  formatBinCode,
  formatOrderPieceSummary,
  getActiveOperator,
  getBinKindLabel,
  getBinStatusLabel,
  getItemLocationSummary,
  getMapsHref,
  getOrderStatusLabel,
  getOrderTotalPieces,
  getOrderTiming,
  markOrderReminderSentInState,
  getStaffMember,
  loadAdminState,
  markBinsCleanedInState,
  mintBatchInState,
  parseScannedCode,
  saveAdminState,
  setActiveOperatorInState,
  setDemoToolsEnabledInState,
  type AdminBinKind,
  type AdminBinStatus,
  type AdminOrderStatus,
  type AdminState,
} from '../../lib/admin-store'

interface AdminSearch {
  tab?: AdminTab
}

const VALID_TABS: AdminTab[] = ['overview', 'intake', 'orders', 'inventory']
const PRESET_BATCH_SIZES = [10, 20, 40, 80, 100] as const
const LEDGER_PAGE_SIZE = 25

const LEDGER_STATUS_PRIORITY: Record<AdminBinStatus, number> = {
  sanitizing: 0,
  warranty: 1,
  available: 2,
  rented: 3,
  printed: 4,
  retired: 5,
}

const ORDER_STATUS_PRIORITY: Record<AdminOrderStatus, number> = {
  loaded: 0,
  scheduled: 1,
  out: 2,
  returned: 3,
}

export const Route = createFileRoute('/admin/')({
  validateSearch: (search: Record<string, unknown>): AdminSearch => ({
    tab:
      typeof search.tab === 'string' && VALID_TABS.includes(search.tab as AdminTab)
        ? (search.tab as AdminTab)
        : undefined,
  }),
  head: () => ({
    meta: [{ title: 'Operations Admin — ArkBins' }],
  }),
  component: AdminDashboardPage,
})

function AdminDashboardPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const activeTab: AdminTab = search.tab ?? 'overview'

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // Quick 1-tap scan bar (works from Overview or Inventory to locate/jump to any tote)
  const [quickLocateInput, setQuickLocateInput] = useState('')
  const [showLocateCamera, setShowLocateCamera] = useState(false)
  const [showActivateCamera, setShowActivateCamera] = useState(false)

  // Step 1: Print QR Sticker Roll
  const [batchKind, setBatchKind] = useState<AdminBinKind>('standard')
  const [batchQty, setBatchQty] = useState(20)
  const [batchReceipt, setBatchReceipt] = useState('HD-72023-1216')
  const [batchDate, setBatchDate] = useState('2026-12-16')
  const [showReceiptFields, setShowReceiptFields] = useState(false)
  const [showAllStickers, setShowAllStickers] = useState(false)
  const [previewStickerCode, setPreviewStickerCode] = useState<string | null>(null)

  // Step 2: Stick & Scan to Activate into Warehouse
  const activateInputRef = useRef<HTMLInputElement | null>(null)
  const [activateInput, setActivateInput] = useState('')
  const [recentActivated, setRecentActivated] = useState<string[]>([])
  const [confirmActivateAll, setConfirmActivateAll] = useState(false)

  // Dispatch & Crew filters
  const [orderAssigneeFilter, setOrderAssigneeFilter] = useState<'all' | 'mine' | 'unassigned'>('all')
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | AdminOrderStatus>('all')
  const [showAddDriver, setShowAddDriver] = useState(false)
  const [newDriverName, setNewDriverName] = useState('')
  const [newDriverPhone, setNewDriverPhone] = useState('')
  const [newDriverVehicle, setNewDriverVehicle] = useState('')

  // Ledger filters & pagination
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState<'all' | 'active' | AdminBinStatus>('active')
  const [ledgerKindFilter, setLedgerKindFilter] = useState<'all' | AdminBinKind>('all')
  const [ledgerSort, setLedgerSort] = useState<'actionable' | 'id' | 'turns'>('actionable')
  const [ledgerQuery, setLedgerQuery] = useState('')
  const [ledgerPage, setLedgerPage] = useState(1)

  const activeOperator = useMemo(() => getActiveOperator(state), [state])
  const isDriver = activeOperator.role === 'driver'
  const effectiveTab: AdminTab =
    isDriver && (activeTab === 'intake' || activeTab === 'inventory') ? 'overview' : activeTab

  useEffect(() => {
    setState(loadAdminState())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    saveAdminState(state)
  }, [hydrated, state])

  useEffect(() => {
    setLedgerPage(1)
  }, [ledgerStatusFilter, ledgerKindFilter, ledgerSort, ledgerQuery])

  function showToast(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(null), 4000)
  }

  const ordersByRef = useMemo(
    () => new Map(state.orders.map((o) => [o.reference, o])),
    [state.orders],
  )

  const stats = useMemo(() => {
    const standardBins = state.bins.filter((b) => b.kind === 'standard')
    const available = standardBins.filter((b) => b.status === 'available').length
    const rented = standardBins.filter((b) => b.status === 'rented').length
    const printedRoll = state.bins.filter((b) => b.status === 'printed').length
    const sanitizing = state.bins.filter((b) => b.status === 'sanitizing').length
    const warranty = state.bins.filter((b) => b.status === 'warranty').length
    const retired = state.bins.filter((b) => b.status === 'retired').length
    const donationAvail = state.bins.filter(
      (b) => b.kind === 'donation' && b.status === 'available',
    ).length
    const dolliesAvail = state.bins.filter(
      (b) => b.kind === 'dolly' && b.status === 'available',
    ).length
    const activeItems = state.bins.filter((b) => b.status !== 'printed' && b.status !== 'retired').length
    const statusCounts: Record<AdminBinStatus, number> = {
      available: state.bins.filter((b) => b.status === 'available').length,
      rented: state.bins.filter((b) => b.status === 'rented').length,
      printed: printedRoll,
      sanitizing,
      warranty,
      retired,
    }
    return {
      totalItems: state.bins.length,
      activeItems,
      available,
      rented,
      printedRoll,
      sanitizing,
      warranty,
      retired,
      donationAvail,
      dolliesAvail,
      statusCounts,
    }
  }, [state.bins])

  const visibleOrders = useMemo(() => {
    const base = isDriver
      ? state.orders.filter((o) => o.assignedDriverId === activeOperator.id)
      : state.orders
    return [...base].sort((a, b) => {
      const pDiff = ORDER_STATUS_PRIORITY[a.status] - ORDER_STATUS_PRIORITY[b.status]
      if (pDiff !== 0) return pDiff
      return a.deliveryDate.localeCompare(b.deliveryDate)
    })
  }, [state.orders, isDriver, activeOperator.id])

  const filteredOrders = useMemo(() => {
    return visibleOrders.filter((order) => {
      if (orderStatusFilter !== 'all' && order.status !== orderStatusFilter) return false
      if (!isDriver) {
        if (orderAssigneeFilter === 'mine' && order.assignedDriverId !== activeOperator.id) {
          return false
        }
        if (orderAssigneeFilter === 'unassigned' && order.assignedDriverId) {
          return false
        }
      }
      return true
    })
  }, [visibleOrders, orderStatusFilter, orderAssigneeFilter, isDriver, activeOperator.id])

  const reminderOrders = useMemo(() => {
    return visibleOrders
      .map((order) => ({ order, timing: getOrderTiming(order) }))
      .filter(({ timing }) => timing.reminderDue)
      .sort((a, b) => (a.timing.daysUntilPickup ?? 0) - (b.timing.daysUntilPickup ?? 0))
  }, [visibleOrders])

  const primaryScanOrderRef = useMemo(() => {
    const nextJob = visibleOrders.find((o) => o.status === 'loaded' || o.status === 'scheduled' || o.status === 'out')
    return nextJob?.reference ?? null
  }, [visibleOrders])

  const unactivatedStickers = useMemo(
    () =>
      state.bins
        .filter((b) => b.status === 'printed')
        .sort((a, b) => a.seq - b.seq),
    [state.bins],
  )

  const printSheetBins = useMemo(() => {
    const byCode = new Map(state.bins.map((b) => [b.code, b]))
    return state.lastMintedCodes
      .map((code) => byCode.get(code))
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
  }, [state.bins, state.lastMintedCodes])

  const previewStickerBin = useMemo(
    () => (previewStickerCode ? state.bins.find((b) => b.code === previewStickerCode) ?? null : null),
    [state.bins, previewStickerCode],
  )

  const filteredLedger = useMemo(() => {
    const q = ledgerQuery.trim().toLowerCase()
    const list = state.bins.filter((bin) => {
      if (ledgerStatusFilter === 'active') {
        if (bin.status === 'printed' || bin.status === 'retired') return false
      } else if (ledgerStatusFilter !== 'all' && bin.status !== ledgerStatusFilter) {
        return false
      }
      if (ledgerKindFilter !== 'all' && bin.kind !== ledgerKindFilter) return false
      if (!q) return true
      const loc = getItemLocationSummary(bin, ordersByRef)
      return (
        bin.code.toLowerCase().includes(q) ||
        bin.receiptRef.toLowerCase().includes(q) ||
        loc.label.toLowerCase().includes(q) ||
        loc.detail.toLowerCase().includes(q) ||
        (bin.orderRef?.toLowerCase().includes(q) ?? false)
      )
    })
    return [...list].sort((a, b) => {
      if (ledgerSort === 'turns') return b.turns - a.turns || a.seq - b.seq
      if (ledgerSort === 'id') return a.code.localeCompare(b.code)
      const pDiff = LEDGER_STATUS_PRIORITY[a.status] - LEDGER_STATUS_PRIORITY[b.status]
      if (pDiff !== 0) return pDiff
      return a.code.localeCompare(b.code)
    })
  }, [state.bins, ledgerStatusFilter, ledgerKindFilter, ledgerSort, ledgerQuery, ordersByRef])

  const totalLedgerPages = Math.max(1, Math.ceil(filteredLedger.length / LEDGER_PAGE_SIZE))
  const pagedLedger = useMemo(() => {
    const start = (ledgerPage - 1) * LEDGER_PAGE_SIZE
    return filteredLedger.slice(start, start + LEDGER_PAGE_SIZE)
  }, [filteredLedger, ledgerPage])

  function locateBinByRawCode(raw: string) {
    const code = parseScannedCode(raw)
    if (!code) {
      showToast('Enter or scan a tote ID like BIN-042, DON-001, or DLY-003.')
      return
    }
    const found = state.bins.find((b) => b.code === code)
    if (!found) {
      showToast(`No tote found with ID ${code}.`)
      return
    }
    setQuickLocateInput('')
    setShowLocateCamera(false)
    void navigate({ to: '/admin/bins/$binId', params: { binId: found.code } })
  }

  function handleQuickLocateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    locateBinByRawCode(quickLocateInput)
  }

  function handlePrintStickers() {
    const qty = Math.max(1, Math.min(200, Math.floor(batchQty) || 1))
    const { nextState, mintedCodes } = mintBatchInState(state, {
      kind: batchKind,
      quantity: qty,
      receiptRef: batchReceipt,
      purchasedAt: batchDate,
      initialStatus: 'printed',
    })
    setState(nextState)
    setShowAllStickers(false)
    showToast(
      `Generated ${qty} QR stickers (${mintedCodes[0]} – ${mintedCodes[mintedCodes.length - 1]}). Apply to totes and scan to activate into warehouse.`,
    )
  }

  function handleActivateOne(raw: string) {
    const code = parseScannedCode(raw)
    if (!code) {
      showToast('Scan a printed QR sticker or type e.g. BIN-201.')
      return
    }
    const target = state.bins.find((b) => b.code === code)
    if (!target) {
      showToast(`${code} does not exist yet. Print its sticker first.`)
      return
    }
    if (target.status !== 'printed') {
      showToast(`${code} is already active (${getBinStatusLabel(target.status)}). Opening item page…`)
      void navigate({ to: '/admin/bins/$binId', params: { binId: code } })
      return
    }

    const { nextState } = activateStickersInState(state, [code], {
      receiptRef: batchReceipt,
      purchasedAt: batchDate,
    })
    setState(nextState)
    setRecentActivated((prev) => [code, ...prev.filter((c) => c !== code)].slice(0, 20))
    showToast(`Verified & activated ${code} → In Warehouse (ready to rent).`)
  }

  function handleActivateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activateInput.trim()) return
    handleActivateOne(activateInput)
    setActivateInput('')
    activateInputRef.current?.focus()
  }

  function handleActivateBatch(count: number) {
    const targets = unactivatedStickers.slice(0, count).map((b) => b.code)
    if (targets.length === 0) {
      showToast('No unactivated stickers waiting on the roll.')
      return
    }
    const { nextState, activatedCodes } = activateStickersInState(state, targets, {
      receiptRef: batchReceipt,
      purchasedAt: batchDate,
    })
    setState(nextState)
    setRecentActivated((prev) => [...activatedCodes.slice().reverse(), ...prev].slice(0, 20))
    showToast(
      activatedCodes.length === 1
        ? `Activated ${activatedCodes[0]} → In Warehouse.`
        : `Activated ${activatedCodes.length} totes (${activatedCodes[0]} – ${activatedCodes[activatedCodes.length - 1]}) → In Warehouse.`,
    )
  }

  function handleUndoActivate(code: string) {
    const { nextState, revertedCodes } = deactivateStickersInState(state, [code])
    if (revertedCodes.length === 0) {
      showToast(`${code} cannot be undone because it has already been used.`)
      return
    }
    setState(nextState)
    setRecentActivated((prev) => prev.filter((c) => c !== code))
    showToast(`Undid activation for ${code} — back on sticker roll.`)
  }

  function handleMarkAllCleaned() {
    const dirtyCodes = state.bins.filter((b) => b.status === 'sanitizing').map((b) => b.code)
    if (dirtyCodes.length === 0) return
    const { nextState, cleanedCodes } = markBinsCleanedInState(state, dirtyCodes)
    setState(nextState)
    showToast(`Marked ${cleanedCodes.length} cleaned items ready for warehouse stock.`)
  }

  function handleAssignDriver(orderRef: string, driverId: string) {
    const nextDriverId = driverId || null
    setState((prev) => assignOrderDriverInState(prev, orderRef, nextDriverId))
    const driver = getStaffMember(state, nextDriverId)
    showToast(
      driver
        ? `Assigned ${orderRef} to ${driver.name}.`
        : `Cleared driver assignment on ${orderRef}.`,
    )
  }

  function handleLogReminderSent(orderRef: string) {
    const sentAt = new Date().toISOString()
    setState((prev) => markOrderReminderSentInState(prev, orderRef, sentAt))
    showToast(`Logged return reminder for ${orderRef}.`)
  }

  function handleAddDriverSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!newDriverName.trim()) return
    setState((prev) =>
      addStaffMemberInState(prev, {
        name: newDriverName,
        phone: newDriverPhone,
        vehicle: newDriverVehicle,
        role: 'driver',
      }),
    )
    showToast(`Added ${newDriverName.trim()} to driver roster.`)
    setNewDriverName('')
    setNewDriverPhone('')
    setNewDriverVehicle('')
    setShowAddDriver(false)
  }

  const activeOrdersCount = visibleOrders.filter((o) => o.status !== 'returned').length
  const nextStdCode = formatBinCode('standard', state.nextStandardSeq)

  const batchStartSeq =
    batchKind === 'donation'
      ? state.nextDonationSeq
      : batchKind === 'dolly'
        ? state.nextDollySeq
        : state.nextStandardSeq
  const safeBatchQty = Math.max(1, Math.min(200, Math.floor(batchQty) || 1))
  const batchEndSeq = batchStartSeq + safeBatchQty - 1

  const tabTitle =
    effectiveTab === 'overview'
      ? isDriver
        ? 'My Route'
        : 'Overview'
      : effectiveTab === 'intake'
        ? 'Add Totes & Stickers'
        : effectiveTab === 'orders'
          ? isDriver
            ? 'Assigned Orders'
            : 'Orders & Dispatch'
          : 'Inventory Ledger'

  return (
    <AdminShell
      activeTab={effectiveTab}
      breadcrumb={
        <>
          {isDriver ? 'Driver' : 'Admin'} / <strong>{tabTitle}</strong>
        </>
      }
      nextBinCode={nextStdCode}
      activeOrdersCount={activeOrdersCount}
      totalInventoryCount={stats.activeItems}
      toast={toast}
      staff={state.staff}
      activeOperator={activeOperator}
      onSwitchOperator={(staffId) => {
        setState((prev) => setActiveOperatorInState(prev, staffId))
        const member = getStaffMember(state, staffId)
        if (member) showToast(`Switched view to ${member.name} (${member.role}).`)
      }}
      demoToolsEnabled={state.demoToolsEnabled}
      onToggleDemoTools={(enabled) =>
        setState((prev) => setDemoToolsEnabledInState(prev, enabled))
      }
      primaryScanOrderRef={primaryScanOrderRef}
    >
      {effectiveTab === 'overview' && (
        <div className="admin-stack">
          <div className="admin-page-head">
            <h1>{isDriver ? `My Route · ${activeOperator.name.split(' ')[0]}` : 'Operations'}</h1>
          </div>

          {isDriver ? (
            <div className="admin-kpi-grid is-driver-kpis">
              <div className="admin-kpi-card">
                <span>Active Stops</span>
                <strong>{visibleOrders.filter((o) => o.status !== 'returned').length}</strong>
                <small>{activeOperator.vehicle || 'Assigned vehicle'}</small>
              </div>
              <div className="admin-kpi-card">
                <span>Ready to Load</span>
                <strong>{visibleOrders.filter((o) => o.status === 'scheduled').length}</strong>
                <small>Warehouse pick</small>
              </div>
              <div className="admin-kpi-card">
                <span>On Truck</span>
                <strong>{visibleOrders.filter((o) => o.status === 'loaded').length}</strong>
                <small>Ready for drop-off</small>
              </div>
            </div>
          ) : (
            <div className="admin-kpi-grid">
              <div className="admin-kpi-card">
                <span>In Warehouse</span>
                <strong>{stats.available}</strong>
                <small>
                  +{stats.donationAvail} donation · +{stats.dolliesAvail} dollies
                </small>
              </div>
              <div className="admin-kpi-card">
                <span>Out / On Truck</span>
                <strong>{stats.rented}</strong>
                <small>
                  {state.orders.filter((o) => o.status === 'out' || o.status === 'loaded').length} active orders
                </small>
              </div>
              <button
                type="button"
                className="admin-kpi-card is-clickable-kpi"
                onClick={() => {
                  setLedgerStatusFilter(stats.sanitizing > 0 ? 'sanitizing' : 'printed')
                  void navigate({ to: '/admin', search: { tab: 'inventory' } })
                }}
              >
                <span>{stats.sanitizing > 0 ? 'Wash Bay / Hold' : 'Stickers on Roll'}</span>
                <strong>{stats.sanitizing > 0 ? stats.sanitizing + stats.warranty : stats.printedRoll}</strong>
                <small>
                  {stats.sanitizing > 0
                    ? `${stats.sanitizing} cleaning · ${stats.warranty} warranty`
                    : 'Scan QR to activate'}
                </small>
              </button>
              <div className="admin-kpi-card">
                <span>Active Fleet</span>
                <strong>{stats.activeItems}</strong>
                <small>{stats.printedRoll} unactivated on roll</small>
              </div>
            </div>
          )}

          {!isDriver && (
            <div className="admin-panel quick-locate-panel">
              <form className="rapid-scan-form" onSubmit={handleQuickLocateSubmit}>
                <label htmlFor="overview-quick-scan" className="visually-hidden">
                  Quick scan any tote QR or ID
                </label>
                <input
                  id="overview-quick-scan"
                  type="text"
                  className="rapid-scan-input"
                  placeholder="Scan QR or enter ID (BIN-042, DON-001, DLY-003)..."
                  value={quickLocateInput}
                  onChange={(e) => setQuickLocateInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary">
                  Locate
                </button>
                <button
                  type="button"
                  className="btn btn-outline-clean"
                  onClick={() => setShowLocateCamera((v) => !v)}
                >
                  {showLocateCamera ? 'Hide Camera' : 'Camera'}
                </button>
                {state.demoToolsEnabled && (
                  <button
                    type="button"
                    className="btn btn-outline-clean"
                    onClick={() =>
                      void navigate({ to: '/admin/bins/$binId', params: { binId: 'BIN-042' } })
                    }
                  >
                    Demo: BIN-042
                  </button>
                )}
              </form>

              {showLocateCamera && (
                <div style={{ marginTop: 14 }}>
                  <QrCameraScanner
                    autoStart
                    compact
                    title="Camera · Locate Tote"
                    onScan={(raw) => locateBinByRawCode(raw)}
                    onClose={() => setShowLocateCamera(false)}
                  />
                </div>
              )}
            </div>
          )}

          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>{isDriver ? 'Assigned Stops' : 'Dispatch Schedule'}</h2>
              </div>
              <div className="ops-head-controls">
                {!isDriver && (
                  <div className="ops-seg-pills" role="group" aria-label="Filter by assignee">
                    {(['all', 'mine', 'unassigned'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={`member-chip sm${orderAssigneeFilter === f ? ' active' : ''}`}
                        onClick={() => setOrderAssigneeFilter(f)}
                      >
                        {f === 'all' ? 'All' : f === 'mine' ? 'Mine' : 'Unassigned'}
                      </button>
                    ))}
                  </div>
                )}
                <Link to="/admin" search={{ tab: 'orders' }} className="btn btn-outline-clean btn-sm">
                  All Orders →
                </Link>
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <p className="table-sub">No orders match this filter.</p>
            ) : (
              <>
                <div className="admin-table-wrap ops-desktop-only">
                  <table className="admin-table clickable-rows">
                    <thead>
                      <tr>
                        <th style={{ width: 108 }}>Order</th>
                        <th>Customer &amp; Stop</th>
                        <th>Pieces</th>
                        <th>Window</th>
                        {!isDriver && <th>Driver</th>}
                        <th>Status</th>
                        <th className="table-action-cell">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOrders.map((order) => {
                        const totalPcs = getOrderTotalPieces(order)
                        const isUrgent = order.status === 'loaded' || order.status === 'scheduled'
                        return (
                          <tr
                            key={order.reference}
                            onClick={() =>
                              void navigate({
                                to: '/admin/orders/$orderId',
                                params: { orderId: order.reference },
                              })
                            }
                          >
                            <td className="nowrap-cell">
                              <Link
                                to="/admin/orders/$orderId"
                                params={{ orderId: order.reference }}
                                className="bin-id-link nowrap-cell"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {order.reference}
                              </Link>
                            </td>
                            <td>
                              <strong>{order.customerName}</strong>
                              <div className="table-sub">
                                {order.city}{' '}
                                <a
                                  href={getMapsHref(order.deliveryAddress, order.city)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="ops-map-link"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  Maps ↗
                                </a>
                              </div>
                            </td>
                            <td>
                              {order.packageName}
                              <div className="table-sub">
                                {formatOrderPieceSummary(order)} ({totalPcs} pcs)
                              </div>
                            </td>
                            <td>
                              {order.deliveryDate}
                              <div className="table-sub">
                                {order.deliveryWindow || `Pickup ${order.pickupDate}`}
                              </div>
                            </td>
                            {!isDriver && (
                              <td onClick={(e) => e.stopPropagation()}>
                                <select
                                  aria-label={`Assign driver for ${order.reference}`}
                                  className="ops-inline-select"
                                  value={order.assignedDriverId ?? ''}
                                  onChange={(e) =>
                                    handleAssignDriver(order.reference, e.target.value)
                                  }
                                >
                                  <option value="">Unassigned</option>
                                  {state.staff.map((member) => (
                                    <option key={member.id} value={member.id}>
                                      {member.role === 'owner'
                                        ? 'Me (Owner)'
                                        : member.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            )}
                            <td>
                              <span className={`status-chip status-${order.status}`}>
                                {getOrderStatusLabel(order.status)}
                              </span>
                              {getOrderTiming(order).overdue && (
                                <span className="status-chip status-overdue">Overdue</span>
                              )}
                            </td>
                            <td
                              className="table-action-cell"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {order.status === 'scheduled' ? (
                                <Link
                                  to="/admin/orders/$orderId/scan"
                                  params={{ orderId: order.reference }}
                                  className={`btn ${isUrgent ? 'btn-primary' : 'btn-outline-clean'} btn-sm`}
                                >
                                  Pick ({totalPcs}) →
                                </Link>
                              ) : order.status === 'loaded' ? (
                                <Link
                                  to="/admin/orders/$orderId/scan"
                                  params={{ orderId: order.reference }}
                                  className="btn btn-primary btn-sm"
                                >
                                  Drop-Off →
                                </Link>
                              ) : order.status === 'out' ? (
                                <Link
                                  to="/admin/orders/$orderId/scan"
                                  params={{ orderId: order.reference }}
                                  className="btn btn-outline-clean btn-sm"
                                >
                                  Check In Return
                                </Link>
                              ) : (
                                <Link
                                  to="/admin/orders/$orderId"
                                  params={{ orderId: order.reference }}
                                  className="ledger-link-btn"
                                >
                                  View →
                                </Link>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="ops-mobile-cards">
                  {filteredOrders.map((order) => {
                    const totalPcs = getOrderTotalPieces(order)
                    const driver = getStaffMember(state, order.assignedDriverId)
                    return (
                      <article
                        key={order.reference}
                        className="ops-mobile-card"
                        onClick={() =>
                          void navigate({
                            to: '/admin/orders/$orderId',
                            params: { orderId: order.reference },
                          })
                        }
                      >
                        <div className="ops-mobile-card-top">
                          <div>
                            <Link
                              to="/admin/orders/$orderId"
                              params={{ orderId: order.reference }}
                              className="bin-id-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {order.reference}
                            </Link>
                            <strong style={{ marginLeft: 8 }}>{order.customerName}</strong>
                          </div>
                          <span className={`status-chip status-${order.status}`}>
                            {getOrderStatusLabel(order.status)}
                          </span>
                        </div>

                        <div className="ops-mobile-card-meta">
                          <span>{order.deliveryAddress || order.city}</span>
                          <span>
                            {order.deliveryDate}
                            {order.deliveryWindow ? ` · ${order.deliveryWindow}` : ''}
                          </span>
                          <span>
                            {formatOrderPieceSummary(order)} ({totalPcs} pcs)
                            {driver ? ` · ${driver.role === 'owner' ? 'Owner' : driver.name}` : ' · Unassigned'}
                          </span>
                        </div>

                        <div
                          className="ops-mobile-card-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={getMapsHref(order.deliveryAddress, order.city)}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-outline-clean btn-sm"
                          >
                            Maps ↗
                          </a>
                          {order.status === 'scheduled' ? (
                            <Link
                              to="/admin/orders/$orderId/scan"
                              params={{ orderId: order.reference }}
                              className="btn btn-primary btn-sm"
                            >
                              Pick &amp; Load ({totalPcs}) →
                            </Link>
                          ) : order.status === 'loaded' ? (
                            <Link
                              to="/admin/orders/$orderId/scan"
                              params={{ orderId: order.reference }}
                              className="btn btn-primary btn-sm"
                            >
                              Confirm Drop-Off →
                            </Link>
                          ) : order.status === 'out' ? (
                            <Link
                              to="/admin/orders/$orderId/scan"
                              params={{ orderId: order.reference }}
                              className="btn btn-outline-clean btn-sm"
                            >
                              Check In Return
                            </Link>
                          ) : (
                            <Link
                              to="/admin/orders/$orderId"
                              params={{ orderId: order.reference }}
                              className="btn btn-outline-clean btn-sm"
                            >
                              View Order
                            </Link>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          {!isDriver && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>Crew &amp; Driver Access</h2>
                </div>
                <button
                  type="button"
                  className="btn btn-outline-clean btn-sm"
                  onClick={() => setShowAddDriver((v) => !v)}
                >
                  {showAddDriver ? 'Close' : '+ Add Driver'}
                </button>
              </div>

              {showAddDriver && (
                <form className="ops-add-driver-form" onSubmit={handleAddDriverSubmit}>
                  <input
                    type="text"
                    placeholder="Driver full name"
                    value={newDriverName}
                    onChange={(e) => setNewDriverName(e.target.value)}
                    required
                  />
                  <input
                    type="tel"
                    placeholder="Phone (e.g. (501) 555-0199)"
                    value={newDriverPhone}
                    onChange={(e) => setNewDriverPhone(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Truck / Van (e.g. Box Truck #2)"
                    value={newDriverVehicle}
                    onChange={(e) => setNewDriverVehicle(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm">
                    Save Driver
                  </button>
                </form>
              )}

              <div className="ops-crew-grid">
                {state.staff.map((member) => {
                  const assignedCount = state.orders.filter(
                    (o) => o.assignedDriverId === member.id && o.status !== 'returned',
                  ).length
                  const isCurrent = member.id === activeOperator.id
                  return (
                    <div key={member.id} className="ops-crew-card">
                      <span className="admin-avatar">{member.initials}</span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>{member.name}</strong>
                        <div className="table-sub">
                          {member.role === 'owner' ? 'Owner' : 'Driver'}
                          {member.vehicle ? ` · ${member.vehicle}` : ''} · {assignedCount} active
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${isCurrent ? 'btn-primary' : 'btn-outline-clean'}`}
                        onClick={() => {
                          setState((prev) => setActiveOperatorInState(prev, member.id))
                          showToast(`Previewing app as ${member.name}.`)
                        }}
                      >
                        {isCurrent ? 'Active' : 'View As'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {effectiveTab === 'orders' && (
        <div className="admin-stack">
          <div className="admin-page-head">
            <h1>{isDriver ? 'Assigned Orders' : 'Orders & Dispatch'}</h1>
          </div>

          <div className="ops-filter-bar">
            <div className="ledger-filters">
              {(['all', 'scheduled', 'loaded', 'out', 'returned'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`member-chip sm${orderStatusFilter === st ? ' active' : ''}`}
                  onClick={() => setOrderStatusFilter(st)}
                >
                  {st === 'all' ? `All (${visibleOrders.length})` : getOrderStatusLabel(st)}
                </button>
              ))}
            </div>
            {!isDriver && (
              <div className="ledger-filters">
                {(['all', 'mine', 'unassigned'] as const).map((af) => (
                  <button
                    key={af}
                    type="button"
                    className={`member-chip sm${orderAssigneeFilter === af ? ' active' : ''}`}
                    onClick={() => setOrderAssigneeFilter(af)}
                  >
                    {af === 'all' ? 'All Drivers' : af === 'mine' ? 'Mine' : 'Unassigned'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {reminderOrders.length > 0 && (
            <section className="admin-panel order-reminder-panel" aria-label="Return reminders">
              <div className="order-reminder-head">
                <strong>Return reminders</strong>
                <span className="table-sub">
                  {reminderOrders.length} rental{reminderOrders.length === 1 ? '' : 's'} due or overdue
                </span>
              </div>
              <ul className="order-reminder-list">
                {reminderOrders.map(({ order, timing }) => (
                  <li key={order.reference} className="order-reminder-row">
                    <div>
                      <Link
                        to="/admin/orders/$orderId"
                        params={{ orderId: order.reference }}
                        className="bin-id-link"
                      >
                        {order.reference}
                      </Link>{' '}
                      <strong>{order.customerName}</strong>
                      <div className="table-sub">
                        {timing.overdue
                          ? `Overdue by ${timing.daysOverdue} day${timing.daysOverdue === 1 ? '' : 's'} · pickup ${order.pickupDate}`
                          : timing.daysUntilPickup === 0
                            ? `Pickup today · ${order.pickupDate}`
                            : `Pickup tomorrow · ${order.pickupDate}`}
                        {order.reminderSentAt &&
                          ` · reminder logged ${new Date(order.reminderSentAt).toLocaleDateString()}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="member-chip sm"
                      onClick={() => handleLogReminderSent(order.reference)}
                    >
                      {order.reminderSentAt ? 'Log another' : 'Log reminder sent'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="admin-orders-list">
            {filteredOrders.map((order) => {
              const totalPcs = getOrderTotalPieces(order)
              return (
                <article
                  key={order.reference}
                  className="admin-panel order-dispatch-card is-clickable"
                  onClick={() =>
                    void navigate({
                      to: '/admin/orders/$orderId',
                      params: { orderId: order.reference },
                    })
                  }
                >
                  <div className="order-dispatch-top">
                    <div>
                      <div className="order-dispatch-title">
                        <Link
                          to="/admin/orders/$orderId"
                          params={{ orderId: order.reference }}
                          className="bin-id-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {order.reference}
                        </Link>
                        <strong>{order.customerName}</strong>
                        <span className={`status-chip status-${order.status}`}>
                          {getOrderStatusLabel(order.status)}
                        </span>
                        {getOrderTiming(order).overdue && (
                          <span className="status-chip status-overdue">Overdue</span>
                        )}
                      </div>
                      <p className="table-sub">
                        {order.deliveryAddress || order.city}
                        {!isDriver && ` · ${order.customerEmail} · $${order.totalAmount.toFixed(2)}`}
                      </p>
                    </div>

                    <div
                      className="order-dispatch-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        href={getMapsHref(order.deliveryAddress, order.city)}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline-clean btn-sm"
                      >
                        Maps ↗
                      </a>
                      {!isDriver && (
                        <select
                          aria-label={`Assign driver for ${order.reference}`}
                          className="ops-inline-select"
                          value={order.assignedDriverId ?? ''}
                          onChange={(e) =>
                            handleAssignDriver(order.reference, e.target.value)
                          }
                        >
                          <option value="">Unassigned</option>
                          {state.staff.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.role === 'owner' ? 'Me (Owner)' : member.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {order.status === 'scheduled' && (
                        <Link
                          to="/admin/orders/$orderId/scan"
                          params={{ orderId: order.reference }}
                          className="btn btn-primary btn-sm"
                        >
                          Pick &amp; Load ({totalPcs} pcs) →
                        </Link>
                      )}
                      {order.status === 'loaded' && (
                        <Link
                          to="/admin/orders/$orderId/scan"
                          params={{ orderId: order.reference }}
                          className="btn btn-primary btn-sm"
                        >
                          Confirm Drop-Off →
                        </Link>
                      )}
                      {order.status === 'out' && (
                        <Link
                          to="/admin/orders/$orderId/scan"
                          params={{ orderId: order.reference }}
                          className="btn btn-primary btn-sm"
                        >
                          Check In Return →
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="order-dispatch-meta">
                    <div>
                      <span>Pieces ({totalPcs})</span>
                      <strong>
                        {order.packageName} ({formatOrderPieceSummary(order)})
                      </strong>
                    </div>
                    <div>
                      <span>Delivery → Pickup</span>
                      <strong>
                        {order.deliveryDate} → {order.pickupDate}
                      </strong>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <span>Assigned Items ({order.assignedBins.length})</span>
                      {order.assignedBins.length > 0 ? (() => {
                        const summary = summarizeAssignedRanges(order.assignedBins)
                        return (
                          <div className="order-bin-links">
                            {summary.standard.length > 0 && (
                              <Link
                                to="/admin/orders/$orderId"
                                params={{ orderId: order.reference }}
                                className="bin-id-pill"
                              >
                                {formatRangesCompact(summary.standard, 2)}
                              </Link>
                            )}
                            {summary.donation.length > 0 && (
                              <Link
                                to="/admin/orders/$orderId"
                                params={{ orderId: order.reference }}
                                className="bin-id-pill is-donation"
                              >
                                {formatRangesCompact(summary.donation, 1)}
                              </Link>
                            )}
                            {summary.dolly.length > 0 && (
                              <Link
                                to="/admin/orders/$orderId"
                                params={{ orderId: order.reference }}
                                className="bin-id-pill"
                              >
                                {formatRangesCompact(summary.dolly, 1)}
                              </Link>
                            )}
                          </div>
                        )
                      })() : (
                        <strong>Not picked yet</strong>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

      {effectiveTab === 'intake' && (
        <div className="admin-stack">
          <div className="admin-page-head">
            <h1>Add Totes &amp; Stickers</h1>
          </div>

          <div className="admin-intake-grid">
            <div className="admin-stack">
              {/* STEP 1: Print Sticker Roll */}
              <div className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>1. Print QR Stickers</h2>
                  </div>
                </div>

                <div className="field-group" style={{ marginBottom: 14 }}>
                  <label>What are you labeling?</label>
                  <div className="kind-pill-group">
                    {ITEM_TYPE_LIST.map((spec) => (
                      <button
                        key={spec.kind}
                        type="button"
                        className={`kind-pill-btn${batchKind === spec.kind ? ' active' : ''}`}
                        onClick={() => setBatchKind(spec.kind)}
                      >
                        <strong>{spec.shortLabel}</strong>
                        <span className="mono-val">{spec.prefix}-###</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group" style={{ marginBottom: 14 }}>
                  <label htmlFor="sticker-batch-qty">How many stickers?</label>
                  <div className="qty-preset-row">
                    {PRESET_BATCH_SIZES.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`qty-preset-btn${batchQty === preset ? ' active' : ''}`}
                        onClick={() => setBatchQty(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                    <input
                      id="sticker-batch-qty"
                      type="number"
                      min={1}
                      max={200}
                      className="qty-custom-input"
                      value={batchQty}
                      onChange={(e) => setBatchQty(Number(e.target.value))}
                    />
                  </div>
                  <span className="field-hint">
                    Next range:{' '}
                    <strong className="mono-val">
                      {formatBinCode(batchKind, batchStartSeq)} –{' '}
                      {formatBinCode(batchKind, batchEndSeq)}
                    </strong>{' '}
                    ({ITEM_TYPE_SPECS[batchKind].label})
                  </span>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <button
                    type="button"
                    className="login-mode-link"
                    onClick={() => setShowReceiptFields((v) => !v)}
                  >
                    {showReceiptFields
                      ? 'Hide store receipt & warranty date'
                      : '+ Add optional store receipt & warranty date'}
                  </button>

                  {showReceiptFields && (
                    <div className="field-grid-2" style={{ marginTop: 10 }}>
                      <div className="field-group">
                        <label htmlFor="batch-receipt">Receipt / Batch Ref</label>
                        <input
                          id="batch-receipt"
                          type="text"
                          value={batchReceipt}
                          onChange={(e) => setBatchReceipt(e.target.value)}
                        />
                      </div>
                      <div className="field-group">
                        <label htmlFor="batch-date">Purchase Date</label>
                        <input
                          id="batch-date"
                          type="date"
                          value={batchDate}
                          onChange={(e) => setBatchDate(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={handlePrintStickers}
                >
                  Create &amp; Queue {safeBatchQty} QR Stickers
                </button>
              </div>

              {/* STEP 2: Stick & Scan to Activate */}
              <div className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>2. Scan to Activate</h2>
                  </div>
                  <span className="status-chip status-printed">
                    {unactivatedStickers.length} on roll
                  </span>
                </div>

                <form className="rapid-scan-form" onSubmit={handleActivateSubmit}>
                  <label htmlFor="activate-qr-input" className="visually-hidden">
                    Scan applied ArkBins QR sticker
                  </label>
                  <input
                    ref={activateInputRef}
                    id="activate-qr-input"
                    type="text"
                    className="rapid-scan-input"
                    placeholder="Focus & beep applied QR sticker (e.g. BIN-201)..."
                    value={activateInput}
                    onChange={(e) => setActivateInput(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    Activate
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-clean"
                    onClick={() => setShowActivateCamera((v) => !v)}
                  >
                    {showActivateCamera ? 'Hide Camera' : 'Camera'}
                  </button>
                </form>

                {showActivateCamera && (
                  <div style={{ marginTop: 12 }}>
                    <QrCameraScanner
                      autoStart
                      compact
                      title="Camera · Activate QR Stickers"
                      onScan={(raw) => handleActivateOne(raw)}
                      onClose={() => setShowActivateCamera(false)}
                    />
                  </div>
                )}

                {unactivatedStickers.length > 0 && (
                  <div className="quick-beep-row">
                    <button
                      type="button"
                      className="quick-beep-btn"
                      onClick={() => handleActivateBatch(1)}
                    >
                      Activate Next ({unactivatedStickers[0].code})
                    </button>
                    {!confirmActivateAll ? (
                      <button
                        type="button"
                        className="quick-beep-btn primary-tint"
                        onClick={() => setConfirmActivateAll(true)}
                      >
                        Activate All ({unactivatedStickers.length})
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="quick-beep-btn is-confirm-danger"
                          onClick={() => {
                            handleActivateBatch(unactivatedStickers.length)
                            setConfirmActivateAll(false)
                          }}
                        >
                          Confirm All ({unactivatedStickers.length}) without scanning
                        </button>
                        <button
                          type="button"
                          className="quick-beep-btn"
                          onClick={() => setConfirmActivateAll(false)}
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                )}

                {recentActivated.length > 0 && (
                  <div className="session-feed">
                    <div className="session-feed-head">
                      <strong>Just activated ({recentActivated.length})</strong>
                    </div>
                    <div className="session-feed-list">
                      {recentActivated.slice(0, 12).map((code) => (
                        <div key={code} className="session-feed-chip">
                          <Link
                            to="/admin/bins/$binId"
                            params={{ binId: code }}
                            className="mono-val"
                          >
                            {code}
                          </Link>
                          <button
                            type="button"
                            className="chip-undo-btn"
                            onClick={() => handleUndoActivate(code)}
                            aria-label={`Undo activation for ${code}`}
                          >
                            Undo
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Printable Real QR Sticker Sheet */}
            <div className="admin-panel sticker-sheet-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>Printable QR Sticker Sheet</h2>
                  <p>
                    {printSheetBins.length} scannable stickers in latest batch · works for both Admin &amp; Customers
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={printSheetBins.length === 0}
                  onClick={() => {
                    showToast(`Opened print sheet for ${printSheetBins.length} QR stickers.`)
                    window.print()
                  }}
                >
                  Print Sheet ({printSheetBins.length})
                </button>
              </div>

              {printSheetBins.length === 0 ? (
                <p className="field-hint">
                  Pick a quantity on the left and click Create QR Stickers to generate a printable sheet.
                </p>
              ) : (
                <>
                  <div className="sticker-preview-grid">
                    {(showAllStickers ? printSheetBins : printSheetBins.slice(0, 8)).map((bin) => (
                      <div key={bin.code} className="sticker-cell">
                        <button
                          type="button"
                          className="sticker-preview-trigger"
                          onClick={() => setPreviewStickerCode(bin.code)}
                          title={`Preview full printable sticker for ${bin.code}`}
                        >
                          <QrStickerPreview
                            code={bin.code}
                            kind={bin.kind}
                            revision={bin.stickerRevision}
                            qrSize={62}
                          />
                        </button>
                        <div className="sticker-cell-foot">
                          <span className={`status-chip status-${bin.status}`}>
                            {bin.status === 'printed' ? 'On Roll' : 'Active'}
                          </span>
                          <div className="sticker-cell-links">
                            <button
                              type="button"
                              className="ledger-link-btn"
                              onClick={() => setPreviewStickerCode(bin.code)}
                            >
                              View Label
                            </button>
                            <Link
                              to="/admin/bins/$binId"
                              params={{ binId: bin.code }}
                              className="ledger-link-btn"
                            >
                              Item →
                            </Link>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {printSheetBins.length > 8 && (
                    <div style={{ marginTop: 14, textAlign: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-outline-clean btn-sm"
                        onClick={() => setShowAllStickers((v) => !v)}
                      >
                        {showAllStickers
                          ? 'Show Fewer Stickers'
                          : `Show All ${printSheetBins.length} Stickers in Batch`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {effectiveTab === 'inventory' && (
        <div className="admin-stack">
          <div className="admin-page-head">
            <h1>Inventory Ledger</h1>
          </div>

          {stats.sanitizing > 0 && (
            <div className="admin-panel ops-washbay-banner">
              <div>
                <strong>{stats.sanitizing} items in Wash Bay (Cleaning)</strong>
                <div className="table-sub">Ready to return to active warehouse stock once sanitized.</div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleMarkAllCleaned}
              >
                Mark All Cleaned &amp; Ready ({stats.sanitizing})
              </button>
            </div>
          )}

          <div className="admin-panel">
            <div className="ledger-toolbar">
              <div className="ops-ledger-search-row">
                <input
                  type="search"
                  className="ledger-search"
                  placeholder="Search ID, location, customer, or order #..."
                  value={ledgerQuery}
                  onChange={(e) => setLedgerQuery(e.target.value)}
                />
                <select
                  aria-label="Sort inventory"
                  className="ops-inline-select"
                  value={ledgerSort}
                  onChange={(e) => setLedgerSort(e.target.value as 'actionable' | 'id' | 'turns')}
                >
                  <option value="actionable">Actionable first</option>
                  <option value="id">ID (A–Z)</option>
                  <option value="turns">Most turns</option>
                </select>
              </div>
              <div className="ledger-filters">
                {(['all', 'standard', 'donation', 'dolly'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`member-chip sm${ledgerKindFilter === k ? ' active' : ''}`}
                    onClick={() => setLedgerKindFilter(k)}
                  >
                    {k === 'all'
                      ? 'All Types'
                      : k === 'standard'
                        ? 'Totes'
                        : k === 'donation'
                          ? 'Donation'
                          : 'Dollies'}
                  </button>
                ))}
              </div>
              <div className="ledger-filters">
                <button
                  type="button"
                  className={`member-chip sm${ledgerStatusFilter === 'active' ? ' active' : ''}`}
                  onClick={() => setLedgerStatusFilter('active')}
                >
                  Active Fleet ({stats.activeItems})
                </button>
                {(
                  ['available', 'rented', 'sanitizing', 'warranty', 'printed', 'retired'] as const
                ).map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={`member-chip sm${ledgerStatusFilter === status ? ' active' : ''}`}
                    onClick={() => setLedgerStatusFilter(status)}
                  >
                    {getBinStatusLabel(status)} ({stats.statusCounts[status]})
                  </button>
                ))}
                <button
                  type="button"
                  className={`member-chip sm${ledgerStatusFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setLedgerStatusFilter('all')}
                >
                  All ({state.bins.length})
                </button>
              </div>
            </div>

            <div className="admin-table-wrap ops-desktop-only">
              <table className="admin-table clickable-rows">
                <thead>
                  <tr>
                    <th style={{ width: 108 }}>Item ID</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Current Location</th>
                    <th>Sticker</th>
                    <th>Turns</th>
                    <th className="table-action-cell"></th>
                  </tr>
                </thead>
                <tbody>
                  {pagedLedger.map((bin) => {
                    const loc = getItemLocationSummary(bin, ordersByRef)
                    return (
                      <tr
                        key={bin.code}
                        onClick={() =>
                          void navigate({
                            to: '/admin/bins/$binId',
                            params: { binId: bin.code },
                          })
                        }
                      >
                        <td className="nowrap-cell">
                          <Link
                            to="/admin/bins/$binId"
                            params={{ binId: bin.code }}
                            className="bin-id-link nowrap-cell"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {bin.code}
                          </Link>
                        </td>
                        <td>
                          <strong>{getBinKindLabel(bin.kind)}</strong>
                        </td>
                        <td>
                          <span className={`status-chip status-${bin.status}`}>
                            {getBinStatusLabel(bin.status)}
                          </span>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {loc.orderRef ? (
                            <Link
                              to="/admin/orders/$orderId"
                              params={{ orderId: loc.orderRef }}
                              className="location-order-link"
                            >
                              <strong>{loc.label}</strong>
                              <span className="table-sub">{loc.detail}</span>
                            </Link>
                          ) : (
                            <div>
                              <strong>{loc.label}</strong>
                              <div className="table-sub">{loc.detail}</div>
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="table-sub">Rev #{bin.stickerRevision}</span>
                        </td>
                        <td>{bin.turns}</td>
                        <td className="table-action-cell">
                          <Link
                            to="/admin/bins/$binId"
                            params={{ binId: bin.code }}
                            className="ledger-link-btn"
                            onClick={(e) => e.stopPropagation()}
                          >
                            Manage →
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="ops-mobile-cards">
              {pagedLedger.map((bin) => {
                const loc = getItemLocationSummary(bin, ordersByRef)
                return (
                  <article
                    key={bin.code}
                    className="ops-mobile-card"
                    onClick={() =>
                      void navigate({
                        to: '/admin/bins/$binId',
                        params: { binId: bin.code },
                      })
                    }
                  >
                    <div className="ops-mobile-card-top">
                      <div>
                        <span className="bin-id-link">{bin.code}</span>
                        <span className="table-sub" style={{ marginLeft: 8 }}>
                          {ITEM_TYPE_SPECS[bin.kind].shortLabel}
                        </span>
                      </div>
                      <span className={`status-chip status-${bin.status}`}>
                        {getBinStatusLabel(bin.status)}
                      </span>
                    </div>
                    <div className="ops-mobile-card-meta">
                      <span>
                        <strong>{loc.label}</strong>
                        {loc.detail ? ` · ${loc.detail}` : ''}
                      </span>
                      <span>
                        Rev #{bin.stickerRevision} · {bin.turns} turns
                      </span>
                    </div>
                  </article>
                )
              })}
            </div>

            {filteredLedger.length > LEDGER_PAGE_SIZE && (
              <div className="ledger-pagination">
                <span className="table-sub">
                  Showing {(ledgerPage - 1) * LEDGER_PAGE_SIZE + 1}–
                  {Math.min(ledgerPage * LEDGER_PAGE_SIZE, filteredLedger.length)} of{' '}
                  {filteredLedger.length} items
                </span>
                <div className="move-app-actions">
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    disabled={ledgerPage <= 1}
                    onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                  >
                    ← Prev
                  </button>
                  <span className="table-sub">
                    Page {ledgerPage} / {totalLedgerPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    disabled={ledgerPage >= totalLedgerPages}
                    onClick={() => setLedgerPage((p) => Math.min(totalLedgerPages, p + 1))}
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {previewStickerBin && (
        <div
          className="scan-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Printable label preview for ${previewStickerBin.code}`}
          onClick={() => setPreviewStickerCode(null)}
        >
          <div className="label-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="scan-sheet-head">
              <h2>Actual Printable Thermal Label (4&quot; × 2&quot;)</h2>
              <button
                type="button"
                className="scan-close-btn"
                aria-label="Close label preview"
                onClick={() => setPreviewStickerCode(null)}
              >
                ×
              </button>
            </div>
            <p className="table-sub" style={{ marginBottom: 16 }}>
              Point your phone camera straight at this QR code to test it — it encodes{' '}
              <span className="mono-val">{getCanonicalStickerUrl(previewStickerBin.code)}</span>.
            </p>

            <div className="actual-thermal-label">
              <div className="actual-label-left">
                <div className="actual-label-brand">
                  <img
                    src={
                      previewStickerBin.kind === 'donation'
                        ? '/assets/arkbins-donation-mark.svg'
                        : '/assets/arkbins-tote-mark.svg'
                    }
                    alt=""
                    width={28}
                    height={24}
                    aria-hidden="true"
                  />
                  <span>ARKBINS · ARKANSAS</span>
                </div>
                <strong className="actual-label-code">{previewStickerBin.code}</strong>
                <span className="actual-label-type">
                  {getBinKindLabel(previewStickerBin.kind)} · Rev #{previewStickerBin.stickerRevision}
                </span>
                <span className="actual-label-url">
                  {getCanonicalStickerUrl(previewStickerBin.code)}
                </span>
                <span className="actual-label-hint">
                  Scan QR to pack your room or check warehouse status
                </span>
              </div>
              <div className="actual-label-qr">
                <RealQrSvg
                  value={getCanonicalStickerUrl(previewStickerBin.code)}
                  size={148}
                  fg="#0D1F1B"
                  bg="#FFFFFF"
                />
              </div>
            </div>

            <div className="label-preview-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.print()}
              >
                Print This Label
              </button>
              <Link
                to="/q/$code"
                params={{ code: previewStickerBin.code }}
                className="btn btn-outline-clean"
                onClick={() => setPreviewStickerCode(null)}
              >
                Simulate QR Scan →
              </Link>
              <Link
                to="/admin/bins/$binId"
                params={{ binId: previewStickerBin.code }}
                className="btn btn-outline-clean"
                onClick={() => setPreviewStickerCode(null)}
              >
                Open Item Controls
              </Link>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  )
}
