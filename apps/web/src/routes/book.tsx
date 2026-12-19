import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { isPackageKey, type PackageKey } from '../lib/bundles'
import { loadRenterSession, type RenterSession } from '../lib/auth-store'
import { loadAdminState } from '../lib/admin-store'
import { BookingWizard } from '../components/BookingWizard'
import { CustomerShell } from '../components/CustomerShell'

interface BookSearchParams {
  package?: PackageKey
  step?: 'dates'
}

export const Route = createFileRoute('/book')({
  validateSearch: (search: Record<string, unknown>): BookSearchParams => ({
    package: isPackageKey(search.package) ? search.package : undefined,
    step: search.step === 'dates' ? 'dates' : undefined,
  }),
  head: () => ({
    meta: [{ title: 'Reserve Moving Bins — ArkBins Arkansas' }],
  }),
  component: BookPage,
})

function BookPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  // Capture initial auth state on mount so completing Stripe Checkout from the
  // public /book flow doesn't unmount the confirmation & passkey handoff card.
  const [initialSession, setInitialSession] = useState<RenterSession | null>(null)
  const [rentalsCount, setRentalsCount] = useState(1)

  useEffect(() => {
    const s = loadRenterSession()
    setInitialSession(s)
    if (s) {
      const admin = loadAdminState()
      const mine = admin.orders.filter(
        (o) =>
          o.customerEmail.toLowerCase() === s.email.toLowerCase() ||
          o.reference === s.orderRef,
      )
      setRentalsCount(Math.max(1, mine.length))
    }
  }, [])

  if (initialSession) {
    return (
      <CustomerShell
        activeTab="new-rental"
        breadcrumb="Book Another Rental"
        session={initialSession}
        rentalsCount={rentalsCount}
      >
        <div className="admin-page-head">
          <div>
            <h1>Book another rental</h1>
            <p>Your contact details and verified Arkansas address are pre-filled from your account.</p>
          </div>
        </div>
        <BookingWizard
          initialPackage={search.package}
          initialStep={search.step === 'dates' ? 2 : undefined}
          embeddedInDashboard
          onCompletedInDashboard={(orderRef) => {
            void navigate({ to: '/dashboard', search: { tab: 'overview', order: orderRef } })
          }}
        />
      </CustomerShell>
    )
  }

  return (
    <section className="book-shell">
      <div className="container">
        <div className="book-head">
          <h1>Choose your bins and move dates</h1>
          <p>
            Delivered and picked up anywhere in Arkansas, subject to route availability. Every package includes two full weeks, rolling dollies, QR bin tracking in ArkBins, and 1 free red-lid donation bin.
          </p>
        </div>
        <BookingWizard
          initialPackage={search.package}
          initialStep={search.step === 'dates' ? 2 : undefined}
        />
      </div>
    </section>
  )
}
