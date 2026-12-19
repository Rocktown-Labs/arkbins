export type PackageKey = 'mini' | 'apartment' | 'small-home' | 'large-home'
export type RentalWeeks = 2 | 3 | 4

export interface MovePackage {
  key: PackageKey
  name: string
  tagline: string
  sizingLabel: string
  bins: number
  dollies: number
  basePrice: number
  includesBlankets: boolean
  priorityScheduling: boolean
  featured?: boolean
  tierNote?: string
  description: string
  highlights: string[]
}

export const MOVE_PACKAGES: Record<PackageKey, MovePackage> = {
  mini: {
    key: 'mini',
    name: 'Mini Move',
    tagline: '10 bins + 1 dolly',
    sizingLabel: 'Dorm room, small load, or partial move',
    bins: 10,
    dollies: 1,
    basePrice: 129.99,
    includesBlankets: false,
    priorityScheduling: false,
    description:
      'For a dorm room, small load, or partial move. Room sizes are a guide; add extra stacks of 10 bins at checkout if needed.',
    highlights: [
      '10 heavy-duty 27-gal bins',
      '1 rolling dolly',
      'Optional moving blankets at checkout ($15 per 4-pack)',
    ],
  },
  apartment: {
    key: 'apartment',
    name: 'Apartment Move',
    tagline: '20 bins + 2 dollies',
    sizingLabel: 'Studio or one-bedroom',
    bins: 20,
    dollies: 2,
    basePrice: 199,
    includesBlankets: true,
    priorityScheduling: false,
    description:
      'For a studio or one-bedroom. Includes moving blankets and two rolling dollies so you can wheel stacked bins straight to the door.',
    highlights: [
      '20 heavy-duty 27-gal bins',
      '2 rolling dollies',
      'Moving blankets included',
    ],
  },
  'small-home': {
    key: 'small-home',
    name: 'Small Home Move',
    tagline: '40 bins + 4 dollies',
    sizingLabel: 'House or multi-bedroom move (guide: 2–3 bedrooms)',
    bins: 40,
    dollies: 4,
    basePrice: 349,
    includesBlankets: true,
    priorityScheduling: false,
    description:
      'For a house or multi-bedroom move. Four dollies let you keep separate stacks rolling from bedrooms, closets, and the kitchen.',
    highlights: [
      '40 heavy-duty 27-gal bins',
      '4 rolling dollies',
      'Moving blankets included',
    ],
  },
  'large-home': {
    key: 'large-home',
    name: 'Large Home Move',
    tagline: '80 bins + 8 dollies',
    sizingLabel: 'Full household move (guide: 4+ bedrooms)',
    bins: 80,
    dollies: 8,
    basePrice: 499,
    includesBlankets: true,
    priorityScheduling: true,
    description:
      'For a full household move. Pairs 80 bins and eight dollies with moving blankets and priority delivery scheduling.',
    highlights: [
      '80 heavy-duty 27-gal bins',
      '8 rolling dollies',
      'Moving blankets included',
      'Priority scheduling',
    ],
  },
}

export const PACKAGE_ORDER: PackageKey[] = [
  'mini',
  'apartment',
  'small-home',
  'large-home',
]

export const RENTAL_WEEKS_OPTIONS: RentalWeeks[] = [2, 3, 4]

export const ADDON_PRICING = {
  extraWeek: 49.99,
  extraTenBins: 49.99,
  extraDolly: 15,
  blanketPack: 15,
  extraDonationBin: 10,
  outOfTownMove: 100,
} as const

export function isPackageKey(value: unknown): value is PackageKey {
  return (
    value === 'mini' ||
    value === 'apartment' ||
    value === 'small-home' ||
    value === 'large-home'
  )
}

export function isRentalWeeks(value: unknown): value is RentalWeeks {
  return value === 2 || value === 3 || value === 4
}

export function getPackagePrice(pkg: PackageKey, weeks: RentalWeeks = 2): number {
  const base = MOVE_PACKAGES[pkg].basePrice
  const extraWeeks = Math.max(0, weeks - 2)
  return Math.round((base + extraWeeks * ADDON_PRICING.extraWeek) * 100) / 100
}

export function formatPackageSummary(pkg: MovePackage): string {
  const dollyWord = pkg.dollies === 1 ? 'dolly' : 'dollies'
  const parts = [`${pkg.bins} bins, ${pkg.dollies} ${dollyWord}`]
  if (pkg.includesBlankets) parts.push('moving blankets')
  if (pkg.priorityScheduling) parts.push('priority scheduling')
  parts.push('delivery & pickup', '2-week rental')
  return parts.join(', ')
}

export function formatPackagePickerMeta(pkg: MovePackage): string {
  const dollyWord = pkg.dollies === 1 ? 'dolly' : 'dollies'
  const parts = [`${pkg.bins} bins + ${pkg.dollies} ${dollyWord}`]
  if (pkg.includesBlankets) parts.push('moving blankets')
  if (pkg.priorityScheduling) parts.push('priority scheduling')
  return `${parts.join(' · ')} · ${pkg.sizingLabel}`
}

export function formatPriceCompact(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`
}
