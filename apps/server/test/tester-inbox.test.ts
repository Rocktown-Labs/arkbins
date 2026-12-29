// Role-play tester inbox and staff addresses (src/outbox.ts).
import { describe, expect, test } from "bun:test";

import type { D1Database } from "@cloudflare/workers-types";

import { isTesterAddress, isTesterStaff, testerInbox } from "../src/outbox";

const db = (rows: unknown[]) => {
  const binds: unknown[][] = [];
  const fake = {
    prepare: () => ({
      bind: (...values: unknown[]) => {
        binds.push(values);
        return { all: () => Promise.resolve({ results: rows }) };
      },
    }),
  } as unknown as D1Database;
  return { binds, fake };
};

const ask = (to: string, stage: string, fake: D1Database) =>
  testerInbox.request(
    `http://test/api/test-inbox?to=${encodeURIComponent(to)}`,
    {},
    { ARKBINS_STAGE: stage, DB: fake }
  );

describe("tester inbox", () => {
  test("only example.invalid addresses count as testers", () => {
    expect(isTesterAddress("crew-1@example.invalid")).toBe(true);
    expect(isTesterAddress("Renter.Two@Example.Invalid")).toBe(true);
    expect(isTesterAddress("someone@gmail.com")).toBe(false);
    expect(isTesterAddress("x@example.invalid.com")).toBe(false);
  });

  test("ops and crew testers act as staff only on test stages", () => {
    expect(isTesterStaff("pr-46", "ops-1@example.invalid")).toBe(true);
    expect(isTesterStaff("pr-46", "crew-a@example.invalid")).toBe(true);
    expect(isTesterStaff("pr-46", "renter-1@example.invalid")).toBe(false);
    expect(isTesterStaff("production", "ops-1@example.invalid")).toBe(false);
    expect(isTesterStaff(undefined, "ops-1@example.invalid")).toBe(false);
  });

  test("a tester reads their own emails on a test stage", async () => {
    const rows = [
      { id: "e1", subject: "Sign in", text: "link", createdAt: "now" },
    ];
    const { binds, fake } = db(rows);
    const res = await ask("renter-1@example.invalid", "pr-46", fake);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: rows });
    expect(binds[0]?.[0]).toBe("renter-1@example.invalid");
  });

  test("real addresses and production answer 404", async () => {
    const { binds, fake } = db([]);
    const real = await ask("someone@gmail.com", "pr-46", fake);
    const prod = await ask("renter-1@example.invalid", "production", fake);
    expect([real.status, prod.status]).toEqual([404, 404]);
    expect(binds).toHaveLength(0);
  });
});
