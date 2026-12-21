import { stripe } from "@better-auth/stripe";
import type { D1Database } from "@cloudflare/workers-types";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";

import { sendMagicLinkEmail } from "./email";
import type { EmailEnv } from "./email";
import { createStripeClient, stripeWebhookSecret } from "./stripe-client";
import type { StripeEnv } from "./stripe-client";
import type { TurnstileEnv } from "./turnstile";

export interface AuthBindings extends EmailEnv, StripeEnv, TurnstileEnv {
  DB: D1Database;
  ORIGIN: string;
  AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

// Password test sign-in and @example.invalid accounts. Kept separate from the
// Turnstile preview bypass so widening one cannot widen the other.
export const isTestAccountStage = (stage?: string) =>
  /^(?:auth|local|pr-[1-9]\d*)$/u.test(stage ?? "");

export const PASSWORD_AUTH_ROUTES = ["sign-up/email", "sign-in/email"] as const;

export const AUTH_ALLOWLIST = [
  ...PASSWORD_AUTH_ROUTES,
  "sign-in/social",
  "callback/google",
  "sign-out",
  "get-session",
  "error",
  "sign-in/magic-link",
  "magic-link/verify",
  "stripe/webhook",
  "subscription/billing-portal",
  "subscription/upgrade",
  "subscription/cancel",
  "subscription/restore",
  "subscription/list",
  "subscription/success",
] as const;

export const googleProvider = (env: AuthBindings) =>
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {};

export const canCreateUser = (
  user: { email: string; emailVerified?: boolean | null },
  testAccountSignIn = false
) => {
  if (user.email.toLowerCase().endsWith("@example.invalid")) {
    return testAccountSignIn;
  }
  return Boolean(user.emailVerified);
};

export const createAuth = (env: AuthBindings) => {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("Missing auth configuration");
  }
  const stripeClient = createStripeClient(env);
  const testAccountSignIn = isTestAccountStage(env.ARKBINS_STAGE);
  return betterAuth({
    database: env.DB,
    baseURL: env.AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.ORIGIN],
    logger: { disabled: true },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      useSecureCookies: true,
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
        httpOnly: true,
      },
    },
    emailAndPassword: { enabled: testAccountSignIn, minPasswordLength: 12 },
    session: {
      cookieCache: { enabled: true, maxAge: 5 * 60, strategy: "jwe" },
    },
    socialProviders: googleProvider(env),
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: (user) =>
            Promise.resolve(
              canCreateUser(user, testAccountSignIn) ? { data: user } : false
            ),
        },
      },
    },
    plugins: [
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          const result = await sendMagicLinkEmail(env, { email, url });
          if (!result.delivered && result.provider === "resend") {
            throw new Error("Magic link email failed");
          }
        },
      }),
      stripe({
        stripeClient,
        stripeWebhookSecret: stripeWebhookSecret(env),
        createCustomerOnSignUp: false,
        subscription: {
          enabled: true,
          plans: [],
        },
      }),
    ],
  });
};

export type AuthInstance = ReturnType<typeof createAuth>;
