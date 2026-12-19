import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "arkbins-demo",
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* arkbins() {
    const stage = yield* Alchemy.Stage;
    // Google OAuth client, passed as redacted Worker bindings. Set both in the
    // deploy shell (never in files): GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
    const googleClientId = yield* Config.Redacted("GOOGLE_CLIENT_ID");
    const googleClientSecret = yield* Config.Redacted("GOOGLE_CLIENT_SECRET");
    if (!["auth", "local"].includes(stage)) {
      throw new Error("Choose auth or local");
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
      env: {
        DB: db,
        GOOGLE_CLIENT_ID: googleClientId,
        GOOGLE_CLIENT_SECRET: googleClientSecret,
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
