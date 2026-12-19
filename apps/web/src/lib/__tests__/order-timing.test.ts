import { describe, expect, it } from 'vitest'
import { getOrderTiming, type AdminOrder } from '../admin-store'

const base = { status: 'out', pickupDate: 'Dec 20, 2026' } as AdminOrder
const now = new Date(2026, 11, 17, 9, 0, 0) // Dec 17, 2026 local

describe('getOrderTiming', () => {
  it('is not overdue or reminder-due when pickup is more than a day away', () => {
    const t = getOrderTiming({ ...base, pickupDate: 'Dec 25, 2026' }, now)
    expect(t).toMatchObject({ overdue: false, reminderDue: false, daysUntilPickup: 8 })
  })

  it('is reminder-due for pickup tomorrow', () => {
    const t = getOrderTiming({ ...base, pickupDate: 'Dec 18, 2026' }, now)
    expect(t).toMatchObject({ overdue: false, reminderDue: true, daysUntilPickup: 1 })
  })

  it('flags overdue with days late when still out past pickup', () => {
    const t = getOrderTiming({ ...base, pickupDate: 'Dec 14, 2026' }, now)
    expect(t).toMatchObject({ overdue: true, daysOverdue: 3, reminderDue: true })
  })

  it('never flags orders that are not out with the customer', () => {
    const t = getOrderTiming({ ...base, status: 'returned', pickupDate: 'Dec 1, 2026' }, now)
    expect(t).toMatchObject({ overdue: false, reminderDue: false })
  })

  it('returns no timing for an unreadable pickup date', () => {
    const t = getOrderTiming({ ...base, pickupDate: 'someday' }, now)
    expect(t).toMatchObject({ overdue: false, daysUntilPickup: null })
  })
})
