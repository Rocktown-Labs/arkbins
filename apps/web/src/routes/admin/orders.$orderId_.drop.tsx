import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { AdminShell } from '../../components/AdminShell'
import { QrCameraScanner } from '../../components/QrCameraScanner'
import { SlideToConfirm } from '../../components/SlideToConfirm'
import {
  INITIAL_ADMIN_STATE,
  confirmDeliveryInState,
  formatBinCode,
  getMapsHref,
  getShortTimestamp,
  loadAdminState,
  parseScannedCode,
  recordOrderFieldEventInState,
  saveAdminState,
  type AdminState,
} from '../../lib/admin-store'

export const Route = createFileRoute('/admin/orders/$orderId_/drop')({
  head: ({ params }) => ({
    meta: [{ title: `Drop-Off ${params.orderId.toUpperCase()} — ArkBins` }],
  }),
  component: FieldDropOffPage,
})

/** Number of totes the driver must scan to prove the stack belongs to this order. */
const VERIFY_COUNT = 2

function FieldDropOffPage() {
  const { orderId } = Route.useParams()
  const normalizedRef = orderId.trim().toUpperCase()
  const navigate = useNavigate()

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [verified, setVerified] = useState<string[]>([])
  const [contactless, setContactless] = useState(true)
  const [photo, setPhoto] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [scanInput, setScanInput] = useState('')
  const [scanError, setScanError] = useState<string | null>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setState(loadAdminState())
    setHydrated(true)
  }, [])

  const order = useMemo(
    () => state.orders.find((o) => o.reference.toUpperCase() === normalizedRef),
    [state.orders, normalizedRef],
  )

  const requiredScans = order ? Math.min(VERIFY_COUNT, order.assignedBins.length) : VERIFY_COUNT
  const scanDone = verified.length >= requiredScans
  const photoDone = !contactless || Boolean(photo)
  const canComplete = Boolean(order) && scanDone && photoDone && Boolean(order?.arrivedAt)

  function persistField(patch: { enRouteAt?: string; arrivedAt?: string }) {
    if (!order) return
    const next = recordOrderFieldEventInState(state, order.reference, patch)
    setState(next)
    saveAdminState(next)
  }

  function handleOnTheWay() {
    if (order?.enRouteAt) return
    persistField({ enRouteAt: getShortTimestamp() })
  }

  function handleArrive() {
    if (order?.arrivedAt) return
    persistField({ arrivedAt: getShortTimestamp() })
  }

  function handleScanCode(raw: string) {
    if (!order) return
    const code = parseScannedCode(raw)
    if (!code) {
      setScanError('That is not an ArkBins sticker code.')
      return
    }
    if (!order.assignedBins.includes(code)) {
      setScanError(`${code} is not on ${order.reference}.`)
      return
    }
    if (verified.includes(code)) {
      setScanError(`${code} is already scanned.`)
      return
    }
    setScanError(null)
    setVerified((prev) => [...prev, code])
    setScanInput('')
  }

  function handleManualSubmit() {
    if (!scanInput.trim()) return
    handleScanCode(scanInput)
    inputRef.current?.focus()
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhoto(reader.result)
    }
    reader.readAsDataURL(file)
  }

  function handleComplete() {
    if (!order || !canComplete) return
    const handoff = contactless
      ? `Contactless drop-off${photo ? ' (photo attached)' : ''}`
      : `Handed to ${order.customerName} (received confirmed)`
    const proof = [
      handoff,
      `Arrived ${order.arrivedAt}`,
      `Verified ${verified.join(', ')}`,
      note.trim() || null,
    ]
      .filter(Boolean)
      .join(' · ')
    const next = confirmDeliveryInState(
      state,
      order.reference,
      order.assignedBins,
      proof,
      photo ?? undefined,
      { manuallyAccepted: false },
    )
    setState(next)
    saveAdminState(next)
    void navigate({ to: '/admin/orders/$orderId', params: { orderId: order.reference } })
  }

  const shellProps = {
    activeTab: 'orders' as const,
    nextBinCode: formatBinCode('standard', state.nextStandardSeq),
    activeOrdersCount: state.orders.filter((o) => o.status !== 'returned').length,
    totalInventoryCount: state.bins.filter((b) => b.status !== 'printed' && b.status !== 'retired').length,
  }

  if (!hydrated) {
    return (
      <AdminShell {...shellProps} breadcrumb={<>Admin / Orders / {normalizedRef}</>}>
        <p className="field-hint">Loading order…</p>
      </AdminShell>
    )
  }

  if (!order) {
    return (
      <AdminShell {...shellProps} breadcrumb={<>Admin / Orders / {normalizedRef}</>}>
        <div className="admin-panel">
          <h2>Order not found</h2>
          <Link to="/admin" search={{ tab: 'orders' }} className="btn btn-outline-clean">
            ← Back to Orders
          </Link>
        </div>
      </AdminShell>
    )
  }

  if (order.status === 'out' || order.status === 'returned') {
    return (
      <AdminShell {...shellProps} breadcrumb={<>Admin / Orders / {order.reference}</>}>
        <div className="admin-panel">
          <h2>Drop-off already recorded</h2>
          <p className="field-hint">
            {order.reference} was delivered {order.deliveredAt ?? ''}.
          </p>
          <Link to="/admin/orders/$orderId" params={{ orderId: order.reference }} className="btn btn-outline-clean">
            ← Back to Order
          </Link>
        </div>
      </AdminShell>
    )
  }

  const mapsHref = getMapsHref(order.deliveryAddress, order.city)

  return (
    <AdminShell {...shellProps} breadcrumb={<>Admin / Orders / {order.reference} / Drop-Off</>}>
      <div className="field-drop">
        <header className="field-drop-head">
          <Link to="/admin/orders/$orderId" params={{ orderId: order.reference }} className="back-link">
            ← {order.reference}
          </Link>
          <a href={mapsHref} target="_blank" rel="noreferrer" className="btn btn-outline-clean btn-sm">
            Maps ↗
          </a>
        </header>

        <div className="field-drop-summary">
          <strong>{order.customerName}</strong>
          <span>{order.deliveryAddress ?? order.city}</span>
          {order.deliveryWindow && <span className="table-sub">Window {order.deliveryWindow}</span>}
          {order.customerPhone && (
            <a href={`tel:${order.customerPhone}`} className="ops-map-link">
              Call {order.customerPhone}
            </a>
          )}
        </div>

        <section className={`field-step${order.enRouteAt ? ' is-done' : ''}`}>
          <div className="field-step-head">
            <span className="field-step-num">1</span>
            <strong>On the way</strong>
            {order.enRouteAt && <span className="field-step-time">{order.enRouteAt}</span>}
          </div>
          {!order.enRouteAt && (
            <button type="button" className="btn btn-outline-clean btn-block" onClick={handleOnTheWay}>
              Tap when leaving
            </button>
          )}
        </section>

        <section className={`field-step${order.arrivedAt ? ' is-done' : ''}`}>
          <div className="field-step-head">
            <span className="field-step-num">2</span>
            <strong>Arrived</strong>
            {order.arrivedAt && <span className="field-step-time">{order.arrivedAt}</span>}
          </div>
          {!order.arrivedAt && (
            <SlideToConfirm label="Slide to arrive" onConfirm={handleArrive} disabled={!order.enRouteAt} />
          )}
        </section>

        <section className={`field-step${scanDone ? ' is-done' : ''}`}>
          <div className="field-step-head">
            <span className="field-step-num">3</span>
            <strong>Scan {requiredScans} totes</strong>
            <span className="field-step-time">
              {verified.length}/{requiredScans}
            </span>
          </div>
          <div className="field-chips">
            {verified.map((code) => (
              <span key={code} className="field-chip">
                {code}
              </span>
            ))}
          </div>
          <div className="field-scan-row">
            <input
              ref={inputRef}
              type="text"
              className="rapid-scan-input"
              placeholder="Type or scan a tote code"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleManualSubmit()
              }}
              disabled={!order.arrivedAt}
            />
            <button
              type="button"
              className="btn btn-outline-clean"
              onClick={handleManualSubmit}
              disabled={!order.arrivedAt || !scanInput.trim()}
            >
              Add
            </button>
          </div>
          <button
            type="button"
            className="btn btn-outline-clean btn-block"
            onClick={() => setCameraOn((v) => !v)}
            disabled={!order.arrivedAt}
          >
            {cameraOn ? 'Close camera' : 'Scan with camera'}
          </button>
          {cameraOn && (
            <div className="field-camera">
              <QrCameraScanner
                title="Scan totes"
                subtitle="Point at any tote sticker. Each scan is checked against this order."
                compact
                autoStart
                onScan={(raw) => handleScanCode(raw)}
              />
            </div>
          )}
          {scanError && <p className="field-error">{scanError}</p>}
        </section>

        <section className={`field-step${photoDone && contactless ? ' is-done' : ''}`}>
          <div className="field-step-head">
            <span className="field-step-num">4</span>
            <strong>Proof</strong>
          </div>
          <div className="seg-control" role="radiogroup" aria-label="Drop-off type">
            <button
              type="button"
              role="radio"
              aria-checked={contactless}
              className={`seg-btn${contactless ? ' active' : ''}`}
              onClick={() => setContactless(true)}
            >
              Contactless
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!contactless}
              className={`seg-btn${!contactless ? ' active' : ''}`}
              onClick={() => setContactless(false)}
            >
              Handed to customer
            </button>
          </div>
          <label className="field-photo">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoChange}
              disabled={!order.arrivedAt}
            />
            <span>{photo ? 'Retake photo' : contactless ? 'Take photo of drop spot (required)' : 'Take photo (optional)'}</span>
          </label>
          {photo && <img src={photo} alt="Drop-off spot" className="field-photo-preview" />}
          <textarea
            className="rapid-scan-input"
            placeholder="Note (optional): porch, gate, left by side door"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
          />
        </section>

        <div className="field-complete">
          {!canComplete && (
            <p className="field-hint">
              {!order.enRouteAt
                ? 'Start with "On the way".'
                : !order.arrivedAt
                  ? 'Slide to arrive to unlock the scan.'
                  : !scanDone
                    ? `Scan ${requiredScans - verified.length} more tote${requiredScans - verified.length === 1 ? '' : 's'}.`
                    : 'Take the drop-off photo to finish.'}
            </p>
          )}
          <SlideToConfirm
            label="Slide to complete drop-off"
            onConfirm={handleComplete}
            disabled={!canComplete}
            tone="light"
          />
        </div>
      </div>
    </AdminShell>
  )
}
