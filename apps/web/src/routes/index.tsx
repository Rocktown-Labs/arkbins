import { Link, createFileRoute } from "@tanstack/react-router";

import { BinsShowcase } from "../components/BinsShowcase";
import { HowItWorksBand } from "../components/StatewideAndFaq";

const HomePage = () => (
  <>
    <section className="hero" aria-label="ArkBins Overview">
      <img
        src="/assets/b1-ozark-hills-backdrop.svg"
        alt=""
        className="b1-hills-backdrop"
        aria-hidden="true"
      />

      <div className="hero-grid container">
        <div className="hero-copy">
          <p className="hero-eyebrow">
            Reusable moving bin rentals across Arkansas
          </p>
          <h1 className="hero-title">
            Move <span className="hl">without a single cardboard box.</span>
          </h1>
          <p className="hero-sub">
            We drop off heavy-duty moving bins on your scheduled date, give you
            up to three weeks to pack and unpack, then pick them up at your new
            place.
          </p>
          <p className="hero-price-line">
            <strong>From $89</strong> for two weeks · Delivery and pickup
            included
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
              <strong>6 Arkansas cities</strong>
              <span>Delivery &amp; pickup included</span>
            </div>
            <div className="hero-fact">
              <strong>1–3 weeks</strong>
              <span>Dollies, lids &amp; donation bin</span>
            </div>
            <div className="hero-fact">
              <strong>27-gal totes</strong>
              <span>Sanitized, stackable, crush-proof</span>
            </div>
          </div>
        </div>

        <div id="packages" className="price-card">
          <h2>Two-week rentals</h2>
          {[
            [20, 89],
            [35, 119],
            [55, 169],
            [75, 219],
          ].map(([bins, price]) => (
            <p
              key={bins}
              style={{
                display: "flex",
                justifyContent: "space-between",
                paddingBlock: "1rem",
                borderBottom: "1px solid #9cb8aa",
              }}
            >
              <span>{bins} totes</span>
              <strong>${price}</strong>
            </p>
          ))}
          <p>
            Plus applicable tax. Select one, two or three weeks when booking.
          </p>
          <Link to="/book" className="btn btn-primary">
            Check availability
          </Link>
        </div>
      </div>
    </section>

    <BinsShowcase />

    <HowItWorksBand />

    <section id="faq" className="band container">
      <h2>Where can I book?</h2>
      <p>
        Preview bookings cover Searcy, Beebe, Cabot, Conway, Little Rock and
        Jonesboro.
      </p>
      <h2>Will I be charged?</h2>
      <p>No. Preview bookings stay unpaid and no deliveries are sent.</p>
    </section>
  </>
);

export const Route = createFileRoute("/")({ component: HomePage });
