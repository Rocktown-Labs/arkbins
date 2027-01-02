import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  formatPriceCompact,
} from "../lib/bundles";
import { FAQ_ITEMS } from "../lib/faq";
import { STARTING_PRICE_LABEL } from "../lib/seo";
import { ARKANSAS_REGIONS } from "../lib/service-area";

const LONG_DISTANCE_FEE = formatPriceCompact(ADDON_PRICING.outOfTownMove);
const EXTRA_DONATION_BIN = formatPriceCompact(ADDON_PRICING.extraDonationBin);

export const HowItWorksBand = () => (
  <section className="band band-soft" id="how-it-works">
    <div className="container">
      <div className="section-head">
        <h2>We drop them off. You move. We pick them up.</h2>
        <p>
          ArkBins rents and transports your moving bins across Arkansas. You
          pack and move on your own schedule or with any movers you hire, and we
          handle drop-off and pickup.
        </p>
      </div>

      <div className="steps-editorial">
        <div className="step-col">
          <span className="step-num">01</span>
          <h3>Choose your package and dates</h3>
          <p>
            Pick your bin count, select a delivery date and 2-hour window
            (subject to availability), and lock in your two-week rental.
          </p>
        </div>
        <div className="step-col">
          <span className="step-num">02</span>
          <h3>Pack and move at your pace</h3>
          <p>
            Your clean 27-gallon bins arrive nested with lids and rolling
            dollies. Pack at your speed, scan QR stickers in ArkBins if you want
            to track items, and move with your own vehicle, rental truck, or
            moving crew.
          </p>
        </div>
        <div className="step-col">
          <span className="step-num">03</span>
          <h3>Set the empty bins aside for pickup</h3>
          <p>
            Once you unpack, nest the empty bins back together with the lids,
            dollies, and your filled red-lid donation bin if you used it. We
            pick everything up at your new place.
          </p>
        </div>
      </div>
    </div>
  </section>
);

export const StatewideAndFaq = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <>
      <section className="band band-dark" id="coverage">
        <div className="statewide-grid container">
          <div className="statewide-left">
            <h2>Delivery and pickup anywhere in Arkansas.</h2>
            <p>
              We deliver to your door and pick up at your new Arkansas address
              across all 75 counties. Delivery and pickup run Monday–Sunday,
              6:00 AM – 8:00 PM Central, in 2-hour windows, subject to
              availability. If either stop is over{" "}
              {LONG_DISTANCE_FREE_MILES} driving miles from Searcy, a{" "}
              {LONG_DISTANCE_FEE} distance fee applies once per booking.
            </p>

            <div className="region-grid">
              {ARKANSAS_REGIONS.map((region) => (
                <div key={region.name} className="region-block">
                  <h3>{region.name}</h3>
                  <p>{region.cities.join(" · ")}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="donation-editorial">
            <figure className="donation-photo-frame">
              <img
                src="/assets/arkbins-donation-bin.jpg"
                alt="ArkBins black 27-gallon donation bin with red snap lid and ARKBINS DONATION BIN QR decal"
                width={1152}
                height={864}
                loading="lazy"
              />
            </figure>
            <div className="donation-editorial-body">
              <span className="donation-included-note">
                Included free with every package
              </span>
              <h3>
                One red-lid bin for things you&apos;d rather donate than move.
              </h3>
              <p>
                Every rental includes one red-lid donation bin at $0 (extra
                red-lid bins are {EXTRA_DONATION_BIN} each at checkout). Fill it
                with clean, gently used, non-hazardous clothes, books, or
                household goods, set it out with your empty bins at pickup, and
                we drop the contents off at a local Arkansas charity. ArkBins
                does not issue tax appraisal receipts.
              </p>
              <div className="donation-cta">
                <Link to="/book" className="btn btn-accent">
                  Choose a package
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="band band-cream" id="faq">
        <div className="faq-shell container">
          <div className="faq-intro">
            <h2>Frequently asked</h2>
            <p>
              Straight answers on move dates, what is included, extra weeks,
              deposits, cancellations, and equipment care.
            </p>
          </div>

          <div className="faq-list">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div
                  key={item.q}
                  className={`faq-item${isOpen ? " open" : ""}`}
                >
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={isOpen}
                    aria-controls={`faq-answer-${idx}`}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                  >
                    <span>{item.q}</span>
                    <span className="faq-plus" aria-hidden="true">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  <p
                    className="faq-answer"
                    id={`faq-answer-${idx}`}
                    hidden={!isOpen}
                  >
                    {item.a}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="band band-final-cta">
        <div className="final-cta-inner container">
          <div>
            <h2>Ready to move without cardboard?</h2>
            <p>
              Pick your package starting at {STARTING_PRICE_LABEL} for two
              weeks. Statewide Arkansas delivery, pickup, rolling dollies, QR
              bin tracking, and 1 free red-lid donation bin are included.
            </p>
          </div>
          <Link to="/book" className="btn btn-primary btn-lg">
            Choose a package
          </Link>
        </div>
      </section>
    </>
  );
};
