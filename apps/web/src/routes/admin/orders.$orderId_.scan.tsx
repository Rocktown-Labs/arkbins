import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { AdminShell } from '../../components/AdminShell'
import { QrCameraScanner } from '../../components/QrCameraScanner'
import {
  INITIAL_ADMIN_STATE,
  clearScanDraft,
  confirmDeliveryInState,
  dispatchOrderInState,
  formatBinCode,
  getActiveOperator,
  getOrderDonationCount,
  getOrderTotalPieces,
  loadAdminState,
  loadScanDraft,
  parseScannedCode,
  returnOrderInState,
  saveAdminState,
  saveScanDraft,
  setActiveOperatorInState,
  setDemoToolsEnabledInState,
  type AdminBinKind,
  type AdminState,
} from '../../lib/admin-store'
import { compressCodeList } from '../../lib/bin-ranges'

export const Route = createFileRoute('/admin/orders/$orderId_/scan')({
  head: ({ params }) => ({
    meta: [{ title: `Scan ${params.orderId.toUpperCase()} — ArkBins Admin` }],
  }),
  component: AdminOrderScanPage,
})

function AdminOrderScanPage() {
  const { orderId } = Route.useParams()
  const normalizedRef = orderId.trim().toUpperCase()
  const navigate = useNavigate()

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const [scanInput, setScanInput] = useState('')

  // Working scan sets per stage (persisted in localStorage across reload)
  const [scannedCodes, setScannedCodes] = useState<string[]>([])
  const [damagedCodes, setDamagedCodes] = useState<string[]>([])
  const [cleaningCodes, setCleaningCodes] = useState<string[]>([])
  const [donatedCodes, setDonatedCodes] = useState<string[]>([])
  const [missingCodes, setMissingCodes] = useState<string[]>([])
  const [manuallyAccepted, setManuallyAccepted] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(false)
  const [confirmBypass, setConfirmBypass] = useState<null | 'fill' | 'skip-truck' | 'checkin-all' | 'close-missing'>(null)
  const [dropoffHandoff, setDropoffHandoff] = useState<'porch' | 'customer'>('porch')
  const [proofNote, setProofNote] = useState('')
  const [proofPhoto, setProofPhoto] = useState<string | null>(null)
  const [showAllScanned, setShowAllScanned] = useState(false)
  const [pendingFilter, setPendingFilter] = useState('')
  const draftLoadedKeyRef = useRef<string | null>(null)

  const activeOperator = useMemo(() => getActiveOperator(state), [state])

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

  const binsByCode = useMemo(
    () => new Map(state.bins.map((b) => [b.code, b])),
    [state.bins],
  )

  const availableByKind = useMemo(() => {
    const alreadyPicked = new Set(scannedCodes)
    const standard = state.bins
      .filter((b) => b.kind === 'standard' && b.status === 'available' && !alreadyPicked.has(b.code))
      .sort((a, b) => a.seq - b.seq)
    const donation = state.bins
      .filter((b) => b.kind === 'donation' && b.status === 'available' && !alreadyPicked.has(b.code))
      .sort((a, b) => a.seq - b.seq)
    const dolly = state.bins
      .filter((b) => b.kind === 'dolly' && b.status === 'available' && !alreadyPicked.has(b.code))
      .sort((a, b) => a.seq - b.seq)
    return { standard, donation, dolly }
  }, [state.bins, scannedCodes])

  const mode: 'pick' | 'deliver' | 'return' | 'done' = !order
    ? 'done'
    : order.status === 'scheduled'
      ? 'pick'
      : order.status === 'loaded'
        ? 'deliver'
        : order.status === 'out'
          ? 'return'
          : 'done'

  useEffect(() => {
    if (!hydrated || !order || mode === 'done') return
    const key = `${order.reference}:${mode}`
    if (draftLoadedKeyRef.current === key) return
    draftLoadedKeyRef.current = key
    const draft = loadScanDraft(order.reference, mode)
    if (draft && (draft.scannedCodes.length > 0 || draft.donatedCodes.length > 0 || draft.proofNote)) {
      setScannedCodes(draft.scannedCodes)
      setDamagedCodes(draft.damagedCodes)
      setCleaningCodes(draft.cleaningCodes)
      setDonatedCodes(draft.donatedCodes)
      setMissingCodes(draft.missingCodes)
      setManuallyAccepted(Boolean(draft.manuallyAccepted))
      if (draft.dropoffHandoff) setDropoffHandoff(draft.dropoffHandoff)
      if (draft.proofNote) setProofNote(draft.proofNote)
      if (draft.proofPhoto) setProofPhoto(draft.proofPhoto)
      setRestoredDraft(true)
    } else {
      setScannedCodes([])
      setDamagedCodes([])
      setCleaningCodes([])
      setDonatedCodes([])
      setMissingCodes([])
      setManuallyAccepted(false)
      setRestoredDraft(false)
    }
  }, [hydrated, order, mode])

  useEffect(() => {
    if (!hydrated || !order || mode === 'done') return
    const key = `${order.reference}:${mode}`
    if (draftLoadedKeyRef.current !== key) return
    saveScanDraft(order.reference, mode, {
      scannedCodes,
      damagedCodes,
      cleaningCodes,
      donatedCodes,
      missingCodes,
      dropoffHandoff,
      proofNote,
      proofPhoto,
      manuallyAccepted,
      updatedAt: new Date().toISOString(),
    })
  }, [
    hydrated,
    order,
    mode,
    scannedCodes,
    damagedCodes,
    cleaningCodes,
    donatedCodes,
    missingCodes,
    dropoffHandoff,
    proofNote,
    proofPhoto,
    manuallyAccepted,
  ])

  const scannedCounts = useMemo(() => {
    let standard = 0
    let donation = 0
    let dolly = 0
    for (const code of scannedCodes) {
      if (code.startsWith('DON-')) donation += 1
      else if (code.startsWith('DLY-')) dolly += 1
      else standard += 1
    }
    return { standard, donation, dolly }
  }, [scannedCodes])

  function flashToast(msg: string) {
    setToast(msg)
    setScanError(null)
    window.setTimeout(() => setToast(null), 3500)
  }

  function handleScanCode(raw: string) {
    if (!order) return
    setScanError(null)
    const code = parseScannedCode(raw)
    if (!code) {
      setScanError(`Could not read “${raw}”. Scan a QR sticker or type e.g. BIN-145.`)
      return
    }

    const bin = binsByCode.get(code)
    if (!bin) {
      setScanError(`${code} is not in your inventory yet.`)
      return
    }

    if (scannedCodes.includes(code)) {
      setScanError(`${code} is already scanned in this session.`)
      return
    }

    if (mode === 'pick') {
      if (bin.status === 'printed') {
        setScanError(`${code} is still an unactivated sticker on the roll. Activate it first.`)
        return
      }
      if (bin.status !== 'available') {
        setScanError(
          `${code} is not available in warehouse (currently ${bin.status}${bin.orderRef ? ` on ${bin.orderRef}` : ''}).`,
        )
        return
      }
      setScannedCodes((prev) => [code, ...prev])
      flashToast(`Scanned ${code} onto truck for ${order.reference}.`)
      return
    }

    if (mode === 'deliver' || mode === 'return') {
      if (!order.assignedBins.includes(code)) {
        setScanError(`${code} is not assigned to Order ${order.reference}.`)
        return
      }
      setScannedCodes((prev) => [code, ...prev])
      flashToast(
        mode === 'deliver'
          ? `Verified ${code} at drop-off.`
          : `Checked ${code} back into warehouse.`,
      )
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!scanInput.trim()) return
    handleScanCode(scanInput)
    setScanInput('')
    inputRef.current?.focus()
  }

  function handleQuickPick(kind: AdminBinKind, count: number) {
    if (!order || mode !== 'pick') return
    setScanError(null)
    const donationNeeded = getOrderDonationCount(order)
    const targetNeeded =
      kind === 'standard'
        ? Math.max(0, order.binsRequested - scannedCounts.standard)
        : kind === 'donation'
          ? Math.max(0, donationNeeded - scannedCounts.donation)
          : Math.max(0, order.dolliesRequested - scannedCounts.dolly)

    const take = Math.min(count, targetNeeded > 0 ? targetNeeded : count)
    const pool = availableByKind[kind].slice(0, take)
    if (pool.length === 0) {
      setScanError(`No more available ${kind} items in warehouse.`)
      return
    }
    const codes = pool.map((b) => b.code)
    setScannedCodes((prev) => [...codes.slice().reverse(), ...prev])
    flashToast(
      codes.length === 1
        ? `Scanned ${codes[0]} onto truck.`
        : `Scanned ${codes.length} items (${codes[0]} – ${codes[codes.length - 1]}) onto truck.`,
    )
  }

  function handleFillRemainingPick() {
    if (!order || mode !== 'pick') return
    setScanError(null)
    const needStd = Math.max(0, order.binsRequested - scannedCounts.standard)
    const needDon = Math.max(0, getOrderDonationCount(order) - scannedCounts.donation)
    const needDly = Math.max(0, order.dolliesRequested - scannedCounts.dolly)

    const picked = [
      ...availableByKind.standard.slice(0, needStd).map((b) => b.code),
      ...availableByKind.donation.slice(0, needDon).map((b) => b.code),
      ...availableByKind.dolly.slice(0, needDly).map((b) => b.code),
    ]
    if (picked.length === 0) {
      flashToast('All required items are already scanned.')
      return
    }
    setManuallyAccepted(true)
    setConfirmBypass(null)
    setScannedCodes((prev) => [...picked.slice().reverse(), ...prev])
    flashToast(`Manually assigned remaining ${picked.length} items (logged as manual).`)
  }

  function handleScanAllRemainingAssigned() {
    if (!order) return
    const missing = order.assignedBins.filter((c) => !scannedCodes.includes(c))
    if (missing.length === 0) return
    setManuallyAccepted(true)
    setConfirmBypass(null)
    setScannedCodes((prev) => [...missing.slice().reverse(), ...prev])
    // Default red donation bins to "Donated / left with customer" on bulk return check-in
    const donationToMark = missing.filter((c) => c.startsWith('DON-'))
    if (mode === 'return' && donationToMark.length > 0) {
      setDonatedCodes((prev) => Array.from(new Set([...prev, ...donationToMark])))
    }
    flashToast(
      mode === 'deliver'
        ? `Manually verified all ${order.assignedBins.length} items.`
        : `Manually checked in all ${order.assignedBins.length} items.`,
    )
  }

  function handleRemoveFromSession(code: string) {
    setScannedCodes((prev) => prev.filter((c) => c !== code))
    setDamagedCodes((prev) => prev.filter((c) => c !== code))
    setCleaningCodes((prev) => prev.filter((c) => c !== code))
    setDonatedCodes((prev) => prev.filter((c) => c !== code))
  }

  type ReturnOutcome = 'ok' | 'cleaning' | 'damaged' | 'donated'

  function getReturnOutcome(code: string): ReturnOutcome {
    if (donatedCodes.includes(code)) return 'donated'
    if (damagedCodes.includes(code)) return 'damaged'
    if (cleaningCodes.includes(code)) return 'cleaning'
    return 'ok'
  }

  function handleSetReturnOutcome(code: string, outcome: ReturnOutcome) {
    setDamagedCodes((prev) => (outcome === 'damaged' ? Array.from(new Set([...prev, code])) : prev.filter((c) => c !== code)))
    setCleaningCodes((prev) => (outcome === 'cleaning' ? Array.from(new Set([...prev, code])) : prev.filter((c) => c !== code)))
    setDonatedCodes((prev) => (outcome === 'donated' ? Array.from(new Set([...prev, code])) : prev.filter((c) => c !== code)))
  }

  function handleCommitPick(targetStatus: 'loaded' | 'out', isBypass = false) {
    if (!order || scannedCodes.length === 0) return
    const next = dispatchOrderInState(state, order.reference, scannedCodes, targetStatus, {
      manuallyAccepted: manuallyAccepted || isBypass,
    })
    clearScanDraft(order.reference, 'pick')
    setState(next)
    saveAdminState(next)
    void navigate({ to: '/admin/orders/$orderId', params: { orderId: order.reference } })
  }

  function handlePhotoUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofPhoto(reader.result)
        flashToast('Drop-off photo attached.')
      }
    }
    reader.readAsDataURL(file)
  }

  function handleAttachDemoPhoto() {
    if (!order) return
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260" width="420" height="260">
      <rect width="420" height="260" fill="#EAE4D8"/>
      <rect x="0" y="182" width="420" height="78" fill="#C9BEAA"/>
      <rect x="40" y="34" width="136" height="156" rx="6" fill="#D8D0C0" stroke="#B7AD9B" stroke-width="2"/>
      <rect x="218" y="84" width="110" height="32" rx="5" fill="#1F2422"/>
      <rect x="214" y="79" width="118" height="10" rx="3" fill="#2A5B4B"/>
      <rect x="218" y="120" width="110" height="32" rx="5" fill="#1F2422"/>
      <rect x="214" y="115" width="118" height="10" rx="3" fill="#2A5B4B"/>
      <rect x="218" y="156" width="110" height="32" rx="5" fill="#1F2422"/>
      <rect x="214" y="151" width="118" height="10" rx="3" fill="#C43B2B"/>
      <rect x="208" y="188" width="130" height="10" rx="3" fill="#103F36"/>
      <rect x="16" y="16" width="188" height="30" rx="6" fill="#103F36" fill-opacity="0.9"/>
      <text x="28" y="36" font-family="monospace" font-size="12" font-weight="700" fill="#FFF7E8">PORCH PROOF · ${order.reference}</text>
    </svg>`
    setProofPhoto(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
    flashToast('Attached porch drop-off photo.')
  }

  function handleCommitDelivery() {
    if (!order) return
    const anchor = scannedCodes[0]
    const handoffLabel =
      dropoffHandoff === 'porch'
        ? `Porch / garage drop-off${proofPhoto ? ' (photo attached)' : ''}`
        : `Handed to ${order.customerName} (received confirmed)`
    const anchorPart = anchor ? ` · Anchor scan ${anchor}` : ''
    const extraNote = proofNote.trim() ? ` · ${proofNote.trim()}` : ''
    const fullProof = `${handoffLabel}${anchorPart}${extraNote}`
    const next = confirmDeliveryInState(
      state,
      order.reference,
      order.assignedBins,
      fullProof,
      proofPhoto ?? undefined,
      { manuallyAccepted: manuallyAccepted || scannedCodes.length === 0 },
    )
    clearScanDraft(order.reference, 'deliver')
    setState(next)
    saveAdminState(next)
    void navigate({ to: '/admin/orders/$orderId', params: { orderId: order.reference } })
  }

  function handleCommitReturn(markUnreturnedMissing = false) {
    if (!order) return
    const unreturned = order.assignedBins.filter((c) => !scannedCodes.includes(c))
    const finalMissing = markUnreturnedMissing ? Array.from(new Set([...missingCodes, ...unreturned])) : missingCodes
    if (scannedCodes.length === 0 && finalMissing.length === 0) return
    const next = returnOrderInState(state, order.reference, scannedCodes, damagedCodes, {
      cleaningCodes,
      donatedCodes,
      missingCodes: finalMissing,
      manuallyAccepted,
      closeOutOrder: markUnreturnedMissing || unreturned.length === 0,
    })
    clearScanDraft(order.reference, 'return')
    setState(next)
    saveAdminState(next)
    void navigate({ to: '/admin/orders/$orderId', params: { orderId: order.reference } })
  }

  const activeOrdersCount = state.orders.filter((o) => o.status !== 'returned').length
  const activeItemsCount = state.bins.filter((b) => b.status !== 'printed' && b.status !== 'retired').length
  const nextStdCode = formatBinCode('standard', state.nextStandardSeq)

  const donationRequired = order ? getOrderDonationCount(order) : 0
  const totalRequired = order ? getOrderTotalPieces(order) : 0
  const totalAssigned = order ? order.assignedBins.length : 0
  const pendingAssigned = order
    ? order.assignedBins.filter((code) => !scannedCodes.includes(code))
    : []

  const earlyDateNotice = useMemo(() => {
    if (!order) return null
    const targetStr = mode === 'deliver' ? order.deliveryDate : mode === 'return' ? order.pickupDate : null
    if (!targetStr) return null
    const parsed = Date.parse(targetStr.replace(/\s*\(.+\)$/, ''))
    if (Number.isNaN(parsed)) return null
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (parsed > today.getTime()) {
      return mode === 'deliver'
        ? `Scheduled delivery is ${order.deliveryDate} — confirming drop-off early.`
        : `Scheduled pickup is ${order.pickupDate} — checking in return early.`
    }
    return null
  }, [order, mode])
  const scannedRanges = useMemo(() => compressCodeList(scannedCodes), [scannedCodes])
  const pendingRanges = useMemo(() => compressCodeList(pendingAssigned), [pendingAssigned])
  const filteredPending = useMemo(() => {
    const q = pendingFilter.trim().toLowerCase()
    if (!q) return pendingAssigned
    return pendingAssigned.filter((code) => code.toLowerCase().includes(q))
  }, [pendingAssigned, pendingFilter])
  const visibleScannedCodes = showAllScanned ? scannedCodes : scannedCodes.slice(0, 16)

  return (
    <AdminShell
      activeTab="orders"
      breadcrumb={
        <>
          Admin /{' '}
          <Link to="/admin" search={{ tab: 'orders' }} className="breadcrumb-link">
            Orders
          </Link>{' '}
          /{' '}
          <Link
            to="/admin/orders/$orderId"
            params={{ orderId: normalizedRef }}
            className="breadcrumb-link mono-val"
          >
            {normalizedRef}
          </Link>{' '}
          / <strong>Scan</strong>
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
      primaryScanOrderRef={order?.reference}
    >
      {!order ? (
        <div className="admin-panel">
          <h2>Order {normalizedRef} not found</h2>
          <Link to="/admin" search={{ tab: 'orders' }} className="btn btn-primary">
            ← Back to Orders
          </Link>
        </div>
      ) : mode === 'done' ? (
        <div className="admin-panel">
          <h2>Order {order.reference} is already returned</h2>
          <p className="field-hint" style={{ margin: '8px 0 18px' }}>
            All equipment from {order.customerName}&apos;s move has been checked back into the warehouse.
          </p>
          <Link
            to="/admin/orders/$orderId"
            params={{ orderId: order.reference }}
            className="btn btn-primary"
          >
            ← View Order Summary
          </Link>
        </div>
      ) : (
        <div className="admin-stack">
          <div className="item-detail-topbar">
            <Link
              to="/admin/orders/$orderId"
              params={{ orderId: order.reference }}
              className="back-link"
            >
              ← Back to Order {order.reference}
            </Link>
            <span className={`status-chip status-${order.status}`}>
              {mode === 'pick'
                ? 'Step 1: Warehouse Pick & Load'
                : mode === 'deliver'
                  ? 'Step 2: Customer Drop-Off Scan'
                  : 'Step 3: Pickup Return Check-In'}
            </span>
          </div>

          <div className="admin-page-head">
            <h1>
              {mode === 'pick'
                ? `Pick & Load · ${order.reference}`
                : mode === 'deliver'
                  ? `Confirm Drop-Off · ${order.reference}`
                  : `Check In Return · ${order.reference}`}
            </h1>
            <p>
              <strong>{order.customerName}</strong> · {order.deliveryAddress ?? order.city} ·{' '}
              {order.packageName}
            </p>
          </div>

          {mode === 'pick' ? (
            <div className="scan-progress-grid">
              <div className="scan-progress-card">
                <div className="scan-progress-head">
                  <span>27-Gal Moving Totes</span>
                  <strong className="mono-val">
                    {scannedCounts.standard} / {order.binsRequested}
                  </strong>
                </div>
                <div className="entity-progress-track">
                  <div
                    className="entity-progress-fill"
                    style={{
                      width: `${Math.min(100, Math.round((scannedCounts.standard / Math.max(1, order.binsRequested)) * 100))}%`,
                    }}
                  />
                </div>
                <small>{availableByKind.standard.length} available in warehouse</small>
              </div>

              {order.includeDonationBin && (
                <div className="scan-progress-card">
                  <div className="scan-progress-head">
                    <span>Red Donation Tote</span>
                    <strong className="mono-val">{scannedCounts.donation} / 1</strong>
                  </div>
                  <div className="entity-progress-track">
                    <div
                      className="entity-progress-fill"
                      style={{ width: `${scannedCounts.donation >= 1 ? 100 : 0}%` }}
                    />
                  </div>
                  <small>{availableByKind.donation.length} available in warehouse</small>
                </div>
              )}

              <div className="scan-progress-card">
                <div className="scan-progress-head">
                  <span>Rolling Dollies</span>
                  <strong className="mono-val">
                    {scannedCounts.dolly} / {order.dolliesRequested}
                  </strong>
                </div>
                <div className="entity-progress-track">
                  <div
                    className="entity-progress-fill"
                    style={{
                      width: `${Math.min(100, Math.round((scannedCounts.dolly / Math.max(1, order.dolliesRequested)) * 100))}%`,
                    }}
                  />
                </div>
                <small>{availableByKind.dolly.length} available in warehouse</small>
              </div>
            </div>
          ) : mode === 'deliver' ? (
            <div className="scan-progress-card">
              <div className="scan-progress-head">
                <span>Fast Drop-Off Check (Already Loaded on Truck)</span>
                <strong className="mono-val">
                  {scannedCodes.length > 0 ? 'Anchor Verified ✓' : `${totalAssigned} items on truck`}
                </strong>
              </div>
              <div className="entity-progress-track">
                <div
                  className="entity-progress-fill"
                  style={{ width: scannedCodes.length > 0 ? '100%' : '50%' }}
                />
              </div>
              <small>
                {scannedCodes.length > 0
                  ? `Scanned ${scannedCodes[0]} — confirmed right stack for ${order.customerName} (${totalAssigned} items). No need to re-scan all ${totalAssigned}.`
                  : `Scan any 1 tote in the stack to verify the right order, choose handoff type, and complete drop-off.`}
              </small>
            </div>
          ) : (
            <div className="scan-progress-card">
              <div className="scan-progress-head">
                <span>Checked Back Into Warehouse</span>
                <strong className="mono-val">
                  {scannedCodes.length} / {totalAssigned} items
                </strong>
              </div>
              <div className="entity-progress-track">
                <div
                  className="entity-progress-fill"
                  style={{
                    width: `${Math.min(100, Math.round((scannedCodes.length / Math.max(1, totalAssigned)) * 100))}%`,
                  }}
                />
              </div>
              <small>
                {pendingAssigned.length === 0
                  ? 'Every item accounted for.'
                  : `${pendingAssigned.length} ${pendingAssigned.length === 1 ? 'item' : 'items'} still left to scan.`}
              </small>
            </div>
          )}

          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>Scan Tote QR Stickers</h2>
                <p>
                  {mode === 'pick'
                    ? 'Point your phone camera at each tote sticker as you load it onto the truck, or use a Bluetooth scanner / 1-tap buttons below.'
                    : mode === 'deliver'
                      ? 'Scan just 1 tote from the stack with your camera to confirm it belongs to this order, pick how you handed it off, and finish.'
                      : 'Scan every tote with your camera as you pick it up. Flag any cracked tote right here so it routes straight to Warranty.'}
                </p>
              </div>
            </div>

            <QrCameraScanner
              title={
                mode === 'pick'
                  ? `Camera · Pick & Load (${order.reference})`
                  : mode === 'deliver'
                    ? `Camera · Anchor Scan (${order.reference})`
                    : `Camera · Return Check-In (${order.reference})`
              }
              subtitle="Auto-detects ArkBins QR stickers with beep + vibration confirmation."
              onScan={(raw) => handleScanCode(raw)}
            />

            <div className="manual-scan-divider">
              <span>or use Bluetooth scanner / manual code entry</span>
            </div>

            <form className="rapid-scan-form" onSubmit={handleFormSubmit}>
              <label htmlFor="order-scan-input" className="visually-hidden">
                Scan QR code or type bin ID
              </label>
              <input
                ref={inputRef}
                id="order-scan-input"
                type="text"
                className="rapid-scan-input"
                autoFocus
                placeholder="Focus & scan QR sticker (e.g. BIN-145, DON-004, DLY-015)..."
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Scan
              </button>
            </form>

            {scanError && <p className="field-error" style={{ marginTop: 10 }}>{scanError}</p>}

            <div className="quick-beep-row">
              <span className="quick-beep-label">Quick 1-tap scan:</span>
              {mode === 'pick' ? (
                <>
                  <button
                    type="button"
                    className="quick-beep-btn"
                    onClick={() => handleQuickPick('standard', 1)}
                  >
                    +1 Next Tote
                  </button>
                  <button
                    type="button"
                    className="quick-beep-btn"
                    onClick={() => handleQuickPick('standard', 10)}
                  >
                    +10 Stack
                  </button>
                  {donationRequired > 0 && (
                    <button
                      type="button"
                      className="quick-beep-btn"
                      onClick={() => handleQuickPick('donation', 1)}
                    >
                      +1 Donation Tote
                    </button>
                  )}
                  <button
                    type="button"
                    className="quick-beep-btn"
                    onClick={() => handleQuickPick('dolly', 1)}
                  >
                    +1 Dolly
                  </button>
                  {confirmBypass === 'fill' ? (
                    <>
                      <button
                        type="button"
                        className="quick-beep-btn is-confirm-danger"
                        onClick={handleFillRemainingPick}
                      >
                        Confirm manual fill ({Math.max(0, totalRequired - scannedCodes.length)})
                      </button>
                      <button
                        type="button"
                        className="quick-beep-btn"
                        onClick={() => setConfirmBypass(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="quick-beep-btn primary-tint"
                      onClick={() => setConfirmBypass('fill')}
                      disabled={totalRequired - scannedCodes.length <= 0}
                    >
                      Fill Remaining ({Math.max(0, totalRequired - scannedCodes.length)})
                    </button>
                  )}
                </>
              ) : mode === 'deliver' ? (
                <>
                  {pendingAssigned[0] && (
                    <button
                      type="button"
                      className="quick-beep-btn primary-tint"
                      onClick={() => handleScanCode(pendingAssigned[0])}
                    >
                      Scan Anchor ({pendingAssigned[0]})
                    </button>
                  )}
                </>
              ) : (
                <>
                  {pendingAssigned[0] && (
                    <button
                      type="button"
                      className="quick-beep-btn"
                      onClick={() => handleScanCode(pendingAssigned[0])}
                    >
                      +1 Scan Next ({pendingAssigned[0]})
                    </button>
                  )}
                  {confirmBypass === 'checkin-all' ? (
                    <>
                      <button
                        type="button"
                        className="quick-beep-btn is-confirm-danger"
                        onClick={handleScanAllRemainingAssigned}
                      >
                        Confirm manual check-in ({pendingAssigned.length})
                      </button>
                      <button
                        type="button"
                        className="quick-beep-btn"
                        onClick={() => setConfirmBypass(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="quick-beep-btn primary-tint"
                      onClick={() => setConfirmBypass('checkin-all')}
                      disabled={pendingAssigned.length === 0}
                    >
                      Check In All Remaining ({pendingAssigned.length})
                    </button>
                  )}
                </>
              )}
            </div>

            {(restoredDraft || earlyDateNotice) && (
              <div className="ops-scan-banners">
                {restoredDraft && (
                  <div className="ops-info-banner">
                    Resumed saved scan session ({scannedCodes.length} scanned).
                  </div>
                )}
                {earlyDateNotice && (
                  <div className="ops-warn-banner">{earlyDateNotice}</div>
                )}
              </div>
            )}

            {mode === 'deliver' && (
              <div className="dropoff-proof-grid">
                <div className="dropoff-mode-row" role="radiogroup" aria-label="Drop-off handoff">
                  <button
                    type="button"
                    className={`dropoff-mode-btn${dropoffHandoff === 'porch' ? ' active' : ''}`}
                    onClick={() => setDropoffHandoff('porch')}
                  >
                    <strong>Porch / Garage Drop-Off</strong>
                    <span>Contactless · snap drop-off photo</span>
                  </button>
                  <button
                    type="button"
                    className={`dropoff-mode-btn${dropoffHandoff === 'customer' ? ' active' : ''}`}
                    onClick={() => setDropoffHandoff('customer')}
                  >
                    <strong>Handed to Customer</strong>
                    <span>Met {order.customerName} at door</span>
                  </button>
                </div>

                <div className="dropoff-photo-box">
                  <div className="dropoff-photo-controls">
                    <label className="btn btn-outline-clean btn-sm" style={{ cursor: 'pointer' }}>
                      Take / Upload Porch Photo
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={handlePhotoUpload}
                      />
                    </label>
                    {state.demoToolsEnabled && (
                      <button
                        type="button"
                        className="quick-beep-btn"
                        onClick={handleAttachDemoPhoto}
                      >
                        Demo Porch Photo
                      </button>
                    )}
                    {proofPhoto && (
                      <button
                        type="button"
                        className="ledger-link-btn"
                        onClick={() => setProofPhoto(null)}
                      >
                        Remove photo
                      </button>
                    )}
                  </div>
                  {proofPhoto && (
                    <img
                      src={proofPhoto}
                      alt="Porch drop-off proof"
                      className="dropoff-photo-thumb"
                    />
                  )}
                </div>

                <div className="field-group">
                  <label htmlFor="delivery-proof-note">
                    Drop-off note (optional)
                  </label>
                  <input
                    id="delivery-proof-note"
                    type="text"
                    value={proofNote}
                    onChange={(e) => setProofNote(e.target.value)}
                    placeholder="e.g. Stacked on covered porch, texted customer"
                  />
                </div>
              </div>
            )}

            <div className="scan-commit-bar is-sticky-scan-bar">
              {mode === 'pick' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={scannedCodes.length === 0}
                    onClick={() => handleCommitPick('loaded')}
                  >
                    Confirm Loaded ({scannedCodes.length}/{totalRequired}) →
                  </button>
                  {confirmBypass === 'skip-truck' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-outline-clean is-confirm-danger"
                        onClick={() => handleCommitPick('out', true)}
                      >
                        Confirm Skip Truck &amp; Deliver
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-clean"
                        onClick={() => setConfirmBypass(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline-clean"
                      disabled={scannedCodes.length === 0}
                      onClick={() => setConfirmBypass('skip-truck')}
                    >
                      Skip Truck &amp; Mark Delivered
                    </button>
                  )}
                </>
              )}

              {mode === 'deliver' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCommitDelivery}
                >
                  Complete Drop-Off ({totalAssigned} pcs) →
                </button>
              )}

              {mode === 'return' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={scannedCodes.length === 0}
                    onClick={() => handleCommitReturn(false)}
                  >
                    {pendingAssigned.length === 0
                      ? `Complete Return (${scannedCodes.length} pcs) →`
                      : `Save Partial (${scannedCodes.length}/${totalAssigned})`}
                  </button>
                  {pendingAssigned.length > 0 && scannedCodes.length > 0 && (
                    confirmBypass === 'close-missing' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline-clean is-confirm-danger"
                          onClick={() => handleCommitReturn(true)}
                        >
                          Confirm {pendingAssigned.length} Missing &amp; Close
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-clean"
                          onClick={() => setConfirmBypass(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline-clean"
                        onClick={() => setConfirmBypass('close-missing')}
                      >
                        Flag {pendingAssigned.length} Missing &amp; Close
                      </button>
                    )
                  )}
                </>
              )}
            </div>
          </div>

          <div className="admin-intake-grid">
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>Scanned This Session ({scannedCodes.length})</h2>
                  <p>
                    {mode === 'return'
                      ? 'Tap “Damage” on any cracked tote to send it straight to Warranty instead of Available.'
                      : 'Compressed into ranges automatically. Tap × to remove a mistaken scan.'}
                  </p>
                </div>
                {scannedCodes.length > 16 && (
                  <button
                    type="button"
                    className="login-mode-link"
                    onClick={() => setShowAllScanned((v) => !v)}
                  >
                    {showAllScanned ? 'Show recent 16' : `Show all ${scannedCodes.length}`}
                  </button>
                )}
              </div>

              {scannedCodes.length === 0 ? (
                <p className="field-hint">Nothing scanned yet.</p>
              ) : (
                <>
                  {scannedRanges.length > 0 && (
                    <div className="compact-range-pills" aria-label="Scanned code ranges">
                      {scannedRanges.map((r) => (
                        <span key={r.startCode} className="compact-range-pill mono-val">
                          {r.label} ({r.count})
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="session-feed-list bounded-scroll-list">
                    {visibleScannedCodes.map((code) => {
                      const outcome = getReturnOutcome(code)
                      const isDonation = code.startsWith('DON-')
                      return (
                        <div
                          key={code}
                          className={`scan-item-pill${outcome === 'damaged' ? ' is-damaged' : ''}${outcome === 'cleaning' ? ' is-cleaning' : ''}${outcome === 'donated' ? ' is-donated' : ''}`}
                        >
                          <span className="mono-val">{code}</span>
                          {mode === 'return' && (
                            <select
                              aria-label={`Return condition for ${code}`}
                              className="pill-outcome-select"
                              value={outcome}
                              onChange={(e) =>
                                handleSetReturnOutcome(code, e.target.value as ReturnOutcome)
                              }
                            >
                              <option value="ok">Restock OK</option>
                              <option value="cleaning">Cleaning</option>
                              <option value="damaged">Damaged</option>
                              {isDonation && <option value="donated">Donated / Left</option>}
                            </select>
                          )}
                          <button
                            type="button"
                            className="pill-remove-btn"
                            aria-label={`Remove ${code}`}
                            onClick={() => handleRemoveFromSession(code)}
                          >
                            ×
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>

            {mode !== 'pick' && (
              <div className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>Still Waiting ({pendingAssigned.length})</h2>
                    <p>Search or tap any item ID directly to mark it scanned in one tap.</p>
                  </div>
                </div>
                {pendingAssigned.length === 0 ? (
                  <p className="field-hint">All assigned items have been scanned!</p>
                ) : (
                  <>
                    {pendingRanges.length > 0 && (
                      <div className="compact-range-pills" aria-label="Remaining code ranges">
                        {pendingRanges.map((r) => (
                          <span key={r.startCode} className="compact-range-pill mono-val">
                            {r.label} ({r.count})
                          </span>
                        ))}
                      </div>
                    )}

                    {pendingAssigned.length > 12 && (
                      <input
                        type="search"
                        className="equip-jump-input"
                        style={{ width: '100%', marginBottom: 10 }}
                        enterKeyHint="search"
                        placeholder="Filter waiting IDs (e.g. BIN-084, DLY)..."
                        value={pendingFilter}
                        onChange={(e) => setPendingFilter(e.target.value)}
                      />
                    )}

                    <div className="session-feed-list bounded-scroll-list">
                      {filteredPending.map((code) => (
                        <button
                          key={code}
                          type="button"
                          className="pending-tap-pill"
                          onClick={() => handleScanCode(code)}
                        >
                          <span className="mono-val">{code}</span>
                          <span>+ Tap</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  )
}
