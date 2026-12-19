import { describe, expect, test } from "bun:test";

import { errorKind, isTransient, withRetry } from "../src/order-ops";

const wrapped = (message: string) =>
  new Error("Failed to get session", { cause: new Error(message) });

describe("D1 error classification", () => {
  test("a wrapped overload error is transient and labelled", () => {
    const error = wrapped("D1 DB is overloaded. Too many requests queued.");
    expect(isTransient(error)).toBe(true);
    expect(errorKind(error)).toBe("overloaded");
  });

  test("constraint errors are never transient, even when wrapped", () => {
    const error = wrapped("D1_ERROR: UNIQUE constraint failed: x.y");
    expect(isTransient(error)).toBe(false);
    expect(errorKind(error)).toBe("constraint");
  });

  test("the root cause wins over a generic wrapper, and plain-object causes count", () => {
    const error = new Error("Internal error", {
      cause: { message: "D1_ERROR: SQLITE_BUSY: database is locked" },
    });
    expect(errorKind(error)).toBe("busy");
    expect(isTransient(error)).toBe(true);
    const hidden = new Error("D1 DB is overloaded", {
      cause: new Error("UNIQUE constraint failed: x.y"),
    });
    expect(isTransient(hidden)).toBe(false);
  });

  test("unknown errors get a fixed label, not their message", () => {
    expect(errorKind(new Error("secret value 42"))).toBe("other");
    expect(errorKind("not an error")).toBe("other");
  });

  test("withRetry recovers from a wrapped transient error", async () => {
    let calls = 0;
    const result = await withRetry(() => {
      calls += 1;
      return calls < 2
        ? Promise.reject(wrapped("Network connection lost."))
        : Promise.resolve("ok");
    });
    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });
});
