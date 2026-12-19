// Scale check: `bun test/scale.bench.ts [outFile]`. Runs the real orders router in workerd with a
// local D1 (Miniflare): no Cloudflare account, no network, no payments or dispatch. Numbers show
// router + SQLite cost on this machine; Cloudflare adds network and D1 round-trip latency on top.
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { admin, customer, future, startWorker } from "./harness";
import type { User } from "./harness";

const OUT =
  process.argv[2] ?? path.join(os.tmpdir(), `arkbins-bench-${Date.now()}.json`);
const SEEDED_HISTORY = Number(process.env.HISTORY ?? 20_000);
const MAIN_ORDERS = Number(process.env.ORDERS ?? 10_000);
const SWEEP_ORDERS = Number(process.env.SWEEP ?? 1000);
const HOT_ATTEMPTS = 2000;
const FAULT_ORDERS = 2000;
const FAULT_RATES = [0.1, 0.4];
const MAX_CLIENT_TRIES = 6;
const key = (prefix: string, i: number) =>
  `${prefix}-${String(i).padStart(6, "0")}`;
const kitNames = ["1br", "2br", "3br", "4br"] as const;

const w = await startWorker();
type Res = Awaited<ReturnType<typeof w.request>>;

interface Sample {
  route: string;
  ms: number;
  status: number;
}

const percentile = (sorted: number[], p: number) =>
  sorted.length
    ? Number(
        sorted[
          Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)
        ]?.toFixed(2)
      )
    : 0;

const summarize = (samples: Sample[], elapsedMs: number) => {
  const byRoute = new Map<string, Sample[]>();
  for (const s of samples) {
    const list = byRoute.get(s.route);
    if (list) {
      list.push(s);
    } else {
      byRoute.set(s.route, [s]);
    }
  }
  const routes = Object.fromEntries(
    [...byRoute].map(([route, list]) => {
      const ms = list.map((s) => s.ms).toSorted((a, b) => a - b);
      const codes: Record<string, number> = {};
      for (const s of list) {
        codes[s.status] = (codes[s.status] ?? 0) + 1;
      }
      return [
        route,
        {
          codes,
          count: list.length,
          p50: percentile(ms, 0.5),
          p95: percentile(ms, 0.95),
          p99: percentile(ms, 0.99),
          max: percentile(ms, 1),
        },
      ];
    })
  );
  const errors = samples.filter(
    (s) => s.status === 0 || s.status >= 500
  ).length;
  return {
    elapsedMs: Math.round(elapsedMs),
    errorRate: Number((errors / Math.max(1, samples.length)).toFixed(5)),
    requests: samples.length,
    requestsPerSec: Number((samples.length / (elapsedMs / 1000)).toFixed(1)),
    routes,
  };
};

// Runs `total` jobs with at most `concurrency` in flight.
const pool = async (
  total: number,
  concurrency: number,
  job: (i: number) => Promise<void>
) => {
  let next = 0;
  const worker = async (): Promise<void> => {
    const i = next;
    next += 1;
    if (i >= total) {
      return;
    }
    await job(i);
    return worker();
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, total) }, worker)
  );
};

const timed = async (
  samples: Sample[],
  route: string,
  call: () => Promise<Res>
) => {
  const t = performance.now();
  try {
    const res = await call();
    samples.push({ ms: performance.now() - t, route, status: res.status });
    return res;
  } catch {
    samples.push({ ms: performance.now() - t, route, status: 0 });
    return null;
  }
};

const orderBody = (i: number, startDay: number) => {
  const kit = kitNames[i % kitNames.length] ?? "1br";
  return {
    city: "Searcy",
    contactPhone: "501-555-0100",
    deliveryAddress: `${100 + (i % 900)} Bench Lane`,
    deliveryWindow: "10-12",
    kit,
    startDate: future(startDay),
    weeks: 1 + (i % 3),
  };
};

const setInventory = async (totes: number, dollies: number) => {
  for (const [sku, total] of [
    ["tote", totes],
    ["dolly", dollies],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop
    const res = await w.request(admin, "PATCH", `/api/admin/inventory/${sku}`, {
      total,
    });
    if (res.status !== 200) {
      throw new Error(`inventory ${sku}=${total} failed: ${res.status}`);
    }
  }
};

const all = async <T>(sql: string, ...args: unknown[]) => {
  const res = await w.db
    .prepare(sql)
    .bind(...args)
    .all<T>();
  return res.results;
};

// Independent check: recompute per-day use from raw rows in JS and compare with inventory,
// using the API's hold rule: booked orders hold [start_date, end_date); delivered orders and the
// missing units of short returns with an open issue hold from start_date onward. With a window,
// only days in [from, to) are checked; /admin/health (next 90 days) is only compared without one.
const verifyNoOverbooking = async (window?: { from: string; to: string }) => {
  const rows = await all<{
    s: string;
    e: string;
    t: number;
    d: number;
    open: number;
  }>(
    `SELECT start_date AS s,end_date AS e,totes AS t,dollies AS d,status='delivered' AS open FROM rental_orders WHERE status IN ('booked','delivered')
 UNION ALL SELECT o.start_date,o.end_date,o.totes-o.returned_totes,o.dollies-o.returned_dollies,1 FROM rental_orders o
 JOIN rental_order_issues i ON i.order_id=o.id AND i.reporter_id='system' AND i.status='open' WHERE o.status='picked_up'`
  );
  const inv = await all<{ sku: string; total: number | null }>(
    "SELECT sku,total FROM inventory"
  );
  const totes = inv.find((r) => r.sku === "tote")?.total ?? 0;
  const dollies = inv.find((r) => r.sku === "dolly")?.total ?? 0;
  let last = window?.to ?? "";
  for (const r of rows) {
    last = r.e > last ? r.e : last;
  }
  const perDay = new Map<string, { t: number; d: number }>();
  for (const r of rows) {
    const end = new Date(`${r.open ? last : r.e}T00:00:00Z`);
    for (
      let d = new Date(`${r.s}T00:00:00Z`);
      d < end;
      d = new Date(d.getTime() + 86_400_000)
    ) {
      const day = d.toISOString().slice(0, 10);
      const u = perDay.get(day) ?? { d: 0, t: 0 };
      perDay.set(day, { d: u.d + r.d, t: u.t + r.t });
    }
  }
  const days = [...perDay].filter(
    ([day]) => !window || (day >= window.from && day < window.to)
  );
  const over = days.filter(([, u]) => u.t > totes || u.d > dollies);
  const peak = { d: 0, t: 0 };
  for (const [, u] of days) {
    peak.d = Math.max(peak.d, u.d);
    peak.t = Math.max(peak.t, u.t);
  }
  const result = {
    independentOverbookedDays: over.length,
    inventory: { dollies, totes },
    liveOrders: rows.length,
    peakUse: peak,
    window: window ?? "all days",
  };
  if (window) {
    return result;
  }
  const health = await w.request(admin, "GET", "/api/admin/health");
  if (health.status !== 200) {
    throw new Error(`health failed: ${health.status}`);
  }
  const { overbookedDays } = health.body as { overbookedDays: number };
  return { ...result, healthOverbookedDaysNext90: overbookedDays };
};

const count = async (sql: string, ...args: unknown[]) => {
  const [row] = await all<{ n: number }>(sql, ...args);
  return row?.n ?? 0;
};

const report: Record<string, unknown> = {
  env: {
    bun: Bun.version,
    cpus: navigator.hardwareConcurrency,
    platform: `${process.platform}-${process.arch}`,
    runtime: "workerd via Miniflare 5, local D1 (SQLite)",
  },
  startedAt: new Date().toISOString(),
};
const log = (phase: string, value: unknown) => {
  report[phase] = value;
  console.log(`\n== ${phase}\n${JSON.stringify(value, null, 1)}`);
};

// Phases run in try/finally so a failure still writes the partial report and stops workerd.
try {
  // History: past, returned orders so list and capacity queries run against a realistic table.
  const t0 = performance.now();
  await w.db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<?1-1)
 INSERT INTO rental_orders(id,user_id,email,kit,weeks,totes,dollies,city,start_date,end_date,delivery_window,
 delivery_address,contact_phone,subtotal_cents,status,returned_totes,returned_dollies)
 SELECT 'hist-'||i,'u-'||(i%2000),'seed@example.test','1br',1,10,1,'Searcy',date('now','-'||(30+i%1000)||' days'),
 date('now','-'||(23+i%1000)||' days'),'10-12','Seed','501-555-0100',6900,
 CASE WHEN i%7=0 THEN 'cancelled' ELSE 'picked_up' END,20,1 FROM n`
    )
    .bind(SEEDED_HISTORY)
    .run();
  await w.db.prepare("DELETE FROM audit_events").run();
  log("seed", {
    historyOrders: SEEDED_HISTORY,
    ms: Math.round(performance.now() - t0),
  });

  // A: customer sessions (availability -> quote -> create -> list) with roomy inventory.
  await setInventory(100_000, 100_000);
  const session = async (samples: Sample[], i: number, prefix: string) => {
    const user = customer(`u-${i % 2000}`);
    const startDay = 5 + (i % 360);
    const body = orderBody(i, startDay);
    await timed(samples, "GET /availability", () =>
      w.request(
        user,
        "GET",
        `/api/availability?start=${body.startDate}&weeks=${body.weeks}`
      )
    );
    await timed(samples, "POST /quote", () =>
      w.request(user, "POST", "/api/quote", {
        city: body.city,
        kit: body.kit,
        weeks: body.weeks,
      })
    );
    await timed(samples, "POST /orders", () =>
      w.request(user, "POST", "/api/orders", body, {
        "Idempotency-Key": key(prefix, i),
      })
    );
    if (i % 4 === 0) {
      await timed(samples, "GET /orders", () =>
        w.request(user, "GET", "/api/orders?limit=20")
      );
    }
  };
  const sweep: Record<string, unknown> = {};
  for (const concurrency of [1, 8, 32, 64]) {
    const samples: Sample[] = [];
    const t = performance.now();
    // oxlint-disable-next-line no-await-in-loop
    await pool(SWEEP_ORDERS, concurrency, (i) =>
      session(samples, i, `sweep${concurrency}`)
    );
    sweep[`c${concurrency}`] = summarize(samples, performance.now() - t);
  }
  log("A_sweep", { ordersPerLevel: SWEEP_ORDERS, levels: sweep });

  const mainSamples: Sample[] = [];
  const growth: {
    ordersBefore: number;
    createP50: number;
    createP95: number;
  }[] = [];
  const tMain = performance.now();
  const chunk = Math.ceil(MAIN_ORDERS / 5);
  for (let part = 0; part < 5; part += 1) {
    const before = mainSamples.length;
    // oxlint-disable-next-line no-await-in-loop
    await pool(
      Math.max(0, Math.min(chunk, MAIN_ORDERS - part * chunk)),
      32,
      (i) => session(mainSamples, part * chunk + i, "main")
    );
    const creates = mainSamples
      .slice(before)
      .filter((s) => s.route === "POST /orders")
      .map((s) => s.ms)
      .toSorted((a, b) => a - b);
    growth.push({
      createP50: percentile(creates, 0.5),
      createP95: percentile(creates, 0.95),
      ordersBefore: part * chunk,
    });
  }
  log("A_main", {
    concurrency: 32,
    orders: MAIN_ORDERS,
    ...summarize(mainSamples, performance.now() - tMain),
    createLatencyAsBookingsGrow: growth,
    integrity: await verifyNoOverbooking(),
  });

  // B: contention. Real fleet (100 totes, 12 dollies), 10 hot dates far out, 64 in flight.
  await setInventory(100, 12);
  const hot: Sample[] = [];
  const tHot = performance.now();
  await pool(HOT_ATTEMPTS, 64, async (i) => {
    await timed(hot, "POST /orders (hot)", () =>
      w.request(
        customer(`h-${i % 500}`),
        "POST",
        "/api/orders",
        orderBody(i, 500 + (i % 10) * 2),
        {
          "Idempotency-Key": key("hot", i),
        }
      )
    );
  });
  const hotCodes = summarize(hot, performance.now() - tHot);
  log("B_contention", {
    attempts: HOT_ATTEMPTS,
    concurrency: 64,
    hotDates: 10,
    ...hotCodes,
    // Earlier phases booked past 100 totes on purpose; the hot dates start after them.
    integrity: await verifyNoOverbooking({
      from: future(500),
      to: future(540),
    }),
  });

  // C: injected D1 faults on writes (half before commit, half after the commit with the reply lost),
  // with client retries on the same Idempotency-Key. Each rate uses its own keys.
  await setInventory(100_000, 100_000);
  const faultRuns: Record<string, unknown> = {};
  for (const rate of FAULT_RATES) {
    const prefix = `fault${Math.round(rate * 100)}`;
    const faulted: Sample[] = [];
    const outcome = {
      clientRetries: 0,
      exhausted: 0,
      finalCodes: {} as Record<string, number>,
    };
    const tFault = performance.now();
    // oxlint-disable-next-line no-await-in-loop
    await pool(FAULT_ORDERS, 32, async (i) => {
      const user: User = customer(`f-${i % 500}`);
      const attempt = async (n: number): Promise<number> => {
        const res = await timed(faulted, "POST /orders (faults)", () =>
          w.request(user, "POST", "/api/orders", orderBody(i, 5 + (i % 300)), {
            "Idempotency-Key": key(prefix, i),
            "x-fault-mode": "mixed",
            "x-fault-rate": String(rate),
          })
        );
        const status = res?.status ?? 0;
        if ((status === 0 || status >= 500) && n < MAX_CLIENT_TRIES) {
          outcome.clientRetries += 1;
          await Bun.sleep(5 * 2 ** n);
          return attempt(n + 1);
        }
        return status;
      };
      const final = await attempt(1);
      outcome.finalCodes[final] = (outcome.finalCodes[final] ?? 0) + 1;
      if (final === 0 || final >= 500) {
        outcome.exhausted += 1;
      }
    });
    faultRuns[`rate${rate}`] = {
      keys: FAULT_ORDERS,
      ...summarize(faulted, performance.now() - tFault),
      ...outcome,
      // One order per key is the exactly-once check (the unique index rules out two per key).
      // oxlint-disable-next-line no-await-in-loop
      ordersCreated: await count(
        "SELECT COUNT(*) AS n FROM rental_orders WHERE idempotency_key LIKE ?1||'-%'",
        prefix
      ),
    };
  }
  log("C_faults", faultRuns);

  // D: lifecycle on main-run orders: deliver, pick up (10% short), cancel, each sent twice.
  const booked = await all<{ id: string }>(
    "SELECT id FROM rental_orders WHERE idempotency_key LIKE 'main-%' AND status='booked' ORDER BY id LIMIT 3000"
  );
  const ids = booked.map((r) => r.id);
  const life: Sample[] = [];
  const tLife = performance.now();
  await pool(ids.length, 32, async (i) => {
    const id = ids[i] ?? "";
    if (i % 3 === 2) {
      for (let k = 0; k < 2; k += 1) {
        // oxlint-disable-next-line no-await-in-loop
        await timed(life, "PATCH cancel", () =>
          w.request(admin, "PATCH", `/api/orders/${id}`, {
            action: "cancel",
            reason: "bench cancel",
          })
        );
      }
      return;
    }
    for (let k = 0; k < 2; k += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await timed(life, "PATCH deliver", () =>
        w.request(admin, "PATCH", `/api/orders/${id}`, {
          action: "advance",
          expectedStatus: "booked",
        })
      );
    }
    const short = i % 10 === 0;
    for (let k = 0; k < 2; k += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await timed(life, "PATCH pickup", () =>
        w.request(admin, "PATCH", `/api/orders/${id}`, {
          action: "advance",
          expectedStatus: "delivered",
          ...(short ? { returnedTotes: 0 } : {}),
        })
      );
    }
  });
  const reconcileRes = await w.request(admin, "POST", "/api/admin/reconcile");
  log("D_lifecycle", {
    orders: ids.length,
    ...summarize(life, performance.now() - tLife),
    shortfallIssues: await count(
      "SELECT COUNT(*) AS n FROM rental_order_issues WHERE reporter_id='system' AND status='open'"
    ),
    expectedShortfalls: ids.filter((_, i) => i % 3 !== 2 && i % 10 === 0)
      .length,
    reconcileRepaired: (
      reconcileRes.body as { repairedShortfallIssues: number }
    ).repairedShortfallIssues,
    auditRows: await count("SELECT COUNT(*) AS n FROM audit_events"),
    integrity: await verifyNoOverbooking(),
  });

  // Query plans for the hot paths, to confirm indexes are used.
  const plan = async (sql: string, ...args: unknown[]) => {
    const steps = await all<{ detail: string }>(
      `EXPLAIN QUERY PLAN ${sql}`,
      ...args
    );
    return steps.map((r) => r.detail);
  };
  log("plans", {
    listByUser: await plan(
      "SELECT id FROM rental_orders WHERE user_id=?1 ORDER BY created_at DESC LIMIT 20",
      "u-1"
    ),
    shortfallScan: await plan(
      "SELECT id FROM rental_orders WHERE status='picked_up' AND (returned_totes<totes OR returned_dollies<dollies)"
    ),
    liveBooked: await plan(
      "SELECT id FROM rental_orders WHERE status='booked' AND start_date>date(?1,'-21 days') AND start_date<date(?1,'+21 days')",
      future(0)
    ),
  });
} catch (error) {
  report.failed = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`\nraw output: ${OUT}`);
  await w.dispose();
}
