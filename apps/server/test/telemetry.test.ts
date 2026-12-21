// Controlled-failure telemetry checks. Uses a D1 stub whose queries always
// throw, so failures are forced without touching any real database.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { app } from "../src/index";

const SECRET_COOKIE = "better-auth.session_token=cookie-secret-value";
const PASSWORD = "correct-horse-battery-staple";
const EMAIL = "private.person@example.invalid";

const brokenDb = {
  prepare: () => {
    throw new Error("D1 unavailable: simulated outage");
  },
};

const env = {
  DB: brokenDb,
  ORIGIN: "http://localhost:3001",
  AUTH_URL: "http://localhost:3000",
  ARKBINS_STAGE: "local",
  BETTER_AUTH_SECRET: "telemetry-test-secret-value-that-is-long-enough",
};

interface Captured {
  level: "info" | "warn" | "error";
  text: string;
}
let captured: Captured[] = [];
const original = {
  info: console.info,
  warn: console.warn,
  error: console.error,
};

const record =
  (level: Captured["level"]) =>
  (...args: unknown[]) => {
    captured.push({ level, text: args.map(String).join(" ") });
  };

const parsedLogs = () =>
  captured.map((entry) => JSON.parse(entry.text) as Record<string, unknown>);

const requestLog = (requestId: string | null) =>
  parsedLogs().find(
    (line) => line.event === "request" && line.requestId === requestId
  );

beforeEach(() => {
  captured = [];
  console.info = record("info");
  console.warn = record("warn");
  console.error = record("error");
}, 30_000);

afterEach(() => {
  console.info = original.info;
  console.warn = original.warn;
  console.error = original.error;
}, 30_000);

describe("request telemetry", () => {
  test("client errors are logged as warnings with a matching request id", async () => {
    const res = await app.request("/no-such-page", {}, env);
    const requestId = res.headers.get("X-Request-Id");
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(requestLog(requestId)).toMatchObject({
      event: "request",
      area: "other",
      method: "GET",
      status: 404,
      level: "warn",
    });
    expect(typeof requestLog(requestId)?.latencyMs).toBe("number");
  });

  test("auth routes are logged under the auth area with latency", async () => {
    const res = await app.request(
      "/api/auth/sign-in/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.ORIGIN,
        },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      },
      env
    );
    const log = requestLog(res.headers.get("X-Request-Id"));
    expect(log?.area).toBe("auth");
    expect(typeof log?.latencyMs).toBe("number");
  });

  test("forced server failure is logged as an error with the same request id", async () => {
    const res = await app.request(
      "/api/me",
      { headers: { cookie: SECRET_COOKIE } },
      env
    );
    const requestId = res.headers.get("X-Request-Id");
    expect(res.status).toBeGreaterThanOrEqual(500);
    const log = requestLog(requestId);
    expect(log?.level).toBe("error");
    expect(log?.status).toBe(res.status);
    const failure = parsedLogs().find(
      (line) => line.event === "unhandled_error" && line.requestId === requestId
    );
    expect(failure?.errorName).toBe("BetterAuthError");
  });

  test("logs never contain cookies, passwords, emails or error messages", async () => {
    await app.request(
      "/api/auth/sign-in/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.ORIGIN,
          cookie: SECRET_COOKIE,
        },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      },
      env
    );
    await app.request("/api/me", { headers: { cookie: SECRET_COOKIE } }, env);
    const everything = captured.map((entry) => entry.text).join("\n");
    expect(everything).not.toContain("cookie-secret-value");
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain(EMAIL);
    expect(everything).not.toContain("simulated outage");
  });
});

describe("cors", () => {
  test("the web app may send DELETE for bin and helper removal", async () => {
    const res = await app.request(
      "/api/orders/o-1/helpers/h-1",
      {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3001",
          "Access-Control-Request-Method": "DELETE",
        },
      },
      env
    );
    expect(res.headers.get("Access-Control-Allow-Methods") ?? "").toContain(
      "DELETE"
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:3001"
    );
  });
});
