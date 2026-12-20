import { Stripe } from "stripe";

// Placeholder keys keep Better Auth and the Stripe plugin constructable when
// Cameron has not connected the ArkBins Stripe account yet. Runtime checks
// refuse live Checkout or webhook work until real secrets are present.
export const STRIPE_SECRET_PLACEHOLDER = "sk_test_placeholder_unset";
export const STRIPE_WEBHOOK_PLACEHOLDER = "whsec_placeholder_unset";

export interface StripeEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export const stripeSecret = (env: StripeEnv) =>
  env.STRIPE_SECRET_KEY?.trim() || STRIPE_SECRET_PLACEHOLDER;

export const stripeWebhookSecret = (env: StripeEnv) =>
  env.STRIPE_WEBHOOK_SECRET?.trim() || STRIPE_WEBHOOK_PLACEHOLDER;

export const stripeConfigured = (env: StripeEnv) =>
  Boolean(env.STRIPE_SECRET_KEY?.trim());

export const webhookConfigured = (env: StripeEnv) =>
  Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());

export const createStripeClient = (env: StripeEnv) =>
  new Stripe(stripeSecret(env), {
    apiVersion: "2026-12-16.endive",
    httpClient: Stripe.createFetchHttpClient(),
  });
