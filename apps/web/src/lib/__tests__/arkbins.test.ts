import { describe, expect, it } from 'vitest'
import {
  MOVE_PACKAGES,
  formatPackageSummary,
  formatPriceCompact,
  getPackagePrice,
} from '../bundles'
import { calculateOrderPricing, getCombinedTaxRate } from '../tax'
import { INITIAL_DEMO_BINS, getBinRecord, normalizeBinCode } from '../bins'
import {
  compressCodeList,
  formatRangesCompact,
  groupCodesIntoStacks,
  summarizeAssignedRanges,
} from '../bin-ranges'
import {
  estimateMilesBetweenArkansasCities,
  searchArkansasAddresses,
} from '../address-lookup'
import {
  createFreshOrderWorkspace,
  syncWorkspaceBinsFromOrder,
} from '../move-store'

describe('ArkBins 2-week packages', () => {
  it('matches BlackCrateCo-style 2-week package pricing and extra-week math', () => {
    expect(getPackagePrice('mini', 2)).toBe(129.99)
    expect(getPackagePrice('apartment', 2)).toBe(199)
    expect(getPackagePrice('small-home', 2)).toBe(349)
    expect(getPackagePrice('large-home', 2)).toBe(499)

    expect(getPackagePrice('small-home', 3)).toBe(398.99)
    expect(getPackagePrice('apartment', 4)).toBe(298.98)
  })

  it('formats package summaries and compact prices cleanly', () => {
    expect(formatPackageSummary(MOVE_PACKAGES.mini)).toContain('10 bins, 1 dolly')
    expect(formatPackageSummary(MOVE_PACKAGES['small-home'])).toContain('40 bins, 4 dollies')
    expect(formatPriceCompact(129.99)).toBe('$129.99')
    expect(formatPriceCompact(349)).toBe('$349')
  })
})

describe('Statewide Arkansas tax, itemized add-ons & Stripe promo calculation', () => {
  it('calculates statewide package totals with destination sales tax + 1% short-term rental tax', () => {
    expect(getCombinedTaxRate('Little Rock')).toBeCloseTo(0.09625, 5)

    const order = calculateOrderPricing({
      pkg: 'small-home',
      weeks: 2,
      city: 'Little Rock',
    })

    expect(order.packagePrice).toBe(349)
    expect(order.extraWeeksPrice).toBe(0)
    expect(order.addonsPrice).toBe(0)
    expect(order.taxableSubtotal).toBe(349)
    expect(order.shortTermRentalTaxAmount).toBe(3.49)
    expect(order.grandTotal).toBeGreaterThan(349)
  })

  it('itemizes extra bins, dollies, additional red-lid donation bins, and out-of-town pickup', () => {
    const order = calculateOrderPricing({
      pkg: 'apartment',
      weeks: 3,
      city: 'Fayetteville',
      extraTenBins: 2,
      extraDollies: 1,
      blanketPacks: 1,
      donationBins: 2,
      outOfTownMove: true,
    })

    expect(order.packagePrice).toBe(199)
    expect(order.extraWeeksPrice).toBe(49.99)
    expect(order.extraTenBinsPrice).toBe(99.98)
    expect(order.extraDolliesPrice).toBe(15)
    expect(order.blanketPacksPrice).toBe(15)
    expect(order.extraDonationBinsCount).toBe(1)
    expect(order.extraDonationBinsPrice).toBe(10)
    expect(order.outOfTownPrice).toBe(100)
    expect(order.addonsPrice).toBe(239.98)
    expect(order.taxableSubtotal).toBe(488.97)
    expect(order.lineItems.map((l) => l.id)).toEqual([
      'package',
      'extra-weeks',
      'extra-bins',
      'extra-dollies',
      'blanket-packs',
      'donation-bin-free',
      'donation-bin-extra',
      'out-of-town',
    ])
  })

  it('applies Stripe promotion codes before computing Arkansas sales & rental tax', () => {
    const order = calculateOrderPricing({
      pkg: 'small-home',
      weeks: 2,
      city: 'Little Rock',
      promoCode: 'ARKMOVE',
    })

    expect(order.promoCode).toBe('ARKMOVE')
    expect(order.promoDiscountAmount).toBe(34.9)
    expect(order.taxableSubtotal).toBe(314.1)
  })
})

describe('Arkansas Radar address lookup & distance estimation', () => {
  it('finds verified Arkansas addresses by street, city, or ZIP', () => {
    const results = searchArkansasAddresses('Markham')
    expect(results.length).toBeGreaterThan(0)
    expect(results[0].city).toBe('Little Rock')
    expect(results[0].zip).toBe('72201')
  })

  it('estimates distance between Arkansas cities for >50 mile pickup guidance', () => {
    const miles = estimateMilesBetweenArkansasCities('Little Rock', 'Bentonville')
    expect(miles).not.toBeNull()
    expect(miles!).toBeGreaterThan(100)
  })
})

describe('Family QR bin lookup', () => {
  it('normalizes codes and returns family-assigned demo bins and new scanned bins', () => {
    expect(normalizeBinCode(' bin-042 ')).toBe('BIN-042')
    const kitchen = getBinRecord('bin-042')
    expect(kitchen.name).toBe('Cast Iron & Coffee Gear')
    expect(kitchen.assigneeId).toBe('mom')
    expect(kitchen.photos.length).toBeGreaterThan(0)

    expect(getBinRecord('DON-01').isDonation).toBe(true)

    const fresh = getBinRecord('BIN-088')
    expect(fresh.code).toBe('BIN-088')
    expect(fresh.isDonation).toBe(false)
    expect(fresh.items).toEqual([])
  })

  it('seeds a realistic 50-tote + 1 donation bin customer move and compresses high-volume ranges', () => {
    expect(INITIAL_DEMO_BINS.length).toBe(51)
    expect(INITIAL_DEMO_BINS.filter((b) => !b.isDonation).length).toBe(50)
    expect(INITIAL_DEMO_BINS.filter((b) => b.isDonation).length).toBe(1)

    const eighty = [
      ...Array.from({ length: 80 }, (_, idx) => `BIN-${String(idx + 51).padStart(3, '0')}`),
      'DON-002',
      'DLY-005',
      'DLY-006',
      'DLY-007',
      'DLY-008',
    ]
    const summary = summarizeAssignedRanges(eighty)
    expect(formatRangesCompact(summary.standard)).toBe('BIN-051–130')
    expect(formatRangesCompact(summary.donation)).toBe('DON-002')
    expect(formatRangesCompact(summary.dolly)).toBe('DLY-005–008')

    const nonContiguous = compressCodeList(['BIN-001', 'BIN-002', 'BIN-003', 'BIN-010'])
    expect(nonContiguous.map((r) => r.label)).toEqual(['BIN-001–003', 'BIN-010'])

    const stacks = groupCodesIntoStacks(eighty.slice(0, 80), 20)
    expect(stacks.length).toBe(4)
    expect(stacks[0].rangeLabel).toBe('BIN-051–070')
    expect(stacks[3].rangeLabel).toBe('BIN-111–130')
  })

  it('scopes fresh orders to their own workspace and syncs physical totes on delivery', () => {
    const fresh = createFreshOrderWorkspace({
      orderRef: 'ARK-9901',
      customerName: 'Sam Rivera',
      includeDonationBin: true,
    })

    expect(fresh.orderRef).toBe('ARK-9901')
    expect(fresh.onboardingComplete).toBe(false)
    expect(fresh.members).toHaveLength(1)
    expect(fresh.members[0].name).toBe('Sam')
    expect(fresh.rooms).toContain('Donations')
    expect(fresh.bins).toHaveLength(0)

    // Scheduled orders should not prematurely populate physical totes
    const beforeDelivery = syncWorkspaceBinsFromOrder(fresh, {
      status: 'scheduled',
      assignedBins: ['BIN-201', 'DON-005', 'DLY-017'],
      includeDonationBin: true,
    })
    expect(beforeDelivery.bins).toHaveLength(0)

    // Delivered ('out') orders attach BIN-* and DON-* totes (excluding dollies)
    const afterDelivery = syncWorkspaceBinsFromOrder(fresh, {
      status: 'out',
      assignedBins: ['BIN-201', 'BIN-202', 'DON-005', 'DLY-017'],
      includeDonationBin: true,
      deliveredAt: 'Dec 18, 9:30 AM',
    })
    expect(afterDelivery.bins).toHaveLength(3)
    expect(afterDelivery.bins.map((b) => b.code)).toEqual(['BIN-201', 'BIN-202', 'DON-005'])
    expect(afterDelivery.bins[0].room).toBe('Unassigned')
    expect(afterDelivery.bins[2].isDonation).toBe(true)
    expect(afterDelivery.bins[2].room).toBe('Donations')
  })
})
