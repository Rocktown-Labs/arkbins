import { TEST_CARD, testPayments } from "../lib/payments-mode";

export const TestModeBanner = () =>
  testPayments ? (
    <div className="test-mode-banner" role="note">
      <strong>Test mode.</strong> Bookings are simulated: no real payment is
      taken and nothing is delivered.
    </div>
  ) : null;

// Shown on the review step, before the shopper reaches Stripe's card form.
export const TestCardNotice = () =>
  testPayments ? (
    <div className="test-card-notice" role="note" aria-label="Test checkout">
      <p>
        <strong>Test checkout.</strong> Stripe opens in test mode and no money
        moves. Do not enter a real card.
      </p>
      <ul>
        <li>
          Card number <code>{TEST_CARD.number}</code>
        </li>
        <li>Expiry: {TEST_CARD.expiry}</li>
        <li>CVC: {TEST_CARD.cvc}. Any name and ZIP.</li>
      </ul>
    </div>
  ) : null;
