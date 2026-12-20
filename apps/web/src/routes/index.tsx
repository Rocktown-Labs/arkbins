import { Link, createFileRoute } from "@tanstack/react-router";

import { BinsShowcase } from "../components/BinsShowcase";
import { FamilyAppShowcase } from "../components/family-app-showcase";
import { MoveEstimator } from "../components/move-estimator";
import { PackagesAndSizing } from "../components/PackagesAndSizing";
import {
  HowItWorksBand,
  StatewideAndFaq,
} from "../components/statewide-and-faq";

const HomePage = () => (
  <>
    <section className="hero" aria-label="ArkBins Overview">
      <div className="hero-photo" aria-hidden="true" />

      <div className="hero-grid container">
        <div className="hero-copy">
          <img
            src="/assets/arkbins-lockup-dark.png"
            alt="ArkBins"
            width={1206}
            height={180}
            className="hero-logo"
          />
          <p className="hero-eyebrow">
            Reusable moving bin rentals across Arkansas
          </p>
          <h1 className="hero-title">
            Move <span className="hl">without a single cardboard box.</span>
          </h1>
          <p className="hero-sub">
            We drop off heavy-duty moving bins on your scheduled date, give you
            two full weeks to pack and unpack, then pick them up at your new
            place.
          </p>
          <p className="hero-price-line">
            <strong>From $129.99</strong> for two weeks · Delivery and pickup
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
);

export const Route = createFileRoute("/")({ component: HomePage });
