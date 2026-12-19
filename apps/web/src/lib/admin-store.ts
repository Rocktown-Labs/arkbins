export type AdminBinStatus =
  | 'printed'
  | 'available'
  | 'rented'
  | 'sanitizing'
  | 'warranty'
  | 'retired'

export type AdminBinKind = 'standard' | 'donation' | 'dolly'

export interface AdminBinEvent {
  id: string
  at: string
  type: 'intake' | 'dispatch' | 'return' | 'sticker' | 'status' | 'warranty' | 'note'
  summary: string
}

export interface AdminBinItem {
  code: string
  seq: number
  kind: AdminBinKind
  colorway: string
  upc: string
  status: AdminBinStatus
  receiptRef: string
  purchasedAt: string
  unitCost: number
  orderRef: string | null
  turns: number
  stickerRevision: number
  lastPrintedAt: string
  notes: string
  history: AdminBinEvent[]
}

export type AdminOrderStatus = 'scheduled' | 'loaded' | 'out' | 'returned'

export type AdminStaffRole = 'owner' | 'driver'

export interface AdminStaffMember {
  id: string
  name: string
  initials: string
  role: AdminStaffRole
  phone: string
  vehicle?: string
  active: boolean
}

export interface AdminOrderReturnSummary {
  returned: number
  donated: number
  cleaning: number
  damaged: number
  missing: number
  manuallyAccepted?: boolean
}

export interface AdminOrderLineItem {
  label: string
  detail?: string
  amount: number
  isFree?: boolean
}

export interface AdminOrder {
  reference: string
  customerName: string
  customerEmail: string
  customerPhone?: string
  deliveryAddress?: string
  pickupAddress?: string
  deliveryWindow?: string
  pickupWindow?: string
  city: string
  packageName: string
  weeks?: number
  binsRequested: number
  dolliesRequested: number
  includeDonationBin: boolean
  donationBinsRequested?: number
  itemizedLines?: AdminOrderLineItem[]
  promoCode?: string | null
  promoDiscount?: number
  deliveryDate: string
  pickupDate: string
  stripeStatus: 'Paid'
  totalAmount: number
  status: AdminOrderStatus
  assignedBins: string[]
  loadedAt?: string
  enRouteAt?: string
  arrivedAt?: string
  reminderSentAt?: string
  deliveredAt?: string
  deliveryProofNote?: string
  deliveryProofPhoto?: string
  deliveryVerifiedCodes?: string[]
  returnedAt?: string
  assignedDriverId?: string | null
  returnSummary?: AdminOrderReturnSummary
  notes?: string
}

export interface ItemTypeSpec {
  kind: AdminBinKind
  label: string
  shortLabel: string
  unitCost: number
  upc: string
  prefix: 'BIN' | 'DON' | 'DLY'
}

export const ITEM_TYPE_SPECS: Record<AdminBinKind, ItemTypeSpec> = {
  standard: {
    kind: 'standard',
    label: '27-Gal Moving Tote',
    shortLabel: 'Tote',
    unitCost: 8.98,
    upc: '073149270015',
    prefix: 'BIN',
  },
  donation: {
    kind: 'donation',
    label: 'Red Donation Tote',
    shortLabel: 'Donation',
    unitCost: 8.98,
    upc: '073149270039',
    prefix: 'DON',
  },
  dolly: {
    kind: 'dolly',
    label: 'Rolling Dolly',
    shortLabel: 'Dolly',
    unitCost: 19.98,
    upc: '073149272705',
    prefix: 'DLY',
  },
}

export const ITEM_TYPE_LIST: ItemTypeSpec[] = [
  ITEM_TYPE_SPECS.standard,
  ITEM_TYPE_SPECS.donation,
  ITEM_TYPE_SPECS.dolly,
]

export const DEFAULT_ADMIN_STAFF: AdminStaffMember[] = [
  {
    id: 'owner-1',
    name: 'Owner · ArkBins',
    initials: 'OP',
    role: 'owner',
    phone: '(501) 555-0100',
    vehicle: 'Sprinter #1',
    active: true,
  },
  {
    id: 'drv-1',
    name: 'Devon Brooks',
    initials: 'DB',
    role: 'driver',
    phone: '(501) 555-0192',
    vehicle: 'Box Truck #1',
    active: true,
  },
  {
    id: 'drv-2',
    name: 'Tasha Morales',
    initials: 'TM',
    role: 'driver',
    phone: '(479) 555-0144',
    vehicle: 'Van #2',
    active: true,
  },
]

export interface AdminState {
  nextStandardSeq: number
  nextDonationSeq: number
  nextDollySeq: number
  bins: AdminBinItem[]
  orders: AdminOrder[]
  lastMintedCodes: string[]
  staff: AdminStaffMember[]
  activeOperatorId: string
  demoToolsEnabled: boolean
}

export function getOrderDonationCount(order: Pick<AdminOrder, 'includeDonationBin' | 'donationBinsRequested'>): number {
  if (typeof order.donationBinsRequested === 'number' && order.donationBinsRequested >= 0) {
    return order.donationBinsRequested
  }
  return order.includeDonationBin ? 1 : 0
}

export function getOrderTotalPieces(
  order: Pick<AdminOrder, 'binsRequested' | 'dolliesRequested' | 'includeDonationBin' | 'donationBinsRequested'>,
): number {
  return order.binsRequested + getOrderDonationCount(order) + order.dolliesRequested
}

export function formatOrderPieceSummary(
  order: Pick<AdminOrder, 'binsRequested' | 'dolliesRequested' | 'includeDonationBin' | 'donationBinsRequested'>,
): string {
  const don = getOrderDonationCount(order)
  const parts = [`${order.binsRequested} totes`]
  if (don > 0) parts.push(`${don} donation`)
  if (order.dolliesRequested > 0) {
    parts.push(`${order.dolliesRequested} ${order.dolliesRequested === 1 ? 'dolly' : 'dollies'}`)
  }
  return parts.join(' · ')
}

export function getActiveOperator(state: AdminState): AdminStaffMember {
  return (
    state.staff.find((s) => s.id === state.activeOperatorId) ??
    state.staff[0] ??
    DEFAULT_ADMIN_STAFF[0]
  )
}

export function getStaffMember(state: AdminState, id?: string | null): AdminStaffMember | null {
  if (!id) return null
  return state.staff.find((s) => s.id === id) ?? null
}

export function getMapsHref(address?: string, city?: string): string {
  const query = [address, city].filter(Boolean).join(', ')
  return `https://maps.google.com/?q=${encodeURIComponent(query || 'Little Rock, AR')}`
}

const ADMIN_STORAGE_KEY = 'arkbins-admin-ops-v5'

export function formatBinCode(kind: AdminBinKind, seq: number): string {
  const padded = String(seq).padStart(3, '0')
  if (kind === 'donation') return `DON-${padded}`
  if (kind === 'dolly') return `DLY-${padded}`
  return `BIN-${padded}`
}

export function getBinKindLabel(kind: AdminBinKind): string {
  return ITEM_TYPE_SPECS[kind].label
}

export function getBinStatusLabel(status: AdminBinStatus): string {
  switch (status) {
    case 'printed':
      return 'Sticker Printed'
    case 'available':
      return 'In Warehouse'
    case 'rented':
      return 'Out on Move'
    case 'sanitizing':
      return 'Cleaning'
    case 'warranty':
      return 'Warranty'
    case 'retired':
      return 'Retired'
  }
}

export function parseScannedCode(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const urlMatch = trimmed.match(/\/(?:q|bin|bins)\/([a-z]{3}-\d+)/i)
  if (urlMatch) {
    const [prefix, num] = urlMatch[1].toUpperCase().split('-')
    return `${prefix}-${num.padStart(3, '0')}`
  }

  const codeMatch = trimmed.match(/\b(BIN|DON|DLY)-?(\d+)\b/i)
  if (codeMatch) {
    return `${codeMatch[1].toUpperCase()}-${codeMatch[2].padStart(3, '0')}`
  }

  if (/^\d{1,4}$/.test(trimmed)) {
    return `BIN-${trimmed.padStart(3, '0')}`
  }

  return null
}

export function getOrderStatusLabel(status: AdminOrderStatus): string {
  switch (status) {
    case 'scheduled':
      return 'Needs Pick & Load'
    case 'loaded':
      return 'Loaded on Truck'
    case 'out':
      return 'With Customer'
    case 'returned':
      return 'Returned'
  }
}

export function getItemLocationSummary(
  bin: AdminBinItem,
  ordersByRef: Map<string, AdminOrder>,
): { label: string; detail: string; orderRef: string | null } {
  if (bin.status === 'rented' && bin.orderRef) {
    const order = ordersByRef.get(bin.orderRef)
    if (order) {
      if (order.status === 'loaded') {
        return {
          label: `Delivery Van · ${order.reference}`,
          detail: `Loaded for ${order.customerName} (${order.city})`,
          orderRef: order.reference,
        }
      }
      return {
        label: order.customerName,
        detail: `${order.reference} · ${order.city}`,
        orderRef: order.reference,
      }
    }
    return {
      label: `Order ${bin.orderRef}`,
      detail: 'Out with customer',
      orderRef: bin.orderRef,
    }
  }
  if (bin.status === 'printed') {
    return {
      label: 'Sticker Roll',
      detail: 'Scan QR to activate tote',
      orderRef: null,
    }
  }
  if (bin.status === 'available') {
    return {
      label: 'Warehouse',
      detail: 'Ready to rent',
      orderRef: null,
    }
  }
  if (bin.status === 'sanitizing') {
    return {
      label: 'Wash Bay',
      detail: 'Cleaning before restock',
      orderRef: null,
    }
  }
  if (bin.status === 'warranty') {
    return {
      label: 'Hold Rack',
      detail: `Warranty · ${bin.receiptRef}`,
      orderRef: null,
    }
  }
  return {
    label: 'Retired',
    detail: 'Out of circulation',
    orderRef: null,
  }
}

export function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function getShortTimestamp(): string {
  const now = new Date()
  return now.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function mintBatchInState(
  state: AdminState,
  options: {
    kind: AdminBinKind
    quantity: number
    receiptRef?: string
    purchasedAt?: string
    initialStatus?: 'printed' | 'available'
  },
): { nextState: AdminState; mintedCodes: string[] } {
  const qty = Math.max(1, Math.min(200, Math.floor(options.quantity) || 1))
  const spec = ITEM_TYPE_SPECS[options.kind]
  const stamp = getShortTimestamp()
  const receipt = options.receiptRef?.trim() || 'HD-72023-BATCH'
  const purchasedAt = options.purchasedAt || getTodayIso()
  const status: AdminBinStatus = options.initialStatus ?? 'printed'

  const startSeq =
    options.kind === 'donation'
      ? state.nextDonationSeq
      : options.kind === 'dolly'
        ? state.nextDollySeq
        : state.nextStandardSeq

  const created: AdminBinItem[] = []
  for (let i = 0; i < qty; i += 1) {
    const seq = startSeq + i
    const code = formatBinCode(options.kind, seq)
    created.push({
      code,
      seq,
      kind: options.kind,
      colorway: 'Standard',
      upc: spec.upc,
      status,
      receiptRef: receipt,
      purchasedAt,
      unitCost: spec.unitCost,
      orderRef: null,
      turns: 0,
      stickerRevision: 1,
      lastPrintedAt: stamp,
      notes: '',
      history: [
        {
          id: `${code}-in-${Date.now()}-${i}`,
          at: stamp,
          type: status === 'printed' ? 'sticker' : 'intake',
          summary:
            status === 'printed'
              ? `Printed QR sticker Rev #1 (${spec.label}) · waiting for scan-in activation`
              : `Added to warehouse (${spec.label} · receipt ${receipt}) · QR sticker Rev #1 active`,
        },
      ],
    })
  }

  const mintedCodes = created.map((item) => item.code)
  const nextState: AdminState = {
    ...state,
    nextStandardSeq:
      options.kind === 'standard' ? state.nextStandardSeq + qty : state.nextStandardSeq,
    nextDonationSeq:
      options.kind === 'donation' ? state.nextDonationSeq + qty : state.nextDonationSeq,
    nextDollySeq:
      options.kind === 'dolly' ? state.nextDollySeq + qty : state.nextDollySeq,
    bins: [...created.slice().reverse(), ...state.bins],
    lastMintedCodes: mintedCodes,
  }

  return { nextState, mintedCodes }
}

export function activateStickersInState(
  state: AdminState,
  codes: string[],
  options?: { receiptRef?: string; purchasedAt?: string },
): { nextState: AdminState; activatedCodes: string[] } {
  const codeSet = new Set(codes)
  const stamp = getShortTimestamp()
  const activatedCodes: string[] = []

  const nextBins = state.bins.map((bin) => {
    if (!codeSet.has(bin.code) || bin.status !== 'printed') return bin
    activatedCodes.push(bin.code)
    const nextReceipt = options?.receiptRef?.trim() || bin.receiptRef
    const nextDate = options?.purchasedAt || bin.purchasedAt
    return {
      ...bin,
      status: 'available' as const,
      receiptRef: nextReceipt,
      purchasedAt: nextDate,
      history: [
        {
          id: `${bin.code}-act-${Date.now()}`,
          at: stamp,
          type: 'intake' as const,
          summary: `Scanned QR sticker to activate tote into warehouse (receipt ${nextReceipt})`,
        },
        ...bin.history,
      ],
    }
  })

  return {
    nextState: {
      ...state,
      bins: nextBins,
    },
    activatedCodes,
  }
}

export function deactivateStickersInState(
  state: AdminState,
  codes: string[],
): { nextState: AdminState; revertedCodes: string[] } {
  const codeSet = new Set(codes)
  const stamp = getShortTimestamp()
  const revertedCodes: string[] = []
  const nextBins = state.bins.map((bin) => {
    if (!codeSet.has(bin.code) || bin.status !== 'available' || bin.turns > 0) return bin
    revertedCodes.push(bin.code)
    return {
      ...bin,
      status: 'printed' as const,
      history: [
        {
          id: `${bin.code}-undo-${Date.now()}`,
          at: stamp,
          type: 'sticker' as const,
          summary: 'Activation undone — returned to unactivated sticker roll',
        },
        ...bin.history,
      ],
    }
  })
  return {
    nextState: { ...state, bins: nextBins },
    revertedCodes,
  }
}

export function markBinsCleanedInState(
  state: AdminState,
  codes: string[],
): { nextState: AdminState; cleanedCodes: string[] } {
  const codeSet = new Set(codes)
  const stamp = getShortTimestamp()
  const cleanedCodes: string[] = []
  const nextBins = state.bins.map((bin) => {
    if (!codeSet.has(bin.code) || bin.status !== 'sanitizing') return bin
    cleanedCodes.push(bin.code)
    return {
      ...bin,
      status: 'available' as const,
      history: [
        {
          id: `${bin.code}-clean-${Date.now()}`,
          at: stamp,
          type: 'status' as const,
          summary: 'Cleaned & sanitized — returned to ready warehouse stock',
        },
        ...bin.history,
      ],
    }
  })
  return {
    nextState: { ...state, bins: nextBins },
    cleanedCodes,
  }
}

export function assignOrderDriverInState(
  state: AdminState,
  orderRef: string,
  driverId: string | null,
): AdminState {
  return {
    ...state,
    orders: state.orders.map((o) =>
      o.reference === orderRef ? { ...o, assignedDriverId: driverId } : o,
    ),
  }
}

export function setActiveOperatorInState(state: AdminState, staffId: string): AdminState {
  if (!state.staff.some((s) => s.id === staffId)) return state
  return { ...state, activeOperatorId: staffId }
}

export function setDemoToolsEnabledInState(state: AdminState, enabled: boolean): AdminState {
  return { ...state, demoToolsEnabled: enabled }
}

export function addStaffMemberInState(
  state: AdminState,
  input: { name: string; phone: string; vehicle?: string; role?: AdminStaffRole },
): AdminState {
  const cleanName = input.name.trim().slice(0, 32)
  if (!cleanName) return state
  const parts = cleanName.split(/\s+/)
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : cleanName.slice(0, 2).toUpperCase()
  const nextMember: AdminStaffMember = {
    id: `drv-${Date.now().toString().slice(-4)}`,
    name: cleanName,
    initials,
    role: input.role ?? 'driver',
    phone: input.phone.trim().slice(0, 24) || '(501) 555-0199',
    vehicle: input.vehicle?.trim().slice(0, 28) || 'Delivery Van',
    active: true,
  }
  return {
    ...state,
    staff: [...state.staff, nextMember],
  }
}

export function dispatchOrderInState(
  state: AdminState,
  orderRef: string,
  scannedCodes: string[],
  targetStatus: 'loaded' | 'out' = 'loaded',
  options?: { manuallyAccepted?: boolean },
): AdminState {
  const order = state.orders.find((o) => o.reference === orderRef)
  if (!order) return state
  const uniqueCodes = Array.from(new Set(scannedCodes))
  const codeSet = new Set(uniqueCodes)
  const stamp = getShortTimestamp()
  const manualTag = options?.manuallyAccepted ? ' (manually accepted)' : ''

  return {
    ...state,
    bins: state.bins.map((bin) =>
      codeSet.has(bin.code)
        ? {
            ...bin,
            status: 'rented',
            orderRef,
            history: [
              {
                id: `${bin.code}-out-${Date.now()}`,
                at: stamp,
                type: 'dispatch',
                summary:
                  targetStatus === 'loaded'
                    ? `Loaded onto truck for Order ${orderRef} (${order.customerName})${manualTag}`
                    : `Delivered to Order ${orderRef} (${order.customerName} · ${order.city})${manualTag}`,
              },
              ...bin.history,
            ],
          }
        : bin,
    ),
    orders: state.orders.map((o) =>
      o.reference === orderRef
        ? {
            ...o,
            status: targetStatus,
            assignedBins: uniqueCodes,
            loadedAt: stamp,
            deliveredAt: targetStatus === 'out' ? stamp : o.deliveredAt,
          }
        : o,
    ),
  }
}

export function confirmDeliveryInState(
  state: AdminState,
  orderRef: string,
  verifiedCodes: string[],
  proofNote: string,
  proofPhoto?: string,
  options?: { manuallyAccepted?: boolean },
): AdminState {
  const order = state.orders.find((o) => o.reference === orderRef)
  if (!order) return state
  const stamp = getShortTimestamp()
  const assignedSet = new Set(order.assignedBins)
  const manualTag = options?.manuallyAccepted ? ' [manually accepted]' : ''
  const noteText =
    (proofNote.trim() ||
      `Drop-off verified (${verifiedCodes.length}/${order.assignedBins.length} items at address)`) +
    manualTag

  return {
    ...state,
    bins: state.bins.map((bin) =>
      assignedSet.has(bin.code)
        ? {
            ...bin,
            status: 'rented',
            orderRef,
            history: [
              {
                id: `${bin.code}-del-${Date.now()}`,
                at: stamp,
                type: 'dispatch',
                summary: `Delivered at ${order.city} (${orderRef}) — ${noteText}`,
              },
              ...bin.history,
            ],
          }
        : bin,
    ),
    orders: state.orders.map((o) =>
      o.reference === orderRef
        ? {
            ...o,
            status: 'out',
            deliveredAt: stamp,
            deliveryProofNote: noteText,
            deliveryProofPhoto: proofPhoto ?? o.deliveryProofPhoto,
            deliveryVerifiedCodes: Array.from(new Set(verifiedCodes)),
          }
        : o,
    ),
  }
}

export function returnOrderInState(
  state: AdminState,
  orderRef: string,
  returnedCodes: string[],
  damagedCodes: string[] = [],
  options?: {
    cleaningCodes?: string[]
    donatedCodes?: string[]
    missingCodes?: string[]
    manuallyAccepted?: boolean
    closeOutOrder?: boolean
  },
): AdminState {
  const order = state.orders.find((o) => o.reference === orderRef)
  if (!order) return state
  const damagedSet = new Set(damagedCodes)
  const cleaningSet = new Set(options?.cleaningCodes ?? [])
  const donatedSet = new Set(options?.donatedCodes ?? [])
  const missingSet = new Set(options?.missingCodes ?? [])
  const stamp = getShortTimestamp()
  const manualTag = options?.manuallyAccepted ? ' (manually accepted)' : ''

  const accountedSet = new Set([
    ...returnedCodes,
    ...(options?.donatedCodes ?? []),
    ...(options?.missingCodes ?? []),
  ])
  const remainingAssigned = order.assignedBins.filter((code) => !accountedSet.has(code))
  const allClosed = Boolean(options?.closeOutOrder) || remainingAssigned.length === 0

  return {
    ...state,
    bins: state.bins.map((bin) => {
      if (!accountedSet.has(bin.code)) return bin
      const isDonated = donatedSet.has(bin.code)
      const isMissing = missingSet.has(bin.code)
      const isDamaged = damagedSet.has(bin.code)
      const isCleaning = cleaningSet.has(bin.code)

      const nextStatus: AdminBinStatus = isDonated
        ? 'retired'
        : isMissing
          ? 'retired'
          : isDamaged
            ? 'warranty'
            : isCleaning
              ? 'sanitizing'
              : 'available'

      const eventType: AdminBinEvent['type'] = isDamaged
        ? 'warranty'
        : isDonated || isMissing
          ? 'status'
          : 'return'

      const summary = isDonated
        ? `Left with customer / donated on ${orderRef} (not restocked)`
        : isMissing
          ? `Flagged missing / not returned on ${orderRef}`
          : isDamaged
            ? `Checked in from ${orderRef} — flagged damaged for warranty${manualTag}`
            : isCleaning
              ? `Checked in from ${orderRef} — routed to Wash Bay (Cleaning)${manualTag}`
              : `Checked back into warehouse from ${orderRef}${manualTag}`

      return {
        ...bin,
        status: nextStatus,
        orderRef: null,
        turns: bin.turns + 1,
        notes: isDamaged
          ? `Flagged damaged on return from ${orderRef}. Hold for warranty exchange.`
          : isMissing
            ? `Missing / not returned from ${orderRef} on ${stamp}.`
            : isDonated
              ? `Donated / left with customer on ${orderRef}.`
              : bin.notes,
        history: [
          {
            id: `${bin.code}-ret-${Date.now()}`,
            at: stamp,
            type: eventType,
            summary,
          },
          ...bin.history,
        ],
      }
    }),
    orders: state.orders.map((o) =>
      o.reference === orderRef
        ? {
            ...o,
            status: allClosed ? 'returned' : 'out',
            assignedBins: allClosed ? o.assignedBins : remainingAssigned,
            returnedAt: allClosed ? stamp : o.returnedAt,
            returnSummary: {
              returned: returnedCodes.filter(
                (c) => !damagedSet.has(c) && !cleaningSet.has(c) && !donatedSet.has(c) && !missingSet.has(c),
              ).length,
              donated: donatedSet.size,
              cleaning: cleaningSet.size,
              damaged: damagedSet.size,
              missing: missingSet.size,
              manuallyAccepted: options?.manuallyAccepted,
            },
          }
        : o,
    ),
  }
}

function createInitialAdminState(): AdminState {
  const bins: AdminBinItem[] = []

  // 200 Standard 27-Gal Moving Totes (BIN-001 through BIN-200)
  // BIN-001..BIN-050: Out on ARK-9657 (Jordan Ellis, Little Rock — 50 totes)
  // BIN-051..BIN-130: Out on ARK-9659 (Taylor Vance, Fayetteville — 80 totes)
  // BIN-131..BIN-150: Loaded on truck for ARK-9664 (Marcus Reed, Conway — 20 totes)
  // BIN-151..BIN-196: In Warehouse (Available)
  // BIN-197..BIN-198: Wash Bay (Cleaning)
  // BIN-199..BIN-200: Hold Rack (Warranty)
  for (let i = 1; i <= 200; i += 1) {
    const code = formatBinCode('standard', i)
    const batchIdx = Math.ceil(i / 40)
    const receipts = [
      'HD-72023-1120',
      'HD-72023-1128',
      'HD-72023-1205',
      'HD-72023-1211',
      'HD-72023-1215',
    ]
    const dates = ['2026-11-20', '2026-11-28', '2026-12-05', '2026-12-11', '2026-12-15']
    const receipt = receipts[batchIdx - 1] ?? 'HD-72023-1215'
    const purchasedAt = dates[batchIdx - 1] ?? '2026-12-15'

    let status: AdminBinStatus = 'available'
    let orderRef: string | null = null
    if (i <= 50) {
      status = 'rented'
      orderRef = 'ARK-9657'
    } else if (i <= 130) {
      status = 'rented'
      orderRef = 'ARK-9659'
    } else if (i <= 150) {
      status = 'rented'
      orderRef = 'ARK-9664'
    } else if (i === 197 || i === 198) {
      status = 'sanitizing'
    } else if (i === 199 || i === 200) {
      status = 'warranty'
    }

    const history: AdminBinEvent[] = []
    if (orderRef === 'ARK-9657') {
      history.push({
        id: `${code}-h2`,
        at: 'Dec 15, 8:30 AM',
        type: 'dispatch',
        summary: 'Delivered to Order ARK-9657 (Jordan Ellis · Little Rock)',
      })
    } else if (orderRef === 'ARK-9659') {
      history.push({
        id: `${code}-h2`,
        at: 'Dec 14, 1:15 PM',
        type: 'dispatch',
        summary: 'Delivered to Order ARK-9659 (Taylor Vance · Fayetteville)',
      })
    } else if (orderRef === 'ARK-9664') {
      history.push({
        id: `${code}-h2`,
        at: 'Dec 16, 11:20 AM',
        type: 'dispatch',
        summary: 'Loaded onto delivery van for Order ARK-9664 (Marcus Reed · Conway)',
      })
    } else if (status === 'warranty') {
      history.push({
        id: `${code}-w1`,
        at: 'Dec 15, 4:15 PM',
        type: 'warranty',
        summary: `Flagged cracked corner latch under receipt ${receipt}`,
      })
    } else if (status === 'sanitizing') {
      history.push({
        id: `${code}-s1`,
        at: 'Dec 16, 9:05 AM',
        type: 'return',
        summary: 'Returned from Order ARK-9649 · Queued for wash bay',
      })
    }

    if (i === 12) {
      history.push({
        id: `${code}-stk2`,
        at: 'Dec 14, 9:10 AM',
        type: 'sticker',
        summary: 'Printed replacement sticker Rev #2 (Scratched or torn decal)',
      })
    }

    history.push({
      id: `${code}-h1`,
      at: purchasedAt,
      type: 'intake',
      summary: `Added to warehouse (receipt ${receipt}) · QR sticker Rev #1 printed`,
    })

    bins.push({
      code,
      seq: i,
      kind: 'standard',
      colorway: 'Standard',
      upc: ITEM_TYPE_SPECS.standard.upc,
      status,
      receiptRef: receipt,
      purchasedAt,
      unitCost: 8.98,
      orderRef,
      turns: i <= 80 ? 3 : i <= 140 ? 2 : i <= 180 ? 1 : 0,
      stickerRevision: i === 12 ? 2 : 1,
      lastPrintedAt: i === 12 ? 'Dec 14, 9:10 AM' : purchasedAt,
      notes:
        i === 199
          ? 'Cracked corner latch. Exchange at Home Depot Cabot.'
          : i === 12
            ? 'Replaced scratched QR decal before dispatch.'
            : '',
      history,
    })
  }

  // 20 Pre-printed QR stickers waiting on the roll (BIN-201..BIN-220)
  for (let i = 201; i <= 220; i += 1) {
    const code = formatBinCode('standard', i)
    bins.unshift({
      code,
      seq: i,
      kind: 'standard',
      colorway: 'Standard',
      upc: ITEM_TYPE_SPECS.standard.upc,
      status: 'printed',
      receiptRef: 'HD-72023-1216',
      purchasedAt: '2026-12-16',
      unitCost: 8.98,
      orderRef: null,
      turns: 0,
      stickerRevision: 1,
      lastPrintedAt: 'Dec 16, 1:15 PM',
      notes: '',
      history: [
        {
          id: `${code}-pr1`,
          at: 'Dec 16, 1:15 PM',
          type: 'sticker',
          summary: 'Printed QR sticker Rev #1 · waiting on roll for scan-in activation',
        },
      ],
    })
  }

  // 10 Red Donation Totes (DON-001..DON-010)
  for (let i = 1; i <= 10; i += 1) {
    const code = formatBinCode('donation', i)
    const orderRef = i === 1 ? 'ARK-9657' : i === 2 ? 'ARK-9659' : i === 3 ? 'ARK-9664' : null
    bins.push({
      code,
      seq: i,
      kind: 'donation',
      colorway: 'Red Lid',
      upc: ITEM_TYPE_SPECS.donation.upc,
      status: orderRef ? 'rented' : 'available',
      receiptRef: 'HD-72023-1205-RED',
      purchasedAt: '2026-12-05',
      unitCost: 8.98,
      orderRef,
      turns: orderRef ? 2 : 1,
      stickerRevision: 1,
      lastPrintedAt: '2026-12-05',
      notes: '',
      history: [
        ...(orderRef
          ? [
              {
                id: `${code}-out`,
                at: 'Dec 15, 8:35 AM',
                type: 'dispatch' as const,
                summary: `Scanned out to Order ${orderRef}`,
              },
            ]
          : []),
        {
          id: `${code}-h1`,
          at: '2026-12-05',
          type: 'intake',
          summary: 'Added to warehouse (Red Donation Tote · receipt HD-72023-1205-RED)',
        },
      ],
    })
  }

  // 16 Rolling Dollies (DLY-001..DLY-016)
  for (let i = 1; i <= 16; i += 1) {
    const code = formatBinCode('dolly', i)
    const orderRef = i <= 4 ? 'ARK-9657' : i <= 12 ? 'ARK-9659' : i <= 14 ? 'ARK-9664' : null
    bins.push({
      code,
      seq: i,
      kind: 'dolly',
      colorway: 'Standard',
      upc: ITEM_TYPE_SPECS.dolly.upc,
      status: orderRef ? 'rented' : 'available',
      receiptRef: 'HD-72023-1205-DLY',
      purchasedAt: '2026-12-05',
      unitCost: 19.98,
      orderRef,
      turns: orderRef ? 2 : 1,
      stickerRevision: 1,
      lastPrintedAt: '2026-12-05',
      notes: '',
      history: [
        ...(orderRef
          ? [
              {
                id: `${code}-out`,
                at: 'Dec 15, 8:36 AM',
                type: 'dispatch' as const,
                summary: `Scanned out to Order ${orderRef}`,
              },
            ]
          : []),
        {
          id: `${code}-h1`,
          at: '2026-12-05',
          type: 'intake',
          summary: 'Added to warehouse (Rolling Dolly $19.98 · receipt HD-72023-1205-DLY)',
        },
      ],
    })
  }

  const orders: AdminOrder[] = [
    {
      reference: 'ARK-9661',
      customerName: 'Hannah Brooks',
      customerEmail: 'hannah@nwahome.com',
      customerPhone: '(479) 555-0182',
      deliveryAddress: '614 NW 3rd St, Bentonville, AR 72712',
      pickupAddress: '1209 SE Walton Blvd, Bentonville, AR 72712',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '1:00 PM – 4:00 PM',
      city: 'Bentonville, AR 72712',
      packageName: 'Mini Move',
      binsRequested: 10,
      dolliesRequested: 1,
      includeDonationBin: true,
      deliveryDate: 'Dec 18, 2026',
      pickupDate: 'Jan 1, 2027',
      stripeStatus: 'Paid',
      totalAmount: 142.34,
      status: 'scheduled',
      assignedDriverId: null,
      assignedBins: [],
      notes: 'Leave stacked beside garage side door; text 15 mins before arrival.',
    },
    {
      reference: 'ARK-9664',
      customerName: 'Marcus Reed',
      customerEmail: 'mreed@conwayar.org',
      customerPhone: '(501) 555-0194',
      deliveryAddress: '1820 Bruce St, Apt 204, Conway, AR 72032',
      pickupAddress: '411 Oakwood Dr, Conway, AR 72034',
      deliveryWindow: '1:00 PM – 4:00 PM',
      pickupWindow: '9:00 AM – 12:00 PM',
      city: 'Conway, AR 72032',
      packageName: 'Apartment Move',
      binsRequested: 20,
      dolliesRequested: 2,
      includeDonationBin: true,
      deliveryDate: 'Dec 19, 2026',
      pickupDate: 'Jan 2, 2027',
      stripeStatus: 'Paid',
      totalAmount: 217.91,
      status: 'loaded',
      assignedDriverId: 'drv-1',
      loadedAt: 'Dec 16, 11:20 AM',
      assignedBins: [
        ...Array.from({ length: 20 }, (_, idx) => formatBinCode('standard', idx + 131)),
        'DON-003',
        'DLY-013',
        'DLY-014',
      ],
      notes: 'Building B gate code #4421. Elevator right inside entrance.',
    },
    {
      reference: 'ARK-9668',
      customerName: 'Casey Nguyen',
      customerEmail: 'casey@cabotfamily.net',
      customerPhone: '(501) 555-0137',
      deliveryAddress: '205 Pinecrest Ln, Cabot, AR 72023',
      pickupAddress: '812 Meadowbrook Dr, Cabot, AR 72023',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '9:00 AM – 12:00 PM',
      city: 'Cabot, AR 72023',
      packageName: 'Small Home Move',
      binsRequested: 40,
      dolliesRequested: 4,
      includeDonationBin: true,
      deliveryDate: 'Dec 21, 2026',
      pickupDate: 'Jan 4, 2027',
      stripeStatus: 'Paid',
      totalAmount: 382.16,
      status: 'scheduled',
      assignedDriverId: 'owner-1',
      assignedBins: [],
      notes: 'Covered front porch drop-off is fine if no one answers.',
    },
    {
      reference: 'ARK-9657',
      customerName: 'Jordan Ellis',
      customerEmail: 'jordan@arkansasmove.com',
      customerPhone: '(501) 555-0148',
      deliveryAddress: '412 W Markham St, Little Rock, AR 72201',
      pickupAddress: '1922 Kavanaugh Blvd, Little Rock, AR 72205',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '1:00 PM – 4:00 PM',
      city: 'Little Rock, AR 72201',
      packageName: 'Small Home Move + 10 Extra Bins',
      weeks: 2,
      binsRequested: 50,
      dolliesRequested: 4,
      includeDonationBin: true,
      donationBinsRequested: 1,
      itemizedLines: [
        {
          label: 'Small Home Move (40 bins, 4 dollies)',
          detail: '2-week rental · statewide delivery & pickup',
          amount: 349,
        },
        {
          label: 'Extra 10 Bins × 1 (+10 bins)',
          detail: '$49.99 per 10-bin stack',
          amount: 49.99,
        },
        {
          label: '1st Red-Lid Donation Bin',
          detail: 'Included with your move',
          amount: 0,
          isFree: true,
        },
      ],
      deliveryDate: 'Dec 15, 2026',
      pickupDate: 'Dec 29, 2026',
      stripeStatus: 'Paid',
      totalAmount: 437.39,
      status: 'out',
      assignedDriverId: 'drv-1',
      loadedAt: 'Dec 15, 7:50 AM',
      deliveredAt: 'Dec 15, 9:42 AM',
      deliveryProofNote: '50 totes + 1 red donation bin + 4 dollies stacked in garage. Confirmed with Jordan.',
      assignedBins: [
        ...Array.from({ length: 50 }, (_, idx) => formatBinCode('standard', idx + 1)),
        'DON-001',
        'DLY-001',
        'DLY-002',
        'DLY-003',
        'DLY-004',
      ],
      notes: 'Customer using built-in QR tracking across 4 household members (50 moving totes).',
    },
    {
      reference: 'ARK-9659',
      customerName: 'Taylor Vance',
      customerEmail: 'taylor.vance@uarkmail.com',
      customerPhone: '(479) 555-0165',
      deliveryAddress: '940 N College Ave, Fayetteville, AR 72701',
      pickupAddress: '2715 E Joyce Blvd, Fayetteville, AR 72703',
      deliveryWindow: '1:00 PM – 4:00 PM',
      pickupWindow: '1:00 PM – 4:00 PM',
      city: 'Fayetteville, AR 72701',
      packageName: 'Large Home Move',
      binsRequested: 80,
      dolliesRequested: 8,
      includeDonationBin: true,
      deliveryDate: 'Dec 14, 2026',
      pickupDate: 'Dec 28, 2026',
      stripeStatus: 'Paid',
      totalAmount: 546.41,
      status: 'out',
      loadedAt: 'Dec 14, 11:30 AM',
      deliveredAt: 'Dec 14, 1:25 PM',
      deliveryProofNote: '40 stacked in garage, 40 in foyer. Signed by Taylor.',
      assignedBins: [
        ...Array.from({ length: 80 }, (_, idx) => formatBinCode('standard', idx + 51)),
        'DON-002',
        'DLY-005',
        'DLY-006',
        'DLY-007',
        'DLY-008',
        'DLY-009',
        'DLY-010',
        'DLY-011',
        'DLY-012',
      ],
      notes: 'Two-story home — stacked 40 in garage, 40 in foyer.',
    },
    {
      reference: 'ARK-9649',
      customerName: 'Priya Patel',
      customerEmail: 'priya@rogersdesign.co',
      customerPhone: '(479) 555-0119',
      deliveryAddress: '310 S 2nd St, Rogers, AR 72756',
      pickupAddress: '1422 W Oak St, Rogers, AR 72758',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '9:00 AM – 12:00 PM',
      city: 'Rogers, AR 72756',
      packageName: 'Apartment Move',
      binsRequested: 20,
      dolliesRequested: 2,
      includeDonationBin: true,
      deliveryDate: 'Dec 1, 2026',
      pickupDate: 'Dec 15, 2026',
      stripeStatus: 'Paid',
      totalAmount: 217.91,
      status: 'returned',
      deliveredAt: 'Dec 1, 10:15 AM',
      returnedAt: 'Dec 15, 2:10 PM',
      assignedBins: [
        ...Array.from({ length: 20 }, (_, idx) => formatBinCode('standard', idx + 151)),
        'DON-004',
        'DLY-015',
        'DLY-016',
      ],
      notes: 'All 23 items returned clean. Donation bin dropped at Goodwill Rogers.',
    },
    {
      reference: 'ARK-8410',
      customerName: 'Jordan Ellis',
      customerEmail: 'jordan@arkansasmove.com',
      customerPhone: '(501) 555-0148',
      deliveryAddress: '118 N Woodrow St, Little Rock, AR 72205',
      pickupAddress: '412 W Markham St, Little Rock, AR 72201',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '1:00 PM – 4:00 PM',
      city: 'Little Rock, AR 72205',
      packageName: 'Family Home Move',
      weeks: 2,
      binsRequested: 60,
      dolliesRequested: 6,
      includeDonationBin: true,
      donationBinsRequested: 1,
      deliveryDate: 'Aug 8, 2025',
      pickupDate: 'Aug 22, 2025',
      stripeStatus: 'Paid',
      totalAmount: 438.12,
      status: 'returned',
      deliveredAt: 'Aug 8, 2025',
      returnedAt: 'Aug 22, 2025',
      assignedBins: [],
      notes: 'Returned clean in 2 weeks.',
    },
    {
      reference: 'ARK-6204',
      customerName: 'Jordan Ellis',
      customerEmail: 'jordan@arkansasmove.com',
      customerPhone: '(501) 555-0148',
      deliveryAddress: '2409 Cantrell Rd, Little Rock, AR 72202',
      pickupAddress: '118 N Woodrow St, Little Rock, AR 72205',
      deliveryWindow: '1:00 PM – 4:00 PM',
      pickupWindow: '9:00 AM – 12:00 PM',
      city: 'Little Rock, AR 72202',
      packageName: 'Small Home Move',
      weeks: 2,
      binsRequested: 40,
      dolliesRequested: 4,
      includeDonationBin: true,
      donationBinsRequested: 1,
      deliveryDate: 'May 10, 2024',
      pickupDate: 'May 24, 2024',
      stripeStatus: 'Paid',
      totalAmount: 382.59,
      status: 'returned',
      deliveredAt: 'May 10, 2024',
      returnedAt: 'May 24, 2024',
      assignedBins: [],
      notes: 'Returned clean.',
    },
    {
      reference: 'ARK-4119',
      customerName: 'Jordan Ellis',
      customerEmail: 'jordan@arkansasmove.com',
      customerPhone: '(501) 555-0148',
      deliveryAddress: '701 Main St, Apt 308, North Little Rock, AR 72114',
      pickupAddress: '2409 Cantrell Rd, Little Rock, AR 72202',
      deliveryWindow: '9:00 AM – 12:00 PM',
      pickupWindow: '9:00 AM – 12:00 PM',
      city: 'North Little Rock, AR 72114',
      packageName: 'Apartment Move',
      weeks: 2,
      binsRequested: 20,
      dolliesRequested: 2,
      includeDonationBin: true,
      donationBinsRequested: 1,
      deliveryDate: 'Oct 14, 2023',
      pickupDate: 'Oct 28, 2023',
      stripeStatus: 'Paid',
      totalAmount: 218.15,
      status: 'returned',
      deliveredAt: 'Oct 14, 2023',
      returnedAt: 'Oct 28, 2023',
      assignedBins: [],
      notes: 'Elevator drop-off, returned on time.',
    },
    {
      reference: 'ARK-2088',
      customerName: 'Jordan Ellis',
      customerEmail: 'jordan@arkansasmove.com',
      customerPhone: '(501) 555-0148',
      deliveryAddress: '1504 Donaghey Ave, Conway, AR 72034',
      pickupAddress: '701 Main St, Apt 308, North Little Rock, AR 72114',
      deliveryWindow: '1:00 PM – 4:00 PM',
      pickupWindow: '1:00 PM – 4:00 PM',
      city: 'Conway, AR 72034',
      packageName: 'Mini Move',
      weeks: 2,
      binsRequested: 10,
      dolliesRequested: 1,
      includeDonationBin: true,
      donationBinsRequested: 1,
      deliveryDate: 'Jun 4, 2022',
      pickupDate: 'Jun 18, 2022',
      stripeStatus: 'Paid',
      totalAmount: 142.34,
      status: 'returned',
      deliveredAt: 'Jun 4, 2022',
      returnedAt: 'Jun 18, 2022',
      assignedBins: [],
      notes: 'First move with ArkBins.',
    },
  ]

  return {
    nextStandardSeq: 221,
    nextDonationSeq: 11,
    nextDollySeq: 17,
    bins,
    orders,
    lastMintedCodes: Array.from({ length: 20 }, (_, idx) =>
      formatBinCode('standard', 201 + idx),
    ),
    staff: DEFAULT_ADMIN_STAFF,
    activeOperatorId: DEFAULT_ADMIN_STAFF[0].id,
    demoToolsEnabled: false,
  }
}

export const INITIAL_ADMIN_STATE: AdminState = createInitialAdminState()

export function loadAdminState(): AdminState {
  if (typeof window === 'undefined') return INITIAL_ADMIN_STATE
  try {
    const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY)
    if (!raw) return INITIAL_ADMIN_STATE
    const parsed = JSON.parse(raw) as Partial<AdminState>
    if (!Array.isArray(parsed.bins) || !Array.isArray(parsed.orders)) {
      return INITIAL_ADMIN_STATE
    }
    const staff =
      Array.isArray(parsed.staff) && parsed.staff.length > 0
        ? parsed.staff
        : INITIAL_ADMIN_STATE.staff
    return {
      nextStandardSeq: parsed.nextStandardSeq ?? INITIAL_ADMIN_STATE.nextStandardSeq,
      nextDonationSeq: parsed.nextDonationSeq ?? INITIAL_ADMIN_STATE.nextDonationSeq,
      nextDollySeq: parsed.nextDollySeq ?? INITIAL_ADMIN_STATE.nextDollySeq,
      bins: parsed.bins,
      orders: parsed.orders,
      lastMintedCodes: Array.isArray(parsed.lastMintedCodes)
        ? parsed.lastMintedCodes
        : INITIAL_ADMIN_STATE.lastMintedCodes,
      staff,
      activeOperatorId:
        parsed.activeOperatorId && staff.some((s) => s.id === parsed.activeOperatorId)
          ? parsed.activeOperatorId
          : staff[0].id,
      demoToolsEnabled: Boolean(parsed.demoToolsEnabled),
    }
  } catch {
    return INITIAL_ADMIN_STATE
  }
}

export interface AdminScanDraft {
  scannedCodes: string[]
  damagedCodes: string[]
  cleaningCodes: string[]
  donatedCodes: string[]
  missingCodes: string[]
  dropoffHandoff?: 'porch' | 'customer'
  proofNote?: string
  proofPhoto?: string | null
  manuallyAccepted?: boolean
  updatedAt: string
}

function getScanDraftKey(orderRef: string, mode: string): string {
  return `arkbins-scan-draft-v1:${orderRef.toUpperCase()}:${mode}`
}

export function loadScanDraft(orderRef: string, mode: string): AdminScanDraft | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(getScanDraftKey(orderRef, mode))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AdminScanDraft>
    if (!Array.isArray(parsed.scannedCodes)) return null
    return {
      scannedCodes: parsed.scannedCodes,
      damagedCodes: Array.isArray(parsed.damagedCodes) ? parsed.damagedCodes : [],
      cleaningCodes: Array.isArray(parsed.cleaningCodes) ? parsed.cleaningCodes : [],
      donatedCodes: Array.isArray(parsed.donatedCodes) ? parsed.donatedCodes : [],
      missingCodes: Array.isArray(parsed.missingCodes) ? parsed.missingCodes : [],
      dropoffHandoff: parsed.dropoffHandoff,
      proofNote: parsed.proofNote,
      proofPhoto: parsed.proofPhoto ?? null,
      manuallyAccepted: Boolean(parsed.manuallyAccepted),
      updatedAt: parsed.updatedAt ?? '',
    }
  } catch {
    return null
  }
}

export function saveScanDraft(orderRef: string, mode: string, draft: AdminScanDraft): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(getScanDraftKey(orderRef, mode), JSON.stringify(draft))
  } catch {
    // Ignore storage errors
  }
}

export function clearScanDraft(orderRef: string, mode: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(getScanDraftKey(orderRef, mode))
  } catch {
    // Ignore storage errors
  }
}

export function saveAdminState(state: AdminState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore prototype localStorage errors
  }
}

export function appendOrderToAdminState(order: AdminOrder): void {
  if (typeof window === 'undefined') return
  const current = loadAdminState()
  if (current.orders.some((existing) => existing.reference === order.reference)) {
    return
  }
  saveAdminState({
    ...current,
    orders: [order, ...current.orders],
  })
}

export function extendOrderInAdminState(orderRef: string, extraWeeks = 1): AdminOrder | null {
  if (typeof window === 'undefined') return null
  const current = loadAdminState()
  let updatedOrder: AdminOrder | null = null
  const orders = current.orders.map((order) => {
    if (order.reference !== orderRef) return order
    const nextWeeks = (order.weeks ?? 2) + extraWeeks
    const addedCost = Math.round(extraWeeks * 49.99 * 100) / 100
    const nextLines: AdminOrderLineItem[] = [
      ...(order.itemizedLines ?? []),
      {
        label: `Rental extension (+${extraWeeks} ${extraWeeks === 1 ? 'week' : 'weeks'})`,
        detail: 'Added from Customer Dashboard',
        amount: addedCost,
      },
    ]
    updatedOrder = {
      ...order,
      weeks: nextWeeks,
      totalAmount: Math.round((order.totalAmount + addedCost) * 100) / 100,
      pickupDate: `${order.pickupDate} (+${extraWeeks} wk)`,
      itemizedLines: nextLines,
    }
    return updatedOrder
  })
  if (updatedOrder) {
    saveAdminState({ ...current, orders })
  }
  return updatedOrder
}

/**
 * Prototype helper: allocates available warehouse totes/donation bins/dollies
 * onto a scheduled or loaded order and marks it delivered ('out'), so both
 * Admin Ops and the Customer's order-scoped workspace stay in sync.
 */
export function simulateOrderDeliveryInAdminState(orderRef: string): AdminOrder | null {
  if (typeof window === 'undefined') return null
  const current = loadAdminState()
  const target = current.orders.find((o) => o.reference === orderRef)
  if (!target) return null
  if (target.status === 'out' && target.assignedBins.length > 0) {
    return target
  }

  const stamp = new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

  const bins = current.bins.map((b) => ({ ...b, history: [...b.history] }))
  const assigned = new Set(target.assignedBins)

  const needStandard = Math.max(
    0,
    target.binsRequested -
      Array.from(assigned).filter((c) => c.startsWith('BIN-')).length,
  )
  const wantDonation = Math.max(1, target.donationBinsRequested ?? 1)
  const needDonation = Math.max(
    0,
    wantDonation -
      Array.from(assigned).filter((c) => c.startsWith('DON-')).length,
  )
  const needDollies = Math.max(
    0,
    target.dolliesRequested -
      Array.from(assigned).filter((c) => c.startsWith('DLY-')).length,
  )

  let nextStandardSeq = current.nextStandardSeq
  let nextDonationSeq = current.nextDonationSeq
  let nextDollySeq = current.nextDollySeq

  function claimKind(kind: AdminBinKind, count: number) {
    let remaining = count
    for (const item of bins) {
      if (remaining <= 0) break
      if (item.kind !== kind) continue
      if (item.status !== 'available' && item.status !== 'printed') continue
      item.status = 'rented'
      item.orderRef = orderRef
      item.turns += 1
      item.history.unshift({
        id: `${item.code}-del-${Date.now()}-${remaining}`,
        at: stamp,
        type: 'dispatch',
        summary: `Delivered to Order ${orderRef}`,
      })
      assigned.add(item.code)
      remaining -= 1
    }
    while (remaining > 0) {
      const seq =
        kind === 'standard'
          ? nextStandardSeq++
          : kind === 'donation'
            ? nextDonationSeq++
            : nextDollySeq++
      const code = formatBinCode(kind, seq)
      const spec = ITEM_TYPE_SPECS[kind]
      bins.push({
        code,
        seq,
        kind,
        colorway:
          kind === 'donation'
            ? 'Red Lid'
            : kind === 'dolly'
              ? 'Heavy-Duty Caster'
              : 'Black / Yellow Lid',
        upc: spec.upc,
        status: 'rented',
        receiptRef: 'HD-AUTO-FLEET',
        purchasedAt: new Date().toISOString().slice(0, 10),
        unitCost: spec.unitCost,
        orderRef,
        turns: 1,
        stickerRevision: 1,
        lastPrintedAt: new Date().toISOString().slice(0, 10),
        notes: '',
        history: [
          {
            id: `${code}-del-${Date.now()}-${remaining}`,
            at: stamp,
            type: 'dispatch',
            summary: `Delivered to Order ${orderRef}`,
          },
        ],
      })
      assigned.add(code)
      remaining -= 1
    }
  }

  claimKind('standard', needStandard)
  claimKind('donation', needDonation)
  claimKind('dolly', needDollies)

  const assignedBins = Array.from(assigned)
  let updatedOrder: AdminOrder | null = null
  const orders = current.orders.map((order) => {
    if (order.reference !== orderRef) return order
    updatedOrder = {
      ...order,
      status: 'out',
      loadedAt: order.loadedAt ?? stamp,
      deliveredAt: stamp,
      deliveryProofNote:
        order.deliveryProofNote ??
        `${target.binsRequested} totes${wantDonation > 0 ? ` + ${wantDonation} red donation bin` : ''} + ${target.dolliesRequested} ${target.dolliesRequested === 1 ? 'dolly' : 'dollies'} delivered and scanned onto ${orderRef}.`,
      assignedBins,
    }
    return updatedOrder
  })

  if (updatedOrder) {
    saveAdminState({
      ...current,
      nextStandardSeq,
      nextDonationSeq,
      nextDollySeq,
      bins,
      orders,
    })
  }
  return updatedOrder
}

/**
 * Saves a field event on an order (on the way, arrived) without changing its
 * status. Used by the mobile drop-off screen.
 */
export function recordOrderFieldEventInState(
  state: AdminState,
  orderRef: string,
  patch: { enRouteAt?: string; arrivedAt?: string },
): AdminState {
  return {
    ...state,
    orders: state.orders.map((order) =>
      order.reference === orderRef ? { ...order, ...patch } : order,
    ),
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

export interface OrderTiming {
  /** Rental is out with the customer and the pickup date has passed. */
  overdue: boolean
  daysOverdue: number
  /** Rental is out and pickup is today or tomorrow (or already overdue). */
  reminderDue: boolean
  /** Whole days until pickup (negative when overdue), null if date unreadable. */
  daysUntilPickup: number | null
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/**
 * Derive overdue and reminder state from the order status and pickup date.
 * Pure: pass `now` in tests.
 */
export function getOrderTiming(order: AdminOrder, now: Date = new Date()): OrderTiming {
  const none: OrderTiming = { overdue: false, daysOverdue: 0, reminderDue: false, daysUntilPickup: null }
  if (order.status !== 'out') return none
  const pickup = Date.parse(order.pickupDate)
  if (Number.isNaN(pickup)) return none
  const days = Math.round((startOfDay(new Date(pickup)) - startOfDay(now)) / DAY_MS)
  const overdue = days < 0
  return {
    overdue,
    daysOverdue: overdue ? -days : 0,
    reminderDue: days <= 1,
    daysUntilPickup: days,
  }
}

/** Record that a return reminder was sent (or logged as sent) for an order. */
export function markOrderReminderSentInState(
  state: AdminState,
  orderRef: string,
  sentAt: string,
): AdminState {
  return {
    ...state,
    orders: state.orders.map((order) =>
      order.reference === orderRef ? { ...order, reminderSentAt: sentAt } : order,
    ),
  }
}

/**
 * Mark an active rental as returned/closed out while preserving the customer's
 * logged tote items and move history in move-store.
 */
export function completeCustomerReturnInAdminState(orderRef: string): AdminOrder | null {
  const current = loadAdminState()
  const target = current.orders.find((o) => o.reference === orderRef)
  if (!target) return null
  const next = returnOrderInState(current, orderRef, target.assignedBins)
  saveAdminState(next)
  return next.orders.find((o) => o.reference === orderRef) ?? null
}
