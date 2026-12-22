import { Stripe } from "stripe";

// Placeholder keys keep Better Auth and the Stripe plugin constructable when
// Cameron has not connected the ArkBins Stripe account yet. Runtime checks
// refuse live Checkout or webhook work until real secrets are present.
export const STRIPE_SECRET_PLACEHOLDER = "sk_test_placeholder_unset";
export const STRIPE_WEBHOOK_PLACEHOLDER = "whsec_placeholder_unset";

export type PaymentsMode = "test" | "live";

export interface StripeEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  PAYMENTS_MODE?: string;
}

// Only an explicit "live" takes real money. Anything else, including a
// missing value, runs checkout against the Stripe sandbox.
export const paymentsMode = (env: StripeEnv): PaymentsMode =>
  env.PAYMENTS_MODE?.trim() === "live" ? "live" : "test";

const KEY_FOR_MODE: Record<PaymentsMode, RegExp> = {
  live: /^(?:sk|rk)_live_\S+$/u,
  test: /^(?:sk|rk)_test_\S+$/u,
};

export const stripeKeyMatchesMode = (key: string, mode: PaymentsMode) =>
  KEY_FOR_MODE[mode].test(key.trim());

// A key from the other mode counts as no key: test mode never touches a live
// account, and live mode never quietly runs on the sandbox.
export const stripeConfigured = (env: StripeEnv) => {
  const key = env.STRIPE_SECRET_KEY?.trim() ?? "";
  return stripeKeyMatchesMode(key, paymentsMode(env));
};

export const stripeSecret = (env: StripeEnv) =>
  stripeConfigured(env)
    ? (env.STRIPE_SECRET_KEY?.trim() ?? STRIPE_SECRET_PLACEHOLDER)
    : STRIPE_SECRET_PLACEHOLDER;

export const stripeWebhookSecret = (env: StripeEnv) =>
  env.STRIPE_WEBHOOK_SECRET?.trim() || STRIPE_WEBHOOK_PLACEHOLDER;

export const webhookConfigured = (env: StripeEnv) =>
  Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());

export const createStripeClient = (env: StripeEnv) =>
  new Stripe(stripeSecret(env), {
    apiVersion: "2026-12-16.endive",
    httpClient: Stripe.createFetchHttpClient(),
  });
