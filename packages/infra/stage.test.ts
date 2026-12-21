import { expect, test } from "bun:test";

import {
  assertAllowedStage,
  deploymentTarget,
  isAllowedStage,
  stageResourceNames,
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
  });
  expect(stageResourceNames("auth").web).toBe("arkbins-web-auth");
  expect(stageResourceNames("local").server).toBe("arkbins-server-local");
  expect(stageResourceNames("pr-6").web).not.toBe("arkbins-web");
  expect(stageResourceNames("pr-6").server).not.toBe("arkbins-server");
});

test("production uses its own stack target and cannot be selected by previews", () => {
  expect(() => deploymentTarget("production", false)).toThrow();
  expect(() => deploymentTarget("pr-13", true)).toThrow();
  expect(deploymentTarget("production", true)).toEqual({
    names: {
      database: "arkbins-production-db",
      photos: "arkbins-production-bin-photos",
      server: "arkbins-production-api",
      web: "arkbins-production-web",
    },
    webOrigin: "https://arkbins.com",
    authUrl: "https://api.arkbins.com",
  });
});
