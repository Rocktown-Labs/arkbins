import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

export default Alchemy.Stack(
  "arkbins-demo",
  {
    providers: Cloudflare.providers(),
    // CI (PR previews) keeps state remotely so the destroy job on PR close
    // can find what the deploy job created. Local runs keep the local store.
    state: process.env.CI ? Cloudflare.state() : Alchemy.localState(),
  },
  Effect.gen(function* arkbins() {
    const stage = yield* Alchemy.Stage;
    // Redacted Worker bindings, supplied by the deploy shell (never in files).
    // BETTER_AUTH_SECRET is required: a deploy without it fails instead of
    // dropping sign-in. Google is optional: without both values, Google
    // sign-in stays off and the sign-in page hides the button.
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
    // auth and local are long-lived; pr-<n> is one PR preview, destroyed on close.
    if (!/^(?:auth|local|pr-\d+)$/u.test(stage)) {
      throw new Error("Choose auth, local, or pr-<number>");
    }
    const suffix = `-${stage}`;
    const db = yield* Cloudflare.D1.Database("sandbox", {
      name: `arkbins-sandbox${suffix}`,
      migrations: "./migrations",
    });
    const server = yield* Cloudflare.Worker("server", {
      name: `arkbins-server${suffix}`,
      main: "../../apps/server/src/index.ts",
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true, headSamplingRate: 1 },
      },
      compatibility: { flags: ["nodejs_compat"] },
      crons: ["0 * * * *"],
      env: {
        DB: db,
        BETTER_AUTH_SECRET: authSecret,
        ...google,
        AUTH_URL: `https://arkbins-server${suffix}.rocktown-labs.workers.dev`,
        ORIGIN:
          stage === "local"
            ? "http://localhost:3001"
            : `https://arkbins-web${suffix}.rocktown-labs.workers.dev`,
      },
      dev: { port: 3000 },
    });
    const web = yield* Cloudflare.Website.Vite("web", {
      name: `arkbins-web${suffix}`,
      rootDir: "../../apps/web",
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: false, headSamplingRate: 1 },
      },
      compatibility: {
        flags: ["nodejs_compat", "global_fetch_strictly_public"],
      },
      env: { VITE_SERVER_URL: server.url.as<string>() },
      dev: { port: 3001 },
    });
    return { server: server.url, web: web.url };
  })
);
