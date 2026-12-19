import { useEffect, useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  INITIAL_ADMIN_STATE,
  activateStickersInState,
  getBinKindLabel,
  getBinStatusLabel,
  getItemLocationSummary,
  loadAdminState,
  markBinsCleanedInState,
  saveAdminState,
  type AdminState,
} from '../lib/admin-store'
import {
  DEFAULT_FAMILY_MEMBERS,
  ROOM_OPTIONS,
  getBinRecord,
  type BinRecord,
  type FamilyMember,
} from '../lib/bins'
import {
  ensureOrderWorkspace,
  findWorkspaceByBinCode,
  upsertOrderWorkspace,
  type OrderMoveWorkspace,
} from '../lib/move-store'

export const Route = createFileRoute('/q/$code')({
  head: ({ params }) => ({
    meta: [{ title: `QR ${params.code.toUpperCase()} — ArkBins` }],
  }),
  component: SmartQrLandingPage,
})

function SmartQrLandingPage() {
  const { code } = Route.useParams()
  const normalizedCode = code.trim().toUpperCase()

  const [state, setState] = useState<AdminState>(INITIAL_ADMIN_STATE)
  const [hydrated, setHydrated] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'auto' | 'customer' | 'staff'>('auto')

  // Customer quick-assign state scoped to the order that owns this physical bin
  const [workspace, setWorkspace] = useState<OrderMoveWorkspace | null>(null)
  const [members, setMembers] = useState<FamilyMember[]>(DEFAULT_FAMILY_MEMBERS)
  const [rooms, setRooms] = useState<string[]>([...ROOM_OPTIONS])
  const [customerBins, setCustomerBins] = useState<BinRecord[]>([])
  const [assignedMemberId, setAssignedMemberId] = useState('mom')
  const [assignedRoom, setAssignedRoom] = useState('Kitchen')

  useEffect(() => {
    const admin = loadAdminState()
    setState(admin)
    const adminBin = admin.bins.find((b) => b.code === normalizedCode)
    const ownerOrder = adminBin?.orderRef
      ? admin.orders.find((o) => o.reference === adminBin.orderRef)
      : undefined
    const move = ownerOrder
      ? ensureOrderWorkspace(ownerOrder)
      : findWorkspaceByBinCode(normalizedCode)
    setWorkspace(move)
    setMembers(move.members)
    setRooms(move.rooms)
    setCustomerBins(move.bins)
    const existing = move.bins.find((b) => b.code === normalizedCode)
    if (existing) {
      setAssignedMemberId(existing.assigneeId || move.members[0]?.id || '')
      setAssignedRoom(existing.room === 'Unassigned' ? move.rooms[0] || 'Kitchen' : existing.room)
    } else if (move.members[0]) {
      setAssignedMemberId(move.members[0].id)
      setAssignedRoom(move.rooms[0] || 'Kitchen')
    }
    setHydrated(true)
  }, [normalizedCode])

  useEffect(() => {
    if (!hydrated) return
    saveAdminState(state)
  }, [hydrated, state])

  const bin = useMemo(
    () => state.bins.find((b) => b.code === normalizedCode),
    [state.bins, normalizedCode],
  )

  const ordersByRef = useMemo(
    () => new Map(state.orders.map((o) => [o.reference, o])),
    [state.orders],
  )

  const location = bin ? getItemLocationSummary(bin, ordersByRef) : null

  function handleActivateNow() {
    if (!bin || bin.status !== 'printed') return
    const { nextState } = activateStickersInState(state, [bin.code])
    setState(nextState)
    saveAdminState(nextState)
    setNotice(`${bin.code} activated and ready in Warehouse.`)
  }

  function handleMarkCleanedNow() {
    if (!bin || bin.status !== 'sanitizing') return
    const { nextState } = markBinsCleanedInState(state, [bin.code])
    setState(nextState)
    saveAdminState(nextState)
    setNotice(`${bin.code} marked cleaned and ready in Warehouse.`)
  }

  const effectiveView: 'customer' | 'staff' =
    viewMode === 'auto' ? (bin?.status === 'rented' ? 'customer' : 'staff') : viewMode

  function persistCustomerAssignment(nextMemberId: string, nextRoom: string) {
    setAssignedMemberId(nextMemberId)
    setAssignedRoom(nextRoom)
    const existing = customerBins.find((b) => b.code === normalizedCode)
    const updatedRecord: BinRecord = existing
      ? {
          ...existing,
          assigneeId: nextMemberId,
          room: nextRoom,
          updatedLabel: 'Just scanned',
        }
      : {
          ...getBinRecord(normalizedCode),
          assigneeId: nextMemberId,
          room: nextRoom,
          name: `${nextRoom} Tote`,
          updatedLabel: 'Just scanned',
        }
    const nextBins = existing
      ? customerBins.map((b) => (b.code === normalizedCode ? updatedRecord : b))
      : [updatedRecord, ...customerBins]
    setCustomerBins(nextBins)
    if (workspace) {
      const nextWs: OrderMoveWorkspace = {
        ...workspace,
        members,
        rooms,
        bins: nextBins,
      }
      setWorkspace(nextWs)
      upsertOrderWorkspace(nextWs)
    }
    const person = members.find((m) => m.id === nextMemberId)?.name ?? 'Family'
    setNotice(`Assigned ${normalizedCode} to ${person} · ${nextRoom}.`)
  }

  return (
    <section className="qr-landing-shell">
      <div className="container qr-landing-wrap">
        <div className="qr-landing-card">
          <div className="qr-landing-head">
            <img
              src={
                bin?.kind === 'donation'
                  ? '/assets/arkbins-donation-mark.svg'
                  : '/assets/arkbins-tote-mark.svg'
              }
              alt=""
              width={40}
              height={35}
              aria-hidden="true"
            />
            <span className="qr-landing-kicker">ARKBINS SMART QR TAG</span>
            <h1 className="mono-val">{normalizedCode}</h1>
            {bin ? (
              <div className="qr-landing-meta">
                <span className={`status-chip status-${bin.status}`}>
                  {getBinStatusLabel(bin.status)}
                </span>
                <span>{getBinKindLabel(bin.kind)}</span>
              </div>
            ) : (
              <p className="table-sub">Tag not registered in inventory yet.</p>
            )}
          </div>

          {notice && <div className="portal-notice">{notice}</div>}

          {bin && location && (
            <div className="qr-location-box">
              <span>Current Location</span>
              <strong>{location.label}</strong>
              <p>{location.detail}</p>
            </div>
          )}

          {bin?.status === 'rented' && effectiveView === 'customer' && (
            <div className="qr-quick-assign">
              <div className="qr-quick-assign-group">
                <span className="qr-quick-label">Who is packing this tote?</span>
                <div className="qr-chip-row">
                  {members.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`member-chip sm${assignedMemberId === m.id ? ' active' : ''}`}
                      onClick={() => persistCustomerAssignment(m.id, assignedRoom)}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="qr-quick-assign-group">
                <span className="qr-quick-label">Which room?</span>
                <div className="qr-chip-row">
                  {rooms.slice(0, 6).map((room) => (
                    <button
                      key={room}
                      type="button"
                      className={`member-chip sm${assignedRoom === room ? ' active' : ''}`}
                      onClick={() => persistCustomerAssignment(assignedMemberId, room)}
                    >
                      {room}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="qr-landing-actions">
            {effectiveView === 'customer' ? (
              <>
                <Link
                  to="/bin/$binCode"
                  params={{ binCode: normalizedCode }}
                  className="btn btn-primary btn-block"
                >
                  Add Items &amp; Photos to {normalizedCode} →
                </Link>
                <button
                  type="button"
                  className="login-mode-link"
                  style={{ textAlign: 'center', marginTop: 6 }}
                  onClick={() => setViewMode('staff')}
                >
                  ArkBins Staff / Driver Tools
                </button>
              </>
            ) : (
              <>
                {bin?.status === 'printed' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={handleActivateNow}
                  >
                    Activate Into Warehouse ✓
                  </button>
                )}

                {bin?.status === 'sanitizing' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={handleMarkCleanedNow}
                  >
                    Mark Cleaned &amp; Ready ✓
                  </button>
                )}

                {location?.orderRef && (
                  <Link
                    to="/admin/orders/$orderId/scan"
                    params={{ orderId: location.orderRef }}
                    className="btn btn-primary btn-block"
                  >
                    Open Order {location.orderRef} Scanner →
                  </Link>
                )}

                <Link
                  to="/admin/bins/$binId"
                  params={{ binId: normalizedCode }}
                  className="btn btn-outline-clean btn-block"
                >
                  Item Controls ({normalizedCode})
                </Link>

                {bin?.status === 'rented' && (
                  <button
                    type="button"
                    className="login-mode-link"
                    style={{ textAlign: 'center', marginTop: 6 }}
                    onClick={() => setViewMode('customer')}
                  >
                    ← Back to Customer Packing View
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
