import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  normalizeBinCode,
  type BinRecord,
  type BinStatus,
  type FamilyMember,
} from '../lib/bins'
import {
  DEMO_ACTIVE_ORDER_REF,
  MEMBER_PALETTE,
  createDemoActiveWorkspace,
  ensureOrderWorkspace,
  makeMemberInitials,
  setActiveOrderRef,
  upsertOrderWorkspace,
  type OrderMoveWorkspace,
} from '../lib/move-store'
import {
  AUTH_CHANGE_EVENT,
  clearRenterSession,
  deriveNameFromEmail,
  loadRenterSession,
  saveRenterSession,
  type RenterSession,
} from '../lib/auth-store'
import {
  INITIAL_ADMIN_STATE,
  completeCustomerReturnInAdminState,
  extendOrderInAdminState,
  getStaffMember,
  loadAdminState,
  parseScannedCode,
  simulateOrderDeliveryInAdminState,
  type AdminOrder,
} from '../lib/admin-store'
import { formatCurrency } from '../lib/tax'
import { CustomerShell, type CustomerTab } from '../components/CustomerShell'
import { BookingWizard } from '../components/BookingWizard'
import { QrCameraScanner } from '../components/QrCameraScanner'
import { MoveSetupWizard } from '../components/MoveSetupWizard'

type RentalSection = 'totes' | 'rooms' | 'receipt'

interface DashboardSearch {
  tab?: CustomerTab
  order?: string
  section?: RentalSection
}

const VALID_TABS: CustomerTab[] = [
  'overview',
  'rentals',
  'scan',
  'new-rental',
  'account',
]

const VALID_SECTIONS: RentalSection[] = ['totes', 'rooms', 'receipt']

export const Route = createFileRoute('/dashboard')({
  validateSearch: (search: Record<string, unknown>): DashboardSearch => {
    const rawTab = typeof search.tab === 'string' ? search.tab : 'overview'
    const order = typeof search.order === 'string' && search.order.trim() ? search.order : undefined
    const rawSection =
      typeof search.section === 'string' && VALID_SECTIONS.includes(search.section as RentalSection)
        ? (search.section as RentalSection)
        : undefined

    // Backwards-compatible mapping for legacy tabs -> rental-scoped sections
    if (rawTab === 'bins') {
      return { tab: 'rentals', order: order ?? DEMO_ACTIVE_ORDER_REF, section: 'totes' }
    }
    if (rawTab === 'household') {
      return { tab: 'rentals', order: order ?? DEMO_ACTIVE_ORDER_REF, section: 'rooms' }
    }

    return {
      tab: VALID_TABS.includes(rawTab as CustomerTab) ? (rawTab as CustomerTab) : 'overview',
      order,
      section: rawSection,
    }
  },
  head: () => ({
    meta: [{ title: 'Customer Dashboard — ArkBins' }],
  }),
  component: CustomerDashboardPage,
})

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
      />
    </svg>
  )
}

function getCustomerOrderStatusMeta(status: AdminOrder['status']) {
  switch (status) {
    case 'scheduled':
      return { label: 'Scheduled for Delivery', cls: 'status-scheduled' }
    case 'loaded':
      return { label: 'On the Delivery Truck', cls: 'status-loaded' }
    case 'out':
      return { label: 'Active Rental', cls: 'status-out' }
    case 'returned':
      return { label: 'Completed & Returned', cls: 'status-returned' }
  }
}

// Older demo scans could add a code outside the delivery manifest.
// Keep those records intact, but exclude them from the customer's inventory.
function deliveredBins(ws: OrderMoveWorkspace, order?: AdminOrder) {
  if (!order || order.reference !== ws.orderRef) return []
  if (order.reference === DEMO_ACTIVE_ORDER_REF) return ws.bins
  const codes = new Set(order.assignedBins.map(code => normalizeBinCode(code)))
  return ws.bins.filter(bin => codes.has(bin.code))
}

function CustomerDashboardPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const activeTab: CustomerTab = search.tab ?? 'overview'
  const rentalSection: RentalSection = search.section ?? 'totes'

  const [session, setSession] = useState<RenterSession | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [orders, setOrders] = useState<AdminOrder[]>(INITIAL_ADMIN_STATE.orders)

  // Active order-scoped move workspace (bins, rooms, helpers, onboarding)
  const [workspace, setWorkspace] = useState<OrderMoveWorkspace>(() =>
    createDemoActiveWorkspace(),
  )
  const members = workspace.members
  const rooms = workspace.rooms


  // Signed-out login state
  const [authMode, setAuthMode] = useState<'password' | 'magic-link'>('password')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null)

  // Dashboard UI state
  const [selectedOrderRef, setSelectedOrderRef] = useState<string | null>(search.order ?? null)
  const [activeMember, setActiveMember] = useState<string>('all')
  const [activeRoom, setActiveRoom] = useState<string>('all')
  const [activeStatus, setActiveStatus] = useState<'all' | BinStatus>('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [showAllPastMoves, setShowAllPastMoves] = useState(false)
  const [binQuery, setBinQuery] = useState('')
  const [binViewMode, setBinViewMode] = useState<'rooms' | 'grid' | 'list'>('rooms')
  const [expandedRooms, setExpandedRooms] = useState<Record<string, boolean>>({
    Kitchen: true,
    'Living Room': true,
    Unassigned: false,
  })
  const [binListPage, setBinListPage] = useState(1)
  const [batchAssignRoom, setBatchAssignRoom] = useState('')
  const [recipient, setRecipient] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [bulkSheetOpen, setBulkSheetOpen] = useState(false)

  // Scanner state
  const [scanCodeInput, setScanCodeInput] = useState('')
  const [scanAssignee, setScanAssignee] = useState('mom')
  const [scanRoom, setScanRoom] = useState('Kitchen')
  const [batchScanCodes, setBatchScanCodes] = useState<string[]>([])

  // Household add forms (inside rental -> Rooms & People)
  const [addingMember, setAddingMember] = useState(false)
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberContact, setNewMemberContact] = useState('')
  const [addingRoom, setAddingRoom] = useState(false)
  const [newRoomName, setNewRoomName] = useState('')

  const [toast, setToast] = useState<string | null>(null)

  function refreshFromStores() {
    const s = loadRenterSession()
    setSession(s)
    const admin = loadAdminState()
    setOrders(admin.orders)
  }

  useEffect(() => {
    refreshFromStores()
    setHydrated(true)
    const onAuth = () => refreshFromStores()
    window.addEventListener(AUTH_CHANGE_EVENT, onAuth)
    return () => window.removeEventListener(AUTH_CHANGE_EVENT, onAuth)
  }, [])

  useEffect(() => {
    if (search.order) {
      setSelectedOrderRef(search.order)
    }
  }, [search.order])

  function flashToast(message: string) {
    setToast(message)
  }

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3000)
    return () => window.clearTimeout(timer)
  }, [toast])
  useEffect(() => { setToast(null) }, [activeTab, search.order, rentalSection])

  function completeSignIn(nextSession: RenterSession) {
    saveRenterSession(nextSession)
    setSession(nextSession)
    setAuthError(null)
    setMagicLinkSentTo(null)
    refreshFromStores()
  }

  function handleOAuthOrPasskey(method: 'google' | 'passkey') {
    const email = authEmail.trim().toLowerCase() || 'jordan@arkansasmove.com'
    completeSignIn({
      name: authEmail.trim() ? deriveNameFromEmail(email) : 'Jordan Ellis',
      email,
      phone: '(501) 555-0148',
      orderRef: 'ARK-9657',
      authMethod: method,
      signedInAt: new Date().toISOString(),
      savedAddress: {
        street: '412 W Markham St',
        unit: 'Apt 4B',
        city: 'Little Rock',
        zip: '72201',
        verified: true,
      },
    })
  }

  function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanEmail = authEmail.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Enter a valid email address.')
      return
    }
    if (authMode === 'password' && authPassword.trim().length < 4) {
      setAuthError('Enter your password (or switch to a sign-in link).')
      return
    }
    if (authMode === 'magic-link') {
      setAuthError(null)
      setMagicLinkSentTo(cleanEmail)
      return
    }
    completeSignIn({
      name: deriveNameFromEmail(cleanEmail),
      email: cleanEmail,
      phone: '(501) 555-0148',
      orderRef: 'ARK-9657',
      authMethod: 'password',
      signedInAt: new Date().toISOString(),
      savedAddress: {
        street: '412 W Markham St',
        unit: 'Apt 4B',
        city: 'Little Rock',
        zip: '72201',
        verified: true,
      },
    })
  }

  function handleSignOut() {
    clearRenterSession()
    setSession(null)
    void navigate({ to: '/' })
  }

  // Derive the signed-in customer's rentals (real booked orders matching email or orderRef),
  // plus keep the 50-tote active demo order (ARK-9657) accessible for side-by-side comparison.
  const customerOrders = useMemo(() => {
    if (!session) return []
    const matched = orders.filter(
      (o) =>
        o.customerEmail.toLowerCase() === session.email.toLowerCase() ||
        o.reference === session.orderRef,
    )
    const demoOrder = orders.find((o) => o.reference === DEMO_ACTIVE_ORDER_REF)
    if (matched.length > 0) {
      if (demoOrder && !matched.some((o) => o.reference === DEMO_ACTIVE_ORDER_REF)) {
        return [...matched, demoOrder]
      }
      return matched
    }
    const sampleActive = demoOrder ?? orders.find((o) => o.status === 'out') ?? orders[0]
    if (!sampleActive) return []
    return [
      {
        ...sampleActive,
        reference: session.orderRef,
        customerName: session.name,
        customerEmail: session.email,
        customerPhone: session.phone || sampleActive.customerPhone,
      },
    ]
  }, [orders, session])

  const inspectedOrder =
    customerOrders.find((o) => o.reference === selectedOrderRef) ??
    customerOrders.find((o) => o.reference === session?.orderRef) ??
    customerOrders[0] ??
    null
  const primaryOrder = inspectedOrder
  const bins = useMemo(() => deliveredBins(workspace, primaryOrder ?? undefined), [workspace, primaryOrder])

  useEffect(() => {
    if (!hydrated || !primaryOrder) return
    const ws = ensureOrderWorkspace(primaryOrder)
    setWorkspace(ws)
    setActiveOrderRef(primaryOrder.reference)
    let savedScan: { assigneeId?: string; room?: string } | null = null
    try {
      const raw = window.localStorage.getItem(`arkbins-scan-prefs-${primaryOrder.reference}`)
      if (raw) savedScan = JSON.parse(raw) as { assigneeId?: string; room?: string }
    } catch {
      savedScan = null
    }
    if (ws.members[0]) {
      setScanAssignee((prev) => {
        if (savedScan?.assigneeId && ws.members.some((m) => m.id === savedScan?.assigneeId)) {
          return savedScan.assigneeId
        }
        return ws.members.some((m) => m.id === prev) ? prev : ws.members[0].id
      })
    }
    const nonDonationRooms = ws.rooms.filter((r) => r !== 'Donations')
    if (nonDonationRooms[0]) {
      setScanRoom((prev) => {
        if (savedScan?.room && ws.rooms.includes(savedScan.room)) return savedScan.room
        return ws.rooms.includes(prev) ? prev : nonDonationRooms[0]
      })
    }
    setBinViewMode('rooms')
    setPicked([])
    setRecipient('')
    setBatchAssignRoom('')
    setBulkSheetOpen(false)
    setActiveMember('all')
    setActiveRoom('all')
    setActiveStatus('all')
    setBinQuery('')
    setBatchScanCodes([])
  }, [
    hydrated,
    primaryOrder?.reference,
    primaryOrder?.status,
    primaryOrder?.assignedBins.length,
  ])

  function commitWorkspace(updater: (prev: OrderMoveWorkspace) => OrderMoveWorkspace) {
    setWorkspace((prev) => {
      const next = updater(prev)
      upsertOrderWorkspace(next, true)
      return next
    })
  }

  function openRentalWorkspace(orderRef: string, section: RentalSection = 'totes') {
    setSelectedOrderRef(orderRef)
    void navigate({
      to: '/dashboard',
      search: { tab: 'rentals', order: orderRef, section },
    })
  }

  useEffect(() => {
    if (!hydrated || !primaryOrder?.reference) return
    try {
      window.localStorage.setItem(
        `arkbins-scan-prefs-${primaryOrder.reference}`,
        JSON.stringify({ assigneeId: scanAssignee, room: scanRoom }),
      )
    } catch {
      // ignore storage errors
    }
  }, [hydrated, primaryOrder?.reference, scanAssignee, scanRoom])

  function handleCompleteSetup(nextWorkspace: OrderMoveWorkspace) {
    setWorkspace(nextWorkspace)
    upsertOrderWorkspace(nextWorkspace, true)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    const invitedCount = nextWorkspace.members.filter((m) => m.inviteStatus === 'invited').length
    flashToast(
      invitedCount > 0
        ? `Move setup saved for ${nextWorkspace.orderRef}. Sent ${invitedCount} ${invitedCount === 1 ? 'invite' : 'invites'}.`
        : `Move setup saved for ${nextWorkspace.orderRef}: ${nextWorkspace.rooms.filter(r => r !== 'Donations').length} rooms ready.`,
    )
  }

  function handleSkipSetup() {
    commitWorkspace((prev) => ({ ...prev, onboardingComplete: true }))
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }

  function handleSimulateDelivery() {
    if (!primaryOrder) return
    const delivered = simulateOrderDeliveryInAdminState(primaryOrder.reference)
    if (!delivered) return
    setOrders(loadAdminState().orders)
    const synced = ensureOrderWorkspace(delivered)
    setWorkspace(synced)
    setExpandedRooms((prev) => ({ ...prev, Unassigned: false }))
    flashToast(
      `Delivered ${delivered.binsRequested} totes to ${delivered.reference}. Scan any lid QR or batch-assign stacks to rooms.`,
    )
  }

  function handleCloseOutMove() {
    if (!primaryOrder || primaryOrder.status === 'returned') return
    const closed = completeCustomerReturnInAdminState(primaryOrder.reference)
    if (!closed) return
    setOrders(loadAdminState().orders)
    flashToast(
      `${closed.reference} closed out and moved to Past Moves. Your logged tote items are archived.`,
    )
    void navigate({
      to: '/dashboard',
      search: { tab: 'overview' },
    })
  }

  function assignPicked() {
    const selected = unassignedBins.filter(b => picked.includes(b.code))
    if (!selected.length || !rooms.includes(batchAssignRoom) || !memberMap[recipient]) return
    const codes = new Set(selected.map(b => b.code))
    commitWorkspace(prev => ({
      ...prev,
      bins: prev.bins.map(b => !b.isDonation && b.room === 'Unassigned' && codes.has(b.code)
        ? { ...b, room: batchAssignRoom, assigneeId: recipient, updatedLabel: 'Just assigned' }
        : b),
    }))
    setExpandedRooms(prev => ({ ...prev, [batchAssignRoom]: true }))
    flashToast(`Assigned ${codes.size} to ${memberMap[recipient].name} · ${batchAssignRoom}.`)
    setPicked([])
    setBatchAssignRoom('')
    setRecipient('')
    setBulkSheetOpen(false)
  }

  const unassignedBins = useMemo(
    () => bins.filter((b) => !b.isDonation && b.room === 'Unassigned'),
    [bins],
  )

  const orderSwitcherOptions = useMemo(
    () =>
      customerOrders.map((o) => {
        const statusShort =
          o.status === 'out'
            ? 'Active'
            : o.status === 'returned'
              ? 'Returned'
              : o.status === 'loaded'
                ? 'On Truck'
                : 'Scheduled'
        const suffix =
          o.reference === DEMO_ACTIVE_ORDER_REF &&
          session &&
          o.customerEmail.toLowerCase() !== session.email.toLowerCase()
            ? ' · Demo'
            : ''
        return {
          reference: o.reference,
          label: `${o.reference} · ${statusShort} (${o.binsRequested} bins)${suffix}`,
        }
      }),
    [customerOrders, session],
  )

  const workspaceSummaries = useMemo(() => {
    const map: Record<
      string,
      {
        binsCount: number
        packedCount: number
        regularCount: number
        roomsCount: number
        membersCount: number
        onboardingComplete: boolean
      }
    > = {}
    for (const o of customerOrders) {
      const ws =
        primaryOrder?.reference === o.reference
          ? workspace
          : hydrated
            ? ensureOrderWorkspace(o)
            : null
      if (ws) {
        const regular = deliveredBins(ws, o).filter((b) => !b.isDonation)
        map[o.reference] = {
          binsCount: deliveredBins(ws, o).length,
          packedCount: regular.filter((b) => b.status === 'packed').length,
          regularCount: regular.length,
          roomsCount: ws.rooms.filter(r => r !== 'Donations').length,
          membersCount: ws.members.length,
          onboardingComplete: ws.onboardingComplete,
        }
      } else {
        map[o.reference] = {
          binsCount: 0,
          packedCount: 0,
          regularCount: 0,
          roomsCount: 5,
          membersCount: 1,
          onboardingComplete: o.status === 'out' || o.status === 'returned',
        }
      }
    }
    return map
  }, [customerOrders, hydrated, primaryOrder?.reference, workspace])

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  )

  const filteredBins = useMemo(() => {
    const q = binQuery.trim().toLowerCase()
    return bins.filter((bin) => {
      if (activeMember !== 'all' && bin.assigneeId !== activeMember) return false
      if (activeRoom !== 'all' && bin.room !== activeRoom) return false
      if (activeStatus !== 'all' && bin.status !== activeStatus) return false
      if (!q) return true
      const ownerName = memberMap[bin.assigneeId]?.name.toLowerCase() ?? ''
      const inItems = bin.items.some((i) => i.name.toLowerCase().includes(q))
      return (
        bin.code.toLowerCase().includes(q) ||
        bin.name.toLowerCase().includes(q) ||
        bin.room.toLowerCase().includes(q) ||
        ownerName.includes(q) ||
        inItems
      )
    })
  }, [bins, activeMember, activeRoom, activeStatus, binQuery, memberMap])

  useEffect(() => {
    setBinListPage(1)
  }, [activeMember, activeRoom, activeStatus, binQuery])

  const statusCounts = useMemo(() => {
    let packed = 0
    let packing = 0
    let unpacked = 0
    let empty = 0
    let donation = 0
    for (const b of bins) {
      if (b.isDonation || b.status === 'donation') donation += 1
      else if (b.status === 'packed') packed += 1
      else if (b.status === 'packing') packing += 1
      else if (b.status === 'unpacked') unpacked += 1
      else empty += 1
    }
    return { packed, packing, unpacked, empty, donation }
  }, [bins])

  const packedCount = statusCounts.packed
  const totalRegularBins = bins.filter((b) => !b.isDonation).length

  const binsGroupedByRoom = useMemo(() => {
    const map = new Map<string, BinRecord[]>()
    for (const room of rooms) {
      map.set(room, [])
    }
    for (const bin of filteredBins) {
      const existing = map.get(bin.room)
      if (existing) existing.push(bin)
      else map.set(bin.room, [bin])
    }
    return Array.from(map.entries()).filter(([, list]) => list.length > 0)
  }, [filteredBins, rooms])

  const BIN_LIST_PAGE_SIZE = 15
  const totalBinListPages = Math.max(1, Math.ceil(filteredBins.length / BIN_LIST_PAGE_SIZE))
  const pagedFilteredBins = useMemo(() => {
    const start = (binListPage - 1) * BIN_LIST_PAGE_SIZE
    return filteredBins.slice(start, start + BIN_LIST_PAGE_SIZE)
  }, [filteredBins, binListPage])

  const hasActiveFilter =
    Boolean(binQuery.trim()) ||
    activeRoom !== 'all' ||
    activeMember !== 'all' ||
    activeStatus !== 'all'

  function getStatusLabel(status: BinStatus): string {
    switch (status) {
      case 'donation':
        return 'Donation'
      case 'packed':
        return 'Packed'
      case 'unpacked':
        return 'Unpacked'
      case 'empty':
        return 'Empty'
      default:
        return 'Packing'
    }
  }

  function handleCycleBinStatus(code: string) {
    const orderCycle: BinStatus[] = ['empty', 'packing', 'packed', 'unpacked']
    commitWorkspace((prev) => ({
      ...prev,
      bins: prev.bins.map((b) => {
        if (b.code !== code || b.isDonation) return b
        const idx = orderCycle.indexOf(b.status)
        const nextStatus = orderCycle[(idx + 1) % orderCycle.length]
        return {
          ...b,
          status: nextStatus,
          name:
            (b.name === 'Empty Tote — Ready to Pack' || b.name === 'Ready to Pack') &&
            nextStatus !== 'empty'
              ? `${b.room === 'Unassigned' ? 'Move' : b.room} Tote`
              : b.name,
          updatedLabel: 'Just now',
        }
      }),
    }))
  }

  function toggleRoomExpanded(room: string) {
    setExpandedRooms((prev) => ({ ...prev, [room]: !prev[room] }))
  }

  function setAllRoomsExpanded(open: boolean) {
    const next: Record<string, boolean> = {}
    for (const [room] of binsGroupedByRoom) {
      next[room] = open
    }
    setExpandedRooms(next)
  }

  function handleExtendRental(orderRef: string) {
    const updated = extendOrderInAdminState(orderRef, 1)
    if (updated) {
      setOrders(loadAdminState().orders)
      flashToast(`Extended ${orderRef} by +1 week (+$49.99). Pickup updated.`)
    } else {
      flashToast(`Requested +1 week extension for ${orderRef} (+$49.99).`)
    }
  }

  function handleClaimScan(rawCode: string, keepScanning = true) {
    const parsed = parseScannedCode(rawCode)
    const code = parsed ?? normalizeBinCode(rawCode)
    const exists = bins.find((b) => b.code === code)
    if (!exists) {
      flashToast(
        `${code} isn't part of ${workspace.orderRef}. Scan one of your ${totalRegularBins} delivered totes.`,
      )
      setScanCodeInput('')
      return
    }
    if (exists.isDonation || exists.room !== 'Unassigned') {
      setScanCodeInput('')
      void navigate({ to: '/bin/$binCode', params: { binCode: code }, search: { order: workspace.orderRef } })
      return
    }
    commitWorkspace(prev => ({ ...prev, bins: prev.bins.map((b) =>
          b.code === code
            ? {
                ...b,
                assigneeId: scanAssignee,
                room: scanRoom,
                updatedLabel: 'Just scanned',
              }
            : b,
        ) }))
    setExpandedRooms((prev) => ({ ...prev, [scanRoom]: true }))
    setScanCodeInput('')

    if (keepScanning) {
      setBatchScanCodes((prev) => [code, ...prev.filter((c) => c !== code)])
      const who = memberMap[scanAssignee]?.name ?? 'Family'
      flashToast(`Assigned ${code} to ${who} · ${scanRoom}.`)
      return
    }
    void navigate({
      to: '/bin/$binCode',
      params: { binCode: code },
      search: { order: primaryOrder?.reference },
    })
  }

  function handleRapidBeepNext() {
    const nextUnassigned = bins.find((b) => !b.isDonation && b.room === 'Unassigned')
    if (nextUnassigned) {
      handleClaimScan(nextUnassigned.code, true)
      return
    }
    if (bins.length > 0) {
      flashToast(`All ${totalRegularBins} totes on ${workspace.orderRef} are already sorted.`)
      return
    }
    flashToast(`No totes delivered on ${workspace.orderRef} yet.`)
  }

  function handleScanSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!scanCodeInput.trim()) {
      handleRapidBeepNext()
      return
    }
    handleClaimScan(scanCodeInput, true)
  }

  function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = newMemberName.trim().slice(0, 24)
    if (!clean) return
    const cleanContact = newMemberContact.trim().slice(0, 64)
    const inviteChannel: FamilyMember['inviteChannel'] = !cleanContact
      ? 'local'
      : cleanContact.includes('@')
        ? 'email'
        : 'sms'
    const id = `${clean.toLowerCase().replace(/[^a-z0-9]/g, '') || 'helper'}-${Date.now().toString().slice(-3)}`
    const nextMember: FamilyMember = {
      id,
      name: clean,
      initials: makeMemberInitials(clean),
      accent: MEMBER_PALETTE[members.length % MEMBER_PALETTE.length],
      contact: cleanContact || undefined,
      inviteChannel,
      inviteStatus: cleanContact ? 'invited' : 'local',
    }
    commitWorkspace((prev) => ({ ...prev, members: [...prev.members, nextMember] }))
    setNewMemberName('')
    setNewMemberContact('')
    setAddingMember(false)
    flashToast(
      cleanContact
        ? `Invited ${clean} via ${inviteChannel === 'email' ? 'email' : 'text'} (${cleanContact}) to ${workspace.orderRef}.`
        : `Added ${clean} to ${workspace.orderRef}.`,
    )
  }

  function handleAddRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = newRoomName.trim().slice(0, 28)
    if (!clean) return
    if (!rooms.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      commitWorkspace((prev) => ({ ...prev, rooms: [...prev.rooms, clean] }))
      flashToast(`Added room "${clean}" to ${workspace.orderRef}.`)
    }
    setNewRoomName('')
    setAddingRoom(false)
  }

  function handleCopyInviteLink() {
    const ref = primaryOrder?.reference ?? workspace.orderRef
    const url = `${window.location.origin}/dashboard?order=${encodeURIComponent(ref)}`
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url)
    }
    flashToast(`Order ${ref} invite link copied. Share with helpers to pack together.`)
  }

  function handleUpgradeToPasskey() {
    if (!session) return
    const next: RenterSession = {
      ...session,
      authMethod: 'passkey',
    }
    saveRenterSession(next)
    setSession(next)
    flashToast(`Passkey saved for ${session.email}.`)
  }

  // ---- SIGNED-OUT LOGIN VIEW ----
  if (!session) {
    return (
      <section className="login-shell">
        <div className="container login-wrap">
          <div className="login-card">
            <div className="login-head">
              <Link to="/" className="login-logo-link" aria-label="ArkBins Home">
                <img
                  src="/assets/arkbins-tote-mark.svg"
                  alt=""
                  width={34}
                  height={30}
                  aria-hidden="true"
                />
              </Link>
              <h1>Sign in to ArkBins</h1>
              <p>Manage your rentals, track bins by room, and extend anytime.</p>
            </div>

            {magicLinkSentTo ? (
              <div className="login-magic-sent">
                <strong>Check your email</strong>
                <p>
                  We sent a one-tap sign-in link to <strong>{magicLinkSentTo}</strong>.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() =>
                    completeSignIn({
                      name: deriveNameFromEmail(magicLinkSentTo),
                      email: magicLinkSentTo,
                      phone: '(501) 555-0148',
                      orderRef: 'ARK-9657',
                      authMethod: 'magic-link',
                      signedInAt: new Date().toISOString(),
                      savedAddress: {
                        street: '412 W Markham St',
                        unit: 'Apt 4B',
                        city: 'Little Rock',
                        zip: '72201',
                        verified: true,
                      },
                    })
                  }
                >
                  Open Sign-In Link →
                </button>
                <button
                  type="button"
                  className="login-text-btn"
                  onClick={() => setMagicLinkSentTo(null)}
                >
                  Use a different email
                </button>
              </div>
            ) : (
              <>
                <div className="login-social-stack">
                  <button
                    type="button"
                    className="login-provider-btn"
                    onClick={() => handleOAuthOrPasskey('google')}
                  >
                    <GoogleIcon />
                    <span>Continue with Google</span>
                  </button>

                  <button
                    type="button"
                    className="login-provider-btn"
                    onClick={() => handleOAuthOrPasskey('passkey')}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                      <circle cx="10" cy="8" r="3.5" />
                      <path d="M4 19c0-3 2.7-5 6-5" />
                      <circle cx="17.5" cy="14.5" r="2.5" />
                      <path d="M17.5 17v4M19.5 19h-2" />
                    </svg>
                    <span>Sign in with Passkey</span>
                  </button>
                </div>

                <div className="login-divider">
                  <span>or</span>
                </div>

                <form className="login-form" onSubmit={handleLoginSubmit} noValidate>
                  <div className="field-group">
                    <label htmlFor="login-email">Email</label>
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={authEmail}
                      onChange={(e) => {
                        setAuthEmail(e.target.value)
                        if (authError) setAuthError(null)
                      }}
                    />
                  </div>

                  {authMode === 'password' && (
                    <div className="field-group">
                      <div className="login-label-row">
                        <label htmlFor="login-password">Password</label>
                        <button
                          type="button"
                          className="login-mode-link"
                          onClick={() => {
                            setAuthMode('magic-link')
                            setAuthError(null)
                          }}
                        >
                          Email a sign-in link instead
                        </button>
                      </div>
                      <input
                        id="login-password"
                        type="password"
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={authPassword}
                        onChange={(e) => {
                          setAuthPassword(e.target.value)
                          if (authError) setAuthError(null)
                        }}
                      />
                    </div>
                  )}

                  {authMode === 'magic-link' && (
                    <div className="login-label-row">
                      <span className="muted-inline">We&apos;ll email you a one-tap link.</span>
                      <button
                        type="button"
                        className="login-mode-link"
                        onClick={() => {
                          setAuthMode('password')
                          setAuthError(null)
                        }}
                      >
                        Use password
                      </button>
                    </div>
                  )}

                  {authError && <p className="field-error">{authError}</p>}

                  <button type="submit" className="btn btn-primary btn-block">
                    {authMode === 'password' ? 'Sign in' : 'Send sign-in link'}
                  </button>
                </form>
              </>
            )}

            <p className="login-foot">
              New to ArkBins? Your dashboard unlocks right after checkout.{' '}
              <Link to="/book" className="auth-inline-link">
                Reserve bins
              </Link>
            </p>
            <p className="login-legal">
              <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link>
            </p>
          </div>
        </div>
      </section>
    )
  }

  // ---- SIGNED-IN ADMIN-STYLE CUSTOMER DASHBOARD ----
  const isInsideRental = activeTab === 'rentals' && Boolean(search.order && primaryOrder)

  const breadcrumbNode =
    activeTab === 'overview' ? (
      'Overview'
    ) : activeTab === 'rentals' ? (
      isInsideRental && primaryOrder ? (
        <>
          <Link to="/dashboard" search={{ tab: 'rentals' }} className="breadcrumb-link">
            My Rentals
          </Link>{' '}
          / {primaryOrder.reference}
        </>
      ) : (
        'My Rentals'
      )
    ) : activeTab === 'scan' ? (
      'Scan Totes'
    ) : activeTab === 'new-rental' ? (
      'Book a Rental'
    ) : (
      'Account'
    )

  function renderRentalTicketCard(order: AdminOrder) {
    const meta = getCustomerOrderStatusMeta(order.status)
    const sum = workspaceSummaries[order.reference]
    const deliveredTotal = sum?.regularCount ?? 0
    const targetTotal = deliveredTotal > 0 ? deliveredTotal : order.binsRequested
    const pct =
      deliveredTotal > 0
        ? Math.round(((sum?.packedCount ?? 0) / Math.max(1, deliveredTotal)) * 100)
        : 0
    const isDemo =
      order.reference === DEMO_ACTIVE_ORDER_REF &&
      session &&
      order.customerEmail.toLowerCase() !== session.email.toLowerCase()

    return (
      <article key={order.reference} className="rental-ticket-card">
        <button
          type="button"
          className="rental-ticket-main"
          onClick={() => openRentalWorkspace(order.reference, 'totes')}
        >
          <div className="rental-ticket-top">
            <div className="rental-ticket-title-row">
              <span className="mono-val rental-ticket-ref">{order.reference}</span>
              <span className={`status-chip ${meta.cls}`}>{meta.label}</span>
              {isDemo && <span className="rental-demo-pill">50-Tote Demo</span>}
            </div>
            <span className="rental-ticket-chevron" aria-hidden="true">
              Open →
            </span>
          </div>

          <div className="rental-ticket-pkg">
            <strong>{order.packageName}</strong>
            <span>
              {order.binsRequested} totes · {order.dolliesRequested}{' '}
              {order.dolliesRequested === 1 ? 'dolly' : 'dollies'}
              {(order.donationBinsRequested ?? (order.includeDonationBin ? 1 : 0)) > 0
                ? ` · ${order.donationBinsRequested ?? 1} red donation`
                : ''}
            </span>
          </div>

          <div className="rental-ticket-meta">
            <div>
              <span>Delivery</span>
              <strong>{order.deliveryDate}</strong>
            </div>
            <div>
              <span>Pickup</span>
              <strong>{order.pickupDate}</strong>
            </div>
            <div>
              <span>Location</span>
              <strong>{order.city}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{formatCurrency(order.totalAmount)}</strong>
            </div>
          </div>

          <div className="rental-ticket-progress">
            <div className="rental-ticket-progress-head">
              <span>
                {deliveredTotal > 0
                  ? `${sum?.packedCount ?? 0} of ${targetTotal} totes packed`
                  : `Arrives ${order.deliveryDate}${order.deliveryWindow ? ` · ${order.deliveryWindow}` : ''}`}
              </span>
              <span>
                {sum?.roomsCount ?? 5} rooms · {sum?.membersCount ?? 1}{' '}
                {(sum?.membersCount ?? 1) === 1 ? 'person' : 'people'}
              </span>
            </div>
            {deliveredTotal > 0 && (
              <div className="entity-progress-track">
                <div className="entity-progress-fill" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
        </button>
      </article>
    )
  }

  const isOnboardingActive =
    activeTab === 'overview' && Boolean(primaryOrder) && !workspace.onboardingComplete

  if (isOnboardingActive && primaryOrder) {
    return (
      <div className="move-setup-viewport">
        <MoveSetupWizard
          order={primaryOrder}
          workspace={workspace}
          onComplete={handleCompleteSetup}
          onSkip={handleSkipSetup}
          onCopyInvite={handleCopyInviteLink}
        />
      </div>
    )
  }

  const activeOrders = customerOrders.filter((o) => o.status !== 'returned')
  const pastOrders = customerOrders.filter((o) => o.status === 'returned')
  const hasActiveRental = activeOrders.length > 0
  const activeFilterCount =
    (activeStatus !== 'all' ? 1 : 0) +
    (activeRoom !== 'all' ? 1 : 0) +
    (activeMember !== 'all' ? 1 : 0)

  const overviewStats = (() => {
    const packedTotal = activeOrders.reduce(
      (acc, o) => acc + (workspaceSummaries[o.reference]?.packedCount ?? 0),
      0,
    )
    const activeBinsTotal = activeOrders.reduce((acc, o) => {
      const reg = workspaceSummaries[o.reference]?.regularCount ?? 0
      return acc + (reg > 0 ? reg : o.binsRequested)
    }, 0)
    const boxesSaved = customerOrders.reduce((acc, o) => acc + o.binsRequested, 0)

    const nextActive = activeOrders[0]
    let nextMilestoneLabel = 'Next Move'
    let nextMilestoneValue = 'Ready'
    let nextMilestoneSub = 'Book when ready'

    if (nextActive) {
      const isDelivered = nextActive.status === 'out'
      const targetDateStr = isDelivered ? nextActive.pickupDate : nextActive.deliveryDate
      nextMilestoneLabel = isDelivered ? 'Pickup' : 'Delivery'
      const parsed = Date.parse(targetDateStr)
      if (!Number.isNaN(parsed)) {
        const diffDays = Math.ceil((parsed - Date.now()) / 86_400_000)
        nextMilestoneValue =
          diffDays <= 0 ? 'Today' : diffDays === 1 ? '1 day' : `${diffDays} days`
      } else {
        nextMilestoneValue = targetDateStr
      }
      nextMilestoneSub = targetDateStr
    }

    const packedPct =
      activeBinsTotal > 0 ? Math.round((packedTotal / activeBinsTotal) * 100) : 0

    return {
      packedTotal,
      activeBinsTotal,
      packedPct,
      nextMilestoneLabel,
      nextMilestoneValue,
      nextMilestoneSub,
      boxesSaved,
      totalMoves: customerOrders.length,
      pastCount: pastOrders.length,
    }
  })()

  function renderPastMoveRow(order: AdminOrder) {
    return (
      <button
        key={order.reference}
        type="button"
        className="past-move-row"
        onClick={() => openRentalWorkspace(order.reference, 'receipt')}
      >
        <div className="past-move-main">
          <div className="past-move-top">
            <span className="mono-val past-move-ref">{order.reference}</span>
            <strong className="past-move-pkg">{order.packageName}</strong>
          </div>
          <span className="past-move-meta">
            {order.deliveryDate} – {order.pickupDate} · {order.binsRequested} totes ·{' '}
            {formatCurrency(order.totalAmount)}
          </span>
        </div>
        <div className="past-move-right">
          <span className="status-chip status-returned">Returned</span>
          <span className="past-move-arrow" aria-hidden="true">→</span>
        </div>
      </button>
    )
  }

  return (
    <CustomerShell
      activeTab={activeTab}
      breadcrumb={breadcrumbNode}
      session={session}
      rentalsCount={customerOrders.length}
      hasActiveRental={hasActiveRental}
      activeOrderRef={primaryOrder?.reference}
      toast={toast}
    >
      {/* ===================== OVERVIEW TAB ===================== */}
      {activeTab === 'overview' && (
        <>
          <div className="admin-page-head">
            <div>
              <h1>Welcome back, {session.name.split(' ')[0]}</h1>
            </div>
          </div>

          <section className="customer-stat-grid" aria-label="Move summary">
            <div className="customer-stat-card">
              <span className="customer-stat-label">Totes Packed</span>
              <strong className="customer-stat-value">
                {overviewStats.activeBinsTotal > 0
                  ? `${overviewStats.packedTotal} / ${overviewStats.activeBinsTotal}`
                  : '—'}
              </strong>
              <span className="customer-stat-sub">
                {overviewStats.activeBinsTotal > 0
                  ? `${overviewStats.packedPct}% packed`
                  : 'No active rental'}
              </span>
            </div>

            <div className="customer-stat-card">
              <span className="customer-stat-label">{overviewStats.nextMilestoneLabel}</span>
              <strong className="customer-stat-value">{overviewStats.nextMilestoneValue}</strong>
              <span className="customer-stat-sub">{overviewStats.nextMilestoneSub}</span>
            </div>

            <div className="customer-stat-card">
              <span className="customer-stat-label">Moves</span>
              <strong className="customer-stat-value">{overviewStats.totalMoves}</strong>
              <span className="customer-stat-sub">
                {activeOrders.length} active · {overviewStats.pastCount} past
              </span>
            </div>
          </section>

          {(() => {
            const ownActive = activeOrders.filter(
              (o) =>
                !(
                  o.reference === DEMO_ACTIVE_ORDER_REF &&
                  o.customerEmail.toLowerCase() !== session.email.toLowerCase()
                ),
            )
            const demoOnlyOrders = activeOrders.filter(
              (o) =>
                o.reference === DEMO_ACTIVE_ORDER_REF &&
                o.customerEmail.toLowerCase() !== session.email.toLowerCase(),
            )
            const visiblePast = showAllPastMoves ? pastOrders : pastOrders.slice(0, 3)

            return (
              <>
                {(ownActive.length > 0 || activeOrders.length > 0) && (
                  <div className="rental-ticket-stack">
                    {(ownActive.length > 0 ? ownActive : activeOrders).map((order) =>
                      renderRentalTicketCard(order),
                    )}
                  </div>
                )}

                {ownActive.length > 0 && demoOnlyOrders.length > 0 && (
                  <div className="demo-orders-divider">
                    <span>Sample 50-tote active move</span>
                    <div className="rental-ticket-stack">
                      {demoOnlyOrders.map((order) => renderRentalTicketCard(order))}
                    </div>
                  </div>
                )}

                {pastOrders.length > 0 && (
                  <section className="past-moves-section">
                    <div className="past-moves-head">
                      <h2>Past Moves ({pastOrders.length})</h2>
                      {pastOrders.length > 3 && (
                        <button
                          type="button"
                          className="login-mode-link"
                          onClick={() => setShowAllPastMoves((v) => !v)}
                        >
                          {showAllPastMoves ? 'Show fewer' : `Show all ${pastOrders.length}`}
                        </button>
                      )}
                    </div>
                    <div className="past-moves-list">
                      {visiblePast.map((order) => renderPastMoveRow(order))}
                    </div>
                  </section>
                )}
              </>
            )
          })()}
        </>
      )}

      {/* ===================== MY RENTALS TAB (LIST OR RENTAL WORKSPACE) ===================== */}
      {activeTab === 'rentals' && !search.order && (
        <>
          <div className="admin-page-head">
            <div>
              <h1>My Rentals</h1>
            </div>
            <div className="admin-head-actions">
              <Link
                to="/dashboard"
                search={{ tab: 'new-rental' }}
                className="btn btn-primary btn-sm"
              >
                + Book a Rental
              </Link>
            </div>
          </div>

          {activeOrders.length > 0 && (
            <div className="rental-ticket-stack">
              {activeOrders.map((order) => renderRentalTicketCard(order))}
            </div>
          )}

          {pastOrders.length > 0 && (
            <section className="past-moves-section">
              <div className="past-moves-head">
                <h2>Past Moves ({pastOrders.length})</h2>
              </div>
              <div className="past-moves-list">
                {pastOrders.map((order) => renderPastMoveRow(order))}
              </div>
            </section>
          )}
        </>
      )}

      {activeTab === 'rentals' && search.order && primaryOrder && (
        <>
          <div className="rental-workspace-head">
            <div className="rental-workspace-head-left">
              <Link
                to="/dashboard"
                search={{ tab: 'rentals' }}
                className="back-link"
              >
                ← All Rentals
              </Link>
              <div className="rental-workspace-title-row">
                <h1>{primaryOrder.reference}</h1>
                <span className={`status-chip ${getCustomerOrderStatusMeta(primaryOrder.status).cls}`}>
                  {getCustomerOrderStatusMeta(primaryOrder.status).label}
                </span>
              </div>
              <p>
                {primaryOrder.packageName} · {primaryOrder.binsRequested} totes,{' '}
                {primaryOrder.dolliesRequested}{' '}
                {primaryOrder.dolliesRequested === 1 ? 'dolly' : 'dollies'}
                {(primaryOrder.donationBinsRequested ?? (primaryOrder.includeDonationBin ? 1 : 0)) > 0
                  ? `, ${primaryOrder.donationBinsRequested ?? 1} red donation`
                  : ''}{' '}
                · Delivery {primaryOrder.deliveryDate} → Pickup {primaryOrder.pickupDate}
              </p>
            </div>

            <div className="admin-head-actions">
              {totalRegularBins === 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleCopyInviteLink}
                >
                  Share Invite Link
                </button>
              )}
              {primaryOrder.status !== 'returned' && totalRegularBins > 0 && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={() => handleExtendRental(primaryOrder.reference)}
                  >
                    Extend +1 Week
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={handleCloseOutMove}
                  >
                    Close Out Move
                  </button>
                </>
              )}
            </div>
          </div>

          {primaryOrder.status === 'returned' && (
            <div className="past-archive-banner" role="status">
              <strong>Move completed</strong>
              <span>
                {primaryOrder.returnedAt ? `Returned ${primaryOrder.returnedAt} · ` : ''}
                Your logged tote items and receipt stay saved here for reference.
              </span>
            </div>
          )}

          <div className="rental-section-bar" role="tablist" aria-label="Rental sections">
            <button
              type="button"
              role="tab"
              aria-selected={rentalSection === 'totes'}
              className={`rental-section-tab${rentalSection === 'totes' ? ' active' : ''}`}
              onClick={() => openRentalWorkspace(primaryOrder.reference, 'totes')}
            >
              <span>Totes</span>
              <span className="rental-section-badge">
                {totalRegularBins > 0 ? totalRegularBins : `0/${primaryOrder.binsRequested}`}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rentalSection === 'rooms'}
              className={`rental-section-tab${rentalSection === 'rooms' ? ' active' : ''}`}
              onClick={() => openRentalWorkspace(primaryOrder.reference, 'rooms')}
            >
              <span>Rooms &amp; People</span>
              <span className="rental-section-badge">
                {rooms.filter(r => r !== 'Donations').length} · {members.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rentalSection === 'receipt'}
              className={`rental-section-tab${rentalSection === 'receipt' ? ' active' : ''}`}
              onClick={() => openRentalWorkspace(primaryOrder.reference, 'receipt')}
            >
              <span>Receipt</span>
            </button>
          </div>

          {/* ---------- RENTAL SECTION: TOTES ---------- */}
          {rentalSection === 'totes' && (() => {
            const sortedRegularCount = bins.filter(
              (b) => !b.isDonation && b.room !== 'Unassigned',
            ).length
            return (
            <>
              {sortedRegularCount >= 12 && (
                <div className="rental-totes-toolbar-head">
                  <span className="table-sub">
                    <strong>{packedCount}</strong> of {totalRegularBins} totes packed
                    {statusCounts.donation > 0 ? ` · +${statusCounts.donation} donation` : ''}
                  </span>
                  <div className="seg-control" role="tablist" aria-label="Bin display view">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={binViewMode === 'rooms'}
                      className={`seg-btn${binViewMode === 'rooms' ? ' active' : ''}`}
                      onClick={() => setBinViewMode('rooms')}
                    >
                      By Room
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={binViewMode === 'grid'}
                      className={`seg-btn${binViewMode === 'grid' ? ' active' : ''}`}
                      onClick={() => setBinViewMode('grid')}
                    >
                      Tote Wall
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={binViewMode === 'list'}
                      className={`seg-btn${binViewMode === 'list' ? ' active' : ''}`}
                      onClick={() => setBinViewMode('list')}
                    >
                      List
                    </button>
                  </div>
                </div>
              )}

          {totalRegularBins === 0 ? (
            <div className="admin-card awaiting-delivery-card">
              <div className="awaiting-calm-hero">
                <div className="customer-live-tracker" aria-label="Delivery progress">
                  <span className="tracker-step is-done">1. Booked</span>
                  <span className={`tracker-step${primaryOrder.status === 'loaded' ? ' is-active' : ''}`}>
                    2. On Truck
                  </span>
                  <span className="tracker-step">3. Delivered</span>
                </div>
                <span className="move-setup-step-kicker">
                  {primaryOrder.status === 'loaded'
                    ? `Out for delivery${(() => {
                        const drv = getStaffMember(loadAdminState(), primaryOrder.assignedDriverId)
                        return drv ? ` · Driver: ${drv.name.split(' ')[0]}` : ''
                      })()}`
                    : 'Delivery scheduled'}
                </span>
                <h2>
                  {primaryOrder.status === 'loaded'
                    ? `Loaded on truck · Arriving ${primaryOrder.deliveryDate}`
                    : `Arrives ${primaryOrder.deliveryDate} · ${primaryOrder.deliveryWindow || '9:00 AM – 12:00 PM'}`}
                </h2>
                <p>
                  {primaryOrder.status === 'loaded'
                    ? `Your ${primaryOrder.binsRequested} totes are scanned onto the truck and headed your way. They unlock here as soon as our driver completes drop-off.`
                    : `Your ${primaryOrder.binsRequested} physical QR totes will unlock inside ${primaryOrder.reference} as soon as our driver scans them onto your porch.`}
                </p>
                <div className="awaiting-calm-actions">
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={() => openRentalWorkspace(primaryOrder.reference, 'rooms')}
                  >
                    Edit Rooms &amp; People ({rooms.filter(r => r !== 'Donations').length} · {members.length})
                  </button>
                  <button
                    type="button"
                    className="login-text-btn"
                    onClick={handleSimulateDelivery}
                  >
                    Preview delivery drop-off →
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <div className="admin-card">
            {unassignedBins.length > 0 && (
              <section className="sort-panel">
                {!sortedRegularCount && <h2>{totalRegularBins} totes arrived</h2>}
                <div className="sort-strip">
                  <strong>{unassignedBins.length} left</strong>
                  <Link to="/dashboard" search={{ tab: 'scan', order: primaryOrder.reference }}>Scan</Link>
                  <button type="button" className="login-text-btn" aria-expanded={bulkSheetOpen}
                    onClick={() => setBulkSheetOpen(v => !v)}>
                    {bulkSheetOpen ? 'Close' : 'Assign in bulk'}
                  </button>
                </div>
                <progress aria-label="Totes assigned" value={sortedRegularCount} max={totalRegularBins} />
                {bulkSheetOpen && <div className="quick-pick">
                  <select aria-label="Person" value={recipient} onChange={e => setRecipient(e.target.value)}>
                    <option value="">Choose person</option>
                    {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <select aria-label="Room" value={batchAssignRoom} onChange={e => setBatchAssignRoom(e.target.value)}>
                    <option value="">Choose room</option>
                    {rooms.filter(r => r !== 'Donations' && r !== 'Unassigned').map(r => <option key={r}>{r}</option>)}
                  </select>
                  <p>Tap the numbers on your lids. No scan needed.</p>
                  <div className="sort-strip">
                    {[5,10].filter(n => n < unassignedBins.length).map(n =>
                      <button key={n} type="button" className="login-text-btn" onClick={() => setPicked(unassignedBins.slice(0,n).map(b => b.code))}>First {n}</button>)}
                    <button type="button" className="login-text-btn" onClick={() => setPicked(unassignedBins.map(b => b.code))}>Select all</button>
                    <button type="button" className="login-text-btn" onClick={() => setPicked([])}>Clear</button>
                  </div>
                  <div className="pick-grid">
                    {unassignedBins.map(({code}) => <button type="button" key={code} aria-label={code} aria-pressed={picked.includes(code)}
                      onClick={() => setPicked(old => old.includes(code) ? old.filter(c => c !== code) : [...old,code])}>
                      {code.replace(/^BIN-/, '')}
                    </button>)}
                  </div>
                  <button type="button" className="btn btn-primary" disabled={!recipient || !batchAssignRoom || !picked.length} onClick={assignPicked}>
                    Assign {picked.length}{batchAssignRoom && ' to ' + batchAssignRoom}
                  </button>
                </div>}
              </section>
            )}
            {sortedRegularCount >= 12 && (
              <div className="totes-filter-shell">
                <div className="totes-search-row">
                  <div className="move-search-bar compact">
                    <input
                      type="search"
                      enterKeyHint="search"
                      placeholder="Search items, BIN-042, room..."
                      value={binQuery}
                      onChange={(e) => setBinQuery(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className={`totes-filter-toggle${filtersOpen || activeFilterCount > 0 ? ' active' : ''}`}
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((v) => !v)}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M3 6h18M7 12h10M10 18h4" strokeLinecap="round" />
                    </svg>
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="totes-filter-badge">{activeFilterCount}</span>
                    )}
                  </button>
                </div>

                {!filtersOpen && activeFilterCount > 0 && (
                  <div className="totes-active-chips">
                    {activeStatus !== 'all' && (
                      <button
                        type="button"
                        className="totes-active-chip"
                        onClick={() => setActiveStatus('all')}
                      >
                        Status: {activeStatus} ×
                      </button>
                    )}
                    {activeRoom !== 'all' && (
                      <button
                        type="button"
                        className="totes-active-chip"
                        onClick={() => setActiveRoom('all')}
                      >
                        Room: {activeRoom} ×
                      </button>
                    )}
                    {activeMember !== 'all' && (
                      <button
                        type="button"
                        className="totes-active-chip"
                        onClick={() => setActiveMember('all')}
                      >
                        {memberMap[activeMember]?.name ?? 'Person'} ×
                      </button>
                    )}
                    <button
                      type="button"
                      className="login-mode-link"
                      onClick={() => {
                        setBinQuery('')
                        setActiveRoom('all')
                        setActiveMember('all')
                        setActiveStatus('all')
                      }}
                    >
                      Clear
                    </button>
                  </div>
                )}

                {filtersOpen && (
                  <div className="totes-filter-drawer">
                    <div className="totes-filter-group">
                      <span className="totes-filter-label">Status</span>
                      <div className="status-pill-bar" role="group" aria-label="Filter by packing status">
                        {(
                          [
                            ['all', `All (${bins.length})`],
                            ['packed', `Packed (${statusCounts.packed})`],
                            ['packing', `Packing (${statusCounts.packing})`],
                            ['unpacked', `Unpacked (${statusCounts.unpacked})`],
                            ['empty', `Empty (${statusCounts.empty})`],
                            ['donation', `Donation (${statusCounts.donation})`],
                          ] as const
                        ).map(([st, label]) => (
                          <button
                            key={st}
                            type="button"
                            className={`member-chip sm${activeStatus === st ? ' active' : ''}`}
                            onClick={() => setActiveStatus(st)}
                          >
                            {st !== 'all' && <i className={`legend-dot seg-${st}`} aria-hidden="true" />}
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="totes-filter-group">
                      <label className="totes-filter-label" htmlFor="totes-room-filter">
                        Room folder
                      </label>
                      <select
                        id="totes-room-filter"
                        className="room-filter-select"
                        aria-label="Filter by room"
                        value={activeRoom}
                        onChange={(e) => setActiveRoom(e.target.value)}
                      >
                        <option value="all">All Folders ({rooms.length})</option>
                        {rooms.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="totes-filter-group">
                      <span className="totes-filter-label">Person</span>
                      <div className="member-chips-bar">
                        <button
                          type="button"
                          className={`member-chip sm${activeMember === 'all' ? ' active' : ''}`}
                          onClick={() => setActiveMember('all')}
                        >
                          Everyone
                        </button>
                        {members.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`member-chip sm${activeMember === m.id ? ' active' : ''}`}
                            onClick={() => setActiveMember(m.id)}
                          >
                            <span className="member-dot sm" style={{ background: m.accent }} aria-hidden="true">
                              {m.initials}
                            </span>
                            {m.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="bins-results-actions">
                  <span className="table-sub">
                    Showing <strong>{filteredBins.length}</strong> of {bins.length} totes
                  </span>
                  {hasActiveFilter && (
                    <button
                      type="button"
                      className="login-mode-link"
                      onClick={() => {
                        setBinQuery('')
                        setActiveRoom('all')
                        setActiveMember('all')
                        setActiveStatus('all')
                      }}
                    >
                    Reset filters
                  </button>
                )}
                {binViewMode === 'rooms' && binsGroupedByRoom.length > 1 && !hasActiveFilter && (
                  <div className="room-expand-controls">
                    <button
                      type="button"
                      className="login-mode-link"
                      onClick={() => setAllRoomsExpanded(true)}
                    >
                      Expand all
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      className="login-mode-link"
                      onClick={() => setAllRoomsExpanded(false)}
                    >
                      Collapse all
                    </button>
                  </div>
                )}
                </div>
              </div>
            )}
            {sortedRegularCount > 0 && (filteredBins.length === 0 ? (
              <div className="empty-filter-state">
                <strong>No totes match that filter</strong>
                <p>Try clearing your search or switching rooms.</p>
                <button
                  type="button"
                  className="btn btn-outline-clean btn-sm"
                  onClick={() => {
                    setBinQuery('')
                    setActiveRoom('all')
                    setActiveMember('all')
                    setActiveStatus('all')
                  }}
                >
                  Show All {bins.length} Totes
                </button>
              </div>
            ) : binViewMode === 'rooms' ? (
              <div className="room-accordion-stack">
                {binsGroupedByRoom.map(([room, roomBins]) => {
                  const isOpen = hasActiveFilter ? true : Boolean(expandedRooms[room])
                  const roomPacked = roomBins.filter(
                    (b) => b.status === 'packed' || b.status === 'unpacked' || b.status === 'donation',
                  ).length
                  const pct = Math.round((roomPacked / Math.max(1, roomBins.length)) * 100)

                  return (
                    <section key={room} className={`room-accordion${isOpen ? ' is-open' : ''}`}>
                      <button
                        type="button"
                        className="room-accordion-head"
                        aria-expanded={isOpen}
                        onClick={() => toggleRoomExpanded(room)}
                      >
                        <div className="room-accordion-left">
                          <span className="room-chevron" aria-hidden="true">
                            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M6 4l4 4-4 4" />
                            </svg>
                          </span>
                          <div>
                            <strong>{room}</strong>
                            <span className="room-accordion-sub">
                              {roomBins.length} {roomBins.length === 1 ? 'tote' : 'totes'} · {roomPacked} ready
                            </span>
                          </div>
                        </div>

                        <div className="room-accordion-right">
                          <div className="room-mini-track" aria-hidden="true">
                            <div className="room-mini-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="room-pct mono-val">{pct}%</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="room-tote-grid">
                          {roomBins.map((bin) => {
                            const person = memberMap[bin.assigneeId]
                            return (
                              <div
                                key={bin.code}
                                className="tote-compact-card"
                              >
                                <div className="tote-compact-top">
                                  <Link
                                    to="/bin/$binCode"
                                    params={{ binCode: bin.code }}
                                    className="bin-code-link mono-val"
                                  >
                                    {bin.code}
                                  </Link>
                                  {bin.isDonation ? (
                                    <span className="status-chip status-donation">Donation</span>
                                  ) : (
                                    <button
                                      type="button"
                                      className={`status-chip status-${bin.status} status-tap-cycle`}
                                      title="Tap to advance status"
                                      onClick={() => handleCycleBinStatus(bin.code)}
                                    >
                                      {getStatusLabel(bin.status)}
                                    </button>
                                  )}
                                </div>

                                <Link
                                  to="/bin/$binCode"
                                  params={{ binCode: bin.code }}
                                  className="tote-compact-body"
                                >
                                  <strong>{bin.name}</strong>
                                  <p>
                                    {bin.items.length > 0
                                      ? bin.items
                                          .slice(0, 2)
                                          .map((i) => i.name)
                                          .join(' · ')
                                      : 'Empty — tap to add items or photo'}
                                  </p>
                                </Link>

                                <div className="tote-compact-foot">
                                  <span className="tote-owner-mini">
                                    {person && (
                                      <span
                                        className="member-dot xs"
                                        style={{ background: person.accent }}
                                        aria-hidden="true"
                                      >
                                        {person.initials}
                                      </span>
                                    )}
                                    {person?.name ?? 'Family'}
                                  </span>
                                  <span className="tote-meta-mini">
                                    {bin.items.length} {bin.items.length === 1 ? 'item' : 'items'}
                                    {bin.photos.length > 0
                                      ? ` · ${bin.photos.length} ${bin.photos.length === 1 ? 'photo' : 'photos'}`
                                      : ''}
                                  </span>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </section>
                  )
                })}
              </div>
            ) : binViewMode === 'grid' ? (
              <div className="tote-wall-grid">
                {filteredBins.map((bin) => {
                  const person = memberMap[bin.assigneeId]
                  return (
                    <Link
                      key={bin.code}
                      to="/bin/$binCode"
                      params={{ binCode: bin.code }}
                      className={`tote-wall-tile tone-${bin.status}`}
                    >
                      <div className="tote-wall-head">
                        <span className="mono-val">{bin.code}</span>
                        <span className={`wall-status-dot seg-${bin.status}`} title={getStatusLabel(bin.status)} />
                      </div>
                      <strong className="tote-wall-title">{bin.name}</strong>
                      <div className="tote-wall-foot">
                        <span className="truncate-line">{bin.room}</span>
                        {person && (
                          <span
                            className="member-dot xs"
                            style={{ background: person.accent }}
                            title={person.name}
                          >
                            {person.initials}
                          </span>
                        )}
                      </div>
                    </Link>
                  )
                })}
              </div>
            ) : (
              <>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Bin ID</th>
                        <th>Label &amp; Contents</th>
                        <th>Room</th>
                        <th>Assigned To</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedFilteredBins.map((bin) => {
                        const person = memberMap[bin.assigneeId]
                        return (
                          <tr key={bin.code}>
                            <td>
                              <Link
                                to="/bin/$binCode"
                                params={{ binCode: bin.code }}
                                className="bin-code-link mono-val"
                              >
                                {bin.code}
                              </Link>
                            </td>
                            <td>
                              <strong>{bin.name}</strong>
                              <span className="table-sub">
                                {bin.items.length > 0
                                  ? bin.items
                                      .slice(0, 3)
                                      .map((i) => i.name)
                                      .join(', ')
                                  : 'Empty — no items tagged yet'}
                              </span>
                            </td>
                            <td>{bin.room}</td>
                            <td>{person?.name ?? 'Family'}</td>
                            <td>
                              <span className={`status-chip status-${bin.status}`}>
                                {getStatusLabel(bin.status)}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <Link
                                to="/bin/$binCode"
                                params={{ binCode: bin.code }}
                                className="admin-text-link"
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

                {filteredBins.length > BIN_LIST_PAGE_SIZE && (
                  <div className="ledger-pagination">
                    <span className="table-sub">
                      Showing {(binListPage - 1) * BIN_LIST_PAGE_SIZE + 1}–
                      {Math.min(binListPage * BIN_LIST_PAGE_SIZE, filteredBins.length)} of{' '}
                      {filteredBins.length} totes
                    </span>
                    <div className="move-app-actions">
                      <button
                        type="button"
                        className="btn btn-outline-clean btn-sm"
                        disabled={binListPage <= 1}
                        onClick={() => setBinListPage((p) => Math.max(1, p - 1))}
                      >
                        ← Prev
                      </button>
                      <span className="table-sub">
                        Page {binListPage} / {totalBinListPages}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline-clean btn-sm"
                        disabled={binListPage >= totalBinListPages}
                        onClick={() => setBinListPage((p) => Math.min(totalBinListPages, p + 1))}
                      >
                        Next →
                      </button>
                    </div>
                  </div>
                )}
              </>
            ))}
          </div>
          )}
            </>
            )
          })()}

          {/* ---------- RENTAL SECTION: ROOMS & PEOPLE ---------- */}
          {rentalSection === 'rooms' && (
            <>
              <div className="rental-section-actions-bar">
                <span className="table-sub">
                  People and rooms below belong to <strong>{primaryOrder.reference}</strong>.
                </span>
                <div className="admin-head-actions">
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={handleCopyInviteLink}
                  >
                    Copy Invite Link
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-clean btn-sm"
                    onClick={() => setAddingRoom((v) => !v)}
                  >
                    + Add Room
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setAddingMember((v) => !v)}
                  >
                    + Invite Person
                  </button>
                </div>
              </div>

              {addingRoom && (
                <form className="inline-add-bar" onSubmit={handleAddRoom} style={{ marginBottom: 16 }}>
                  <input
                    type="text"
                    placeholder="Room name (e.g. Garage, Nursery, Home Office)..."
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="btn btn-primary btn-sm">
                    Save Room
                  </button>
                </form>
              )}

              {addingMember && (
                <form className="inline-add-bar invite-add-bar" onSubmit={handleAddMember} style={{ marginBottom: 16 }}>
                  <input
                    type="text"
                    placeholder="Name (e.g. Sarah, Dad, Leo)"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    autoFocus
                  />
                  <input
                    type="text"
                    placeholder="Phone or email to invite (optional)"
                    value={newMemberContact}
                    onChange={(e) => setNewMemberContact(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm">
                    Add &amp; Invite
                  </button>
                </form>
              )}

              <div className="admin-card" style={{ marginBottom: 20 }}>
                <div className="admin-card-head">
                  <div>
                    <h2>People &amp; Invites ({members.length})</h2>
                    <p>
                      Invite family or helpers by phone/email to scan totes on their phone, or add kids as label-only helpers.
                    </p>
                  </div>
                </div>

                <div className="entity-card-grid">
                  {members.map((member) => {
                    const personBins = bins.filter((b) => b.assigneeId === member.id)
                    const personPacked = personBins.filter((b) => b.status === 'packed').length
                    const pct = personBins.length
                      ? Math.round((personPacked / personBins.length) * 100)
                      : 0
                    const statusBadge =
                      member.inviteStatus === 'owner'
                        ? 'Owner'
                        : member.inviteStatus === 'joined'
                          ? 'Joined'
                          : member.inviteStatus === 'invited'
                            ? member.inviteChannel === 'email'
                              ? 'Email Invite Sent'
                              : 'SMS Invite Sent'
                            : 'Label Only'
                    return (
                      <div key={member.id} className="entity-card">
                        <div className="person-card-id">
                          <span
                            className="member-dot lg"
                            style={{ background: member.accent }}
                            aria-hidden="true"
                          >
                            {member.initials}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="person-card-title-row">
                              <h3>{member.name}</h3>
                              <span className={`invite-status-pill tone-${member.inviteStatus ?? 'local'}`}>
                                {statusBadge}
                              </span>
                            </div>
                            <span className="entity-meta">
                              {personBins.length} {personBins.length === 1 ? 'tote' : 'totes'} ·{' '}
                              {personPacked} packed
                              {member.contact ? ` · ${member.contact}` : ''}
                            </span>
                          </div>
                        </div>
                        <div className="entity-progress-track">
                          <div className="entity-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="entity-card-actions">
                          <button
                            type="button"
                            className="admin-text-link"
                            onClick={() => {
                              setActiveMember(member.id)
                              setActiveRoom('all')
                              openRentalWorkspace(primaryOrder.reference, 'totes')
                            }}
                          >
                            View Totes
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-clean btn-sm"
                            onClick={() => {
                              setScanAssignee(member.id)
                              void navigate({
                                to: '/dashboard',
                                search: { tab: 'scan', order: primaryOrder.reference },
                              })
                            }}
                          >
                            + Scan for {member.name}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>Folders ({rooms.length})</h2>
                    <p>Group totes by destination room so movers drop stacks in the right place.</p>
                  </div>
                </div>

                <div className="entity-card-grid">
                  {rooms.map((room) => {
                    const roomBins = bins.filter((b) => b.room === room)
                    const roomPacked = roomBins.filter((b) => b.status === 'packed').length
                    const pct = roomBins.length ? Math.round((roomPacked / roomBins.length) * 100) : 0
                    return (
                      <div key={room} className="entity-card">
                        <div className="entity-card-top">
                          <div>
                            <h3>{room}</h3>
                            <span className="entity-meta">
                              {roomBins.length} {roomBins.length === 1 ? 'tote' : 'totes'} ·{' '}
                              {roomPacked} packed
                            </span>
                          </div>
                        </div>
                        <div className="entity-progress-track">
                          <div className="entity-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="entity-card-actions">
                          <button
                            type="button"
                            className="admin-text-link"
                            onClick={() => {
                              setActiveRoom(room)
                              setActiveMember('all')
                              setExpandedRooms((prev) => ({ ...prev, [room]: true }))
                              openRentalWorkspace(primaryOrder.reference, 'totes')
                            }}
                          >
                            View Totes
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-clean btn-sm"
                            onClick={() => {
                              setScanRoom(room)
                              void navigate({
                                to: '/dashboard',
                                search: { tab: 'scan', order: primaryOrder.reference },
                              })
                            }}
                          >
                            + Scan into Room
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {/* ---------- RENTAL SECTION: DETAILS & RECEIPT ---------- */}
          {rentalSection === 'receipt' && (
            <div className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>Order {primaryOrder.reference} · Itemized Receipt</h2>
                  <p>
                    {primaryOrder.deliveryAddress || primaryOrder.city}
                    {primaryOrder.pickupAddress &&
                    primaryOrder.pickupAddress !== primaryOrder.deliveryAddress
                      ? ` → Pickup: ${primaryOrder.pickupAddress}`
                      : ''}
                  </p>
                </div>
                <div className="admin-head-actions">
                  {primaryOrder.status !== 'returned' && (
                    <button
                      type="button"
                      className="btn btn-outline-clean btn-sm"
                      onClick={() => handleExtendRental(primaryOrder.reference)}
                    >
                      Extend +1 Week ($49.99)
                    </button>
                  )}
                  <Link
                    to="/dashboard"
                    search={{ tab: 'new-rental' }}
                    className="btn btn-primary btn-sm"
                  >
                    Rent Again
                  </Link>
                </div>
              </div>

              {primaryOrder.deliveryProofPhoto && (
                <div className="customer-proof-strip" style={{ marginBottom: 20 }}>
                  <img src={primaryOrder.deliveryProofPhoto} alt="Porch drop-off proof" />
                  <div>
                    <strong>Porch Drop-Off Confirmed</strong>
                    <p>
                      {primaryOrder.deliveryProofNote ||
                        'Bins delivered and verified on your porch.'}{' '}
                      {primaryOrder.deliveredAt ? `(${primaryOrder.deliveredAt})` : ''}
                    </p>
                  </div>
                </div>
              )}

              <div className="customer-receipt-grid">
                <div className="customer-receipt-lines">
                  <h3>Itemized Breakdown</h3>
                  <p className="receipt-eco-note">
                    {primaryOrder.binsRequested} reusable totes — {primaryOrder.binsRequested} single-use cardboard boxes skipped on this move.
                  </p>
                  {primaryOrder.itemizedLines && primaryOrder.itemizedLines.length > 0 ? (
                    primaryOrder.itemizedLines.map((line, idx) => (
                      <div key={`${line.label}-${idx}`} className="summary-line itemized">
                        <div>
                          <span className="summary-item-title">{line.label}</span>
                          {line.detail && <span className="summary-item-sub">{line.detail}</span>}
                        </div>
                        <strong>{line.isFree ? 'Free' : formatCurrency(line.amount)}</strong>
                      </div>
                    ))
                  ) : (
                    <>
                      <div className="summary-line itemized">
                        <div>
                          <span className="summary-item-title">
                            {primaryOrder.packageName} ({primaryOrder.binsRequested} bins,{' '}
                            {primaryOrder.dolliesRequested}{' '}
                            {primaryOrder.dolliesRequested === 1 ? 'dolly' : 'dollies'})
                          </span>
                          <span className="summary-item-sub">2-week rental · statewide delivery &amp; pickup</span>
                        </div>
                        <strong>Included</strong>
                      </div>
                      {(primaryOrder.donationBinsRequested ??
                        (primaryOrder.includeDonationBin ? 1 : 0)) > 0 && (
                        <div className="summary-line itemized">
                          <div>
                            <span className="summary-item-title">
                              {primaryOrder.donationBinsRequested ?? 1} Red-Lid Donation Bin
                            </span>
                            <span className="summary-item-sub">Local charity drop-off included</span>
                          </div>
                          <strong>Free</strong>
                        </div>
                      )}
                    </>
                  )}

                  {primaryOrder.promoCode && primaryOrder.promoDiscount ? (
                    <div className="summary-line itemized promo-line">
                      <span className="summary-item-title">
                        Stripe Promo ({primaryOrder.promoCode})
                      </span>
                      <strong>−{formatCurrency(primaryOrder.promoDiscount)}</strong>
                    </div>
                  ) : null}

                  <div className="summary-divider" />
                  <div className="summary-total">
                    <span>Total Paid (incl. AR tax)</span>
                    <strong>{formatCurrency(primaryOrder.totalAmount)}</strong>
                  </div>
                </div>

                <div className="customer-receipt-meta">
                  <h3>Delivery &amp; Pickup Details</h3>
                  <dl className="customer-dl">
                    <div>
                      <dt>Delivery date</dt>
                      <dd>
                        {primaryOrder.deliveryDate} ({primaryOrder.deliveryWindow || '10:00 AM – 12:00 PM'})
                      </dd>
                    </div>
                    <div>
                      <dt>Pickup date</dt>
                      <dd>
                        {primaryOrder.pickupDate} ({primaryOrder.pickupWindow || '1:00 PM – 3:00 PM'})
                      </dd>
                    </div>
                    <div>
                      <dt>Deliver to</dt>
                      <dd>{primaryOrder.deliveryAddress || primaryOrder.city}</dd>
                    </div>
                    <div>
                      <dt>Pick up from</dt>
                      <dd>
                        {primaryOrder.pickupAddress ||
                          primaryOrder.deliveryAddress ||
                          primaryOrder.city}
                      </dd>
                    </div>
                    {primaryOrder.notes && (
                      <div>
                        <dt>Driver notes</dt>
                        <dd>{primaryOrder.notes}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================== QR SCANNER TAB ===================== */}
      {activeTab === 'scan' && (
        <>
          <div className="admin-page-head">
            <div>
              <h1>Scan Totes</h1>
            </div>
            {customerOrders.length > 1 && primaryOrder && (
              <div className="admin-head-actions">
                <label className="order-switcher-wrap">
                  <span className="visually-hidden">Rental to scan into</span>
                  <select
                    className="order-switcher-select"
                    value={primaryOrder.reference}
                    onChange={(e) => {
                      setSelectedOrderRef(e.target.value)
                      void navigate({
                        to: '/dashboard',
                        search: { tab: 'scan', order: e.target.value },
                      })
                    }}
                  >
                    {orderSwitcherOptions.map((opt) => (
                      <option key={opt.reference} value={opt.reference}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="admin-card" style={{ marginBottom: 18 }}>
            <div className="field-grid-2" style={{ marginBottom: 18 }}>
              <div className="field-group">
                <label htmlFor="dash-scan-person">1. Person</label>
                <div className="assignee-chips" id="dash-scan-person">
                  {members.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`member-chip sm${scanAssignee === m.id ? ' active' : ''}`}
                      onClick={() => setScanAssignee(m.id)}
                    >
                      <span className="member-dot sm" style={{ background: m.accent }} aria-hidden="true">
                        {m.initials}
                      </span>
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="dash-scan-room">2. Room</label>
                <select
                  id="dash-scan-room"
                  value={scanRoom}
                  onChange={(e) => setScanRoom(e.target.value)}
                >
                  {rooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <QrCameraScanner
              title={`3. Scan Totes into ${memberMap[scanAssignee]?.name ?? 'Family'} · ${scanRoom}`}
              subtitle="Scan an unassigned tote to assign it. Scanning a sorted tote opens its contents."
              onScan={(raw) => handleClaimScan(raw, true)}
            />

            <div className="manual-scan-divider">
              <span>or enter code manually / demo beep</span>
            </div>

            <form className="scan-form-row" onSubmit={handleScanSubmit}>
              <input
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                enterKeyHint="done"
                placeholder="Type bin code (e.g. BIN-047) or use Bluetooth scanner..."
                value={scanCodeInput}
                onChange={(e) => setScanCodeInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Assign to {memberMap[scanAssignee]?.name} · {scanRoom}
              </button>
              <button
                type="button"
                className="btn btn-outline-clean"
                onClick={handleRapidBeepNext}
              >
                Beep Next Tote
              </button>
            </form>

            {batchScanCodes.length > 0 && (
              <div className="batch-scan-strip" style={{ marginTop: 18 }}>
                <div className="batch-scan-head">
                  <strong>
                    Scanned into {memberMap[scanAssignee]?.name} · {scanRoom} ({batchScanCodes.length})
                  </strong>
                  <button
                    type="button"
                    className="login-mode-link"
                    onClick={() => setBatchScanCodes([])}
                  >
                    Clear list
                  </button>
                </div>
                <div className="batch-scan-chips">
                  {batchScanCodes.map((code) => (
                    <Link
                      key={code}
                      to="/bin/$binCode"
                      params={{ binCode: code }}
                      className="batch-scan-chip"
                    >
                      <span className="mono-val">{code}</span>
                      <span>Add photo / items →</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================== BOOK ANOTHER RENTAL TAB ===================== */}
      {activeTab === 'new-rental' && (
        <>
          <div className="admin-page-head">
            <div>
              <h1>Book a Rental</h1>
            </div>
          </div>

          <BookingWizard
            embeddedInDashboard
            onCompletedInDashboard={(orderRef) => {
              refreshFromStores()
              setSelectedOrderRef(orderRef)
              flashToast(`Rental ${orderRef} booked! Finish your 30-second move setup below.`)
              void navigate({
                to: '/dashboard',
                search: { tab: 'overview', order: orderRef },
              })
            }}
          />
        </>
      )}

      {/* ===================== ACCOUNT & SECURITY TAB ===================== */}
      {activeTab === 'account' && (
        <>
          <div className="admin-page-head">
            <div>
              <h1>Account</h1>
            </div>
          </div>

          <div className="admin-two-col">
            <div className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>Profile &amp; Saved Address</h2>
                  <p>Used to pre-fill future rentals automatically.</p>
                </div>
              </div>

              <dl className="customer-dl">
                <div>
                  <dt>Full name</dt>
                  <dd>{session.name}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{session.email}</dd>
                </div>
                <div>
                  <dt>Mobile</dt>
                  <dd>{session.phone || '(501) 555-0148'}</dd>
                </div>
                <div>
                  <dt>Verified delivery address</dt>
                  <dd>
                    {session.savedAddress
                      ? `${session.savedAddress.street}${session.savedAddress.unit ? `, ${session.savedAddress.unit}` : ''}, ${session.savedAddress.city}, AR ${session.savedAddress.zip}`
                      : '412 W Markham St, Little Rock, AR 72201'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>Sign-In &amp; Session</h2>
                  <p>Passwordless authentication powered by Better Auth in production.</p>
                </div>
              </div>

              <dl className="customer-dl" style={{ marginBottom: 18 }}>
                <div>
                  <dt>Current sign-in method</dt>
                  <dd style={{ textTransform: 'capitalize' }}>
                    {session.authMethod.replace('-', ' ')}
                  </dd>
                </div>
                <div>
                  <dt>Dashboard lock</dt>
                  <dd>Active — visiting arkbins.com routes straight to your Customer Dashboard until you sign out.</dd>
                </div>
              </dl>

              <div className="admin-head-actions" style={{ justifyContent: 'flex-start' }}>
                {session.authMethod !== 'passkey' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleUpgradeToPasskey}
                  >
                    Save a Passkey
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline-clean btn-sm"
                  onClick={handleSignOut}
                >
                  Sign Out &amp; Return to Public Site
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </CustomerShell>
  )
}
