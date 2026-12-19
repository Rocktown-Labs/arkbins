import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "arkbins-demo",
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* arkbins() {
    const stage = yield* Alchemy.Stage;
    if (!["demo", "preview", "local"].includes(stage)) {
      throw new Error("Choose demo, preview or local");
    }
    const suffix = stage === "demo" ? "" : `-${stage}`;
    const db = yield* Cloudflare.D1.Database("sandbox", {
      name: `arkbins-sandbox${suffix}`,
      migrations: "./migrations",
    });
    const server = yield* Cloudflare.Worker("server", {
      name: `arkbins-server${suffix}`,
      main: "../../apps/server/src/index.ts",
      compatibility: { flags: ["nodejs_compat"] },
      env: {
        DB: db,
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
      compatibility: {
        flags: ["nodejs_compat", "global_fetch_strictly_public"],
      },
      env: { VITE_SERVER_URL: server.url.as<string>() },
      dev: { port: 3001 },
    });
    return { server: server.url, web: web.url };
  })
);
