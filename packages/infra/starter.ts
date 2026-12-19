import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Planetscale from "@alchemy.run/planetscale";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import "varlock/auto-load";

// Child builds and migrations load their own schemas with the credentials Alchemy injects.
delete process.env.__VARLOCK_ENV;

const managedDatabase = Effect.gen(function* managedDatabase() {
  const database = yield* Planetscale.PostgresDatabase("database", {
    clusterSize: "PS_DEV",
    migrations: "../../packages/db/src/migrations",
  });
  const role = yield* Planetscale.PostgresRole("database-role", {
    database,
    inheritedRoles: ["pg_read_all_data", "pg_write_all_data"],
  });
  const runtimeUrl = role.connectionUrlPooled;

  return {
    runtimeEnv: { DATABASE_URL: runtimeUrl },
  };
});

export const databaseEnv = managedDatabase.pipe(
  Effect.map(({ runtimeEnv }) => runtimeEnv)
);

export const databaseBindings = {
  DATABASE_URL: databaseEnv.pipe(
    Effect.map(({ DATABASE_URL }) => DATABASE_URL)
  ),
};

export const databaseProviders = Layer.mergeAll(Planetscale.providers());

export const server = Cloudflare.Worker("server", {
  main: "../../apps/server/src/index.ts",
  compatibility: {
    flags: ["nodejs_compat"],
  },
  env: {
    ...databaseBindings,
    CORS_ORIGIN: Config.String("CORS_ORIGIN"),
    BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
    BETTER_AUTH_URL: Cloudflare.Worker.URL,
  },
  dev: {
    port: 3000,
  },
});

export type ServerEnv = Cloudflare.InferEnv<typeof server>;

export default Alchemy.Stack(
  "arkbins",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), databaseProviders),
    state: Cloudflare.state(),
  },
  Effect.gen(function* infraStack() {
    const serverWorker = yield* server;
    const webWorker = yield* Cloudflare.Website.Vite("web", {
      rootDir: "../../apps/web",
      compatibility: {
        flags: ["nodejs_compat", "global_fetch_strictly_public"],
      },
      env: {
        VITE_SERVER_URL: serverWorker.url.as<string>(),
      },
      dev: {
        port: 3001,
      },
    });

    return {
      web: webWorker.url,
      server: serverWorker.url,
    };
  })
);
