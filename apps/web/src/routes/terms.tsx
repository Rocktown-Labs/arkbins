import { Link, createFileRoute } from "@tanstack/react-router";

import {
  ADDON_PRICING,
  REPLACEMENT_FEES,
  formatPriceCompact,
} from "../lib/bundles";
import { publicPageHead } from "../lib/seo";

const TermsPage = () => (
  <section className="legal-shell">
    <div className="legal-wrap container">
      <div className="legal-head">
        <Link to="/" className="back-link">
          ← Back to ArkBins
        </Link>
        <h1>Terms of Service</h1>
        <p className="legal-meta">
          Effective December 16, 2026 · ArkBins LLC (Arkansas)
        </p>
      </div>

      <article className="legal-card">
        <section className="legal-section">
          <h2>1. Rental Packages &amp; Two-Week Window</h2>
          <p>
            Every ArkBins rental package includes a 14-day rental period
            starting on your selected delivery date, nested 27-gallon heavy-duty
            moving bins, rolling dollies as listed in your package, statewide
            Arkansas delivery, and scheduled pickup.
          </p>
          <p>
            Need more time if a closing or move-in date shifts? You may extend
            your rental at{" "}
            <strong>
              {formatPriceCompact(ADDON_PRICING.extraWeek)} per additional week
            </strong>{" "}
            before your scheduled pickup window.
          </p>
        </section>

        <section className="legal-section">
          <h2>2. Payment, Deposits &amp; Cancellations</h2>
          <p>
            Full payment is collected at Stripe Checkout to lock bin inventory
            and dispatch a truck for your scheduled window. There is no separate
            refundable security deposit ($0 refundable deposit). Because of
            reserved fleet capacity,{" "}
            <strong>confirmed bookings are non-refundable</strong>.
          </p>
          <p>
            You may reschedule your delivery date at no extra charge with at
            least 48 hours&apos; notice, subject to calendar availability.
          </p>
        </section>

        <section className="legal-section">
          <h2>3. Delivery, Pickup &amp; Access</h2>
          <p>
            Bins arrive clean, sanitized, and stacked inside one another for
            easy porch, garage, or entry drop-off. Delivery and pickup operate
            Monday through Sunday, 6:00 AM to 8:00 PM Central, in 2-hour
            windows. Please ensure someone is available or leave clear drop-off
            instructions (such as a gate code) during your chosen delivery and
            pickup windows.
          </p>
          <p>
            For pickup, bins must be emptied, unsealed, and nested with lids
            stacked neatly alongside the rolling dollies.
          </p>
        </section>

        <section className="legal-section">
          <h2>4. Equipment Care &amp; Replacement Fees</h2>
          <p>
            Normal moving scuffs and scratches are expected and never billed.
            You are responsible only for equipment that is lost, unreturned, or
            damaged beyond normal wear (such as paint spills, burn marks, or
            broken bases from improper use):
          </p>
          <ul>
            <li>
              Unreturned or destroyed 27-gallon moving bin:{" "}
              <strong>{formatPriceCompact(REPLACEMENT_FEES.bin)} each</strong>
            </li>
            <li>
              Unreturned or destroyed rolling dolly:{" "}
              <strong>{formatPriceCompact(REPLACEMENT_FEES.dolly)} each</strong>
            </li>
            <li>
              Unreturned moving blanket:{" "}
              <strong>
                {formatPriceCompact(REPLACEMENT_FEES.blanket)} each
              </strong>
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>5. Free Red-Lid Donation Bin</h2>
          <p>
            Orders may include one complimentary red-lid donation bin at $0.
            Please fill it only with clean, gently used, non-hazardous household
            goods, clothing, or books. We transport donated items to a local
            Arkansas charity after pickup; ArkBins does not issue tax appraisal
            receipts.
          </p>
        </section>

        <section className="legal-section">
          <h2>6. Built-In QR Bin Tracking in ArkBins</h2>
          <p>
            After checkout, we activate your ArkBins rental account linked to
            your email or mobile number so you and invited household members can
            scan bin QR codes, organize rooms and people, and save item lists or
            photos directly inside ArkBins. Access is limited to your active
            move and household.
          </p>
        </section>

        <section className="legal-section">
          <h2>7. Governing Law &amp; Contact</h2>
          <p>
            These Terms are governed by the laws of the State of Arkansas.
            Questions about a rental or policy? Email{" "}
            <a href="mailto:hello@arkbins.com">hello@arkbins.com</a>.
          </p>
        </section>

        <div className="legal-foot-links">
          <Link to="/privacy">Read Privacy Policy →</Link>
          <Link to="/book">Reserve Moving Bins →</Link>
        </div>
      </article>
    </div>
  </section>
);
export const Route = createFileRoute("/terms")({
  head: () =>
    publicPageHead({
      title: "Terms of Service — ArkBins Arkansas",
      description:
        "ArkBins rental terms covering packages, two-week rental windows, payment, cancellations, delivery, pickup, and bin care.",
      path: "/terms",
    }),
  component: TermsPage,
});
