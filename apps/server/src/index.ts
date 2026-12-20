import { expo } from "@better-auth/expo";
import type {
  D1Database,
  ExecutionContext,
  ScheduledController,
} from "@cloudflare/workers-types";
import { betterAuth } from "better-auth";
import { Hono } from "hono";
import { cors } from "hono/cors";

import {
  errorKind,
  isTransient,
  reconcile,
  UNAVAILABLE,
  withRetry,
} from "./order-ops";
import { orders } from "./orders";

interface Bindings {
  DB: D1Database;
  ORIGIN: string;
  AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
interface User {
  id: string;
  email: string;
  name: string;
  role: "customer" | "admin";
}
const google = (e: Bindings) =>
  e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: e.GOOGLE_CLIENT_ID,
          clientSecret: e.GOOGLE_CLIENT_SECRET,
        },
      }
    : {};
// The native app (custom scheme from apps/native/app.json) sends no Origin header; the
// Better Auth Expo client sends its scheme URL in `expo-origin` instead. Browsers always
// send Origin on writes and cannot set `expo-origin` cross-site (CORS preflight rejects it),
// so accepting it only when Origin is absent keeps the CSRF check for the website.
export const NATIVE_ORIGIN = "arkbins://";
export const writeOriginAllowed = (headers: Headers, webOrigin: string) => {
  const origin = headers.get("origin");
  if (origin !== null) {
    return origin === webOrigin;
  }
  return headers.get("expo-origin") === NATIVE_ORIGIN;
};
const auth = (e: Bindings) => {
  if (!e.BETTER_AUTH_SECRET) {
    throw new Error("Missing auth configuration");
  }
  return betterAuth({
    database: e.DB,
    baseURL: e.AUTH_URL,
    secret: e.BETTER_AUTH_SECRET,
    trustedOrigins: [e.ORIGIN, NATIVE_ORIGIN],
    logger: { disabled: true },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      useSecureCookies: true,
      // Web and API are different sites (*.workers.dev), so cookies must be
      // sent on cross-site fetches with credentials.
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
        httpOnly: true,
      },
    },
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    // Encrypted session copy in a cookie: most API calls skip the D1 session read (Finding 8).
    // Trade-off: a session revoked elsewhere keeps working for up to 5 minutes.
    session: {
      cookieCache: { enabled: true, maxAge: 5 * 60, strategy: "jwe" },
    },
    socialProviders: google(e),
    account: { accountLinking: { enabled: false } },
    // Copies `expo-origin` into Origin for Better Auth's own checks and returns the session
    // cookie to the app after Google sign-in.
    plugins: [expo()],
    databaseHooks: {
      user: {
        create: {
          before: (user) =>
            Promise.resolve(
              user.email.toLowerCase().endsWith("@example.invalid") ||
                user.emailVerified
                ? { data: user }
                : false
            ),
        },
      },
    },
  });
};
interface Variables {
  user: User;
  requestId: string;
}
const LOG_AREAS = [
  "auth",
  "orders",
  "issues",
  "availability",
  "quote",
  "catalog",
  "me",
  "admin",
  "inventory",
] as const;
// Logs carry only: request id, coarse area, method, status, latency and the
// error class name. Never paths with ids, query strings, headers, cookies,
// bodies, emails or error messages (those can contain private data).
const areaOf = (path: string) =>
  LOG_AREAS.find((name) => path.startsWith(`/api/${name}`)) ?? "other";
const logLine = (
  level: "info" | "warn" | "error",
  fields: Record<string, string | number>
) => {
  const line = JSON.stringify({ level, ...fields });
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
};
const levelFor = (status: number) => {
  if (status >= 500) {
    return "error";
  }
  return status >= 400 ? "warn" : "info";
};
const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()
  .use("*", async (c, proceed) => {
    const requestId = crypto.randomUUID();
    const start = Date.now();
    c.set("requestId", requestId);
    await proceed();
    const { status } = c.res;
    c.header("X-Request-Id", requestId);
    c.header("Cache-Control", "private, no-store");
    logLine(levelFor(status), {
      event: "request",
      requestId,
      area: areaOf(c.req.path),
      method: c.req.method,
      status,
      latencyMs: Date.now() - start,
    });
  })
  .use("*", (c, n) =>
    cors({
      origin: c.env.ORIGIN,
      credentials: true,
      allowHeaders: ["Content-Type", "Idempotency-Key"],
      exposeHeaders: ["X-Request-Id", "Idempotent-Replayed", "Retry-After"],
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    })(c, n)
  )
  .use("*", async (c, proceed) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      !writeOriginAllowed(c.req.raw.headers, c.env.ORIGIN)
    ) {
      return c.json({ error: "Origin rejected" }, 403);
    }
    await proceed();
  })
  .get("/", (c) =>
    c.json({
      service: "arkbins-server",
      mode: "auth-preview",
      google: Boolean(google(c.env).google),
      payments: false,
      dispatch: false,
    })
  )
  .on(["POST", "GET"], "/api/auth/*", (c) => {
    const path = c.req.path.slice("/api/auth/".length);
    if (
      ![
        "sign-up/email",
        "sign-in/email",
        "sign-in/social",
        "callback/google",
        "expo-authorization-proxy",
        "sign-out",
        "get-session",
        "error",
      ].includes(path)
    ) {
      return c.json({ error: "Not available" }, 404);
    }
    return auth(c.env).handler(c.req.raw);
  })
  .use("/api/*", async (c, proceed) => {
    // Session reads hit D1 on every API call, so they get the same bounded retry as order reads.
    // returnHeaders: the refreshed cache cookie must reach the browser, or every call after
    // the first 5 minutes falls back to D1.
    const { headers, response: session } = await withRetry(() =>
      auth(c.env).api.getSession({
        headers: c.req.raw.headers,
        returnHeaders: true,
      })
    );
    for (const cookie of headers.getSetCookie()) {
      c.header("Set-Cookie", cookie, { append: true });
    }
    if (!session) {
      return c.json({ error: "Sign in required" }, 401);
    }
    const { id, email, name } = session.user;
    const grant = await withRetry(() =>
      c.env.DB.prepare("SELECT 1 FROM admin_grants WHERE user_id=?")
        .bind(id)
        .first()
    );
    c.set("user", { id, email, name, role: grant ? "admin" : "customer" });
    await proceed();
  })
  .get("/api/me", (c) => c.json(c.var.user))
  .route("/api", orders)
  // Hono's onError takes a callback by design; keep it as the single error hook.
  // oxlint-disable-next-line promise/prefer-await-to-callbacks
  .onError((error, c) => {
    const transient = isTransient(error);
    logLine("error", {
      event: transient ? "db.unavailable" : "unhandled_error",
      requestId: c.var.requestId ?? "none",
      area: areaOf(c.req.path),
      errorName: error instanceof Error ? error.name : "NonError",
      errorKind: errorKind(error),
    });
    if (transient) {
      c.header("Retry-After", "1");
      return c.json(UNAVAILABLE, 503);
    }
    return c.json({ error: "Request failed" }, 500);
  });
export type AppType = typeof app;
// Hourly cron (see alchemy.run.ts): repair shortfall issues and log health.
export { app };

export default {
  fetch: app.fetch,
  scheduled: (
    _event: ScheduledController,
    env: { DB: D1Database },
    ctx: ExecutionContext
  ) => {
    ctx.waitUntil(reconcile(env.DB, "cron", crypto.randomUUID()));
  },
};
