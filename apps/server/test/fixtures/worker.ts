// Test-only Worker: the real orders router on workerd D1, with a fake session and optional
// injected D1 faults. Never deployed; test/harness.ts bundles it into Miniflare.
import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import { Hono } from "hono";

import { crewWindows } from "../../src/crew-windows";
import { orders } from "../../src/orders";
import type { OrdersEnv } from "../../src/orders";
import { photos } from "../../src/photos";
import { pushTokens } from "../../src/push";

type Mode = "before" | "after" | "mixed";
// Same text D1 returns when a connection drops; "after" means the write committed but the reply was lost.
const lost = () => new Error("D1_ERROR: Network connection lost.");

const faulty = (
  db: D1Database,
  mode: Mode,
  rate: number,
  count: { n: number }
) => {
  const guard = async <T>(write: boolean, run: () => Promise<T>) => {
    if (!write || Math.random() >= rate) {
      return run();
    }
    count.n += 1;
    const coin = Math.random() < 0.5 ? "before" : "after";
    const when = mode === "mixed" ? coin : mode;
    if (when === "before") {
      throw lost();
    }
    await run();
    throw lost();
  };
  const inner = new WeakMap<object, D1PreparedStatement>();
  const wrap = (
    stmt: D1PreparedStatement,
    write: boolean
  ): D1PreparedStatement => {
    const w = {
      all: () => guard(write, () => stmt.all()),
      bind: (...values: unknown[]) => wrap(stmt.bind(...values), write),
      first: (col?: string) => guard(write, () => stmt.first(col as string)),
      raw: () => stmt.raw(),
      run: () => guard(write, () => stmt.run()),
    } as unknown as D1PreparedStatement;
    inner.set(w, stmt);
    return w;
  };
  return {
    batch: (stmts: D1PreparedStatement[]) =>
      guard(true, () => db.batch(stmts.map((s) => inner.get(s) ?? s))),
    exec: (q: string) => db.exec(q),
    prepare: (sql: string) =>
      wrap(db.prepare(sql), /^\s*(?:INSERT|UPDATE)/iu.test(sql)),
  } as unknown as D1Database;
};

const app = new Hono<OrdersEnv>()
  .use("*", async (c, proceed) => {
    const raw = c.req.header("x-test-user");
    if (raw) {
      c.set("user", JSON.parse(raw));
    }
    const requestId = crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    await proceed();
  })
  // Before orders: its availability route is public, and orders answers 401 to every path
  // without a user.
  .route("/api", crewWindows)
  .route("/api", orders)
  .route("/api", photos)
  .route("/api", pushTokens);

export default {
  async fetch(request: Request, env: OrdersEnv["Bindings"]) {
    const rate = Number(request.headers.get("x-fault-rate") ?? 0);
    const count = { n: 0 };
    const DB =
      rate > 0
        ? faulty(
            env.DB,
            (request.headers.get("x-fault-mode") ?? "mixed") as Mode,
            rate,
            count
          )
        : env.DB;
    const res = await app.fetch(request, { ...env, DB });
    const out = new Response(res.body, res);
    out.headers.set("x-faults-injected", String(count.n));
    return out;
  },
};
