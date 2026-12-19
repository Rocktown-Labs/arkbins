// Runs with `bun test test/` against bun:sqlite through a small D1 shim (not workerd D1).
import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { Hono } from "hono";

import { orders } from "../src/orders";
import type { Issue, Order, OrdersEnv } from "../src/orders";
import { d1 } from "./d1-shim";

const MIGRATION = new URL(
  "../../../packages/infra/migrations/003_orders.sql",
  import.meta.url
);
const DAY_MS = 86_400_000;

type User = OrdersEnv["Variables"]["user"];
const alex: User = {
  email: "alex@example.test",
  id: "u-alex",
  name: "Alex",
  role: "customer",
};
const sam: User = {
  email: "sam@example.test",
  id: "u-sam",
  name: "Sam",
  role: "customer",
};
const admin: User = {
  email: "ops@example.test",
  id: "u-admin",
  name: "Ops",
  role: "admin",
};

let env: { DB: unknown; ORIGIN: string };

const call = async (
  user: User | undefined,
  method: string,
  path: string,
  body?: unknown
) => {
  const app = new Hono<OrdersEnv>()
    .use("*", async (c, n) => {
      if (user) {
        c.set("user", user);
      }
      await n();
    })
    .route("/api", orders);
  const res = await app.request(
    path,
    {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method,
    },
    env
  );
  const json = (await res.json()) as unknown;
  return { body: json, status: res.status };
};
const statusOf = async (...args: Parameters<typeof call>) => {
  const { status } = await call(...args);
  return status;
};
const bodyOf = async <T>(...args: Parameters<typeof call>) => {
  const { body } = await call(...args);
  return body as T;
};

const future = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const booking = (over: Record<string, unknown> = {}) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Demo Lane, Searcy",
  deliveryWindow: "10-12",
  kit: "2br",
  startDate: future(3),
  weeks: 2,
  ...over,
});

beforeEach(() => {
  const db = new Database(":memory:");
  db.exec(readFileSync(MIGRATION, "utf-8"));
  env = { DB: d1(db), ORIGIN: "http://localhost:3001" };
});

describe("orders", () => {
  test("rejects calls without a user", async () => {
    expect(await statusOf(undefined, "GET", "/api/orders")).toBe(401);
  });

  test("quotes Searcy with tax and other cities without", async () => {
    expect(
      await bodyOf(alex, "POST", "/api/quote", {
        city: "Searcy",
        kit: "2br",
        weeks: 2,
      })
    ).toMatchObject({
      subtotalCents: 11_900,
      taxCents: 1339,
      totalCents: 13_239,
      totes: 35,
    });
    expect(
      await bodyOf(alex, "POST", "/api/quote", {
        city: "Conway",
        kit: "1br",
        weeks: 1,
      })
    ).toMatchObject({ subtotalCents: 6900, taxCents: null, totalCents: null });
  });

  test("books, scopes by owner, and enforces fleet capacity", async () => {
    const created = await call(alex, "POST", "/api/orders", booking());
    expect(created.status).toBe(201);
    const order = created.body as Order;
    expect(order).toMatchObject({ endDate: future(17), status: "booked" });
    // 35 + 55 = 90 of 100 totes; another 35 overlapping must fail.
    expect(
      await statusOf(sam, "POST", "/api/orders", booking({ kit: "3br" }))
    ).toBe(201);
    expect(await statusOf(sam, "POST", "/api/orders", booking())).toBe(409);
    expect(
      await statusOf(
        sam,
        "POST",
        "/api/orders",
        booking({ startDate: future(30) })
      )
    ).toBe(201);
    expect(await bodyOf<Order[]>(alex, "GET", "/api/orders")).toHaveLength(1);
    expect(await bodyOf<Order[]>(admin, "GET", "/api/orders")).toHaveLength(3);
    expect(await statusOf(sam, "GET", `/api/orders/${order.id}`)).toBe(404);
    expect(
      await bodyOf(alex, "GET", `/api/availability?start=${future(3)}&weeks=1`)
    ).toEqual({ availableTotes: 10 });
  });

  test("delivered totes stay out until picked up, even when overdue", async () => {
    const { id } = await bodyOf<Order>(
      alex,
      "POST",
      "/api/orders",
      booking({ weeks: 1 })
    );
    const later = `/api/availability?start=${future(20)}&weeks=1`;
    expect(await bodyOf(alex, "GET", later)).toEqual({ availableTotes: 100 });
    await call(admin, "PATCH", `/api/orders/${id}`, { action: "advance" });
    expect(await bodyOf(alex, "GET", later)).toEqual({ availableTotes: 65 });
    await call(admin, "PATCH", `/api/orders/${id}`, { action: "advance" });
    expect(await bodyOf(alex, "GET", later)).toEqual({ availableTotes: 100 });
  });

  test("validates input", async () => {
    const bad = [
      { startDate: "2020-01-01" },
      { weeks: 4 },
      { extra: 1 },
      { deliveryWindow: "07-09" },
      { city: "Memphis" },
    ];
    for (const over of bad) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await statusOf(alex, "POST", "/api/orders", booking(over))).toBe(
        400
      );
    }
  });

  test("status transitions", async () => {
    const { id } = await bodyOf<Order>(alex, "POST", "/api/orders", booking());
    const path = `/api/orders/${id}`;
    const advance = { action: "advance" };
    expect(await statusOf(alex, "PATCH", path, advance)).toBe(403);
    expect(await bodyOf(admin, "PATCH", path, advance)).toMatchObject({
      status: "delivered",
    });
    expect(await statusOf(alex, "PATCH", path, { action: "cancel" })).toBe(409);
    expect(await bodyOf(admin, "PATCH", path, advance)).toMatchObject({
      status: "picked_up",
    });
    expect(await statusOf(admin, "PATCH", path, advance)).toBe(409);
    const other = await bodyOf<Order>(alex, "POST", "/api/orders", booking());
    expect(
      await bodyOf(alex, "PATCH", `/api/orders/${other.id}`, {
        action: "cancel",
      })
    ).toMatchObject({ status: "cancelled" });
  });
});

describe("issues", () => {
  test("report, list, resolve, reopen", async () => {
    const { id } = await bodyOf<Order>(alex, "POST", "/api/orders", booking());
    const report = await call(alex, "POST", `/api/orders/${id}/issues`, {
      binCode: "BIN-042",
      category: "damaged_tote",
      description: "Lid cracked on delivery",
    });
    expect(report.status).toBe(201);
    const issue = report.body as Issue;
    expect(
      await statusOf(sam, "POST", `/api/orders/${id}/issues`, {
        category: "other",
        description: "not mine",
      })
    ).toBe(404);
    expect(
      await statusOf(alex, "POST", `/api/orders/${id}/issues`, {
        binCode: "BOX-1",
        category: "other",
        description: "bad code",
      })
    ).toBe(400);
    expect(await bodyOf<Issue[]>(sam, "GET", "/api/issues")).toHaveLength(0);
    expect(
      await bodyOf<Issue[]>(alex, "GET", `/api/orders/${id}/issues`)
    ).toHaveLength(1);
    const path = `/api/issues/${issue.id}`;
    const resolve = { action: "resolve", resolution: "Swapped tote" };
    expect(await statusOf(alex, "PATCH", path, resolve)).toBe(403);
    expect(await bodyOf(admin, "PATCH", path, resolve)).toMatchObject({
      resolution: "Swapped tote",
      resolvedBy: "u-admin",
      status: "resolved",
    });
    expect(await statusOf(admin, "PATCH", path, resolve)).toBe(409);
    expect(
      await bodyOf(admin, "PATCH", path, { action: "reopen" })
    ).toMatchObject({ status: "open" });
    expect(
      await bodyOf<Issue[]>(admin, "GET", "/api/issues?status=open")
    ).toHaveLength(1);
    expect(
      await statusOf(admin, "PATCH", "/api/issues/nope", { action: "reopen" })
    ).toBe(404);
  });
});
