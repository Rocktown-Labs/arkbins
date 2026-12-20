import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

import { assertAllowedStage, stageResourceNames } from "./stage";

export default Alchemy.Stack(
  "arkbins-demo",
  {
    providers: Cloudflare.providers(),
    // CI keeps state in the account Cloudflare store so a later synchronize
    // or PR-close destroy can find the same pr-* resources. Local runs keep
    // the on-disk store used by auth and local.
    state: process.env.CI ? Cloudflare.state() : Alchemy.localState(),
  },
  Effect.gen(function* arkbins() {
    const stage = yield* Alchemy.Stage;
    // Redacted Worker bindings, supplied by the deploy shell (never in files).
    // BETTER_AUTH_SECRET is required: a deploy without it fails instead of
    // dropping sign-in. Google is optional: without both values, Google
    // sign-in stays off and the sign-in page hides the button.
    const radarKey = yield* Config.option(Config.Redacted("RADAR_SECRET_KEY"));
    const authSecret = yield* Config.Redacted("BETTER_AUTH_SECRET");
    const googleClientId = yield* Config.option(
      Config.Redacted("GOOGLE_CLIENT_ID")
    );
    const googleClientSecret = yield* Config.option(
      Config.Redacted("GOOGLE_CLIENT_SECRET")
    );
    const google: Record<string, Redacted.Redacted<string>> = Option.isSome(
      googleClientId
    ) && Option.isSome(googleClientSecret)
      ? {
          GOOGLE_CLIENT_ID: googleClientId.value,
          GOOGLE_CLIENT_SECRET: googleClientSecret.value,
        }
      : {};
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
    const emailBinding = yield* Cloudflare.Email.SendEmail("EMAIL");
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
    // auth and local stay long-lived. pr-<n> is one pull-request preview.
    assertAllowedStage(stage);
    const names = stageResourceNames(stage);
    const db = yield* Cloudflare.D1.Database("sandbox", {
      name: names.database,
      migrations: "./migrations",
    });
    // Bin photos for this stage only. Disposable: preview teardown empties and deletes it, and
    // every photo expires after 60 days.
    const photos = yield* Cloudflare.R2.Bucket("bin-photos", {
      forceDestroy: true,
      lifecycleRules: [
        {
          deleteObjectsTransition: {
            condition: { maxAge: 60 * 60 * 24 * 60, type: "Age" },
          },
          id: "expire-bin-photos",
        },
      ],
      name: names.photos,
    });
    const server = yield* Cloudflare.Worker("server", {
      name: names.server,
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
        EMAIL: emailBinding,
        BETTER_AUTH_SECRET: authSecret,
        ...google,
        ...payments,
        AUTH_URL: `https://${names.server}.rocktown-labs.workers.dev`,
        ...(Option.isSome(radarKey)
          ? { RADAR_SECRET_KEY: radarKey.value }
          : {}),
        ARKBINS_STAGE: stage,
        ORIGIN:
          stage === "local"
            ? "http://localhost:3001"
            : `https://${names.web}.rocktown-labs.workers.dev`,
      },
      dev: { port: 3000 },
    });
    const web = yield* Cloudflare.Website.Vite("web", {
      name: names.web,
      rootDir: "../../apps/web",
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: false, headSamplingRate: 1 },
      },
      compatibility: {
        flags: ["nodejs_compat", "global_fetch_strictly_public"],
      },
      env: {
        VITE_SERVER_URL: server.url.as<string>(),
        ...(Option.isSome(turnstileSiteKey)
          ? { VITE_TURNSTILE_SITE_KEY: turnstileSiteKey.value }
          : {}),
      },
      dev: { port: 3001 },
    });
    return { server: server.url, web: web.url };
  })
);
