import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { BinsShowcase } from "../components/BinsShowcase";
import { HowItWorksBand } from "../components/StatewideAndFaq";

const PackagePicker = () => {
  const [kit, setKit] = useState("1br");
  return (
    <div id="packages" className="estimator-card">
      <div className="est-header">
        <h2>How much are you moving?</h2>
      </div>
      <p className="est-shared-note">
        Two weeks with delivery and pickup included. Tax is extra. You can
        change the rental length when booking.
      </p>
      <div className="pkg-radio-list">
        {[
          ["1br", "1-bedroom or dorm", 20, 89, 1],
          ["2br", "2-bedroom home", 35, 119, 1],
          ["3br", "3-bedroom house", 55, 169, 2],
          ["4br", "4+ bedrooms", 75, 219, 2],
        ].map(([id, name, bins, price, dollies]) => (
          <button
            type="button"
            key={id}
            aria-pressed={kit === id}
            className={kit === id ? "pkg-radio-row selected" : "pkg-radio-row"}
            onClick={() => setKit(String(id))}
          >
            <span className="pkg-radio-dot" aria-hidden="true" />
            <span className="pkg-radio-copy">
              <span className="pkg-radio-title">{name}</span>
              <span className="pkg-radio-meta">
                {bins} bins · {dollies} {dollies === 1 ? "dolly" : "dollies"}
              </span>
            </span>
            <span className="pkg-radio-price">${price}</span>
          </button>
        ))}
      </div>
      <a className="btn btn-primary btn-block btn-lg" href={`/book?kit=${kit}`}>
        Check availability →
      </a>
    </div>
  );
};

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

        <PackagePicker />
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
