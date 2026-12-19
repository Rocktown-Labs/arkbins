import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  loadRenterSession,
  saveRenterSession,
  type RenterAuthMethod,
  type RenterSession,
} from '../lib/auth-store'
import { appendOrderToAdminState } from '../lib/admin-store'
import { createFreshOrderWorkspace, upsertOrderWorkspace } from '../lib/move-store'
import {
  estimateMilesBetweenArkansasCities,
  formatFullAddressLine,
} from '../lib/address-lookup'
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_WEEKS_OPTIONS,
  formatPackagePickerMeta,
  type PackageKey,
  type RentalWeeks,
} from '../lib/bundles'
import {
  calculateOrderPricing,
  formatCurrency,
  formatPercent,
  resolvePromoCode,
} from '../lib/tax'
import {
  DELIVERY_WINDOWS,
  addDaysToIsoDate,
  clearBookingDraft,
  createInitialBookingValues,
  formatReadableDate,
  formatUsPhone,
  getFurthestValidStep,
  loadBookingDraft,
  sanitizeDiscountCode,
  sanitizeEmail,
  sanitizeName,
  sanitizeNotes,
  saveBookingDraft,
  validateFullBooking,
  validateStep,
  type BookingFormValues,
  type BookingStep,
  type FieldErrors,
  type SanitizedBookingPayload,
} from '../lib/booking-validation'
import { RentalCalendar } from './RentalCalendar'
import { AddressAutocompleteInput } from './AddressAutocompleteInput'

const STEP_META: Array<{ id: BookingStep; shortLabel: string; title: string }> = [
  { id: 1, shortLabel: 'Package', title: 'Choose your package' },
  { id: 2, shortLabel: 'Dates', title: 'Pick your delivery day' },
  { id: 3, shortLabel: 'Details', title: 'Where should we deliver?' },
  { id: 4, shortLabel: 'Extras', title: 'Optional add-ons' },
  { id: 5, shortLabel: 'Sign & Pay', title: 'Review & sign agreement' },
]

const FIELD_ID_MAP: Partial<Record<keyof BookingFormValues, string>> = {
  fullName: 'full-name',
  email: 'email',
  phone: 'phone',
  deliveryStreet: 'delivery-street',
  deliveryCity: 'delivery-city',
  deliveryZip: 'delivery-zip',
  pickupStreet: 'pickup-street',
  pickupCity: 'pickup-city',
  pickupZip: 'pickup-zip',
  acceptedPolicy: 'accept-policy',
  eSignature: 'e-signature',
}

interface BookingWizardProps {
  initialPackage?: PackageKey
  initialStep?: BookingStep
  embeddedInDashboard?: boolean
  onCompletedInDashboard?: (orderRef: string) => void
}

export function BookingWizard({
  initialPackage,
  initialStep,
  embeddedInDashboard = false,
  onCompletedInDashboard,
}: BookingWizardProps) {
  const navigate = useNavigate()
  const formTopRef = useRef<HTMLDivElement>(null)
  const stepHeadingRef = useRef<HTMLHeadingElement>(null)
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false)

  const [session, setSession] = useState<RenterSession | null>(null)
  const [step, setStep] = useState<BookingStep>(initialStep ?? 1)
  const [values, setValues] = useState<BookingFormValues>(() =>
    createInitialBookingValues(initialPackage),
  )
  const [hydrated, setHydrated] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})

  // Simulated Stripe Checkout phase after Step 5
  const [stripeCheckoutPayload, setStripeCheckoutPayload] =
    useState<SanitizedBookingPayload | null>(null)
  const [stripePromoInput, setStripePromoInput] = useState('')
  const [appliedPromoCode, setAppliedPromoCode] = useState<string>('')
  const [stripePromoError, setStripePromoError] = useState<string | null>(null)
  const [stripePayMethod, setStripePayMethod] = useState<'card' | 'link' | 'apple-pay'>('card')
  const [stripeProcessing, setStripeProcessing] = useState(false)

  // Post-Stripe Confirmation + Passwordless Account Handoff
  const [submittedOrder, setSubmittedOrder] = useState<{
    reference: string
    payload: SanitizedBookingPayload
    grandTotal: number
    promoCode: string | null
    promoDiscount: number
  } | null>(null)
  const [accountSetupMethod, setAccountSetupMethod] = useState<'passkey' | 'magic-link' | null>(null)

  useEffect(() => {
    const activeSession = loadRenterSession()
    setSession(activeSession)

    const savedDraft = !embeddedInDashboard ? loadBookingDraft() : null
    if (savedDraft) {
      setValues(
        initialPackage
          ? { ...savedDraft.values, pkg: initialPackage }
          : savedDraft.values,
      )
      setStep(initialPackage && initialStep === 2 ? 2 : 1)
    } else {
      if (initialPackage && initialStep === 2) {
        setStep(2)
      }
      if (activeSession) {
        setValues((prev) => ({
          ...prev,
          pkg: initialPackage ?? prev.pkg,
          fullName: activeSession.name || prev.fullName,
          email: activeSession.email || prev.email,
          phone: activeSession.phone || prev.phone,
          deliveryStreet: activeSession.savedAddress?.street || prev.deliveryStreet,
          deliveryUnit: activeSession.savedAddress?.unit || prev.deliveryUnit,
          deliveryCity: activeSession.savedAddress?.city || prev.deliveryCity,
          deliveryZip: activeSession.savedAddress?.zip || prev.deliveryZip,
          deliveryAddressVerified: Boolean(activeSession.savedAddress?.verified),
        }))
      }
    }
    setHydrated(true)
  }, [initialPackage, initialStep, embeddedInDashboard])

  const furthestValidStep = useMemo(() => getFurthestValidStep(values), [values])

  useEffect(() => {
    if (!hydrated || embeddedInDashboard || submittedOrder || stripeCheckoutPayload) return
    saveBookingDraft({
      step,
      highestStep: furthestValidStep,
      values,
      updatedAt: new Date().toISOString(),
    })
  }, [hydrated, embeddedInDashboard, submittedOrder, stripeCheckoutPayload, step, furthestValidStep, values])

  const activePkg = MOVE_PACKAGES[values.pkg]
  const pricing = calculateOrderPricing({
    pkg: values.pkg,
    weeks: values.weeks,
    city: values.deliveryCity || 'Little Rock',
    extraTenBins: values.extraTenBins,
    extraDollies: values.extraDollies,
    blanketPacks: values.blanketPacks,
    donationBins: values.donationBins,
    outOfTownMove: values.outOfTownMove,
    promoCode: stripeCheckoutPayload ? appliedPromoCode : undefined,
  })

  const pickupDate = addDaysToIsoDate(values.deliveryDate, values.weeks * 7)
  const totalBins = activePkg.bins + values.extraTenBins * 10
  const totalDollies = activePkg.dollies + values.extraDollies
  const totalDonationBins = values.donationBins

  const estimatedMoveMiles = useMemo(() => {
    if (values.samePickupAddress || !values.deliveryCity || !values.pickupCity) return null
    return estimateMilesBetweenArkansasCities(values.deliveryCity, values.pickupCity)
  }, [values.samePickupAddress, values.deliveryCity, values.pickupCity])

  function updateField<K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K],
  ) {
    setValues((prev) => {
      const next = { ...prev, [field]: value }
      if (field === 'donationBins') {
        next.includeDonationTote = Number(value) > 0
      }
      return next
    })
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  function updateFields(patch: Partial<BookingFormValues>) {
    setValues((prev) => ({ ...prev, ...patch }))
    setErrors((prev) => {
      const next = { ...prev }
      for (const key of Object.keys(patch) as Array<keyof BookingFormValues>) {
        delete next[key]
      }
      return next
    })
  }

  function focusFirstError(fieldErrors: FieldErrors) {
    const firstKey = Object.keys(fieldErrors)[0] as keyof BookingFormValues | undefined
    if (!firstKey) return
    const id = FIELD_ID_MAP[firstKey]
    if (!id) return
    window.requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus()
      }
    })
  }

  function scrollToStepTop() {
    setMobileSummaryOpen(false)
    window.requestAnimationFrame(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' })
      stepHeadingRef.current?.focus({ preventScroll: true })
    })
  }

  function handleNextStep() {
    const check = validateStep(step, values)
    if (!check.valid) {
      setErrors(check.errors)
      focusFirstError(check.errors)
      return
    }
    setErrors({})
    const next = Math.min(5, step + 1) as BookingStep
    setStep(next)
    scrollToStepTop()
  }

  function handlePrevStep() {
    setErrors({})
    setStep((prev) => Math.max(1, prev - 1) as BookingStep)
    scrollToStepTop()
  }

  function handleStepJump(target: BookingStep) {
    if (target === step) return
    if (target < step) {
      setErrors({})
      setStep(target)
      return
    }
    for (let s = 1; s < target; s += 1) {
      const check = validateStep(s as BookingStep, values)
      if (!check.valid) {
        setStep(s as BookingStep)
        setErrors(check.errors)
        focusFirstError(check.errors)
        return
      }
    }
    setErrors({})
    setStep(target)
  }

  function handleReviewSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (step < 5) {
      handleNextStep()
      return
    }
    const result = validateFullBooking(values)
    if (!result.valid || !result.sanitized) {
      setErrors(result.errors)
      if (result.firstInvalidStep) setStep(result.firstInvalidStep)
      focusFirstError(result.errors)
      return
    }
    setErrors({})
    setStripePromoInput('')
    setAppliedPromoCode('')
    setStripePromoError(null)
    setStripeCheckoutPayload(result.sanitized)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleApplyStripePromo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = sanitizeDiscountCode(stripePromoInput)
    if (!clean) {
      setStripePromoError('Enter a promo code (try ARKMOVE or WELCOME25).')
      return
    }
    const found = resolvePromoCode(clean)
    if (!found) {
      setStripePromoError(`Code "${clean}" is not valid. Try ARKMOVE (10% off) or WELCOME25 ($25 off).`)
      return
    }
    setAppliedPromoCode(found.code)
    setStripePromoError(null)
    setStripePromoInput('')
  }

  function handleCompleteStripePayment() {
    if (!stripeCheckoutPayload || stripeProcessing) return
    setStripeProcessing(true)

    const payload = stripeCheckoutPayload
    const finalPricing = calculateOrderPricing({
      pkg: payload.pkg,
      weeks: payload.weeks,
      city: payload.deliveryCity,
      extraTenBins: payload.extraTenBins,
      extraDollies: payload.extraDollies,
      blanketPacks: payload.blanketPacks,
      donationBins: payload.donationBins,
      outOfTownMove: payload.outOfTownMove,
      promoCode: appliedPromoCode || undefined,
    })

    const randomCode = Math.floor(1000 + Math.random() * 9000)
    const reference = `ARK-${randomCode}`
    const bookedPkg = MOVE_PACKAGES[payload.pkg]
    const bookedBins = bookedPkg.bins + payload.extraTenBins * 10
    const bookedDollies = bookedPkg.dollies + payload.extraDollies

    const fullDeliveryAddress = formatFullAddressLine({
      street: payload.deliveryStreet,
      unit: payload.deliveryUnit,
      city: payload.deliveryCity,
      zip: payload.deliveryZip,
    })
    const fullPickupAddress = formatFullAddressLine({
      street: payload.pickupStreet,
      unit: payload.pickupUnit,
      city: payload.pickupCity,
      zip: payload.pickupZip,
    })

    appendOrderToAdminState({
      reference,
      customerName: payload.fullName,
      customerEmail: payload.email,
      customerPhone: payload.phone,
      deliveryAddress: fullDeliveryAddress,
      pickupAddress: fullPickupAddress,
      deliveryWindow: payload.deliveryWindow,
      pickupWindow: payload.pickupWindow,
      city: `${payload.deliveryCity}, AR ${payload.deliveryZip}`,
      packageName: bookedPkg.name,
      weeks: payload.weeks,
      binsRequested: bookedBins,
      dolliesRequested: bookedDollies,
      includeDonationBin: true,
      donationBinsRequested: Math.max(1, payload.donationBins),
      itemizedLines: finalPricing.lineItems.map((line) => ({
        label: line.label,
        detail: line.detail,
        amount: line.amount,
        isFree: line.isFree,
      })),
      promoCode: finalPricing.promoCode,
      promoDiscount: finalPricing.promoDiscountAmount,
      deliveryDate: formatReadableDate(payload.deliveryDate),
      pickupDate: formatReadableDate(payload.pickupDate),
      stripeStatus: 'Paid',
      totalAmount: finalPricing.grandTotal,
      status: 'scheduled',
      assignedBins: [],
      notes: payload.notes || undefined,
    })

    // Initialize a clean order-scoped packing workspace matched to the ordered package size
    upsertOrderWorkspace(
      createFreshOrderWorkspace({
        orderRef: reference,
        customerName: payload.fullName,
        binsRequested: bookedBins,
        packageName: bookedPkg.name,
        includeDonationBin: true,
        onboardingComplete: false,
      }),
      true,
    )

    // Save or refresh customer session automatically after Stripe payment
    const nextSession: RenterSession = {
      name: payload.fullName,
      email: payload.email,
      phone: payload.phone,
      orderRef: reference,
      authMethod: session?.authMethod ?? 'magic-link',
      signedInAt: new Date().toISOString(),
      savedAddress: {
        street: payload.deliveryStreet,
        unit: payload.deliveryUnit || undefined,
        city: payload.deliveryCity,
        zip: payload.deliveryZip,
        verified: payload.deliveryAddressVerified,
      },
    }
    saveRenterSession(nextSession)
    setSession(nextSession)
    clearBookingDraft()

    setStripeProcessing(false)
    setStripeCheckoutPayload(null)
    setAccountSetupMethod(null)
    setSubmittedOrder({
      reference,
      payload,
      grandTotal: finalPricing.grandTotal,
      promoCode: finalPricing.promoCode,
      promoDiscount: finalPricing.promoDiscountAmount,
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleCheckoutAccountActivate(
    method: Extract<RenterAuthMethod, 'passkey' | 'magic-link'>,
  ) {
    if (!submittedOrder) return
    const updatedSession: RenterSession = {
      name: submittedOrder.payload.fullName,
      email: submittedOrder.payload.email,
      phone: submittedOrder.payload.phone,
      orderRef: submittedOrder.reference,
      authMethod: method,
      signedInAt: new Date().toISOString(),
      savedAddress: {
        street: submittedOrder.payload.deliveryStreet,
        unit: submittedOrder.payload.deliveryUnit || undefined,
        city: submittedOrder.payload.deliveryCity,
        zip: submittedOrder.payload.deliveryZip,
        verified: submittedOrder.payload.deliveryAddressVerified,
      },
    }
    saveRenterSession(updatedSession)
    setSession(updatedSession)
    setAccountSetupMethod(method)
  }

  function handleOpenDashboardAfterCheckout() {
    if (onCompletedInDashboard && submittedOrder) {
      onCompletedInDashboard(submittedOrder.reference)
      return
    }
    void navigate({
      to: '/dashboard',
      search: { tab: 'overview', order: submittedOrder?.reference },
    })
  }

  function handleStartFreshBooking() {
    setSubmittedOrder(null)
    setStripeCheckoutPayload(null)
    setAppliedPromoCode('')
    const fresh = createInitialBookingValues('small-home')
    if (session) {
      fresh.fullName = session.name
      fresh.email = session.email
      fresh.phone = session.phone || ''
      if (session.savedAddress) {
        fresh.deliveryStreet = session.savedAddress.street
        fresh.deliveryUnit = session.savedAddress.unit || ''
        fresh.deliveryCity = session.savedAddress.city
        fresh.deliveryZip = session.savedAddress.zip
        fresh.deliveryAddressVerified = Boolean(session.savedAddress.verified)
      }
    }
    setValues(fresh)
    setStep(1)
    setErrors({})
  }

  const currentStepMeta = STEP_META[step - 1]
  const errorCount = Object.keys(errors).length

  // ---- PHASE 3: Post-Stripe Confirmation & Account Ready ----
  if (submittedOrder) {
    const confirmedPkg = MOVE_PACKAGES[submittedOrder.payload.pkg]
    const confirmedBins = confirmedPkg.bins + submittedOrder.payload.extraTenBins * 10
    const confirmedDollies = confirmedPkg.dollies + submittedOrder.payload.extraDollies
    const confirmedDonationBins = submittedOrder.payload.donationBins

    return (
      <div className="confirm-card" role="status" aria-live="polite">
        <div className="confirm-top">
          <img
            src="/assets/arkbins-tote-mark.svg"
            alt=""
            width={40}
            height={35}
            aria-hidden="true"
          />
          <div>
            <span className="stripe-paid-badge">Paid via Stripe · {submittedOrder.reference}</span>
            <h2>Booking locked in</h2>
            <p>
              {submittedOrder.payload.fullName}, your {confirmedPkg.name} ({confirmedBins} bins,{' '}
              {confirmedDollies} {confirmedDollies === 1 ? 'dolly' : 'dollies'}
              {confirmedDonationBins > 0
                ? `, ${confirmedDonationBins} red donation ${confirmedDonationBins === 1 ? 'bin' : 'bins'}`
                : ''}
              ) is scheduled for <strong>{formatReadableDate(submittedOrder.payload.deliveryDate)}</strong> ({submittedOrder.payload.deliveryWindow}).
            </p>
          </div>
        </div>

        <div className="confirm-grid">
          <div className="confirm-item">
            <span>Delivery address</span>
            <strong>
              {formatFullAddressLine({
                street: submittedOrder.payload.deliveryStreet,
                unit: submittedOrder.payload.deliveryUnit,
                city: submittedOrder.payload.deliveryCity,
                zip: submittedOrder.payload.deliveryZip,
              })}
            </strong>
          </div>
          <div className="confirm-item">
            <span>Pickup ({submittedOrder.payload.weeks} weeks later)</span>
            <strong>
              {formatReadableDate(submittedOrder.payload.pickupDate)} · {submittedOrder.payload.pickupWindow}
            </strong>
          </div>
          <div className="confirm-item">
            <span>Arrival texts &amp; receipt</span>
            <strong>
              {submittedOrder.payload.phone} · {submittedOrder.payload.email}
            </strong>
          </div>
          <div className="confirm-item">
            <span>Total paid (incl. AR tax)</span>
            <strong>
              {formatCurrency(submittedOrder.grandTotal)}
              {submittedOrder.promoCode ? ` (${submittedOrder.promoCode} applied)` : ''}
            </strong>
          </div>
        </div>

        {!embeddedInDashboard && (
          <div className="confirm-account-box">
            <div className="confirm-account-head">
              <strong>Your Customer Dashboard is unlocked</strong>
              <p>
                Signed in as <strong>{submittedOrder.payload.email}</strong> ({submittedOrder.payload.phone}). Save a passkey or send a backup link — no password needed:
              </p>
            </div>

            <div className="confirm-auth-choices">
              <button
                type="button"
                className={`confirm-auth-choice${accountSetupMethod === 'passkey' ? ' active' : ''}`}
                onClick={() => handleCheckoutAccountActivate('passkey')}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <circle cx="10" cy="8" r="3.5" />
                  <path d="M4 19c0-3 2.7-5 6-5" />
                  <circle cx="17.5" cy="14.5" r="2.5" />
                  <path d="M17.5 17v4M19.5 19h-2" />
                </svg>
                <div>
                  <strong>Save a Passkey</strong>
                  <span>Face ID, Touch ID, or device PIN</span>
                </div>
                {accountSetupMethod === 'passkey' && <span className="choice-check">Saved ✓</span>}
              </button>

              <button
                type="button"
                className={`confirm-auth-choice${accountSetupMethod === 'magic-link' ? ' active' : ''}`}
                onClick={() => handleCheckoutAccountActivate('magic-link')}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="2.5" />
                  <path d="m4 7 8 6 8-6" />
                </svg>
                <div>
                  <strong>Email Passwordless Link</strong>
                  <span>One-tap sign-in link to inbox</span>
                </div>
                {accountSetupMethod === 'magic-link' && <span className="choice-check">Sent ✓</span>}
              </button>
            </div>

            {accountSetupMethod && (
              <p className="confirm-auth-status">
                {accountSetupMethod === 'passkey'
                  ? `Passkey saved for ${submittedOrder.payload.email}. Next time you visit ArkBins you go straight to your dashboard.`
                  : `Sign-in link sent to ${submittedOrder.payload.email}. You are already signed in on this device.`}
              </p>
            )}
          </div>
        )}

        <div className="confirm-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={handleOpenDashboardAfterCheckout}
          >
            {embeddedInDashboard
              ? 'Set Up Rooms & Helpers →'
              : 'Set Up Your Move in Dashboard →'}
          </button>
          <button
            type="button"
            className="btn btn-outline-clean"
            onClick={handleStartFreshBooking}
          >
            + Book Another Rental
          </button>
        </div>
      </div>
    )
  }

  // ---- PHASE 2: Simulated Stripe Checkout (with native Promo Codes!) ----
  if (stripeCheckoutPayload) {
    return (
      <div className="stripe-checkout-shell" aria-label="Stripe Checkout">
        <div className="stripe-checkout-bar">
          <button
            type="button"
            className="stripe-back-btn"
            onClick={() => setStripeCheckoutPayload(null)}
          >
            ← Return to ArkBins order
          </button>
          <span className="stripe-test-pill">STRIPE CHECKOUT · DEMO</span>
        </div>

        <div className="stripe-checkout-grid">
          <div className="stripe-summary-col">
            <div className="stripe-merchant-row">
              <img src="/assets/arkbins-tote-mark.svg" alt="" width={26} height={22} aria-hidden="true" />
              <strong>ArkBins Arkansas</strong>
            </div>
            <p className="stripe-pay-label">Due today</p>
            <div className="stripe-grand-amount">{formatCurrency(pricing.grandTotal)}</div>

            <div className="stripe-schedule-strip">
              <div>
                <span>Drop-off</span>
                <strong>
                  {formatReadableDate(stripeCheckoutPayload.deliveryDate)} · {stripeCheckoutPayload.deliveryWindow}
                </strong>
              </div>
              <div>
                <span>Pickup ({stripeCheckoutPayload.weeks} weeks)</span>
                <strong>
                  {formatReadableDate(stripeCheckoutPayload.pickupDate)} · {stripeCheckoutPayload.pickupWindow}
                </strong>
              </div>
            </div>

            <div className="stripe-items-list">
              {pricing.lineItems.map((item) => (
                <div key={item.id} className="stripe-item-row">
                  <div>
                    <strong>{item.label}</strong>
                    {item.detail && <span>{item.detail}</span>}
                  </div>
                  <strong>{item.isFree ? 'Free' : formatCurrency(item.amount)}</strong>
                </div>
              ))}
            </div>

            <div className="stripe-promo-box">
              {pricing.promoCode ? (
                <div className="stripe-promo-applied">
                  <div>
                    <span className="stripe-promo-tag">{pricing.promoCode}</span>
                    <span>{pricing.promoLabel}</span>
                  </div>
                  <div className="stripe-promo-right">
                    <strong>−{formatCurrency(pricing.promoDiscountAmount)}</strong>
                    <button
                      type="button"
                      className="stripe-promo-remove"
                      onClick={() => setAppliedPromoCode('')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <form className="stripe-promo-form" onSubmit={handleApplyStripePromo}>
                  <input
                    type="text"
                    placeholder="Add promotion code (e.g. ARKMOVE)"
                    value={stripePromoInput}
                    onChange={(e) => {
                      setStripePromoInput(sanitizeDiscountCode(e.target.value))
                      if (stripePromoError) setStripePromoError(null)
                    }}
                  />
                  <button type="submit" className="btn btn-outline-clean btn-sm">
                    Apply
                  </button>
                </form>
              )}
              {stripePromoError && <p className="field-error" style={{ marginTop: 6 }}>{stripePromoError}</p>}
            </div>

            <div className="stripe-totals-block">
              <div className="stripe-total-row">
                <span>Subtotal</span>
                <span>{formatCurrency(pricing.taxableSubtotal)}</span>
              </div>
              <div className="stripe-total-row">
                <span>Arkansas tax ({formatPercent(pricing.combinedTaxRate)})</span>
                <span>{formatCurrency(pricing.totalTaxAmount)}</span>
              </div>
              <div className="stripe-total-row">
                <span>Refundable deposit</span>
                <span>$0.00 (none)</span>
              </div>
              <div className="stripe-total-row grand">
                <span>Due today</span>
                <strong>{formatCurrency(pricing.grandTotal)}</strong>
              </div>
            </div>
          </div>

          <div className="stripe-pay-col">
            <div className="stripe-express-row">
              <button
                type="button"
                className={`stripe-express-btn apple${stripePayMethod === 'apple-pay' ? ' active' : ''}`}
                onClick={() => setStripePayMethod('apple-pay')}
              >
                Apple Pay
              </button>
              <button
                type="button"
                className={`stripe-express-btn link${stripePayMethod === 'link' ? ' active' : ''}`}
                onClick={() => setStripePayMethod('link')}
              >
                Pay with Link
              </button>
            </div>

            <div className="login-divider">
              <span>or pay with card</span>
            </div>

            <div className="stripe-contact-readonly">
              <span>Email</span>
              <strong>{stripeCheckoutPayload.email}</strong>
            </div>

            <div className="stripe-card-fields">
              <label className="stripe-field-label">Card information</label>
              <div className="stripe-card-group">
                <input
                  type="text"
                  defaultValue="4242 •••• •••• 4242"
                  aria-label="Test card number"
                  readOnly
                />
                <div className="stripe-card-split">
                  <input type="text" defaultValue="12 / 29" aria-label="Expiration" readOnly />
                  <input type="text" defaultValue="424" aria-label="CVC" readOnly />
                </div>
              </div>
              <label className="stripe-field-label" style={{ marginTop: 12 }}>
                Cardholder name
              </label>
              <input
                type="text"
                className="stripe-text-input"
                defaultValue={stripeCheckoutPayload.fullName}
                readOnly
              />
              <p className="field-hint" style={{ marginTop: 8 }}>
                Stripe Checkout handles payment, receipts, and promotion codes securely. Your ArkBins account unlocks automatically right after payment.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              style={{ marginTop: 18 }}
              disabled={stripeProcessing}
              onClick={handleCompleteStripePayment}
            >
              {stripeProcessing
                ? 'Authorizing payment...'
                : `Book my bins · Pay ${formatCurrency(pricing.grandTotal)}`}
            </button>

            <p className="stripe-powered-note">
              Powered by <strong>stripe</strong> · Simulated checkout in demo mode
            </p>
          </div>
        </div>
      </div>
    )
  }

  // ---- PHASE 1: 5-Step Validated Booking Wizard ----
  return (
    <div ref={formTopRef} style={{ scrollMarginTop: embeddedInDashboard ? 88 : 16 }}>
      <form className="book-layout" onSubmit={handleReviewSubmit} noValidate>
        <div className="wizard-column">
          <nav className="wizard-stepper" aria-label="Booking progress">
            {STEP_META.map((item) => {
              const isActive = item.id === step
              const isDone = item.id < step && item.id < furthestValidStep
              const canJump = item.id <= furthestValidStep
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!canJump}
                  aria-current={isActive ? 'step' : undefined}
                  className={`wizard-step-btn${isActive ? ' active' : ''}${isDone ? ' done' : ''}`}
                  onClick={() => handleStepJump(item.id)}
                >
                  <span className="wizard-step-num">{isDone ? '✓' : item.id}</span>
                  <span className="wizard-step-label">{item.shortLabel}</span>
                </button>
              )
            })}
          </nav>

          <div className="book-panel wizard-active-panel">
            <div className="wizard-panel-head">
              <h2 ref={stepHeadingRef} tabIndex={-1}>
                {step}. {currentStepMeta.title}
              </h2>
              <span className="wizard-step-counter">Step {step} of 5</span>
            </div>

            {errorCount > 0 && (
              <div className="wizard-error-banner" role="alert">
                <strong>
                  Please complete {errorCount} required {errorCount === 1 ? 'field' : 'fields'} before continuing.
                </strong>
              </div>
            )}

            {step === 1 && (
              <div className="wizard-body">
                <div className="pkg-radio-list" role="radiogroup" aria-label="Choose package">
                  {PACKAGE_ORDER.map((key) => {
                    const pkg = MOVE_PACKAGES[key]
                    const selected = values.pkg === key
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`pkg-radio-row${selected ? ' selected' : ''}`}
                        onClick={() => updateField('pkg', key)}
                      >
                        <span className="pkg-radio-dot" aria-hidden="true" />
                        <span className="pkg-radio-copy">
                          <span className="pkg-radio-title">{pkg.name}</span>
                          <span className="pkg-radio-meta">{formatPackagePickerMeta(pkg)}</span>
                        </span>
                        <span className="pkg-radio-price">{formatCurrency(pkg.basePrice)}</span>
                      </button>
                    )
                  })}
                </div>
                <p className="field-hint">
                  Every package includes statewide Arkansas delivery and pickup, a two-week rental, QR bin tracking in ArkBins, and 1 free red-lid donation bin. Extra weeks: $49.99 each.
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="wizard-body">
                <div className="field-group" style={{ marginBottom: 18 }}>
                  <label htmlFor="rental-weeks">
                    How long do you need the bins? <span className="req-star" aria-hidden="true">*</span>
                  </label>
                  <select
                    id="rental-weeks"
                    value={values.weeks}
                    onChange={(e) => updateField('weeks', Number(e.target.value) as RentalWeeks)}
                  >
                    {RENTAL_WEEKS_OPTIONS.map((w) => (
                      <option key={w} value={w}>
                        {w === 2
                          ? 'Included rental (2 weeks)'
                          : `${w} weeks (+${formatCurrency((w - 2) * ADDON_PRICING.extraWeek)})`}
                      </option>
                    ))}
                  </select>
                </div>

                <RentalCalendar
                  deliveryDate={values.deliveryDate}
                  weeks={values.weeks}
                  onSelectDeliveryDate={(iso) => updateField('deliveryDate', iso)}
                />
                {errors.deliveryDate && (
                  <p className="field-error" style={{ marginTop: 8 }}>
                    {errors.deliveryDate}
                  </p>
                )}

                <div className="field-grid-2" style={{ marginTop: 18 }}>
                  <div className="field-group">
                    <label htmlFor="delivery-window">
                      Delivery time window <span className="req-star" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="delivery-window"
                      value={values.deliveryWindow}
                      onChange={(e) => updateField('deliveryWindow', e.target.value)}
                    >
                      {DELIVERY_WINDOWS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="pickup-window">
                      Pickup time window <span className="req-star" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="pickup-window"
                      value={values.pickupWindow}
                      onChange={(e) => updateField('pickupWindow', e.target.value)}
                    >
                      {DELIVERY_WINDOWS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="field-hint">
                  Your package includes two full weeks. Extra weeks are $49.99 each, and you can extend anytime from your Customer Dashboard.
                </p>
              </div>
            )}

            {step === 3 && (
              <div className="wizard-body">
                <p className="required-legend">
                  Fields marked with <span className="req-star">*</span> are required.
                </p>

                <div className="field-group" style={{ marginBottom: 14 }}>
                  <label htmlFor="full-name">
                    Full name <span className="req-star" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    autoComplete="name"
                    required
                    placeholder="Alex Carter"
                    aria-invalid={Boolean(errors.fullName)}
                    value={values.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    onBlur={() => updateField('fullName', sanitizeName(values.fullName))}
                  />
                  {errors.fullName && <p className="field-error">{errors.fullName}</p>}
                </div>

                <div className="field-grid-2" style={{ marginBottom: 16 }}>
                  <div className="field-group">
                    <label htmlFor="email">
                      Email address <span className="req-star" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="alex@example.com"
                      aria-invalid={Boolean(errors.email)}
                      value={values.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      onBlur={() => updateField('email', sanitizeEmail(values.email))}
                    />
                    {errors.email && <p className="field-error">{errors.email}</p>}
                  </div>

                  <div className="field-group">
                    <label htmlFor="phone">
                      Mobile number <span className="req-star" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      required
                      placeholder="(501) 555-0148"
                      aria-invalid={Boolean(errors.phone)}
                      value={values.phone}
                      onChange={(e) => updateField('phone', formatUsPhone(e.target.value))}
                    />
                    {errors.phone && <p className="field-error">{errors.phone}</p>}
                  </div>
                </div>

                <AddressAutocompleteInput
                  prefix="delivery"
                  streetLabel="Deliver bins to (where you are packing)"
                  streetPlaceholder="Start typing an Arkansas address (e.g. 412 W Markham)..."
                  street={values.deliveryStreet}
                  unit={values.deliveryUnit}
                  city={values.deliveryCity}
                  zip={values.deliveryZip}
                  verified={values.deliveryAddressVerified}
                  streetError={errors.deliveryStreet}
                  cityError={errors.deliveryCity}
                  zipError={errors.deliveryZip}
                  onChange={(patch) =>
                    updateFields({
                      ...(patch.street !== undefined ? { deliveryStreet: patch.street } : {}),
                      ...(patch.unit !== undefined ? { deliveryUnit: patch.unit } : {}),
                      ...(patch.city !== undefined ? { deliveryCity: patch.city } : {}),
                      ...(patch.zip !== undefined ? { deliveryZip: patch.zip } : {}),
                      ...(patch.verified !== undefined
                        ? { deliveryAddressVerified: patch.verified }
                        : {}),
                    })
                  }
                />

                <label className="checkbox-row" style={{ marginTop: 16, marginBottom: 14 }}>
                  <input
                    type="checkbox"
                    checked={values.samePickupAddress}
                    onChange={(e) => updateField('samePickupAddress', e.target.checked)}
                  />
                  <span>
                    <strong>Pick up from the same address</strong>
                    <br />
                    <span className="muted-inline">
                      Uncheck if we should pick up empty bins at your new Arkansas address.
                    </span>
                  </span>
                </label>

                {!values.samePickupAddress && (
                  <div className="sub-address-block">
                    <AddressAutocompleteInput
                      prefix="pickup"
                      streetLabel="Pick up bins from (your new place)"
                      streetPlaceholder="Start typing your new Arkansas address..."
                      street={values.pickupStreet}
                      unit={values.pickupUnit}
                      city={values.pickupCity}
                      zip={values.pickupZip}
                      verified={values.pickupAddressVerified}
                      streetError={errors.pickupStreet}
                      cityError={errors.pickupCity}
                      zipError={errors.pickupZip}
                      onChange={(patch) =>
                        updateFields({
                          ...(patch.street !== undefined ? { pickupStreet: patch.street } : {}),
                          ...(patch.unit !== undefined ? { pickupUnit: patch.unit } : {}),
                          ...(patch.city !== undefined ? { pickupCity: patch.city } : {}),
                          ...(patch.zip !== undefined ? { pickupZip: patch.zip } : {}),
                          ...(patch.verified !== undefined
                            ? { pickupAddressVerified: patch.verified }
                            : {}),
                        })
                      }
                    />

                    {estimatedMoveMiles !== null && estimatedMoveMiles > 50 && (
                      <div className="distance-flag-banner">
                        <span>
                          Estimated route: <strong>~{estimatedMoveMiles} miles</strong> ({values.deliveryCity} → {values.pickupCity}). Long-distance pickup (+$100) applies to moves over 50 miles.
                        </span>
                        {!values.outOfTownMove && (
                          <button
                            type="button"
                            className="btn btn-outline-clean btn-sm"
                            onClick={() => updateField('outOfTownMove', true)}
                          >
                            Add Long-Distance Pickup
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="field-group" style={{ marginTop: 14 }}>
                  <label htmlFor="delivery-notes">
                    Gate code or porch instructions <span className="muted-inline">(optional)</span>
                  </label>
                  <input
                    id="delivery-notes"
                    type="text"
                    placeholder="Gate code, elevator access, covered porch drop-off..."
                    value={values.notes}
                    onChange={(e) => updateField('notes', e.target.value)}
                    onBlur={() => updateField('notes', sanitizeNotes(values.notes))}
                  />
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="wizard-body">
                <div className="extras-list">
                  <div className="extra-row">
                    <div>
                      <strong>Extra 10 Bins</strong>
                      <span>{formatCurrency(ADDON_PRICING.extraTenBins)} per 10-bin stack</span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove 10 bins"
                        onClick={() =>
                          updateField('extraTenBins', Math.max(0, values.extraTenBins - 1))
                        }
                      >
                        −
                      </button>
                      <span>{values.extraTenBins}</span>
                      <button
                        type="button"
                        aria-label="Add 10 bins"
                        onClick={() =>
                          updateField('extraTenBins', Math.min(6, values.extraTenBins + 1))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Extra Rolling Dolly</strong>
                      <span>
                        {formatCurrency(ADDON_PRICING.extraDolly)} each ({activePkg.dollies} already included)
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove extra dolly"
                        onClick={() =>
                          updateField('extraDollies', Math.max(0, values.extraDollies - 1))
                        }
                      >
                        −
                      </button>
                      <span>{values.extraDollies}</span>
                      <button
                        type="button"
                        aria-label="Add extra dolly"
                        onClick={() =>
                          updateField('extraDollies', Math.min(4, values.extraDollies + 1))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Extra Moving Blanket Pack (4 quilted)</strong>
                      <span>
                        {formatCurrency(ADDON_PRICING.blanketPack)} each
                        {activePkg.includesBlankets ? ' · Blankets already included in your package' : ''}
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove blanket pack"
                        onClick={() =>
                          updateField('blanketPacks', Math.max(0, values.blanketPacks - 1))
                        }
                      >
                        −
                      </button>
                      <span>{values.blanketPacks}</span>
                      <button
                        type="button"
                        aria-label="Add blanket pack"
                        onClick={() =>
                          updateField('blanketPacks', Math.min(6, values.blanketPacks + 1))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="extra-row">
                    <div>
                      <strong>Red-Lid Donation Totes</strong>
                      <span>
                        1 free red donation tote included with every order · +{formatCurrency(ADDON_PRICING.extraDonationBin)} each additional · We drop off your donations locally at pickup
                      </span>
                    </div>
                    <div className="stepper-ctrl">
                      <button
                        type="button"
                        aria-label="Remove red-lid donation bin"
                        disabled={values.donationBins <= 1}
                        onClick={() =>
                          updateField('donationBins', Math.max(1, values.donationBins - 1))
                        }
                      >
                        −
                      </button>
                      <span>{values.donationBins}</span>
                      <button
                        type="button"
                        aria-label="Add red-lid donation bin"
                        disabled={values.donationBins >= 4}
                        onClick={() =>
                          updateField('donationBins', Math.min(4, values.donationBins + 1))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <label className="checkbox-row extra-check">
                    <input
                      type="checkbox"
                      checked={values.outOfTownMove}
                      onChange={(e) => updateField('outOfTownMove', e.target.checked)}
                    />
                    <span>
                      <strong>Cross-state / long-distance pickup (+$100)</strong>
                      <br />
                      <span className="muted-inline">
                        Check this if your new pickup city is more than 50 miles from your delivery city.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="stripe-promo-hint">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                    <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                    <circle cx="7" cy="7" r="1.5" />
                  </svg>
                  <span>
                    Have a promo or discount code? You can apply it directly on <strong>Stripe Checkout</strong> (try <code>ARKMOVE</code> or <code>WELCOME25</code>).
                  </span>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="wizard-body">
                <div className="review-recap">
                  <div>
                    <span>Selected package</span>
                    <strong>
                      {activePkg.name} · {totalBins} bins, {totalDollies}{' '}
                      {totalDollies === 1 ? 'dolly' : 'dollies'}
                      {totalDonationBins > 0
                        ? `, ${totalDonationBins} red donation ${totalDonationBins === 1 ? 'bin' : 'bins'}`
                        : ''}
                    </strong>
                  </div>
                  <div>
                    <span>Drop-off date</span>
                    <strong>
                      {formatReadableDate(values.deliveryDate)} · {values.deliveryWindow}
                    </strong>
                  </div>
                  <div>
                    <span>Pickup date ({values.weeks} weeks)</span>
                    <strong>
                      {formatReadableDate(pickupDate)} · {values.pickupWindow}
                    </strong>
                  </div>
                  <div>
                    <span>Due today (incl. est. AR tax)</span>
                    <strong>{formatCurrency(pricing.grandTotal)}</strong>
                  </div>
                  <div>
                    <span>Refundable deposit</span>
                    <strong>$0.00 (no separate refundable deposit)</strong>
                  </div>
                  <div>
                    <span>Delivery address</span>
                    <strong>
                      {formatFullAddressLine({
                        street: values.deliveryStreet,
                        unit: values.deliveryUnit,
                        city: values.deliveryCity,
                        zip: values.deliveryZip,
                      })}
                    </strong>
                  </div>
                  {!values.samePickupAddress && (
                    <div>
                      <span>Pickup address</span>
                      <strong>
                        {formatFullAddressLine({
                          street: values.pickupStreet,
                          unit: values.pickupUnit,
                          city: values.pickupCity,
                          zip: values.pickupZip,
                        })}
                      </strong>
                    </div>
                  )}
                  <div>
                    <span>Contact</span>
                    <strong>
                      {sanitizeName(values.fullName)} · {formatUsPhone(values.phone)} · {sanitizeEmail(values.email)}
                    </strong>
                  </div>
                </div>

                <div className="agreement-box" tabIndex={0} aria-label="ArkBins Rental Agreement">
                  <strong>ArkBins Arkansas Rental Agreement</strong>
                  <p>
                    1. <strong>Two-Week Rental &amp; Extensions:</strong> Your package includes a 14-day rental period with statewide delivery and pickup (subject to route availability). Extra weeks are $49.99 each.
                  </p>
                  <p>
                    2. <strong>Payment, Deposits &amp; Cancellations:</strong> Full payment is due at checkout ($0 refundable security deposit). Because we hold bin inventory and schedule a truck for your date, confirmed bookings are non-refundable. Rescheduling is free with at least 48 hours&apos; notice, subject to availability.
                  </p>
                  <p>
                    3. <strong>Equipment Care:</strong> Normal moving scuffs are expected and never billed. Lost, unreturned, or destroyed bins ($25 each), dollies ($40 each), or moving blankets ($15 each) are billed only if missing or damaged beyond normal wear after pickup.
                  </p>
                </div>

                <label className="checkbox-row" style={{ marginBottom: 14 }}>
                  <input
                    id="accept-policy"
                    type="checkbox"
                    checked={values.acceptedPolicy}
                    onChange={(e) => updateField('acceptedPolicy', e.target.checked)}
                  />
                  <span>
                    I agree to the{' '}
                    <Link to="/terms" className="auth-inline-link">
                      Terms of Service
                    </Link>
                    ,{' '}
                    <Link to="/privacy" className="auth-inline-link">
                      Privacy Policy
                    </Link>
                    , and non-refundable booking policy. <span className="req-star" aria-hidden="true">*</span>
                  </span>
                </label>
                {errors.acceptedPolicy && (
                  <p className="field-error" style={{ marginBottom: 12 }}>
                    {errors.acceptedPolicy}
                  </p>
                )}

                <div className="field-group">
                  <label htmlFor="e-signature">
                    Type your full name to sign <span className="req-star" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="e-signature"
                    type="text"
                    required
                    placeholder={sanitizeName(values.fullName) || 'Alex Carter'}
                    aria-invalid={Boolean(errors.eSignature)}
                    value={values.eSignature}
                    onChange={(e) => updateField('eSignature', e.target.value)}
                    onBlur={() => updateField('eSignature', sanitizeName(values.eSignature))}
                  />
                  {errors.eSignature && <p className="field-error">{errors.eSignature}</p>}
                  <span className="field-hint">
                    Next you will complete payment on Stripe Checkout (with promo code support). No password needed.
                  </span>
                </div>
              </div>
            )}

            <div className="wizard-nav-row">
              {step > 1 ? (
                <button type="button" className="btn btn-outline-clean" onClick={handlePrevStep}>
                  ← Back
                </button>
              ) : embeddedInDashboard ? (
                <span className="muted-inline">Signed in as {session?.email}</span>
              ) : (
                <Link to={session ? '/dashboard' : '/'} className="btn btn-outline-clean">
                  {session ? '← Dashboard' : '← Home'}
                </Link>
              )}

              {step < 5 ? (
                <button
                  key="wizard-next-step-btn"
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={handleNextStep}
                >
                  Continue to {STEP_META[step].shortLabel} →
                </button>
              ) : (
                <button
                  key="wizard-submit-payment-btn"
                  type="submit"
                  className="btn btn-primary btn-lg"
                >
                  Continue to Payment · {formatCurrency(pricing.grandTotal)} →
                </button>
              )}
            </div>
          </div>
        </div>

        <aside className="book-summary" aria-label="Order Summary">
          <h2>Order summary</h2>

          <div className="summary-gear-pills">
            <span>{totalBins} bins</span>
            <span>
              {totalDollies} {totalDollies === 1 ? 'dolly' : 'dollies'}
            </span>
            {totalDonationBins > 0 && (
              <span>
                {totalDonationBins} red {totalDonationBins === 1 ? 'donation bin' : 'donation bins'}
              </span>
            )}
          </div>

          <div className="summary-itemized-list">
            {pricing.lineItems.map((line) => (
              <div key={line.id} className="summary-line itemized">
                <div>
                  <span className="summary-item-title">{line.label}</span>
                  {line.detail && <span className="summary-item-sub">{line.detail}</span>}
                </div>
                <strong>{line.isFree ? 'Free' : formatCurrency(line.amount)}</strong>
              </div>
            ))}
          </div>

          <div className="summary-divider" />

          <div className="summary-line">
            <span>Subtotal</span>
            <strong>{formatCurrency(pricing.taxableSubtotal)}</strong>
          </div>

          <div className="summary-line">
            <span>Est. AR tax ({formatPercent(pricing.combinedTaxRate)})</span>
            <strong>{formatCurrency(pricing.totalTaxAmount)}</strong>
          </div>

          <div className="summary-line">
            <span>Refundable deposit</span>
            <strong>$0.00</strong>
          </div>

          <div className="summary-total">
            <span>Due today</span>
            <strong>{formatCurrency(pricing.grandTotal)}</strong>
          </div>

          <p className="summary-stripe-note">Promo codes applied on Stripe Checkout</p>

          <div className="summary-schedule">
            <div>
              <span>Drop-off</span>
              <strong>{formatReadableDate(values.deliveryDate)}</strong>
            </div>
            <div>
              <span>Pickup</span>
              <strong>{formatReadableDate(pickupDate)}</strong>
            </div>
          </div>

          {values.deliveryStreet && values.deliveryCity && (
            <div className="summary-address-mini">
              <span>Deliver to</span>
              <strong>
                {values.deliveryStreet}
                {values.deliveryUnit ? `, ${values.deliveryUnit}` : ''} · {values.deliveryCity}, AR{' '}
                {values.deliveryZip}
              </strong>
            </div>
          )}
        </aside>
        <div className="mobile-book-summary-dock" aria-label="Order summary bar">
          {mobileSummaryOpen && (
            <div className="mobile-book-summary-sheet">
              <div className="mobile-summary-sheet-head">
                <strong>Order summary</strong>
                <button
                  type="button"
                  className="login-text-btn"
                  onClick={() => setMobileSummaryOpen(false)}
                >
                  Done
                </button>
              </div>
              <div className="summary-gear-pills">
                <span>{totalBins} bins</span>
                <span>
                  {totalDollies} {totalDollies === 1 ? 'dolly' : 'dollies'}
                </span>
                {totalDonationBins > 0 && (
                  <span>
                    {totalDonationBins} red {totalDonationBins === 1 ? 'donation bin' : 'donation bins'}
                  </span>
                )}
              </div>
              <div className="summary-itemized-list">
                {pricing.lineItems.map((line) => (
                  <div key={line.id} className="summary-line itemized">
                    <div>
                      <span className="summary-item-title">{line.label}</span>
                      {line.detail && <span className="summary-item-sub">{line.detail}</span>}
                    </div>
                    <strong>{line.isFree ? 'Free' : formatCurrency(line.amount)}</strong>
                  </div>
                ))}
              </div>
              <div className="summary-divider" />
              <div className="summary-line">
                <span>Est. AR tax ({formatPercent(pricing.combinedTaxRate)})</span>
                <strong>{formatCurrency(pricing.totalTaxAmount)}</strong>
              </div>
              <div className="summary-line">
                <span>Drop-off → Pickup</span>
                <strong>
                  {formatReadableDate(values.deliveryDate)} → {formatReadableDate(pickupDate)}
                </strong>
              </div>
            </div>
          )}
          <div className="mobile-book-summary-bar">
            <button
              type="button"
              className="mobile-summary-toggle"
              aria-expanded={mobileSummaryOpen}
              onClick={() => setMobileSummaryOpen((v) => !v)}
            >
              <span className="mobile-summary-meta">
                {totalBins} bins · {values.weeks} wks
              </span>
              <strong>
                {formatCurrency(pricing.grandTotal)} {mobileSummaryOpen ? '▾' : '▴'}
              </strong>
            </button>
            {step < 5 ? (
              <button
                key="dock-next-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleNextStep}
              >
                {STEP_META[step].shortLabel} →
              </button>
            ) : (
              <button key="dock-pay-btn" type="submit" className="btn btn-primary">
                Pay {formatCurrency(pricing.grandTotal)} →
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}
