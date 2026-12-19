import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { MoveEstimator } from '../components/MoveEstimator'
import { BinsShowcase } from '../components/BinsShowcase'
import { PackagesAndSizing } from '../components/PackagesAndSizing'
import { FamilyAppShowcase } from '../components/FamilyAppShowcase'
import {
  HowItWorksBand,
  StatewideAndFaq,
} from '../components/StatewideAndFaq'
import { loadRenterSession } from '../lib/auth-store'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const navigate = useNavigate()
  const [checkedSession, setCheckedSession] = useState(false)

  useEffect(() => {
    const existing = loadRenterSession()
    if (existing) {
      void navigate({
        to: '/dashboard',
        search: { tab: 'overview' },
        replace: true,
      })
      return
    }
    setCheckedSession(true)
  }, [navigate])

  if (!checkedSession) {
    return null
  }

  return (
    <>
      <section className="hero" aria-label="ArkBins Overview">
        <img
          src="/assets/b1-ozark-hills-backdrop.svg"
          alt=""
          className="b1-hills-backdrop"
          aria-hidden="true"
        />

        <div className="container hero-grid">
          <div className="hero-copy">
            <p className="hero-eyebrow">Reusable moving bin rentals across Arkansas</p>
            <h1 className="hero-title">
              Move <span className="hl">without a single cardboard box.</span>
            </h1>
            <p className="hero-sub">
              We drop off heavy-duty moving bins on your scheduled date, give you two full weeks to pack and unpack, then pick them up at your new place.
            </p>
            <p className="hero-price-line">
              <strong>From $129.99</strong> for two weeks · Delivery and pickup included
            </p>

            <div className="hero-actions">
              <Link to="/book" className="btn btn-primary btn-lg">
                Choose a package
              </Link>
              <a href="#packages" className="hero-text-link">
                Compare packages
              </a>
            </div>

            <div className="hero-facts">
              <div className="hero-fact">
                <strong>Statewide AR</strong>
                <span>Delivery &amp; pickup included</span>
              </div>
              <div className="hero-fact">
                <strong>2 full weeks</strong>
                <span>Dollies, QR app &amp; donation bin</span>
              </div>
              <div className="hero-fact">
                <strong>27-gal totes</strong>
                <span>Sanitized, stackable, crush-proof</span>
              </div>
            </div>
          </div>

          <MoveEstimator />
        </div>
      </section>

      <BinsShowcase />
      <PackagesAndSizing />
      <HowItWorksBand />
      <FamilyAppShowcase />
      <StatewideAndFaq />
    </>
  )
}
