import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

import {
  deploymentTarget,
  paymentsModeFrom,
  stageResourceNames,
  stripeKeyMatchesMode,
} from "./stage";
import type { PaymentsMode } from "./stage";

const bindingValue = (
  option: Option.Option<Redacted.Redacted<string> | string>
) =>
  Option.match(option, {
    onNone: () => "",
    onSome: (v) => (typeof v === "string" ? v : Redacted.value(v)).trim(),
  });

const validateProductionIntegrations = (
  paymentsMode: PaymentsMode,
  stripeSecretKey: Option.Option<Redacted.Redacted<string>>,
  stripeWebhookSecret: Option.Option<Redacted.Redacted<string>>,
  turnstileSiteKey: Option.Option<string>,
  turnstileSecretKey: Option.Option<Redacted.Redacted<string>>
) => {
  const invalid = [
    stripeKeyMatchesMode(bindingValue(stripeSecretKey), paymentsMode)
      ? ""
      : `STRIPE_SECRET_KEY (${paymentsMode} key)`,
    /^whsec_\S+$/u.test(bindingValue(stripeWebhookSecret))
      ? ""
      : "STRIPE_WEBHOOK_SECRET",
    bindingValue(turnstileSiteKey) ? "" : "TURNSTILE_SITE_KEY",
    bindingValue(turnstileSecretKey) ? "" : "TURNSTILE_SECRET_KEY",
  ].filter(Boolean);
  if (invalid.length > 0) {
    throw new Error(
      `Production requires valid bindings: ${invalid.join(", ")}`
    );
  }
};

const integrationBindings = (production: boolean, paymentsMode: PaymentsMode) =>
  Effect.gen(function* loadBindings() {
    // Stripe, Turnstile, and email stay optional so pr-* previews boot before
    // those services are connected. Missing values become runtime checks,
    // never a failed Worker start.
    const stripeSecretKey = yield* Config.option(
      Config.Redacted("STRIPE_SECRET_KEY")
    );
    const stripeWebhookSecret = yield* Config.option(
      Config.Redacted("STRIPE_WEBHOOK_SECRET")
    );
    const resendApiKey = yield* Config.option(
      Config.Redacted("RESEND_API_KEY")
    );
    const resendFromEmail = yield* Config.option(
      Config.String("RESEND_FROM_EMAIL")
    );
    const turnstileSiteKey = yield* Config.option(
      Config.String("TURNSTILE_SITE_KEY")
    );
    const turnstileSecretKey = yield* Config.option(
      Config.Redacted("TURNSTILE_SECRET_KEY")
    );
    const emailProvider = yield* Config.option(Config.String("EMAIL_PROVIDER"));
    const emailApiKey = yield* Config.option(Config.Redacted("EMAIL_API_KEY"));
    const emailFrom = yield* Config.option(Config.String("EMAIL_FROM"));
    const cloudflareAccountId = yield* Config.option(
      Config.String("CLOUDFLARE_ACCOUNT_ID")
    );
    if (production) {
      validateProductionIntegrations(
        paymentsMode,
        stripeSecretKey,
        stripeWebhookSecret,
        turnstileSiteKey,
        turnstileSecretKey
      );
    }
    const payments: Record<string, Redacted.Redacted<string> | string> = {
      ...(Option.isSome(stripeSecretKey)
        ? { STRIPE_SECRET_KEY: stripeSecretKey.value }
        : {}),
      ...(Option.isSome(stripeWebhookSecret)
        ? { STRIPE_WEBHOOK_SECRET: stripeWebhookSecret.value }
        : {}),
      ...(Option.isSome(resendApiKey)
        ? { RESEND_API_KEY: resendApiKey.value }
        : {}),
      ...(Option.isSome(resendFromEmail)
        ? { RESEND_FROM_EMAIL: resendFromEmail.value }
        : {}),
      ...(Option.isSome(turnstileSiteKey)
        ? { TURNSTILE_SITE_KEY: turnstileSiteKey.value }
        : {}),
      ...(Option.isSome(turnstileSecretKey)
        ? { TURNSTILE_SECRET_KEY: turnstileSecretKey.value }
        : {}),
      ...(Option.isSome(emailProvider)
        ? { EMAIL_PROVIDER: emailProvider.value }
        : {}),
      ...(Option.isSome(emailApiKey)
        ? { EMAIL_API_KEY: emailApiKey.value }
        : {}),
      ...(Option.isSome(emailFrom) ? { EMAIL_FROM: emailFrom.value } : {}),
      ...(Option.isSome(cloudflareAccountId)
        ? { CLOUDFLARE_ACCOUNT_ID: cloudflareAccountId.value }
        : {}),
    };
    return { payments, turnstileSiteKey };
  });

// The Google OAuth client only lists preview redirect URIs, so production
// uses email-link sign-in. Fail instead of silently dropping credentials that
// were supplied for production.
const googleBindings = (
  production: boolean,
  clientId: Option.Option<Redacted.Redacted<string>>,
  clientSecret: Option.Option<Redacted.Redacted<string>>
): Record<string, Redacted.Redacted<string>> => {
  if (production && (Option.isSome(clientId) || Option.isSome(clientSecret))) {
    throw new Error(
      "Google sign-in is preview-only; unset GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for production"
    );
  }
  return Option.isSome(clientId) && Option.isSome(clientSecret)
    ? {
        GOOGLE_CLIENT_ID: clientId.value,
        GOOGLE_CLIENT_SECRET: clientSecret.value,
      }
    : {};
};

export const arkbinsStack = (production = false) =>
  Alchemy.Stack(
    production ? "arkbins-production" : "arkbins-demo",
    {
      providers: Cloudflare.providers(),
      // CI keeps state in the account Cloudflare store so a later synchronize
      // or PR-close destroy can find the same pr-* resources. Local runs keep
      // the on-disk store used by auth and local.
      state:
        production || process.env.CI
          ? Cloudflare.state()
          : Alchemy.localState(),
    },
    Effect.gen(function* arkbins() {
      const stage = yield* Alchemy.Stage;
      const { names, webOrigin, authUrl, customDomains } = deploymentTarget(
        stage,
        production,
        process.env.ARKBINS_PRODUCTION_DOMAINS
      );
      const paymentsMode = paymentsModeFrom(
        production,
        process.env.ARKBINS_PAYMENTS_MODE
      );
      if (production && process.env.ARKBINS_PRODUCTION_READY !== "yes") {
        throw new Error(
          "Production readiness must be verified before deployment"
        );
      }
      // Redacted Worker bindings, supplied by the deploy shell (never in files).
      // BETTER_AUTH_SECRET is required: a deploy without it fails instead of
      // dropping sign-in. Google is optional: without both values, Google
      // sign-in stays off and the sign-in page hides the button.
      const radarKey = yield* Config.option(
        Config.Redacted("RADAR_SECRET_KEY")
      );
      const authSecret = yield* Config.Redacted("BETTER_AUTH_SECRET");
      const googleClientId = yield* Config.option(
        Config.Redacted("GOOGLE_CLIENT_ID")
      );
      const googleClientSecret = yield* Config.option(
        Config.Redacted("GOOGLE_CLIENT_SECRET")
      );
      const google = googleBindings(
        production,
        googleClientId,
        googleClientSecret
      );
      // Checkout, address search, and move routing return 503 without Radar.
      if (production && !bindingValue(radarKey)) {
        throw new Error("Production requires valid bindings: RADAR_SECRET_KEY");
      }
      const { payments, turnstileSiteKey } = yield* integrationBindings(
        production,
        paymentsMode
      );
      const emailBinding = yield* Cloudflare.Email.SendEmail("EMAIL");
      const db = yield* Cloudflare.D1.Database("sandbox", {
        name: names.database,
        migrations: "./migrations",
      }).pipe(Alchemy.RemovalPolicy.protect(production));
      // Stage-scoped event queues for auth, local, and pr-* previews. Production
      // keeps the direct webhook path until production queue names are defined.
      const queueNames = production ? null : stageResourceNames(stage);
      const eventsQueue = queueNames
        ? yield* Cloudflare.Queues.Queue("events", {
            name: queueNames.eventsQueue,
          })
        : null;
      const eventsDlq = queueNames
        ? yield* Cloudflare.Queues.Queue("events-dlq", {
            name: queueNames.eventsDlq,
          })
        : null;
      // Bin photos for this stage only. Disposable: preview teardown empties and deletes it, and
      // every photo expires after 60 days.
      const photos = yield* Cloudflare.R2.Bucket("bin-photos", {
        forceDestroy: !production,
        lifecycleRules: [
          {
            deleteObjectsTransition: {
              condition: { maxAge: 60 * 60 * 24 * 60, type: "Age" },
            },
            id: "expire-bin-photos",
          },
        ],
        name: names.photos,
      }).pipe(Alchemy.RemovalPolicy.protect(production));
      const server = yield* Cloudflare.Worker("server", {
        name: names.server,
        ...(customDomains
          ? { domain: new URL(authUrl).hostname, workersDev: false }
          : {}),
        main: "../../apps/server/src/index.ts",
        observability: {
          enabled: true,
          logs: { enabled: true, invocationLogs: true, headSamplingRate: 1 },
        },
        compatibility: { flags: ["nodejs_compat"] },
        crons: ["0 * * * *"],
        env: {
          DB: db,
          PHOTOS: photos,
          // One Durable Object per rental order schedules its emails.
          RENTAL_TIMELINE: Cloudflare.DurableObject("RentalTimeline"),
          EMAIL: emailBinding,
          ...(eventsQueue ? { ARKBINS_EVENTS_QUEUE: eventsQueue } : {}),
          BETTER_AUTH_SECRET: authSecret,
          ...google,
          ...payments,
          // Production always sends from the dedicated notify.arkbins.com
          // sending subdomain, so it intentionally overrides shell values.
          ...(production
            ? {
                EMAIL_PROVIDER: "cloudflare",
                EMAIL_FROM: "ArkBins <hello@notify.arkbins.com>",
              }
            : {}),
          AUTH_URL: authUrl,
          // The server refuses keys and webhook events from the other mode.
          PAYMENTS_MODE: paymentsMode,
          // Bind the trimmed value that passed validation, not the raw input.
          ...(bindingValue(radarKey)
            ? { RADAR_SECRET_KEY: Redacted.make(bindingValue(radarKey)) }
            : {}),
          ARKBINS_STAGE: stage,
          ORIGIN: webOrigin,
        },
        dev: { port: 3000 },
      }).pipe(Alchemy.RemovalPolicy.protect(production));
      if (eventsQueue && eventsDlq) {
        yield* Cloudflare.Queues.Consumer("events-consumer", {
          queueId: eventsQueue.queueId,
          scriptName: server.workerName,
          deadLetterQueue: eventsDlq.queueName,
          settings: { maxRetries: 5 },
        });
        yield* Cloudflare.Queues.Consumer("events-dlq-consumer", {
          queueId: eventsDlq.queueId,
          scriptName: server.workerName,
        });
      }
      const web = yield* Cloudflare.Website.Vite("web", {
        name: names.web,
        ...(customDomains
          ? { domain: new URL(webOrigin).hostname, workersDev: false }
          : {}),
        rootDir: "../../apps/web",
        observability: {
          enabled: true,
          logs: { enabled: true, invocationLogs: false, headSamplingRate: 1 },
        },
        compatibility: {
          flags: ["nodejs_compat", "global_fetch_strictly_public"],
        },
        env: {
          VITE_ARKBINS_STAGE: stage,
          VITE_SERVER_URL:
            production || customDomains ? authUrl : server.url.as<string>(),
          VITE_PAYMENTS_MODE: paymentsMode,
          ...(Option.isSome(turnstileSiteKey)
            ? { VITE_TURNSTILE_SITE_KEY: turnstileSiteKey.value }
            : {}),
        },
        dev: { port: 3001 },
      }).pipe(Alchemy.RemovalPolicy.protect(production));
      return production || customDomains
        ? { server: authUrl, web: webOrigin }
        : { server: server.url, web: web.url };
    })
  );
