import { expect, test } from "bun:test";

import {
  assertAllowedStage,
  deploymentTarget,
  isAllowedStage,
  paymentsModeFrom,
  stageResourceNames,
  stripeKeyMatchesMode,
} from "./stage";

test("auth, local, and pr-<number> stages are allowed", () => {
  expect(isAllowedStage("auth")).toBe(true);
  expect(isAllowedStage("local")).toBe(true);
  expect(isAllowedStage("pr-1")).toBe(true);
  expect(isAllowedStage("pr-6")).toBe(true);
  expect(isAllowedStage("pr-42")).toBe(true);
});

test("preview cleanup cannot select production or a malformed stage", () => {
  for (const stage of [
    "production",
    "preview",
    "pr-0",
    "pr-01",
    "pr-",
    "pr-1/../production",
    "arkbins-web",
    "arkbins-server",
    "",
    "master",
  ]) {
    expect(isAllowedStage(stage)).toBe(false);
    expect(() => assertAllowedStage(stage)).toThrow(
      "Choose auth, local, or pr-<number>"
    );
  }
});

test("pr-6 deploys isolated preview workers, never production names", () => {
  expect(stageResourceNames("pr-6")).toEqual({
    database: "arkbins-sandbox-pr-6",
    photos: "arkbins-bin-photos-pr-6",
    server: "arkbins-server-pr-6",
    web: "arkbins-web-pr-6",
    eventsQueue: "arkbins-events-pr-6",
    eventsDlq: "arkbins-events-dlq-pr-6",
  });
  expect(stageResourceNames("auth").web).toBe("arkbins-web-auth");
  expect(stageResourceNames("local").server).toBe("arkbins-server-local");
  expect(stageResourceNames("pr-6").web).not.toBe("arkbins-web");
  expect(stageResourceNames("pr-6").server).not.toBe("arkbins-server");
});

const PRODUCTION_NAMES = {
  database: "arkbins-production-db",
  photos: "arkbins-production-bin-photos",
  server: "arkbins-server",
  web: "arkbins-web",
};

test("production uses its own stack target and cannot be selected by previews", () => {
  expect(() => deploymentTarget("production", false)).toThrow();
  expect(() => deploymentTarget("pr-13", true, "custom")).toThrow(
    "The production stack requires the production stage"
  );
  expect(deploymentTarget("production", true, "custom")).toEqual({
    names: PRODUCTION_NAMES,
    webOrigin: "https://arkbins.com",
    authUrl: "https://api.arkbins.com",
    customDomains: true,
  });
});

test("production refuses to guess whether to connect the domains", () => {
  for (const value of [undefined, "", " ", "Custom", "workers.dev", "none"]) {
    expect(() => deploymentTarget("production", true, value)).toThrow(
      "Set ARKBINS_PRODUCTION_DOMAINS to custom or workers-dev for production"
    );
  }
});

test("workers-dev production keeps production resources and leaves DNS alone", () => {
  const target = deploymentTarget("production", true, " workers-dev ");
  expect(target).toEqual({
    names: PRODUCTION_NAMES,
    webOrigin: "https://arkbins-web.rocktown-labs.workers.dev",
    authUrl: "https://arkbins-server.rocktown-labs.workers.dev",
    customDomains: false,
  });
  // Checkout treats an origin containing "pr-" as a preview; production must not.
  expect(target.webOrigin.includes("pr-")).toBe(false);
  expect(`${target.webOrigin}${target.authUrl}`).not.toContain("arkbins.com");
});

test("pr-* previews attach single-level custom subdomains; local and auth stay off custom domains", () => {
  expect(deploymentTarget("pr-6", false, "custom")).toEqual({
    names: stageResourceNames("pr-6"),
    webOrigin: "https://pr-6.arkbins.com",
    authUrl: "https://pr-6-api.arkbins.com",
    customDomains: true,
  });
  expect(deploymentTarget("auth", false)).toEqual({
    names: stageResourceNames("auth"),
    webOrigin: "https://arkbins-web-auth.rocktown-labs.workers.dev",
    authUrl: "https://arkbins-server-auth.rocktown-labs.workers.dev",
    customDomains: false,
  });
  expect(deploymentTarget("local", false)).toEqual({
    names: stageResourceNames("local"),
    webOrigin: "http://localhost:3001",
    authUrl: "https://arkbins-server-local.rocktown-labs.workers.dev",
    customDomains: false,
  });
});

test("production must choose a payment mode; previews always use the sandbox", () => {
  expect(paymentsModeFrom(false)).toBe("test");
  expect(paymentsModeFrom(false, "live")).toBe("test");
  expect(paymentsModeFrom(true, " test ")).toBe("test");
  expect(paymentsModeFrom(true, "live")).toBe("live");
  for (const value of [undefined, "", "Live", "sandbox", "true"]) {
    expect(() => paymentsModeFrom(true, value)).toThrow(
      "Set ARKBINS_PAYMENTS_MODE to test or live for production"
    );
  }
});

test("Stripe keys must match the payment mode", () => {
  const live = ["sk", "live", "notarealkey"].join("_");
  const restrictedLive = ["rk", "live", "notarealkey"].join("_");
  expect(stripeKeyMatchesMode("sk_test_notarealkey", "test")).toBe(true);
  expect(stripeKeyMatchesMode("rk_test_notarealkey", "test")).toBe(true);
  expect(stripeKeyMatchesMode(live, "test")).toBe(false);
  expect(stripeKeyMatchesMode(restrictedLive, "test")).toBe(false);
  expect(stripeKeyMatchesMode(live, "live")).toBe(true);
  expect(stripeKeyMatchesMode("sk_test_notarealkey", "live")).toBe(false);
  expect(stripeKeyMatchesMode("", "test")).toBe(false);
});

test("pr-* queues stay stage-scoped and never reuse production names", () => {
  expect(stageResourceNames("pr-6").eventsQueue).toBe("arkbins-events-pr-6");
  expect(stageResourceNames("pr-6").eventsDlq).toBe("arkbins-events-dlq-pr-6");
  expect(stageResourceNames("pr-10").eventsQueue).toBe("arkbins-events-pr-10");
  expect(stageResourceNames("pr-10").eventsDlq).toBe(
    "arkbins-events-dlq-pr-10"
  );
  expect(stageResourceNames("auth").eventsQueue).toBe("arkbins-events-auth");
  expect(stageResourceNames("local").eventsDlq).toBe(
    "arkbins-events-dlq-local"
  );
  expect(stageResourceNames("pr-6").eventsQueue).not.toBe("arkbins-events");
  expect(stageResourceNames("pr-6").eventsDlq).not.toBe("arkbins-events-dlq");
  expect(stageResourceNames("pr-6").eventsQueue).not.toBe(
    stageResourceNames("pr-10").eventsQueue
  );
});
