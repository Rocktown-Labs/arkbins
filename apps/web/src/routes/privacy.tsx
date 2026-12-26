import { Link, createFileRoute } from "@tanstack/react-router";

import { SITE_LEGAL_NAME, publicPageHead } from "../lib/seo";

const PrivacyPage = () => (
  <section className="legal-shell">
    <div className="legal-wrap container">
      <div className="legal-head">
        <Link to="/" className="back-link">
          ← Back to ArkBins
        </Link>
        <h1>Privacy Policy</h1>
        <p className="legal-meta">
          Effective December 16, 2026 · ArkBins LLC (Arkansas)
        </p>
      </div>

      <article className="legal-card">
        <section className="legal-section">
          <h2>1. Information We Collect</h2>
          <p>
            We collect only the details needed to deliver your bins, run your
            move, and keep your household inventory private:
          </p>
          <ul>
            <li>
              <strong>Booking &amp; delivery details:</strong> Name, email
              address, mobile number, Arkansas delivery and pickup addresses,
              and delivery notes (such as gate codes).
            </li>
            <li>
              <strong>Payment information:</strong> Payments are processed
              securely through <strong>Stripe</strong>. ArkBins never stores
              your full credit or debit card number on our servers.
            </li>
            <li>
              <strong>Account &amp; authentication data:</strong> Email address,
              Google sign-in identifier, passkey public key, or one-time login
              tokens used to protect your My Move portal.
            </li>
            <li>
              <strong>Optional My Move content:</strong> Household member names,
              room names, bin labels, item lists, and bin photos you choose to
              save inside your authenticated portal.
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>2. How We Use Your Information</h2>
          <ul>
            <li>
              Schedule, dispatch, and confirm bin deliveries and pickups across
              Arkansas.
            </li>
            <li>
              Send order confirmations, driver arrival texts, and pickup
              reminders.
            </li>
            <li>
              Link your assigned physical bin QR codes to your private My Move
              household workspace.
            </li>
            <li>
              Calculate accurate Arkansas state and local sales tax for your
              delivery city.
            </li>
          </ul>
        </section>

        <section className="legal-section">
          <h2>3. Privacy of Your Bin Photos &amp; Item Lists</h2>
          <p>
            Your My Move portal and every `/bin` QR code assigned to your order
            are behind authentication. Scanning a bin sticker does not expose
            your room labels, item lists, or photos to the public or to future
            renters.
          </p>
          <p>
            Once your bins are checked back in after pickup, physical bin codes
            are unlinked from your order before they are sanitized and issued to
            the next customer.
          </p>
        </section>

        <section className="legal-section">
          <h2>4. Third-Party Services</h2>
          <p>
            We share information only with service providers required to operate
            ArkBins (such as Stripe for payments, SMS/email delivery providers,
            and cloud hosting). We never sell or rent your personal data to
            advertisers or moving brokers.
          </p>
        </section>

        <section className="legal-section">
          <h2>5. Data Retention &amp; Deletion</h2>
          <p>
            Order invoices are retained as required for Arkansas tax and
            accounting records. You can request deletion of your My Move
            account, bin photos, and item lists at any time by emailing{" "}
            <a href="mailto:hello@arkbins.com">hello@arkbins.com</a>.
          </p>
        </section>

        <div className="legal-foot-links">
          <Link to="/terms">Read Terms of Service →</Link>
          <Link to="/my-move">Sign In to My Move →</Link>
        </div>
      </article>
    </div>
  </section>
);
export const Route = createFileRoute("/privacy")({
  head: () =>
    publicPageHead({
      title: "Privacy Policy — ArkBins Arkansas",
      description: `How ${SITE_LEGAL_NAME} collects, uses, and protects your booking, delivery, payment, and My Move account information.`,
      path: "/privacy",
    }),
  component: PrivacyPage,
});
