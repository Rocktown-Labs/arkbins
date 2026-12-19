import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  DEFAULT_FAMILY_MEMBERS,
  ROOM_OPTIONS,
  getBinRecord,
  normalizeBinCode,
  type BinRecord,
  type BinStatus,
  type FamilyMember,
} from '../../lib/bins'
import {
  DEMO_ACTIVE_ORDER_REF,
  findWorkspaceByBinCode,
  upsertOrderWorkspace,
  type OrderMoveWorkspace,
} from '../../lib/move-store'
import { loadRenterSession, type RenterSession } from '../../lib/auth-store'
import { loadAdminState } from '../../lib/admin-store'
import { CustomerShell } from '../../components/CustomerShell'

export const Route = createFileRoute('/bin/$binCode')({
  validateSearch: (search: Record<string, unknown>): { order?: string } => ({
    order: typeof search.order === 'string' ? search.order : undefined,
  }),
  head: ({ params }) => ({
    meta: [{ title: `${normalizeBinCode(params.binCode)} — ArkBins` }],
  }),
  component: BinDetailPage,
})

function BinDetailPage() {
  const { binCode } = Route.useParams()
  const { order: orderParam } = Route.useSearch()
  const code = normalizeBinCode(binCode)

  const [session, setSession] = useState<RenterSession | null>(null)
  const [rentalsCount, setRentalsCount] = useState(1)
  const [workspace, setWorkspace] = useState<OrderMoveWorkspace | null>(null)
  const [members, setMembers] = useState<FamilyMember[]>(DEFAULT_FAMILY_MEMBERS)
  const [rooms, setRooms] = useState<string[]>([...ROOM_OPTIONS])
  const [allBins, setAllBins] = useState<BinRecord[]>([])
  const [bin, setBin] = useState<BinRecord>(() => getBinRecord(code))
  const [hydrated, setHydrated] = useState(false)

  const [newItemName, setNewItemName] = useState('')
  const [newItemQty, setNewItemQty] = useState('1')

  useEffect(() => {
    const s = loadRenterSession()
    setSession(s)
    if (s) {
      const admin = loadAdminState()
      const mine = admin.orders.filter(
        (o) =>
          o.customerEmail.toLowerCase() === s.email.toLowerCase() ||
          o.reference === s.orderRef,
      )
      setRentalsCount(Math.max(1, mine.length))
    }

    const ws = findWorkspaceByBinCode(code, orderParam ?? s?.orderRef)
    setWorkspace(ws)
    setMembers(ws.members)
    setRooms(ws.rooms)
    const found = ws.bins.find((b) => b.code === code)
    if (found) {
      setAllBins(ws.bins)
      setBin(found)
    } else {
      const created = getBinRecord(code)
      const next = [created, ...ws.bins]
      const updatedWs = { ...ws, bins: next }
      setWorkspace(updatedWs)
      setAllBins(next)
      setBin(created)
      upsertOrderWorkspace(updatedWs)
    }
    setHydrated(true)
  }, [code, orderParam])

  function commitBin(updater: (prev: BinRecord) => BinRecord) {
    setBin((prev) => {
      const updated = { ...updater(prev), updatedLabel: 'Just now' }
      if (hydrated && workspace) {
        const nextBins = allBins.some((b) => b.code === updated.code)
          ? allBins.map((b) => (b.code === updated.code ? updated : b))
          : [updated, ...allBins]
        const nextWs: OrderMoveWorkspace = {
          ...workspace,
          members,
          rooms,
          bins: nextBins,
        }
        setWorkspace(nextWs)
        setAllBins(nextBins)
        upsertOrderWorkspace(nextWs)
      }
      return updated
    })
  }

  function handleAddItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = newItemName.trim()
    if (!clean) return
    commitBin((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: `${code}-${Date.now()}`,
          name: clean,
          quantity: newItemQty.trim() || '1',
          unpacked: false,
        },
      ],
    }))
    setNewItemName('')
    setNewItemQty('1')
  }

  function handleToggleItem(id: string) {
    commitBin((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id ? { ...item, unpacked: !item.unpacked } : item,
      ),
    }))
  }

  function handleRemoveItem(id: string) {
    commitBin((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }))
  }

  function handlePhotoUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      const dataUrl = reader.result
      commitBin((prev) => ({
        ...prev,
        photos: [
          {
            id: `photo-${Date.now()}`,
            caption: file.name.replace(/\.[^.]+$/, '') || 'Bin photo',
            dataUrl,
          },
          ...prev.photos,
        ],
      }))
    }
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  const unpackedCount = bin.items.filter((i) => i.unpacked).length

  const body = (
    <>
      <div className="bin-detail-nav">
        <Link
          to="/dashboard"
          search={{
            tab: 'rentals',
            order: workspace?.orderRef ?? DEMO_ACTIVE_ORDER_REF,
            section: 'totes',
          }}
          className="back-link"
        >
          ← Back to {workspace?.orderRef ?? DEMO_ACTIVE_ORDER_REF} Totes
        </Link>
        <span className="mono-code">{bin.code}</span>
      </div>

      <div className="bin-detail-card">
        <div className="bin-detail-header">
          <div className="field-group" style={{ flex: 1 }}>
            <label htmlFor="bin-title-input" className="visually-hidden">
              Bin name
            </label>
            <input
              id="bin-title-input"
              type="text"
              className="bin-name-input"
              value={bin.name}
              onChange={(e) =>
                commitBin((prev) => ({ ...prev, name: e.target.value.slice(0, 64) }))
              }
            />
          </div>

          {!bin.isDonation && (
            <div className="status-toggle-group" role="group" aria-label="Bin status">
              {(['empty', 'packing', 'packed', 'unpacked'] as BinStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`status-btn${bin.status === st ? ' active' : ''}`}
                  onClick={() => commitBin((prev) => ({ ...prev, status: st }))}
                >
                  {st === 'empty'
                    ? 'Empty'
                    : st === 'packing'
                      ? 'Packing'
                      : st === 'packed'
                        ? 'Packed'
                        : 'Unpacked'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bin-assignment-grid">
          <div className="field-group">
            <label htmlFor="bin-room-select">Room</label>
            <select
              id="bin-room-select"
              value={bin.room}
              onChange={(e) => commitBin((prev) => ({ ...prev, room: e.target.value }))}
            >
              {rooms.map((room) => (
                <option key={room} value={room}>
                  {room}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label>Assigned to</label>
            <div className="assignee-chips">
              {members.map((member) => {
                const active = bin.assigneeId === member.id
                return (
                  <button
                    key={member.id}
                    type="button"
                    className={`member-chip sm${active ? ' active' : ''}`}
                    onClick={() => commitBin((prev) => ({ ...prev, assigneeId: member.id }))}
                  >
                    <span
                      className="member-dot sm"
                      style={{ background: member.accent }}
                      aria-hidden="true"
                    >
                      {member.initials}
                    </span>
                    {member.name}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div className="bin-section">
          <div className="bin-section-head">
            <h2>Photos inside this bin</h2>
            <label className="photo-upload-btn">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
              />
              + Add Photo
            </label>
          </div>

          {bin.photos.length === 0 ? (
            <p className="bin-empty-note">
              No photos yet. Snap a quick picture before closing the lid so anyone can see what is inside without opening it.
            </p>
          ) : (
            <div className="bin-photo-grid">
              {bin.photos.map((photo) => (
                <figure key={photo.id} className="bin-photo-tile">
                  <img src={photo.dataUrl} alt={photo.caption} />
                  <figcaption>{photo.caption}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>

        <div className="bin-section">
          <div className="bin-section-head">
            <h2>
              Items ({bin.items.length})
              {bin.items.length > 0 && !bin.isDonation && (
                <span className="unpacked-meta">
                  {' '}
                  · {unpackedCount}/{bin.items.length} unpacked
                </span>
              )}
            </h2>
          </div>

          {bin.items.length === 0 ? (
            <p className="bin-empty-note">
              Start listing items below so you can find them by search on move-in day.
            </p>
          ) : (
            <ul className="bin-checklist">
              {bin.items.map((item) => (
                <li key={item.id}>
                  <label className="bin-check-label">
                    <input
                      type="checkbox"
                      checked={Boolean(item.unpacked)}
                      onChange={() => handleToggleItem(item.id)}
                    />
                    <span className={item.unpacked ? 'is-unpacked' : undefined}>{item.name}</span>
                  </label>
                  <div className="bin-item-right">
                    <span className="bin-item-qty">{item.quantity}</span>
                    <button
                      type="button"
                      className="bin-item-remove"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => handleRemoveItem(item.id)}
                    >
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form className="bin-add-form" onSubmit={handleAddItem}>
            <label htmlFor="detail-item-name" className="visually-hidden">
              Item name
            </label>
            <input
              id="detail-item-name"
              type="text"
              placeholder="Add item (e.g., Toaster, Kid’s cleats)..."
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
            />
            <label htmlFor="detail-item-qty" className="visually-hidden">
              Quantity
            </label>
            <input
              id="detail-item-qty"
              type="text"
              placeholder="Qty"
              value={newItemQty}
              onChange={(e) => setNewItemQty(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              Add
            </button>
          </form>
        </div>
      </div>
    </>
  )

  if (session) {
    const ref = workspace?.orderRef ?? DEMO_ACTIVE_ORDER_REF
    return (
      <CustomerShell
        activeTab="rentals"
        breadcrumb={`My Rentals / ${ref} / ${bin.code}`}
        session={session}
        rentalsCount={rentalsCount}
        activeOrderRef={ref}
      >
        <div style={{ maxWidth: 820 }}>{body}</div>
      </CustomerShell>
    )
  }

  return (
    <section className="bin-detail-shell">
      <div className="container bin-detail-wrap">{body}</div>
    </section>
  )
}
