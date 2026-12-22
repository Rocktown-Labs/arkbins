// The deploy sets VITE_PAYMENTS_MODE. Only an explicit "live" means real
// charges, so a missing value shows the test-mode labels instead of hiding them.
export const testPayments = import.meta.env.VITE_PAYMENTS_MODE !== "live";

export const TEST_CARD = {
  number: "4242 4242 4242 4242",
  expiry: "any future date, such as 12/34",
  cvc: "any 3 digits",
};
