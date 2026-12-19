import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import app from "./src/index";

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
  const call = (route, method = "GET", body, user = "a") =>
    app.request(
      `/api/${route}`,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user.repeat(64)}`,
        },
        body: JSON.stringify(body),
      },
      env
    );
  const data = { customer: "Alex", package: "large-home", start: "2035-04-01" };
  expect((await call("orders", "GET", undefined, "")).status).toBe(401);
  expect(
    (await call("orders", "POST", { ...data, email: "fake@example.invalid" }))
      .status
  ).toBe(400);
  const result = await call("orders", "POST", data);
  expect(result.status).toBe(201);
  const { id } = await result.json();
  expect((await call("orders", "POST", data)).status).toBe(409);
  expect(await (await call("availability/2035-04-14")).json()).toEqual({
    available: 20,
  });
  expect(await (await call("availability/2035-04-15")).json()).toEqual({
    available: 100,
  });
  expect(await (await call("orders", "GET", undefined, "b")).json()).toEqual(
    []
  );
  const path = `orders/${id}`;
  expect((await call(path, "PATCH", { action: "advance" }, "b")).status).toBe(
    404
  );
  for (const status of ["Loaded", "Delivered", "Returned"]) {
    expect(
      (await (await call(path, "PATCH", { action: "advance" })).json()).status
    ).toBe(status);
  }
  expect((await call(path, "PATCH", { action: "advance" })).status).toBe(409);
  expect(await (await call("availability/2035-04-01")).json()).toEqual({
    available: 100,
  });
  db.close();
});
