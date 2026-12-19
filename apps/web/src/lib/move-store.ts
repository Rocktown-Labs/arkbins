import {
  DEFAULT_FAMILY_MEMBERS,
  INITIAL_DEMO_BINS,
  ROOM_OPTIONS,
  normalizeBinCode,
  type BinRecord,
  type FamilyMember,
} from './bins'
import type { AdminOrder } from './admin-store'

const STORAGE_KEY = 'arkbins-order-workspaces-v4'

export const DEMO_ACTIVE_ORDER_REF = 'ARK-9657'

export const STARTER_ROOM_PRESETS = [
  'Kitchen',
  'Primary Bedroom',
  'Living Room',
  'Dining Room',
  'Bathroom',
  'Bedroom 2',
  'Bedroom 3',
  'Bedroom 4',
  'Kids’ Room',
  'Guest Room',
  'Home Office',
  'Closets & Storage',
  'Garage',
  'Laundry',
] as const

export interface RoomPresetPack {
  id: 'apartment' | 'small-home' | 'family-home' | 'full-house'
  label: string
  rooms: string[]
}

export const PACKAGE_ROOM_PRESETS: RoomPresetPack[] = [
  {
    id: 'apartment',
    label: 'Apartment',
    rooms: ['Kitchen', 'Primary Bedroom', 'Living Room', 'Bathroom'],
  },
  {
    id: 'small-home',
    label: 'Small Home',
    rooms: ['Kitchen', 'Primary Bedroom', 'Living Room', 'Dining Room', 'Bathroom', 'Bedroom 2'],
  },
  {
    id: 'family-home',
    label: 'Family Home',
    rooms: [
      'Kitchen',
      'Primary Bedroom',
      'Living Room',
      'Dining Room',
      'Bathroom',
      'Bedroom 2',
      'Bedroom 3',
      'Garage',
    ],
  },
  {
    id: 'full-house',
    label: 'Full House',
    rooms: [
      'Kitchen',
      'Primary Bedroom',
      'Living Room',
      'Dining Room',
      'Bathroom',
      'Bedroom 2',
      'Bedroom 3',
      'Bedroom 4',
      'Home Office',
      'Garage',
      'Laundry',
    ],
  },
]

export function getPresetForOrderSize(
  binsRequested?: number,
  packageName?: string,
): RoomPresetPack {
  const pkg = (packageName || '').toLowerCase()
  const bins = binsRequested ?? 0
  if (bins >= 70 || pkg.includes('large')) {
    return PACKAGE_ROOM_PRESETS[3]
  }
  if (bins >= 55 || pkg.includes('family')) {
    return PACKAGE_ROOM_PRESETS[2]
  }
  if (bins >= 30 || pkg.includes('small')) {
    return PACKAGE_ROOM_PRESETS[1]
  }
  return PACKAGE_ROOM_PRESETS[0]
}

export const MEMBER_PALETTE = [
  '#103F36',
  '#548674',
  '#D86234',
  '#8B6B3E',
  '#2E5B6B',
  '#6D4C5B',
] as const

export interface OrderMoveWorkspace {
  orderRef: string
  moveName: string
  onboardingComplete: boolean
  members: FamilyMember[]
  rooms: string[]
  bins: BinRecord[]
}

export interface MoveStoreState {
  activeOrderRef: string
  workspaces: Record<string, OrderMoveWorkspace>
}

export function makeMemberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'FM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function createDemoActiveWorkspace(): OrderMoveWorkspace {
  return {
    orderRef: DEMO_ACTIVE_ORDER_REF,
    moveName: 'Ellis Family Move',
    onboardingComplete: true,
    members: DEFAULT_FAMILY_MEMBERS.map((m) => ({ ...m })),
    rooms: [...ROOM_OPTIONS],
    bins: INITIAL_DEMO_BINS.map((b) => ({
      ...b,
      items: b.items.map((i) => ({ ...i })),
      photos: b.photos.map((p) => ({ ...p })),
    })),
  }
}

export function createFreshOrderWorkspace(input: {
  orderRef: string
  customerName: string
  binsRequested?: number
  packageName?: string
  includeDonationBin?: boolean
  rooms?: string[]
  members?: FamilyMember[]
  onboardingComplete?: boolean
}): OrderMoveWorkspace {
  const firstName = input.customerName.trim().split(/\s+/)[0] || 'You'
  const defaultMembers: FamilyMember[] = input.members?.length
    ? input.members
    : [
        {
          id: 'owner',
          name: firstName,
          initials: makeMemberInitials(input.customerName || firstName),
          accent: MEMBER_PALETTE[0],
        },
      ]

  const baseRooms = input.rooms?.length
    ? [...input.rooms]
    : [...getPresetForOrderSize(input.binsRequested, input.packageName).rooms]

  if (
    input.includeDonationBin &&
    !baseRooms.some((r) => r.toLowerCase() === 'donations')
  ) {
    baseRooms.push('Donations')
  }

  return {
    orderRef: input.orderRef,
    moveName: `${firstName}’s Move`,
    onboardingComplete: Boolean(input.onboardingComplete),
    members: defaultMembers,
    rooms: baseRooms,
    bins: [],
  }
}

export function createClaimedBin(
  rawCode: string,
  assigneeId: string,
  room?: string,
): BinRecord {
  const code = normalizeBinCode(rawCode)
  const isDonation = code.startsWith('DON')
  return {
    code,
    name: isDonation ? 'Local Charity Drop-Off' : 'Newly Scanned Bin',
    room: isDonation ? 'Donations' : room || 'Kitchen',
    assigneeId,
    status: isDonation ? 'donation' : 'packing',
    isDonation,
    updatedLabel: 'Just now',
    photos: [],
    items: [],
  }
}

/**
 * Sync physical tote QR codes delivered on an AdminOrder (`BIN-*`, `DON-*`)
 * into the customer's order-scoped workspace without overwriting totes the
 * customer has already labeled or packed.
 */
export function syncWorkspaceBinsFromOrder(
  workspace: OrderMoveWorkspace,
  order: Pick<AdminOrder, 'status' | 'assignedBins' | 'includeDonationBin' | 'deliveredAt'>,
): OrderMoveWorkspace {
  if (order.status !== 'out' && order.status !== 'returned') {
    return workspace
  }

  const physicalToteCodes = (order.assignedBins ?? [])
    .map((code) => normalizeBinCode(code))
    .filter((code) => code.startsWith('BIN-') || code.startsWith('DON-'))

  if (physicalToteCodes.length === 0) {
    return workspace
  }

  const existingByCode = new Map(workspace.bins.map((b) => [b.code, b]))
  let changed = false
  const nextBins = [...workspace.bins]
  let hasDonation = false

  for (const code of physicalToteCodes) {
    if (existingByCode.has(code)) continue
    const isDonation = code.startsWith('DON-')
    if (isDonation) hasDonation = true
    const created: BinRecord = {
      code,
      name: isDonation ? 'Local Charity Drop-Off' : 'Ready to Pack',
      room: isDonation ? 'Donations' : 'Unassigned',
      assigneeId: '',
      status: isDonation ? 'donation' : 'empty',
      isDonation,
      updatedLabel: order.deliveredAt ? `Delivered ${order.deliveredAt}` : 'Delivered clean',
      photos: [],
      items: [],
    }
    nextBins.push(created)
    existingByCode.set(code, created)
    changed = true
  }

  if (!changed) return workspace

  const nextRooms = [...workspace.rooms]
  if (hasDonation && !nextRooms.some((r) => r.toLowerCase() === 'donations')) {
    nextRooms.push('Donations')
  }

  nextBins.sort((a, b) => {
    if (a.isDonation !== b.isDonation) return a.isDonation ? 1 : -1
    return a.code.localeCompare(b.code)
  })

  return {
    ...workspace,
    rooms: nextRooms,
    bins: nextBins,
  }
}

function createInitialStore(): MoveStoreState {
  const demo = createDemoActiveWorkspace()
  return {
    activeOrderRef: demo.orderRef,
    workspaces: {
      [demo.orderRef]: demo,
    },
  }
}

export function loadMoveStore(): MoveStoreState {
  if (typeof window === 'undefined') return createInitialStore()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return createInitialStore()
    const parsed = JSON.parse(raw) as Partial<MoveStoreState>
    if (!parsed.workspaces || typeof parsed.workspaces !== 'object') {
      return createInitialStore()
    }
    const workspaces: Record<string, OrderMoveWorkspace> = {
      ...parsed.workspaces,
    }
    if (!workspaces[DEMO_ACTIVE_ORDER_REF]) {
      workspaces[DEMO_ACTIVE_ORDER_REF] = createDemoActiveWorkspace()
    }
    const activeOrderRef =
      typeof parsed.activeOrderRef === 'string' && workspaces[parsed.activeOrderRef]
        ? parsed.activeOrderRef
        : DEMO_ACTIVE_ORDER_REF
    return { activeOrderRef, workspaces }
  } catch {
    return createInitialStore()
  }
}

export function saveMoveStore(state: MoveStoreState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors in prototype mode
  }
}

export function ensureOrderWorkspace(
  order: Pick<
    AdminOrder,
    'reference' | 'customerName' | 'includeDonationBin' | 'status' | 'assignedBins' | 'deliveredAt'
  >,
): OrderMoveWorkspace {
  const store = loadMoveStore()
  let workspace = store.workspaces[order.reference]
  let dirty = false

  if (!workspace) {
    workspace =
      order.reference === DEMO_ACTIVE_ORDER_REF
        ? createDemoActiveWorkspace()
        : createFreshOrderWorkspace({
            orderRef: order.reference,
            customerName: order.customerName,
            includeDonationBin: order.includeDonationBin,
            onboardingComplete: order.status === 'out' || order.status === 'returned',
          })
    dirty = true
  }

  const synced = syncWorkspaceBinsFromOrder(workspace, order)
  if (synced !== workspace) {
    workspace = synced
    dirty = true
  }

  if (dirty) {
    saveMoveStore({
      ...store,
      workspaces: {
        ...store.workspaces,
        [order.reference]: workspace,
      },
    })
  }

  return workspace
}

export function upsertOrderWorkspace(
  workspace: OrderMoveWorkspace,
  makeActive = false,
): MoveStoreState {
  const store = loadMoveStore()
  const next: MoveStoreState = {
    activeOrderRef: makeActive ? workspace.orderRef : store.activeOrderRef,
    workspaces: {
      ...store.workspaces,
      [workspace.orderRef]: workspace,
    },
  }
  saveMoveStore(next)
  return next
}

export function setActiveOrderRef(orderRef: string): void {
  const store = loadMoveStore()
  if (!store.workspaces[orderRef]) return
  saveMoveStore({
    ...store,
    activeOrderRef: orderRef,
  })
}

export function findWorkspaceByBinCode(
  binCode: string,
  preferredOrderRef?: string,
): OrderMoveWorkspace {
  const code = normalizeBinCode(binCode)
  const store = loadMoveStore()

  if (preferredOrderRef && store.workspaces[preferredOrderRef]) {
    return store.workspaces[preferredOrderRef]
  }

  const owner = Object.values(store.workspaces).find((ws) =>
    ws.bins.some((b) => b.code === code),
  )
  if (owner) return owner

  return (
    store.workspaces[store.activeOrderRef] ??
    store.workspaces[DEMO_ACTIVE_ORDER_REF] ??
    createDemoActiveWorkspace()
  )
}
