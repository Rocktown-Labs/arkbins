import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import type { D1Database } from "@cloudflare/workers-types";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { app } from "../src/index";
import {
  readTurnstileToken,
  TURNSTILE_SITEVERIFY_URL,
  verifyTurnstile,
} from "../src/turnstile";
import { statements } from "./harness";

const MIGRATIONS_DIR = new URL(
  "../../../packages/infra/migrations/",
  import.meta.url
);
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .toSorted();

const ORIGIN = "http://localhost:3001";
const AUTH_URL = "http://localhost:3000";
const SECRET = "turnstile-test-secret-value-that-is-long-enough";
const TURNSTILE_SECRET = "turnstile-server-secret";

const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
const future = (days: number) => {
  const start = Date.parse(`${chicagoToday()}T12:00:00Z`) + days * 86_400_000;
  return new Date(start).toISOString().slice(0, 10);
};

const booking = (over: Record<string, unknown> = {}) => ({
  agreement: {
    name: "Guest Renter",
    signature: "Guest Renter",
    pickup: "Morning",
    accepted: true,
  },
  email: "turnstile.guest@example.com",
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Turnstile Lane, Searcy",
  deliveryWindow: "10-12",
  kit: "2br",
  startDate: future(4),
  weeks: 2,
  ...over,
});

let mf: Miniflare | undefined;
let db: D1Database;
const originalFetch = globalThis.fetch;

const applyMigrations = async (database: D1Database) => {
  for (const file of MIGRATIONS) {
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), "utf-8");
    for (const statement of statements(sql)) {
      // oxlint-disable-next-line no-await-in-loop
      await database.prepare(statement).run();
    }
  }
};

const startDb = async () => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      bindings: { ORIGIN },
      compatibilityDate: "2026-12-01",
      d1Databases: { DB: `arkbins-turnstile-${crypto.randomUUID()}` },
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
    })
  );
  await runtime.ready;
  const database = await runtime.getD1Database("DB");
  await applyMigrations(database);
  return { database, runtime };
};

const request = (
  path: string,
  init: RequestInit & {
    origin?: string | null;
    env?: Record<string, unknown>;
  } = {}
) => {
  const headers = new Headers(init.headers);
  if (init.origin !== null) {
    headers.set("origin", init.origin ?? ORIGIN);
  }
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return app.request(
    path,
    { ...init, headers },
    {
      ORIGIN,
      AUTH_URL,
      ARKBINS_STAGE: "local",
      BETTER_AUTH_SECRET: SECRET,
      DB: db,
      ...init.env,
    }
  );
};

beforeAll(async () => {
  const started = await startDb();
  mf = started.runtime;
  db = started.database;
}, 30_000);
afterAll(async () => {
  globalThis.fetch = originalFetch;
  await mf?.dispose();
}, 30_000);

describe("Turnstile server verification", () => {
  test("reads the token from the header or JSON body", () => {
    expect(readTurnstileToken({}, "header-token")).toBe("header-token");
    expect(
      readTurnstileToken({ "cf-turnstile-response": "body-token" }, null)
    ).toBe("body-token");
    expect(readTurnstileToken({ turnstileToken: "alt-token" })).toBe(
      "alt-token"
    );
  });

  test("missing configuration fails closed outside known preview stages", async () => {
    await Promise.all(
      ["production", "prod", undefined].map(async (stage) => {
        const result = await verifyTurnstile({
          env: { ARKBINS_STAGE: stage },
          token: "",
        });
        expect(result).toMatchObject({ ok: false, status: 503 });
      })
    );
  });
  test("bypasses when TURNSTILE_SECRET_KEY is unset", async () => {
    const result = await verifyTurnstile({
      env: { ARKBINS_STAGE: "local" },
      token: "",
    });
    expect(result).toEqual({ ok: true, bypassed: true });
  });

  test("rejects a missing token when Turnstile is configured", async () => {
    const result = await verifyTurnstile({
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      token: "",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
    }
  });

  test("posts secret, response, and remoteip to siteverify", async () => {
    let posted: URLSearchParams | undefined;
    const result = await verifyTurnstile({
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      token: "valid-token",
      remoteip: "203.0.113.10",
      fetchImpl: (input, init) => {
        expect(String(input)).toBe(TURNSTILE_SITEVERIFY_URL);
        posted = new URLSearchParams(String(init?.body));
        return Promise.resolve(Response.json({ success: true }));
      },
    });
    expect(result).toEqual({ ok: true, bypassed: false });
    expect(posted?.get("secret")).toBe(TURNSTILE_SECRET);
    expect(posted?.get("response")).toBe("valid-token");
    expect(posted?.get("remoteip")).toBe("203.0.113.10");
  });

  test("rejects an invalid siteverify response", async () => {
    const result = await verifyTurnstile({
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      token: "bad-token",
      fetchImpl: () => Promise.resolve(Response.json({ success: false })),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
    }
  });
});

describe("Turnstile gates guest checkout and magic-link", () => {
  test("preview boot still works when Turnstile keys are unset", async () => {
    const boot = await request("/");
    expect(boot.status).toBe(200);
    expect(await boot.json()).toMatchObject({
      service: "arkbins-server",
      turnstileSiteKey: null,
    });
    const checkout = await request("/api/checkout", {
      method: "POST",
      body: JSON.stringify(
        booking({
          email: "preview-turnstile@example.com",
          deliveryAddress: "500 Preview Turnstile, Searcy",
        })
      ),
    });
    expect(checkout.status).toBe(503);
  });

  test("rejects checkout before a pending order or Stripe session when the token is missing", async () => {
    const before = await db
      .prepare("SELECT COUNT(*) AS n FROM pending_orders")
      .first<number>("n");
    const missing = await request("/api/checkout", {
      method: "POST",
      env: {
        TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
        STRIPE_SECRET_KEY: "sk_test_should_not_run",
      },
      body: JSON.stringify(
        booking({
          email: "missing-token@example.com",
          deliveryAddress: "110 Missing Token, Searcy",
        })
      ),
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({
      error: "Turnstile verification required",
    });
    const after = await db
      .prepare("SELECT COUNT(*) AS n FROM pending_orders")
      .first<number>("n");
    expect(after).toBe(before);
  });

  test("rejects checkout when siteverify fails", async () => {
    globalThis.fetch = ((input, init) => {
      if (String(input) === TURNSTILE_SITEVERIFY_URL) {
        return Promise.resolve(Response.json({ success: false }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const failed = await request("/api/checkout", {
      method: "POST",
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      headers: { "CF-Connecting-IP": "203.0.113.20" },
      body: JSON.stringify(
        booking({
          email: "bad-token@example.com",
          deliveryAddress: "120 Bad Token, Searcy",
          "cf-turnstile-response": "invalid-token",
        })
      ),
    });
    expect(failed.status).toBe(403);
    globalThis.fetch = originalFetch;
  });

  test("lets a valid token through to checkout", async () => {
    globalThis.fetch = ((input, init) => {
      if (String(input) === TURNSTILE_SITEVERIFY_URL) {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("response")).toBe("valid-token");
        expect(body.get("remoteip")).toBe("203.0.113.30");
        return Promise.resolve(Response.json({ success: true }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const passed = await request("/api/checkout", {
      method: "POST",
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      headers: { "CF-Connecting-IP": "203.0.113.30" },
      body: JSON.stringify(
        booking({
          email: "valid-token@example.com",
          deliveryAddress: "130 Valid Token, Searcy",
          "cf-turnstile-response": "valid-token",
        })
      ),
    });
    expect(passed.status).toBe(503);
    expect(await passed.json()).toMatchObject({
      error: "Online checkout isn't active on this preview yet.",
    });
    globalThis.fetch = originalFetch;
  });

  test("rejects magic-link send when the token is missing or invalid", async () => {
    const missing = await request("/api/auth/sign-in/magic-link", {
      method: "POST",
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      body: JSON.stringify({
        email: "magic-missing@example.com",
        callbackURL: `${ORIGIN}/dashboard`,
      }),
    });
    expect(missing.status).toBe(400);

    globalThis.fetch = ((input, init) => {
      if (String(input) === TURNSTILE_SITEVERIFY_URL) {
        return Promise.resolve(Response.json({ success: false }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const invalid = await request("/api/auth/sign-in/magic-link", {
      method: "POST",
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      body: JSON.stringify({
        email: "magic-invalid@example.com",
        callbackURL: `${ORIGIN}/dashboard`,
        "cf-turnstile-response": "nope",
      }),
    });
    expect(invalid.status).toBe(403);
    globalThis.fetch = originalFetch;
  });

  test("sends a magic link after a valid Turnstile token", async () => {
    globalThis.fetch = ((input, init) => {
      if (String(input) === TURNSTILE_SITEVERIFY_URL) {
        return Promise.resolve(Response.json({ success: true }));
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const sent = await request("/api/auth/sign-in/magic-link", {
      method: "POST",
      env: { ARKBINS_STAGE: "local", TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      body: JSON.stringify({
        email: "magic-valid@example.invalid",
        callbackURL: `${ORIGIN}/dashboard`,
        "cf-turnstile-response": "valid-token",
      }),
    });
    expect(sent.status).not.toBe(400);
    expect(sent.status).not.toBe(403);
    expect(sent.status).not.toBe(404);
    globalThis.fetch = originalFetch;
  });
});
