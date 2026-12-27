import { testPayments } from "../lib/payments-mode";

export const TestCardNotice = () =>
  testPayments ? (
    <p className="test-card-notice" role="note" aria-label="Test checkout">
      Test mode. No payment or delivery.
    </p>
  ) : null;
