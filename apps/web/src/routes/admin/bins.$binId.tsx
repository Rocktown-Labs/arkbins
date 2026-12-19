import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { AdminShell, QrStickerPreview } from '../../components/AdminShell'
import {
  INITIAL_ADMIN_STATE,
  activateStickersInState,
  formatBinCode,
  getBinKindLabel,
  getBinStatusLabel,
  getItemLocationSummary,
  getShortTimestamp,
  loadAdminState,
  saveAdminState,
  type AdminBinItem,
  type AdminBinStatus,
  type AdminState,
} from '../../lib/admin-store'

const STICKER_REASONS = [
  'Scratched or torn decal',
  'Peeling after pressure wash',
  'Faded / unscannable QR code',
  'Lid swapped or re-labeled',
] as const

export const Route = createFileRoute('/admin/bins/$binId')({
  head: ({ params }) => ({
    meta: [{ title: `${params.binId.toUpperCase()} — ArkBins Admin` }],
  }),
  component: AdminBinDetailPage,
})

function AdminBinDetailPage() {
  const { binId } = Route.useParams()
  const normalizedId = binId.trim().toUpperCase()

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const [stickerReason, setStickerReason] = useState<string>(STICKER_REASONS[0])
  const [noteDraft, setNoteDraft] = useState('')
  const [receiptDraft, setReceiptDraft] = useState('')
  const [dateDraft, setDateDraft] = useState('')

  useEffect(() => {
    setState(loadAdminState())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    saveAdminState(state)
  }, [hydrated, state])

  const bin = useMemo(
    () => state.bins.find((b) => b.code === normalizedId),
    [state.bins, normalizedId],
  )

  const ordersByRef = useMemo(
    () => new Map(state.orders.map((o) => [o.reference, o])),
    [state.orders],
  )

  const location = bin ? getItemLocationSummary(bin, ordersByRef) : null

  useEffect(() => {
    if (!bin) return
    setReceiptDraft(bin.receiptRef)
    setDateDraft(bin.purchasedAt)
  }, [bin?.code, bin?.receiptRef, bin?.purchasedAt])

  const siblings = useMemo(() => {
    if (!bin) return { prev: null, next: null }
    const sameKind = state.bins
      .filter((b) => b.kind === bin.kind)
      .sort((a, b) => a.seq - b.seq)
    const idx = sameKind.findIndex((b) => b.code === bin.code)
    return {
      prev: idx > 0 ? sameKind[idx - 1].code : null,
      next: idx >= 0 && idx < sameKind.length - 1 ? sameKind[idx + 1].code : null,
    }
  }, [state.bins, bin])

  function showToast(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(null), 4000)
  }

  function updateBin(
    updater: (current: AdminBinItem) => AdminBinItem,
    alsoQueueSticker?: boolean,
  ) {
    if (!bin) return
    setState((prev) => ({
      ...prev,
      bins: prev.bins.map((item) => (item.code === bin.code ? updater(item) : item)),
      lastMintedCodes: alsoQueueSticker
        ? [bin.code, ...prev.lastMintedCodes.filter((c) => c !== bin.code)].slice(0, 100)
        : prev.lastMintedCodes,
    }))
  }

  function handleActivateSticker() {
    if (!bin || bin.status !== 'printed') return
    const { nextState } = activateStickersInState(state, [bin.code])
    setState(nextState)
    showToast(`${bin.code} activated and ready in Warehouse.`)
  }

  function handleStatusUpdate(nextStatus: AdminBinStatus) {
    if (!bin || bin.status === nextStatus) return
    const stamp = getShortTimestamp()
    updateBin((item) => ({
      ...item,
      status: nextStatus,
      orderRef: nextStatus === 'rented' ? item.orderRef : null,
      history: [
        {
          id: `${item.code}-st-${Date.now()}`,
          at: stamp,
          type: nextStatus === 'warranty' ? 'warranty' : 'status',
          summary: `Status changed from ${getBinStatusLabel(item.status)} → ${getBinStatusLabel(nextStatus)}`,
        },
        ...item.history,
      ],
    }))
    showToast(`${bin.code} updated to ${getBinStatusLabel(nextStatus)}.`)
  }

  function handleReplaceSticker() {
    if (!bin) return
    const nextRev = bin.stickerRevision + 1
    const stamp = getShortTimestamp()
    updateBin(
      (item) => ({
        ...item,
        stickerRevision: nextRev,
        lastPrintedAt: stamp,
        history: [
          {
            id: `${item.code}-stk-${Date.now()}`,
            at: stamp,
            type: 'sticker',
            summary: `Printed replacement sticker Rev #${nextRev} (${stickerReason})`,
          },
          ...item.history,
        ],
      }),
      true,
    )
    showToast(
      `Replacement sticker Rev #${nextRev} for ${bin.code} queued & ready to print.`,
    )
  }

  function handleSaveWarrantyRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bin) return
    const stamp = getShortTimestamp()
    updateBin((item) => ({
      ...item,
      receiptRef: receiptDraft.trim() || item.receiptRef,
      purchasedAt: dateDraft || item.purchasedAt,
      history: [
        {
          id: `${item.code}-rec-${Date.now()}`,
          at: stamp,
          type: 'note',
          summary: `Updated purchase record (Receipt ${receiptDraft.trim() || item.receiptRef}, ${dateDraft || item.purchasedAt})`,
        },
        ...item.history,
      ],
    }))
    showToast(`Saved warranty & purchase record for ${bin.code}.`)
  }

  function handleAddNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = noteDraft.trim()
    if (!bin || !clean) return
    const stamp = getShortTimestamp()
    updateBin((item) => ({
      ...item,
      notes: clean,
      history: [
        {
          id: `${item.code}-note-${Date.now()}`,
          at: stamp,
          type: 'note',
          summary: `Note: ${clean}`,
        },
        ...item.history,
      ],
    }))
    setNoteDraft('')
    showToast(`Logged note on ${bin.code}.`)
  }

  const activeOrdersCount = state.orders.filter((o) => o.status !== 'returned').length
  const activeItemsCount = state.bins.filter((b) => b.status !== 'printed').length
  const nextStdCode = formatBinCode('standard', state.nextStandardSeq)

  return (
    <AdminShell
      activeTab="inventory"
      breadcrumb={
        <>
          Admin /{' '}
          <Link to="/admin" search={{ tab: 'inventory' }} className="breadcrumb-link">
            Inventory Ledger
          </Link>{' '}
          / <strong className="mono-val">{normalizedId}</strong>
        </>
      }
      nextBinCode={nextStdCode}
      activeOrdersCount={activeOrdersCount}
      totalInventoryCount={activeItemsCount}
      toast={toast}
    >
      {!bin ? (
        <div className="admin-panel">
          <h2>Item {normalizedId} not found</h2>
          <p className="field-hint" style={{ margin: '8px 0 18px' }}>
            This ID hasn&apos;t been printed or added to inventory yet.
          </p>
          <div className="move-app-actions">
            <Link to="/admin" search={{ tab: 'inventory' }} className="btn btn-outline-clean">
              ← Back to Inventory
            </Link>
            <Link to="/admin" search={{ tab: 'intake' }} className="btn btn-primary">
              Add Totes &amp; Stickers
            </Link>
          </div>
        </div>
      ) : (
        <div className="admin-stack">
          <div className="item-detail-topbar">
            <Link to="/admin" search={{ tab: 'inventory' }} className="back-link">
              ← Back to Inventory Ledger
            </Link>
            <div className="item-sibling-nav">
              {siblings.prev && (
                <Link
                  to="/admin/bins/$binId"
                  params={{ binId: siblings.prev }}
                  className="btn btn-outline-clean btn-sm"
                >
                  ← {siblings.prev}
                </Link>
              )}
              {siblings.next && (
                <Link
                  to="/admin/bins/$binId"
                  params={{ binId: siblings.next }}
                  className="btn btn-outline-clean btn-sm"
                >
                  {siblings.next} →
                </Link>
              )}
            </div>
          </div>

          <div className="admin-panel item-hero-panel">
            <div className="item-hero-info">
              <div className="item-hero-title-row">
                <h1 className="mono-val">{bin.code}</h1>
                <span className={`status-chip status-${bin.status}`}>
                  {getBinStatusLabel(bin.status)}
                </span>
              </div>
              <p className="item-hero-sub">
                {getBinKindLabel(bin.kind)} · ${bin.unitCost.toFixed(2)} unit cost · {bin.turns}{' '}
                completed {bin.turns === 1 ? 'rental' : 'rentals'}
              </p>

              {location && (
                <div className="item-location-pill">
                  <span>Current Location:</span>
                  <strong>{location.label}</strong>
                  <span className="table-sub">({location.detail})</span>
                  {location.orderRef && (
                    <Link
                      to="/admin/orders/$orderId"
                      params={{ orderId: location.orderRef }}
                      className="ledger-link-btn"
                      style={{ marginLeft: 'auto' }}
                    >
                      Open Order {location.orderRef} →
                    </Link>
                  )}
                </div>
              )}

              {bin.status === 'printed' && (
                <div style={{ margin: '14px 0' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleActivateSticker}
                  >
                    Activate Tote Into Warehouse ✓
                  </button>
                </div>
              )}

              <div className="item-status-controls" role="group" aria-label="Change item status">
                <span className="item-control-label">Set status:</span>
                {(['available', 'sanitizing', 'warranty', 'retired'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`status-control-btn${bin.status === st ? ' active' : ''}`}
                    onClick={() => handleStatusUpdate(st)}
                  >
                    {getBinStatusLabel(st)}
                  </button>
                ))}
              </div>
            </div>

            <div className="item-hero-sticker">
              <QrStickerPreview
                code={bin.code}
                kind={bin.kind}
                revision={bin.stickerRevision}
                qrSize={76}
              />
              <span className="table-sub">
                Sticker Rev #{bin.stickerRevision} · Printed {bin.lastPrintedAt}
              </span>
              <Link
                to="/q/$code"
                params={{ code: bin.code }}
                className="ledger-link-btn"
              >
                Test Dual-Use QR Scan →
              </Link>
            </div>
          </div>

          <div className="admin-intake-grid">
            <div className="admin-panel">
              <div className="admin-panel-head">
                <div>
                  <h2>Replace / Reprint Sticker</h2>
                  <p>
                    Keeps ID <strong className="mono-val">{bin.code}</strong> intact and bumps the sticker revision in your audit log.
                  </p>
                </div>
              </div>

              <div className="field-group" style={{ marginBottom: 14 }}>
                <label htmlFor="sticker-replace-reason">Reason for replacement</label>
                <select
                  id="sticker-replace-reason"
                  value={stickerReason}
                  onChange={(e) => setStickerReason(e.target.value)}
                >
                  {STICKER_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handleReplaceSticker}
              >
                Print Replacement Sticker (Rev #{bin.stickerRevision + 1})
              </button>
            </div>

            <form className="admin-panel" onSubmit={handleSaveWarrantyRecord}>
              <div className="admin-panel-head">
                <div>
                  <h2>Purchase &amp; Warranty Record</h2>
                  <p>Tracked for Home Depot exchanges.</p>
                </div>
              </div>

              <div className="field-grid-2" style={{ marginBottom: 16 }}>
                <div className="field-group">
                  <label htmlFor="item-receipt-ref">Receipt / Batch Ref</label>
                  <input
                    id="item-receipt-ref"
                    type="text"
                    value={receiptDraft}
                    onChange={(e) => setReceiptDraft(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="item-purchase-date">Purchase Date</label>
                  <input
                    id="item-purchase-date"
                    type="date"
                    value={dateDraft}
                    onChange={(e) => setDateDraft(e.target.value)}
                  />
                </div>
              </div>

              <div className="move-app-actions">
                <button type="submit" className="btn btn-outline-clean">
                  Save Record
                </button>
                {bin.status !== 'warranty' && (
                  <button
                    type="button"
                    className="ledger-link-btn"
                    onClick={() => handleStatusUpdate('warranty')}
                  >
                    Flag for Warranty Exchange
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-head">
              <div>
                <h2>Notes &amp; Activity History</h2>
                <p>Full chain-of-custody trail from sticker print through every delivery and return.</p>
              </div>
            </div>

            {bin.notes && (
              <div className="item-pinned-note">
                <strong>Latest note:</strong> {bin.notes}
              </div>
            )}

            <form className="rapid-scan-form" style={{ marginBottom: 18 }} onSubmit={handleAddNote}>
              <label htmlFor="item-note-input" className="visually-hidden">
                Add operator note
              </label>
              <input
                id="item-note-input"
                type="text"
                className="rapid-scan-input"
                placeholder="Log a damage note, lid swap, or warranty update..."
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
              <button type="submit" className="btn btn-outline-clean">
                Add Note
              </button>
            </form>

            <ul className="item-timeline">
              {bin.history.map((ev) => (
                <li key={ev.id}>
                  <span className={`timeline-dot dot-${ev.type}`} aria-hidden="true" />
                  <div className="timeline-body">
                    <p>{ev.summary}</p>
                    <span>{ev.at}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </AdminShell>
  )
}
