import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import app from "./src/demo";

test("isolated demo rentals enforce availability and transitions", async () => {
  const db = new Database(":memory:");
  db.exec(
    await Bun.file(
      new URL("../../packages/infra/migrations/001_orders.sql", import.meta.url)
    ).text()
  );
  const env = {
    ORIGIN: "https://example.test",
    DB: {
      prepare: (sql) => ({
        bind: (...args) => {
          const stmt = db.query(sql);
          return {
            first: (key) => {
              const row = stmt.get(...args);
              return key ? row?.[key] : row;
            },
            all: () => ({ results: stmt.all(...args) }),
          };
        },
      }),
    },
  };
  const call = (route, method, body, user = "a") =>
    app.request(
      `/api/${route}`,
      {
        method: method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user.repeat(64)}`,
        },
        body: JSON.stringify(body),
      },
      env
    );
  const data = { customer: "Alex", package: "large-home", start: "2035-04-01" };
  const statusOf = async (...args) => {
    const response = await call(...args);
    return response.status;
  };
  const read = async (...args) => {
    const response = await call(...args);
    return response.json();
  };
  expect(await statusOf("orders", "GET", undefined, "")).toBe(401);
  expect(
    await statusOf("orders", "POST", { ...data, email: "fake@example.invalid" })
  ).toBe(400);
  const result = await call("orders", "POST", data);
  expect(result.status).toBe(201);
  const { id } = await result.json();
  expect(await statusOf("orders", "POST", data)).toBe(409);
  expect(await read("availability/2035-04-14")).toEqual({ available: 20 });
  expect(await read("availability/2035-04-15")).toEqual({ available: 100 });
  expect(await read("orders", "GET", undefined, "b")).toEqual([]);
  const path = `orders/${id}`;
  const advance = { action: "advance" };
  expect(await statusOf(path, "PATCH", advance, "b")).toBe(404);
  const step = () => read(path, "PATCH", advance);
  expect(await step()).toMatchObject({ status: "Loaded" });
  expect(await step()).toMatchObject({ status: "Delivered" });
  expect(await step()).toMatchObject({ status: "Returned" });
  expect(await statusOf(path, "PATCH", advance)).toBe(409);
  expect(await read("availability/2035-04-01")).toEqual({ available: 100 });
  db.close();
});
