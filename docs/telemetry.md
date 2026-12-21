# ArkBins Server Telemetry, Alerts, and Recovery

Scope: `arkbins-server` (Hono API and Better Auth) on Cloudflare Workers, auth preview stage.

## What is recorded

Every request writes one JSON log line through `console`, which Cloudflare Workers Logs captures.

| Field | Example | Notes |
| --- | --- | --- |
| `event` | `request` | `unhandled_error` is written for each thrown error that is not a temporary D1 failure; `db.unavailable` for one that is (answered 503). |
| `requestId` | UUID v4 | Also returned as the `X-Request-Id` response header. |
| `area` | `auth`, `orders` | Coarse route group. Path ids and query strings are dropped. |
| `method` | `POST` |  |
| `status` | `401` |  |
| `latencyMs` | `42` | Time from middleware entry to response. |
| `errorName` | `BetterAuthError` | Error class name only. Messages are never logged. |
| `errorKind` | `overloaded` | Fixed label from the error and its causes: `constraint`, `overloaded`, `timeout`, `network`, `busy`, `internal`, `d1` or `other`. Never the message. |
| `level` | `warn`, `error` | `error` for 5xx, `warn` for 4xx, `info` otherwise. |

Cloudflare invocation logs (status, CPU, duration per request) are enabled on the server Worker in `packages/infra/stack.ts`.

## What is never recorded

- Cookies, authorization headers, and session tokens.
- Passwords, emails, names, addresses, and request or response bodies.
- Error messages or stack traces (they can contain SQL or personal data).

`apps/server/test/telemetry.test.ts` checks these rules with a forced failure. It sends a fake cookie, a password, and an email, then fails the test if any of them appear in the logs.

## Following one request

1. Get `X-Request-Id` from the failing response (or from the customer or support ticket).
2. In Cloudflare, open Workers → `arkbins-server-auth` → Logs and filter on `requestId`.
3. The `request` line gives the area, status, and latency. An `unhandled_error` line with the same id gives the error class.

## Alert rules (to configure in Cloudflare Notifications)

| Alert | Condition | Starting threshold |
| --- | --- | --- |
| Server error rate | `level=error` share of `request` lines | more than 5% over 10 min |
| Auth failure spike | `area=auth` and `status>=500` | more than 5 in 5 min |
| Latency | p95 of `latencyMs` for `area=orders` | more than 1500 ms over 15 min |
| Worker errors | Cloudflare Worker error count | any sustained increase |

Thresholds are starting points for the preview stage. Tune them after a week of traffic.

## Recovery

- **Bad deploy:** roll back with `wrangler rollback` for the Worker, or redeploy the previous Git commit with `bunx alchemy deploy --stage auth`.
- **D1 unavailable:** `db.unavailable` lines, with `errorKind` naming the class (for example `overloaded`). Reads, session lookups and keyed writes are retried up to 3 times inside the request; if that is not enough the API answers 503 with `Retry-After: 1` and `retryable: true`, so clients retry with the same `Idempotency-Key`. Nothing is reported as success unless it committed. Check Cloudflare status if this lasts more than a few minutes.
- **Origin rejected spikes:** usually a web URL change. Check the `ORIGIN` binding in `packages/infra/stack.ts` (set from `stage.ts`).

## Verifying telemetry

- Unit: `cd apps/server && bun test` (includes `telemetry.test.ts`).
- Live: request a missing page on the server URL, then confirm a `request` line with the same `X-Request-Id` appears in the Worker logs.

## Owned by

API metrics for order routes are owned by the order API (Oslo). Auth and request telemetry are owned by the ArkBins auth work. Coordinate changes to the `area` list in `apps/server/src/index.ts`.
