import type {
  ScheduledController,
  ExecutionContext,
  D1Database,
  MessageBatch,
} from "@cloudflare/workers-types";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";

import {
  AUTH_ALLOWLIST,
  createAuth,
  googleProvider,
  isTestAccountStage,
  PASSWORD_AUTH_ROUTES,
  writeOriginAllowed,
} from "./auth";
import type { AuthBindings } from "./auth";
import { billing, billingPublic, isPublicBillingPath } from "./billing";
import {
  cancelPendingCheckout,
  checkoutInput,
  checkoutStatus,
  createPendingCheckout,
  verifyStripeEvent,
} from "./checkout";
import { crewWindows } from "./crew-windows";
import {
  errorKind,
  isTransient,
  reconcile,
  UNAVAILABLE,
  withRetry,
  capacitySql,
} from "./order-ops";
import {
  canonicalCity,
  idempotencyKey,
  availabilityQuery,
  cities,
  kits,
  quote,
  quoteInput,
  taxRateFor,
  windows,
} from "./order-policy";
import type { Role } from "./order-policy";
import { orders } from "./orders";
import { testerInbox, testerRole } from "./outbox";
import { prunePhotoRows } from "./photo-store";
import { photos } from "./photos";
import { pushTokens } from "./push";
import { handleEventsBatch } from "./queue-consumer";
import type { EventsQueue } from "./queue-events";
import {
  routeInput,
  searchInput,
  suggestions,
  allowRadar,
  routeQuote,
} from "./radar-route";
import { isDailySweepHour, syncActiveTimelines } from "./rental-timeline";
import type { TimelineEnv } from "./rental-timeline";
import {
  createStripeClient,
  paymentsMode,
  stripeConfigured,
} from "./stripe-client";
import { processVerifiedStripeEvent } from "./stripe-webhook";
import {
  readTurnstileToken,
  turnstileSiteKey,
  verifyTurnstile,
} from "./turnstile";

interface Bindings extends AuthBindings {
  RENTAL_TIMELINE?: TimelineEnv["RENTAL_TIMELINE"];
  RADAR_SECRET_KEY?: string;
  DB: D1Database;
  ARKBINS_EVENTS_QUEUE?: EventsQueue;
}
interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}
const auth = (e: Bindings) => createAuth(e);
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
  "checkout",
  "me",
  "admin",
  "inventory",
] as const;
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
const PUBLIC_API = new Set([
  "/api/test-inbox",
  "/api/catalog",
  "/api/availability",
  "/api/availability/windows",
  "/api/availability/days",
  "/api/quote",
  "/api/checkout",
  "/api/checkout/status",
  "/api/checkout/cancel",
]);
const isStripeWebhook = (path: string) => path === "/api/auth/stripe/webhook";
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
  .use("*", async (c, proceed) => {
    await proceed();
    if (c.env.ARKBINS_STAGE !== "production") {
      c.header("X-Robots-Tag", "noindex, nofollow");
    }
  })
  .use("*", (c, n) =>
    cors({
      origin: c.env.ORIGIN,
      credentials: true,
      allowHeaders: [
        "Content-Type",
        "Idempotency-Key",
        "cf-turnstile-response",
      ],
      exposeHeaders: ["X-Request-Id", "Idempotent-Replayed", "Retry-After"],
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    })(c, n)
  )
  .use("*", async (c, proceed) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      !isStripeWebhook(c.req.path) &&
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
      google: Boolean(googleProvider(c.env).google),
      payments: stripeConfigured(c.env),
      paymentsMode: paymentsMode(c.env),
      turnstileSiteKey: turnstileSiteKey(c.env),
      testAccountSignIn: isTestAccountStage(c.env.ARKBINS_STAGE),
      dispatch: false,
    })
  )
  .post("/api/auth/stripe/webhook", async (c) => {
    const payload = await c.req.text();
    const verified = await verifyStripeEvent({
      env: c.env,
      payload,
      signature: c.req.header("stripe-signature"),
    });
    if (!verified.ok) {
      return c.json(verified.body, verified.status);
    }
    await processVerifiedStripeEvent({
      env: c.env,
      auth: auth(c.env),
      event: verified.event,
    });
    return c.json({ received: true }, 200);
  })
  .on(["POST", "GET"], "/api/auth/*", async (c) => {
    const path = c.req.path.slice("/api/auth/".length);
    const passwordPath = PASSWORD_AUTH_ROUTES.includes(
      path as (typeof PASSWORD_AUTH_ROUTES)[number]
    );
    if (
      !AUTH_ALLOWLIST.includes(path as (typeof AUTH_ALLOWLIST)[number]) ||
      (passwordPath && !isTestAccountStage(c.env.ARKBINS_STAGE))
    ) {
      return c.json({ error: "Not available" }, 404);
    }
    if (c.req.method === "POST" && path === "sign-in/magic-link") {
      let body: unknown = null;
      try {
        body = await c.req.raw.clone().json();
      } catch {
        body = null;
      }
      const verified = await verifyTurnstile({
        env: c.env,
        token: readTurnstileToken(body, c.req.header("cf-turnstile-response")),
        remoteip: c.req.header("CF-Connecting-IP"),
      });
      if (!verified.ok) {
        return c.json(verified.body, verified.status);
      }
    }
    return auth(c.env).handler(c.req.raw);
  })
  .get("/api/catalog", async (c) => {
    const tote = await withRetry(() =>
      c.env.DB.prepare("SELECT total FROM inventory WHERE sku='tote'").first<
        number | null
      >("total")
    );
    return c.json({ kits, cities, windows, fleetTotes: tote ?? 0 }, 200);
  })
  .get("/api/availability", async (c) => {
    const parsed = availabilityQuery.safeParse({
      start: c.req.query("start"),
      weeks: c.req.query("weeks"),
      days: c.req.query("days"),
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid availability query" }, 400);
    }
    const free = await withRetry(() =>
      c.env.DB.prepare(capacitySql)
        .bind(parsed.data.start, parsed.data.days)
        .first<{
          freeTotes: number;
          freeDollies: number;
          freeDonationTotes: number | null;
        }>()
    );
    const donation = free?.freeDonationTotes ?? null;
    return c.json(
      {
        availableTotes: Math.max(free?.freeTotes ?? 0, 0),
        availableDollies: Math.max(free?.freeDollies ?? 0, 0),
        availableDonationTotes:
          donation === null ? null : Math.max(donation, 0),
      },
      200
    );
  })
  .use("/api/*", async (c, proceed) => {
    const cost = new Map([
      ["/api/address-search", 1],
      ["/api/move-route", 5],
      ["/api/checkout", 5],
    ]).get(c.req.path);
    if (
      cost &&
      c.req.method === "POST" &&
      !allowRadar(c.req.header("cf-connecting-ip") ?? "local", cost)
    ) {
      c.header("Retry-After", "60");
      return c.json(
        { error: "Too many address checks. Try again in one minute." },
        429
      );
    }
    await proceed();
  })
  .post("/api/address-search", async (c) => {
    const input = searchInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) {
      return c.json({ error: "Enter a street address" }, 400);
    }
    if (!c.env.RADAR_SECRET_KEY) {
      return c.json({ error: "Address search unavailable" }, 503);
    }
    try {
      return c.json(
        await suggestions(c.env.RADAR_SECRET_KEY, input.data.query)
      );
    } catch {
      return c.json({ error: "Address search unavailable" }, 503);
    }
  })
  .post("/api/move-route", async (c) => {
    const input = routeInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) {
      return c.json({ error: "Select both addresses" }, 400);
    }
    if (!c.env.RADAR_SECRET_KEY) {
      return c.json(
        { error: "Distance check unavailable. Please try again." },
        503
      );
    }
    try {
      const route = await routeQuote(c.env.RADAR_SECRET_KEY, input.data);
      return route
        ? c.json({ ...route, taxRateBps: taxRateFor(route.city) })
        : c.json({ error: "Check the street number and ZIP code." }, 400);
    } catch {
      return c.json(
        { error: "Distance check unavailable. Please try again." },
        503
      );
    }
  })
  .post("/api/quote", async (c) => {
    const parsed = quoteInput.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Invalid quote" }, 400);
    }
    return c.json(quote(parsed.data), 200);
  })
  .post("/api/checkout", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid checkout" }, 400);
    }
    const verified = await verifyTurnstile({
      env: c.env,
      token: readTurnstileToken(body, c.req.header("cf-turnstile-response")),
      remoteip: c.req.header("CF-Connecting-IP"),
    });
    if (!verified.ok) {
      return c.json(verified.body, verified.status);
    }
    const parsed = checkoutInput.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid checkout" }, 400);
    }
    if (!parsed.data.agreement) {
      return c.json(
        { error: "Sign the rental agreement before checkout." },
        400
      );
    }
    const keyHeader = c.req.header("Idempotency-Key");
    const key = keyHeader ? idempotencyKey.safeParse(keyHeader) : null;
    if (keyHeader && !key?.success) {
      return c.json(
        {
          error: "Idempotency-Key header must be 8-100 letters, digits, - or _",
        },
        400
      );
    }
    if (stripeConfigured(c.env) && c.env.ARKBINS_STAGE !== "local") {
      const radarSecret = c.env.RADAR_SECRET_KEY;
      if (!radarSecret) {
        return c.json({ error: "Address verification unavailable" }, 503);
      }
      const { deliveryAddress, pickupAddress, extras, city } = parsed.data;
      const route = await routeQuote(radarSecret, {
        delivery: deliveryAddress,
        pickup: pickupAddress,
      }).catch(() => "unavailable" as const);
      if (route === "unavailable") {
        return c.json(
          { error: "Address verification unavailable. Please retry." },
          503
        );
      }
      if (
        !route ||
        city !== canonicalCity(route.city) ||
        route.travel !== Boolean(extras?.travel)
      ) {
        return c.json(
          { error: "Recheck your addresses and distance fee before paying." },
          400
        );
      }
    }
    const result = await createPendingCheckout({
      db: c.env.DB,
      env: c.env,
      input: parsed.data,
      idempotencyKey: key?.success ? key.data : undefined,
      preview:
        c.env.ORIGIN.includes("pr-") || c.env.ORIGIN.includes("localhost"),
    });
    return c.json(result.body, result.status);
  })
  .get("/api/checkout/status", async (c) => {
    const sessionId = c.req.query("session_id")?.trim();
    if (!sessionId) {
      return c.json({ error: "session_id is required" }, 400);
    }
    return c.json(await checkoutStatus(c.env.DB, sessionId, c.env), 200);
  })
  .post("/api/checkout/cancel", async (c) => {
    const body = z
      .object({ orderId: z.string().min(1) })
      .safeParse(await c.req.json());
    if (!body.success) {
      return c.json({ error: "orderId is required" }, 400);
    }
    const result = await cancelPendingCheckout(
      c.env.DB,
      body.data.orderId,
      stripeConfigured(c.env) ? createStripeClient(c.env) : undefined
    );
    if (!result.ok) {
      return c.json({ error: "Checkout cannot be cancelled" }, result.status);
    }
    return c.json({ status: "cancelled", orderId: body.data.orderId }, 200);
  })
  .use("/api/*", async (c, proceed) => {
    if (PUBLIC_API.has(c.req.path) || isPublicBillingPath(c.req.path)) {
      await proceed();
      return;
    }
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
    // An admin grant wins over a crew grant (migration 026); tester logins play their role.
    const granted = await withRetry(() =>
      c.env.DB.prepare(
        `SELECT CASE WHEN EXISTS(SELECT 1 FROM admin_grants WHERE user_id=?1) THEN 'admin'
 WHEN EXISTS(SELECT 1 FROM crew_grants WHERE user_id=?1) THEN 'crew' END AS role`
      )
        .bind(id)
        .first<Role | null>("role")
    );
    const role: Role =
      granted ?? testerRole(c.env.ARKBINS_STAGE, email) ?? "customer";
    c.set("user", { id, email, name, role });
    await proceed();
  })
  .get("/api/me", (c) => c.json(c.var.user))
  .route("/", testerInbox)
  .route("/api", billingPublic)
  // Before orders: its availability route is public, and orders answers 401 to every path
  // without a user.
  .route("/api", crewWindows)
  .route("/api", orders)
  .route("/api", pushTokens)
  .route("/api", billing)
  .route("/api", photos)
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
export { app };
export { createAuth } from "./auth";
export { RentalTimeline } from "./rental-timeline";

export default {
  fetch: app.fetch,
  scheduled: (
    event: ScheduledController,
    env: Bindings,
    ctx: ExecutionContext
  ) => {
    const requestId = crypto.randomUUID();
    ctx.waitUntil(
      Promise.all([
        reconcile(env.DB, "cron", requestId),
        // Email timing lives in per-order RentalTimeline alarms; this daily
        // sweep only re-arms them as a safety net.
        isDailySweepHour(event.scheduledTime)
          ? syncActiveTimelines(env, requestId)
          : Promise.resolve(0),
        prunePhotoRows(env.DB),
      ])
    );
  },
  queue: (
    batch: MessageBatch<unknown>,
    env: Bindings,
    ctx: ExecutionContext
  ) => {
    ctx.waitUntil(handleEventsBatch(batch, env));
  },
};
