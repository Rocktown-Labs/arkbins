import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { ARKANSAS_REGIONS } from "../lib/service-area";

interface FaqItem {
  q: string;
  a: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    q: "Can you deliver on my move date?",
    a: "You can schedule online starting as early as tomorrow and up to 180 days out, choosing a 2-hour delivery window subject to route availability. We recommend booking at least 48 hours ahead for the best selection of time slots. For same-day or rush requests, contact us directly and we will check our route.",
  },
  {
    q: "What is included with every rental?",
    a: "Every package includes heavy-duty 27-gallon bins, rolling dollies, statewide Arkansas delivery and pickup, a full two-week (14-day) rental, built-in QR bin tracking in ArkBins, and 1 free red-lid donation bin. Apartment, Small Home, and Large Home packages also include moving blankets. All rentals include priority scheduling. ArkBins rents and transports the bins; we are not a household moving crew.",
  },
  {
    q: "What if I need extra time beyond two weeks?",
    a: "Extra weeks are $49.99 each. You can add a 3rd or 4th week during booking or extend from your ArkBins account before your scheduled pickup window if a closing or move-in date shifts.",
  },
  {
    q: "How do payments and deposits work?",
    a: "You pay your full order total (including estimated Arkansas sales and short-term rental tax) at Stripe Checkout to lock in your bins and delivery slot. There is no separate refundable security deposit ($0 refundable deposit).",
  },
  {
    q: "What is your cancellation and rescheduling policy?",
    a: "Because we hold bin inventory and schedule a truck specifically for your date, confirmed bookings are non-refundable. You can reschedule your delivery date at no extra charge with at least 48 hours’ notice, subject to calendar availability.",
  },
  {
    q: "What happens if a bin is damaged or missing?",
    a: "Normal moving scuffs and scratches are expected and never billed. Replacement fees apply only to items that are lost, unreturned, or destroyed beyond normal wear: $25 per 27-gallon bin, $40 per rolling dolly, and $15 per moving blanket.",
  },
  {
    q: "How does the free red-lid donation bin work?",
    a: "Every rental includes one red-lid donation bin at no cost, and you can add extra red-lid bins for $10 each at checkout. Fill it with clean, gently used, non-hazardous clothing, books, or household items, set it out with your empty moving bins at pickup, and we drop the contents off at a local Arkansas charity. ArkBins does not issue tax appraisal receipts.",
  },
  {
    q: "Do you deliver outside Little Rock and Northwest Arkansas?",
    a: "Yes. We deliver and pick up anywhere in Arkansas, including Little Rock, Conway, Bentonville, Fayetteville, Rogers, Jonesboro, Fort Smith, Hot Springs, Texarkana, and surrounding towns, subject to route availability. If your pickup address is more than 50 driving miles from your delivery address, a $100 long-distance pickup fee applies.",
  },
  {
    q: "Are the bins sanitized between moves?",
    a: "Yes. Every bin and snap-shut lid is washed, sanitized, dried, and inspected between rentals before it goes out on another move.",
  },
  {
    q: "Can I use ArkBins with movers or a rental truck?",
    a: "Yes. ArkBins supplies and transports the bins, and you move them yourself or with any moving company or rental truck you choose. Movers like them because the rigid handles, uniform stacks, and rolling dollies load faster than cardboard.",
  },
];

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
              across all 75 counties. Delivery and pickup dates are scheduled in
              2-hour windows, subject to route availability. Moves with pickup
              more than 50 miles from delivery add a $100 long-distance pickup
              fee at checkout.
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
                red-lid bins are $10 each at checkout). Fill it with clean,
                gently used, non-hazardous clothes, books, or household goods,
                set it out with your empty bins at pickup, and we drop the
                contents off at a local Arkansas charity. ArkBins does not issue
                tax appraisal receipts.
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
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                  >
                    <span>{item.q}</span>
                    <span className="faq-plus" aria-hidden="true">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  {isOpen && <p className="faq-answer">{item.a}</p>}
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
              Pick your package starting at $129.99 for two weeks. Statewide
              Arkansas delivery, pickup, rolling dollies, QR bin tracking, and 1
              free red-lid donation bin are included.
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
