import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { AdminShell } from '../../components/AdminShell'
import {
  INITIAL_ADMIN_STATE,
  assignOrderDriverInState,
  formatBinCode,
  getActiveOperator,
  getBinStatusLabel,
  getMapsHref,
  getOrderDonationCount,
  getOrderStatusLabel,
  getStaffMember,
  loadAdminState,
  saveAdminState,
  setActiveOperatorInState,
  setDemoToolsEnabledInState,
  type AdminOrder,
  type AdminState,
} from '../../lib/admin-store'
import {
  formatRangesCompact,
  groupCodesIntoStacks,
  summarizeAssignedRanges,
} from '../../lib/bin-ranges'

export const Route = createFileRoute('/admin/orders/$orderId')({
  head: ({ params }) => ({
    meta: [{ title: `Order ${params.orderId.toUpperCase()} — ArkBins Admin` }],
  }),
  component: AdminOrderDetailPage,
})

function AdminOrderDetailPage() {
  const { orderId } = Route.useParams()
  const normalizedRef = orderId.trim().toUpperCase()

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [notesDraft, setNotesDraft] = useState('')
  const [equipFilter, setEquipFilter] = useState<'all' | 'standard' | 'donation' | 'dolly'>('all')
  const [equipQuery, setEquipQuery] = useState('')
  const [showAllEquipment, setShowAllEquipment] = useState(false)
  const [expandedStacks, setExpandedStacks] = useState<Record<string, boolean>>({
    'stack-1': true,
  })

  const activeOperator = useMemo(() => getActiveOperator(state), [state])
  const isDriver = activeOperator.role === 'driver'

  useEffect(() => {
    setState(loadAdminState())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    saveAdminState(state)
  }, [hydrated, state])

  const order = useMemo(
    () => state.orders.find((o) => o.reference.toUpperCase() === normalizedRef),
    [state.orders, normalizedRef],
  )

  useEffect(() => {
    if (order) {
      setNotesDraft(order.notes ?? '')
    }
  }, [order?.reference, order?.notes])

  const siblings = useMemo(() => {
    const idx = state.orders.findIndex((o) => o.reference.toUpperCase() === normalizedRef)
    return {
      prev: idx > 0 ? state.orders[idx - 1].reference : null,
      next: idx >= 0 && idx < state.orders.length - 1 ? state.orders[idx + 1].reference : null,
    }
  }, [state.orders, normalizedRef])

  const binsByCode = useMemo(
    () => new Map(state.bins.map((b) => [b.code, b])),
    [state.bins],
  )

  const assignedBreakdown = useMemo(() => {
    if (!order) return { standard: [], donation: [], dolly: [] }
    const standard: string[] = []
    const donation: string[] = []
    const dolly: string[] = []
    for (const code of order.assignedBins) {
      if (code.startsWith('DON-')) donation.push(code)
      else if (code.startsWith('DLY-')) dolly.push(code)
      else standard.push(code)
    }
    return { standard, donation, dolly }
  }, [order])

  const assignedRanges = useMemo(
    () => summarizeAssignedRanges(order?.assignedBins ?? []),
    [order?.assignedBins],
  )

  const filteredAssignedCodes = useMemo(() => {
    if (!order) return []
    const q = equipQuery.trim().toLowerCase()
    const source =
      equipFilter === 'standard'
        ? assignedBreakdown.standard
        : equipFilter === 'donation'
          ? assignedBreakdown.donation
          : equipFilter === 'dolly'
            ? assignedBreakdown.dolly
            : order.assignedBins
    if (!q) return source
    return source.filter((code) => code.toLowerCase().includes(q))
  }, [order, equipFilter, equipQuery, assignedBreakdown])

  const assignedStacks = useMemo(
    () => groupCodesIntoStacks(filteredAssignedCodes, 20),
    [filteredAssignedCodes],
  )

  function toggleStack(stackId: string) {
    setExpandedStacks((prev) => ({ ...prev, [stackId]: !prev[stackId] }))
  }

  function showToast(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(null), 4000)
  }

  function handleSaveNotes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!order) return
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.reference === order.reference ? { ...o, notes: notesDraft.trim() } : o,
      ),
    }))
    showToast(`Saved dispatch notes on ${order.reference}.`)
  }

  const activeOrdersCount = state.orders.filter((o) => o.status !== 'returned').length
  const activeItemsCount = state.bins.filter((b) => b.status !== 'printed' && b.status !== 'retired').length
  const nextStdCode = formatBinCode('standard', state.nextStandardSeq)
  const donationCount = order ? getOrderDonationCount(order) : 0
  const assignedDriver = order ? getStaffMember(state, order.assignedDriverId) : null

  function handleAssignDriver(driverId: string) {
    if (!order) return
    const nextDriverId = driverId || null
    setState((prev) => assignOrderDriverInState(prev, order.reference, nextDriverId))
    const member = getStaffMember(state, nextDriverId)
    showToast(member ? `Assigned ${order.reference} to ${member.name}.` : `Unassigned ${order.reference}.`)
  }

  function getStepState(
    current: AdminOrder['status'],
    stepIndex: 1 | 2 | 3 | 4,
  ): 'done' | 'active' | 'pending' {
    const map: Record<AdminOrder['status'], number> = {
      scheduled: 1,
      loaded: 2,
      out: 3,
      returned: 5,
    }
    const rank = map[current]
    if (rank > stepIndex) return 'done'
    if (rank === stepIndex) return 'active'
    return 'pending'
  }

  return (
    <AdminShell
      activeTab="orders"
      breadcrumb={
        <>
          Admin /{' '}
          <Link to="/admin" search={{ tab: 'orders' }} className="breadcrumb-link">
            Orders &amp; Dispatch
          </Link>{' '}
          / <strong className="mono-val">{normalizedRef}</strong>
        </>
      }
      nextBinCode={nextStdCode}
      activeOrdersCount={activeOrdersCount}
      totalInventoryCount={activeItemsCount}
      toast={toast}
      staff={state.staff}
      activeOperator={activeOperator}
      onSwitchOperator={(staffId) => setState((prev) => setActiveOperatorInState(prev, staffId))}
      demoToolsEnabled={state.demoToolsEnabled}
      onToggleDemoTools={(enabled) => setState((prev) => setDemoToolsEnabledInState(prev, enabled))}
      primaryScanOrderRef={order?.status !== 'returned' ? order?.reference : null}
    >
      {!order ? (
        <div className="admin-panel">
          <h2>Order {normalizedRef} not found</h2>
          <p className="field-hint" style={{ margin: '8px 0 18px' }}>
            This order reference doesn&apos;t exist in your current orders list.
          </p>
          <Link to="/admin" search={{ tab: 'orders' }} className="btn btn-primary">
            ← Back to Orders
          </Link>
        </div>
      ) : (
        <div className="admin-stack">
          <div className="item-detail-topbar">
            <Link to="/admin" search={{ tab: 'orders' }} className="back-link">
              ← Back to Orders
            </Link>
            <div className="item-sibling-nav">
              {siblings.prev && (
                <Link
                  to="/admin/orders/$orderId"
                  params={{ orderId: siblings.prev }}
                  className="btn btn-outline-clean btn-sm"
                >
                  ← {siblings.prev}
                </Link>
              )}
              {siblings.next && (
                <Link
                  to="/admin/orders/$orderId"
                  params={{ orderId: siblings.next }}
                  className="btn btn-outline-clean btn-sm"
                >
                  {siblings.next} →
                </Link>
              )}
            </div>
          </div>

          <div className="admin-panel order-hero-panel">
            <div className="order-hero-top">
              <div>
                <div className="item-hero-title-row">
                  <h1 className="mono-val">{order.reference}</h1>
                  <span className={`status-chip status-${order.status}`}>
                    {getOrderStatusLabel(order.status)}
                  </span>
                </div>
                <p className="item-hero-sub" style={{ marginBottom: 0 }}>
                  <strong>{order.customerName}</strong> · {order.city} · {order.packageName}
                  {!isDriver && (
                    <>
                      {' '}· Stripe {order.stripeStatus} (<strong>${order.totalAmount.toFixed(2)}</strong>)
                    </>
                  )}
                </p>
              </div>

              <div className="order-hero-cta">
                {order.status === 'scheduled' && (
                  <Link
                    to="/admin/orders/$orderId/scan"
                    params={{ orderId: order.reference }}
                    className="btn btn-primary"
                  >
                    Open Pick &amp; Load Scanner →
                  </Link>
                )}
                {order.status === 'loaded' && (
                  <Link
                    to="/admin/orders/$orderId/drop"
                    params={{ orderId: order.reference }}
                    className="btn btn-primary"
                  >
                    Scan &amp; Confirm Drop-Off →
                  </Link>
                )}
                {order.status === 'out' && (
                  <Link
                    to="/admin/orders/$orderId/scan"
                    params={{ orderId: order.reference }}
                    className="btn btn-primary"
                  >
                    Open Pickup Check-In Scanner →
                  </Link>
                )}
                {order.status === 'returned' && (
                  <span className="status-chip status-available">
                    Order Complete · Returned {order.returnedAt ?? ''}
                  </span>
                )}
              </div>
            </div>

            <div className="custody-stepper" aria-label="Chain of custody">
              <div className={`custody-step ${getStepState(order.status, 1)}`}>
                <span className="custody-step-num">1</span>
                <div>
                  <strong>Pick &amp; Load</strong>
                  <span>{order.loadedAt ? `Loaded ${order.loadedAt}` : 'Scan totes from warehouse'}</span>
                </div>
              </div>
              <div className={`custody-step ${getStepState(order.status, 2)}`}>
                <span className="custody-step-num">2</span>
                <div>
                  <strong>Drop-Off Proof</strong>
                  <span>{order.deliveredAt ? `Delivered ${order.deliveredAt}` : 'Verify at customer address'}</span>
                </div>
              </div>
              <div className={`custody-step ${getStepState(order.status, 3)}`}>
                <span className="custody-step-num">3</span>
                <div>
                  <strong>Active Rental</strong>
                  <span>
                    {order.status === 'out'
                      ? `Pickup ${order.pickupDate}`
                      : order.status === 'returned'
                        ? 'Customer unpacked'
                        : 'Unlocks My Move app'}
                  </span>
                </div>
              </div>
              <div className={`custody-step ${getStepState(order.status, 4)}`}>
                <span className="custody-step-num">4</span>
                <div>
                  <strong>Return Check-In</strong>
                  <span>{order.returnedAt ? `Checked in ${order.returnedAt}` : 'Scan back to warehouse'}</span>
                </div>
              </div>
            </div>

            {order.deliveryProofNote && (
              <div className="delivery-proof-banner">
                <div>
                  <strong>Delivery proof ({order.deliveredAt}):</strong> {order.deliveryProofNote}
                </div>
                {order.deliveryProofPhoto && (
                  <img
                    src={order.deliveryProofPhoto}
                    alt={`Drop-off proof for ${order.reference}`}
                    className="dropoff-photo-thumb sm"
                  />
                )}
              </div>
            )}
            {order.returnSummary && (
              <div className="delivery-proof-banner" style={{ marginTop: 12 }}>
                <div>
                  <strong>Return summary ({order.returnedAt}):</strong>{' '}
                  {order.returnSummary.returned} restocked
                  {order.returnSummary.donated > 0 ? ` · ${order.returnSummary.donated} donated` : ''}
                  {order.returnSummary.cleaning > 0 ? ` · ${order.returnSummary.cleaning} cleaning` : ''}
                  {order.returnSummary.damaged > 0 ? ` · ${order.returnSummary.damaged} damaged` : ''}
                  {order.returnSummary.missing > 0 ? ` · ${order.returnSummary.missing} missing` : ''}
                  {order.returnSummary.manuallyAccepted ? ' · manually accepted' : ''}
                </div>
              </div>
            )}
          </div>

          <div className="admin-intake-grid">
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>Route &amp; Assignment</h2>
                </div>
                {!isDriver && order.assignedDriverId !== activeOperator.id && (
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={() => handleAssignDriver(activeOperator.id)}
                  >
                    Claim for Me
                  </button>
                )}
              </div>

              <dl className="order-detail-dl">
                <div>
                  <dt>Assigned Driver</dt>
                  <dd>
                    {!isDriver ? (
                      <select
                        aria-label="Assigned driver"
                        className="ops-inline-select"
                        value={order.assignedDriverId ?? ''}
                        onChange={(e) => handleAssignDriver(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {state.staff.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.role === 'owner' ? 'Me (Owner)' : member.name}
                            {member.vehicle ? ` · ${member.vehicle}` : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <strong>{assignedDriver?.name ?? 'Unassigned'}</strong>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Customer</dt>
                  <dd>
                    <strong>{order.customerName}</strong>
                    <div className="table-sub">
                      {order.customerPhone ? (
                        <a href={`tel:${order.customerPhone}`} className="ops-map-link">
                          {order.customerPhone}
                        </a>
                      ) : null}
                      {!isDriver && (
                        <>
                          {order.customerPhone ? ' · ' : ''}
                          {order.customerEmail}
                        </>
                      )}
                    </div>
                  </dd>
                </div>
                <div>
                  <dt>
                    Delivery ({order.deliveryDate}
                    {order.deliveredAt ? ` · Actual ${order.deliveredAt}` : ''})
                  </dt>
                  <dd>
                    <strong>{order.deliveryAddress ?? order.city}</strong>{' '}
                    <a
                      href={getMapsHref(order.deliveryAddress, order.city)}
                      target="_blank"
                      rel="noreferrer"
                      className="ops-map-link"
                    >
                      Maps ↗
                    </a>
                    {order.deliveryWindow && (
                      <div className="table-sub">Window: {order.deliveryWindow}</div>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>
                    Pickup ({order.pickupDate}
                    {order.returnedAt ? ` · Actual ${order.returnedAt}` : ''})
                  </dt>
                  <dd>
                    <strong>{order.pickupAddress ?? order.deliveryAddress ?? order.city}</strong>{' '}
                    <a
                      href={getMapsHref(order.pickupAddress ?? order.deliveryAddress, order.city)}
                      target="_blank"
                      rel="noreferrer"
                      className="ops-map-link"
                    >
                      Maps ↗
                    </a>
                    {order.pickupWindow && (
                      <div className="table-sub">Window: {order.pickupWindow}</div>
                    )}
                  </dd>
                </div>
                              <div>
                  <dt>Equipment</dt>
                  <dd>
                    <span className="mono-val">Totes {assignedBreakdown.standard.length}/{order.binsRequested}</span>
                    {donationCount > 0 && (
                      <span className="mono-val"> · Donation {assignedBreakdown.donation.length}/{donationCount}</span>
                    )}
                    <span className="mono-val"> · Dollies {assignedBreakdown.dolly.length}/{order.dolliesRequested}</span>
                  </dd>
                </div>
              </dl>

              <form className="order-notes-form" onSubmit={handleSaveNotes}>
                <label htmlFor="order-dispatch-notes">Driver / Dispatch Notes</label>
                <div className="rapid-scan-form">
                  <input
                    id="order-dispatch-notes"
                    type="text"
                    className="rapid-scan-input"
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Gate code, stairs, porch instructions..."
                  />
                  <button type="submit" className="btn btn-outline-clean">
                    Save
                  </button>
                </div>
              </form>
            </div>

            </div>

          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>Assigned Equipment ({order.assignedBins.length} Pieces)</h2>
              </div>
              {order.assignedBins.length > 0 && (
                <button
                  type="button"
                  className="btn btn-outline-clean btn-sm"
                  onClick={() => setShowAllEquipment((v) => !v)}
                >
                  {showAllEquipment ? 'Hide list' : `Show all ${order.assignedBins.length}`}
                </button>
              )}
            </div>

            {order.assignedBins.length === 0 ? (
              <p className="field-hint">
                No totes scanned onto this order yet. Open the Pick &amp; Load Scanner to assign available warehouse totes.
              </p>
            ) : (
              <>
                <div className="range-summary-strip">
                  <div className="range-summary-pill">
                    <span>27-Gal Totes ({assignedBreakdown.standard.length})</span>
                    <strong className="mono-val">
                      {formatRangesCompact(assignedRanges.standard, 3)}
                    </strong>
                  </div>
                  {assignedBreakdown.donation.length > 0 && (
                    <div className="range-summary-pill is-donation">
                      <span>Red Donation ({assignedBreakdown.donation.length})</span>
                      <strong className="mono-val">
                        {formatRangesCompact(assignedRanges.donation, 2)}
                      </strong>
                    </div>
                  )}
                  {assignedBreakdown.dolly.length > 0 && (
                    <div className="range-summary-pill">
                      <span>Rolling Dollies ({assignedBreakdown.dolly.length})</span>
                      <strong className="mono-val">
                        {formatRangesCompact(assignedRanges.dolly, 2)}
                      </strong>
                    </div>
                  )}
                </div>

                {showAllEquipment && (
                  <>
                    <div className="equip-filter-bar">
                  <div className="seg-control" role="tablist" aria-label="Filter assigned equipment">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={equipFilter === 'all'}
                      className={`seg-btn${equipFilter === 'all' ? ' active' : ''}`}
                      onClick={() => setEquipFilter('all')}
                    >
                      All ({order.assignedBins.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={equipFilter === 'standard'}
                      className={`seg-btn${equipFilter === 'standard' ? ' active' : ''}`}
                      onClick={() => setEquipFilter('standard')}
                    >
                      Totes ({assignedBreakdown.standard.length})
                    </button>
                    {assignedBreakdown.donation.length > 0 && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={equipFilter === 'donation'}
                        className={`seg-btn${equipFilter === 'donation' ? ' active' : ''}`}
                        onClick={() => setEquipFilter('donation')}
                      >
                        Donation ({assignedBreakdown.donation.length})
                      </button>
                    )}
                    {assignedBreakdown.dolly.length > 0 && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={equipFilter === 'dolly'}
                        className={`seg-btn${equipFilter === 'dolly' ? ' active' : ''}`}
                        onClick={() => setEquipFilter('dolly')}
                      >
                        Dollies ({assignedBreakdown.dolly.length})
                      </button>
                    )}
                  </div>

                  <input
                    type="search"
                    className="equip-jump-input"
                    enterKeyHint="search"
                    placeholder="Jump to ID (e.g. BIN-042)..."
                    value={equipQuery}
                    onChange={(e) => setEquipQuery(e.target.value)}
                  />
                </div>

                {filteredAssignedCodes.length === 0 ? (
                  <p className="field-hint" style={{ padding: '14px 0' }}>
                    No assigned ID matches “{equipQuery}”.
                  </p>
                ) : assignedStacks.length === 1 ? (
                  <div className="assigned-bin-grid">
                    {assignedStacks[0].codes.map((code) => {
                      const item = binsByCode.get(code)
                      return (
                        <Link
                          key={code}
                          to="/admin/bins/$binId"
                          params={{ binId: code }}
                          className="assigned-bin-chip"
                        >
                          <span className="mono-val">{code}</span>
                          {item && (
                            <span
                              className={`chip-dot dot-status-${item.status}`}
                              title={getBinStatusLabel(item.status)}
                            />
                          )}
                        </Link>
                      )
                    })}
                  </div>
                ) : (
                  <div className="room-accordion-stack">
                    {assignedStacks.map((stack) => {
                      const isOpen = equipQuery.trim()
                        ? true
                        : Boolean(expandedStacks[stack.id])
                      return (
                        <section
                          key={stack.id}
                          className={`room-accordion${isOpen ? ' is-open' : ''}`}
                        >
                          <button
                            type="button"
                            className="room-accordion-head"
                            aria-expanded={isOpen}
                            onClick={() => toggleStack(stack.id)}
                          >
                            <div className="room-accordion-left">
                              <span className="room-chevron" aria-hidden="true">
                                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M6 4l4 4-4 4" />
                                </svg>
                              </span>
                              <div>
                                <strong>
                                  {stack.label} · <span className="mono-val">{stack.rangeLabel}</span>
                                </strong>
                                <span className="room-accordion-sub">
                                  {stack.codes.length}{' '}
                                  {stack.codes.length === 1 ? 'item' : 'items'}
                                </span>
                              </div>
                            </div>
                            <span className="status-chip status-out">
                              {stack.codes.length} tracked
                            </span>
                          </button>

                          {isOpen && (
                            <div className="assigned-bin-grid stack-inner-grid">
                              {stack.codes.map((code) => {
                                const item = binsByCode.get(code)
                                return (
                                  <Link
                                    key={code}
                                    to="/admin/bins/$binId"
                                    params={{ binId: code }}
                                    className="assigned-bin-chip"
                                  >
                                    <span className="mono-val">{code}</span>
                                    {item && (
                                      <span
                                        className={`chip-dot dot-status-${item.status}`}
                                        title={getBinStatusLabel(item.status)}
                                      />
                                    )}
                                  </Link>
                                )
                              })}
                            </div>
                          )}
                        </section>
                      )
                    })}
                  </div>
                )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  )
}
