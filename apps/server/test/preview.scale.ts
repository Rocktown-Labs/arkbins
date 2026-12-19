// 10k-order synthetic scale run against the isolated auth PREVIEW D1 (never production).
// Approved by the owner after confirming Workers Paid. Synthetic @example.invalid users only;
// passwords come from the macOS Keychain and are never printed. Always restores inventory and
// cancels every booking it made, even on failure.
// Phases:
//   A throughput: fleet raised to 100k, 10,000 customer sessions (availability + create), far-future dates.
//   B replays: 200 resends with used keys must replay (200), never duplicate.
//   C cleanup: cancel all A bookings (10,000 PATCH).
//   D contention: real fleet restored, 1,000 attempts on 10 overlapping hot dates at concurrency 32,
//     then an independent per-day recount of every live booking against the fleet.
// Usage: bun test/preview.scale.ts <server-url> <web-origin> <out.json>
import { writeFileSync } from "node:fs";

const [server, origin, out] = process.argv.slice(2);
if (!(server && origin && out)) {
  throw new Error(
    "Usage: preview.scale.ts <server-url> <web-origin> <out.json>"
  );
}
if (!/-auth\.[\w-]+\.workers\.dev$/u.test(new URL(server).host)) {
  throw new Error("Refusing: target is not the auth preview");
}
const ORDERS = 10_000;
const CONCURRENCY = 16;
const HOT_ATTEMPTS = 1000;
const HOT_CONCURRENCY = 32;
const MAX_BOOKING_POSTS = ORDERS + 200 + HOT_ATTEMPTS;
const CUSTOMER = "qa-customer-orders@example.invalid";
const ADMIN = "qa-admin-orders@example.invalid";
const kits = ["1br", "2br", "3br", "4br"] as const;
const DAY_MS = 86_400_000;
const runId = Date.now().toString(36);

const secret = (account: string) => {
  const r = Bun.spawnSync([
    "security",
    "find-generic-password",
    "-s",
    "arkbins-qa-test-accounts",
    "-a",
    account,
    "-w",
  ]);
  if (r.exitCode !== 0) {
    throw new Error(`No keychain entry for ${account.split("@")[0]}`);
  }
  return r.stdout.toString().trim();
};
const signIn = async (email: string) => {
  const res = await fetch(new URL("/api/auth/sign-in/email", server), {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ email, password: secret(email) }),
  });
  if (!res.ok) {
    throw new Error(
      `Sign-in failed (${res.status}) for ${email.split("@")[0]}`
    );
  }
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
};

interface Sample {
  route: string;
  status: number;
  ms: number;
}
const samples: Sample[] = [];
const call = async (
  cookie: string,
  method: string,
  path: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {}
) => {
  const t0 = performance.now();
  let status = 0;
  let json: unknown = null;
  try {
    const res = await fetch(new URL(path, server), {
      method,
      headers: {
        Cookie: cookie,
        Origin: origin,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    ({ status } = res);
    const text = await res.text();
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  } catch {
    // Network failure: recorded as status -1.
    status = -1;
  }
  samples.push({ route, status, ms: performance.now() - t0 });
  // A network failure has no body; callers read fields off an empty object instead of null.
  return { status, body: (json ?? {}) as Record<string, unknown> };
};

const pool = async <T>(
  items: T[],
  size: number,
  worker: (item: T) => Promise<void>
) => {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      // oxlint-disable-next-line no-await-in-loop
      await worker(item);
    }
  };
  // Drain every worker before rethrowing, so cleanup never races requests still in flight.
  const results = await Promise.allSettled(Array.from({ length: size }, run));
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") {
    throw failed.reason;
  }
};
const pct = (xs: number[], p: number) => {
  const s = xs.toSorted((a, b) => a - b);
  return s.length
    ? Math.round(
        s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10
      ) / 10
    : null;
};
const stats = (xs: Sample[]) => {
  const codes: Record<number, number> = {};
  for (const x of xs) {
    codes[x.status] = (codes[x.status] ?? 0) + 1;
  }
  const ms = xs.map((x) => x.ms);
  return {
    count: xs.length,
    codes,
    p50: pct(ms, 50),
    p95: pct(ms, 95),
    p99: pct(ms, 99),
    max: pct(ms, 100),
  };
};
const summarize = (from = 0) => {
  const routes: Record<string, ReturnType<typeof stats>> = {};
  for (const [route, xs] of Map.groupBy(samples.slice(from), (s) => s.route)) {
    routes[route] = stats(xs);
  }
  return routes;
};
const phase = async (name: string, work: () => Promise<void>) => {
  const from = samples.length;
  const t0 = performance.now();
  await work();
  const elapsedMs = Math.round(performance.now() - t0);
  const xs = samples.slice(from);
  const result = {
    elapsedMs,
    requests: xs.length,
    requestsPerSec:
      elapsedMs > 0 ? Math.round((xs.length / elapsedMs) * 10_000) / 10 : null,
    errors5xxOrNetwork: xs.filter((s) => s.status >= 500 || s.status < 0)
      .length,
    routes: summarize(from),
  };
  console.log(`== ${name}`, JSON.stringify(result));
  return result;
};

const dayFrom = (offset: number) =>
  new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const booking = (i: number, startDate: string) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: "100 Synthetic Test Lane, Searcy",
  deliveryWindow: "10-12",
  kit: kits[i % kits.length],
  startDate,
  weeks: ((i % 3) + 1) as 1 | 2 | 3,
  notes: `preview-scale ${runId}`,
});
const key = (prefix: string, i: number) =>
  `ps-${runId}-${prefix}-${String(i).padStart(5, "0")}`;
const spreadDate = (i: number) => dayFrom(200 + (i % 360));

const report: Record<string, unknown> = {
  target: server,
  runId,
  caps: {
    orders: ORDERS,
    concurrency: CONCURRENCY,
    hotAttempts: HOT_ATTEMPTS,
    hotConcurrency: HOT_CONCURRENCY,
  },
  startedAt: new Date().toISOString(),
};
const created = new Set<string>();
let bookingPosts = 0;
const post = async (
  cookie: string,
  route: string,
  i: number,
  startDate: string,
  k: string
) => {
  if (bookingPosts >= MAX_BOOKING_POSTS) {
    throw new Error("Booking cap reached");
  }
  bookingPosts += 1;
  const r = await call(
    cookie,
    "POST",
    "/api/orders",
    route,
    booking(i, startDate),
    { "Idempotency-Key": k }
  );
  if ((r.status === 201 || r.status === 200) && typeof r.body.id === "string") {
    created.add(r.body.id);
  }
  return r;
};
const cancelAll = async (admin: string, route: string) => {
  const ids = [...created];
  await pool(ids, CONCURRENCY, async (id) => {
    const r = await call(admin, "PATCH", `/api/orders/${id}`, route, {
      action: "cancel",
      reason: "preview scale cleanup",
    });
    if (r.status === 200 || r.status === 409) {
      created.delete(id);
    }
  });
};
const setTotal = async (admin: string, sku: string, total: number) => {
  const r = await call(
    admin,
    "PATCH",
    `/api/admin/inventory/${sku}`,
    "PATCH /admin/inventory",
    { total }
  );
  if (r.status !== 200) {
    throw new Error(`Inventory ${sku} -> ${total} failed: ${r.status}`);
  }
  return r.body;
};

const customer = await signIn(CUSTOMER);
const admin = await signIn(ADMIN);
const inv = await call(
  admin,
  "GET",
  "/api/admin/inventory",
  "GET /admin/inventory"
);
const items = (inv.body.items ?? []) as { sku: string; total: number | null }[];
const fleet = Object.fromEntries(items.map((x) => [x.sku, x.total]));
if (typeof fleet.tote !== "number" || typeof fleet.dolly !== "number") {
  throw new TypeError("Could not read inventory");
}
report.fleetBefore = fleet;
const healthBefore = await call(
  admin,
  "GET",
  "/api/admin/health",
  "GET /admin/health"
);
report.healthBefore = healthBefore.body;

try {
  // A: throughput with the fleet raised so every booking fits.
  await setTotal(admin, "tote", 100_000);
  await setTotal(admin, "dolly", 100_000);
  const growth: {
    ordersBefore: number;
    createP50: number | null;
    createP95: number | null;
  }[] = [];
  report.A_throughput = await phase("A throughput", async () => {
    const chunk = ORDERS / 5;
    for (let part = 0; part < 5; part += 1) {
      const from = samples.length;
      // oxlint-disable-next-line no-await-in-loop
      await pool(
        Array.from({ length: chunk }, (_, j) => part * chunk + j),
        CONCURRENCY,
        async (i) => {
          const date = spreadDate(i);
          const weeks = (i % 3) + 1;
          await call(
            customer,
            "GET",
            `/api/availability?start=${date}&weeks=${weeks}`,
            "GET /availability"
          );
          await post(customer, "POST /orders", i, date, key("s", i));
        }
      );
      const creates = samples
        .slice(from)
        .filter((s) => s.route === "POST /orders");
      const st = stats(creates);
      growth.push({
        ordersBefore: part * chunk,
        createP50: st.p50,
        createP95: st.p95,
      });
      console.log(
        `  chunk ${part + 1}/5 created=${created.size} p50=${st.p50}`
      );
    }
  });
  report.createLatencyAsBookingsGrow = growth;
  report.ordersCreatedA = created.size;

  // B: replays with used keys.
  const replayCodes: number[] = [];
  report.B_replays = await phase("B replays", async () => {
    await pool(
      Array.from({ length: 200 }, (_, j) => j * 50),
      CONCURRENCY,
      async (i) => {
        const r = await post(
          customer,
          "POST /orders (replay)",
          i,
          spreadDate(i),
          key("s", i)
        );
        replayCodes.push(r.status);
      }
    );
  });
  report.ordersAfterReplays = created.size;
  report.replayCodes = Object.fromEntries(
    Map.groupBy(replayCodes, (s) => s)
      .entries()
      .toArray()
      .map(([s, xs]) => [s, xs.length])
  );

  // C: cancel every A booking.
  report.C_cleanup = await phase("C cleanup cancels", async () => {
    await cancelAll(admin, "PATCH cancel");
  });
  report.leftAfterCleanup = created.size;

  // D: contention on the real fleet.
  await setTotal(admin, "tote", fleet.tote);
  await setTotal(admin, "dolly", fleet.dolly);
  const leftBeforeD = new Set(created);
  const hotDates = Array.from({ length: 10 }, (_, d) => dayFrom(620 + d * 2));
  report.D_contention = await phase("D contention", async () => {
    await pool(
      Array.from({ length: HOT_ATTEMPTS }, (_, i) => i),
      HOT_CONCURRENCY,
      async (i) => {
        await post(
          customer,
          "POST /orders (hot)",
          i,
          hotDates[i % hotDates.length],
          key("h", i)
        );
      }
    );
  });
  // Independent recount: read every live booking back and rebuild daily use.
  const live: {
    startDate: string;
    endDate: string;
    totes: number;
    dollies: number;
    status: string;
  }[] = [];
  let recountFailures = 0;
  await pool([...created], CONCURRENCY, async (id) => {
    const o = await call(
      admin,
      "GET",
      `/api/orders/${id}`,
      "GET /orders/:id (recount)"
    );
    const row = o.body as unknown as (typeof live)[number];
    if (
      o.status !== 200 ||
      Number.isNaN(Date.parse(row.startDate)) ||
      Number.isNaN(Date.parse(row.endDate)) ||
      !Number.isInteger(row.totes) ||
      !Number.isInteger(row.dollies)
    ) {
      recountFailures += 1;
      return;
    }
    live.push(row);
  });
  const use = new Map<string, { t: number; d: number }>();
  for (const o of live.filter((x) => x.status === "booked")) {
    for (
      let t = Date.parse(o.startDate);
      t < Date.parse(o.endDate);
      t += DAY_MS
    ) {
      const day = new Date(t).toISOString().slice(0, 10);
      const u = use.get(day) ?? { t: 0, d: 0 };
      u.t += o.totes;
      u.d += o.dollies;
      use.set(day, u);
    }
  }
  const peak = { t: 0, d: 0 };
  for (const u of use.values()) {
    peak.t = Math.max(peak.t, u.t);
    peak.d = Math.max(peak.d, u.d);
  }
  report.D_integrity = {
    hotBookings: [...created].filter((id) => !leftBeforeD.has(id)).length,
    recountFailures,
    peakTotes: peak.t,
    peakDollies: peak.d,
    fleet,
    overbookedDays: [...use.values()].filter(
      (u) => u.t > fleet.tote || u.d > fleet.dolly
    ).length,
  };
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
} finally {
  // Each restore step runs even if an earlier one fails, and the report is always written.
  const restore = async (label: string, step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (error) {
      report[`restoreFailed:${label}`] =
        error instanceof Error ? error.message : String(error);
    }
  };
  await restore("cancel", () => cancelAll(admin, "PATCH cancel (final)"));
  await restore("tote", () => setTotal(admin, "tote", fleet.tote));
  await restore("dolly", () => setTotal(admin, "dolly", fleet.dolly));
  report.leftUncancelled = created.size;
  const invAfter = await call(
    admin,
    "GET",
    "/api/admin/inventory",
    "GET /admin/inventory"
  );
  report.fleetAfter = invAfter.body.items ?? null;
  const healthAfter = await call(
    admin,
    "GET",
    "/api/admin/health",
    "GET /admin/health"
  );
  report.healthAfter = healthAfter.body;
  report.bookingPosts = bookingPosts;
  report.requests = samples.length;
  report.errors5xxOrNetwork = samples.filter(
    (s) => s.status >= 500 || s.status < 0
  ).length;
  report.routes = summarize();
  report.finishedAt = new Date().toISOString();
  const integrity = report.D_integrity as
    | { overbookedDays: number; recountFailures: number }
    | undefined;
  report.passed =
    report.failure === undefined &&
    created.size === 0 &&
    integrity?.overbookedDays === 0 &&
    integrity.recountFailures === 0 &&
    !Object.keys(report).some((k) => k.startsWith("restoreFailed:"));
  if (!report.passed) {
    process.exitCode = 1;
  }
  writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`);
  console.log(JSON.stringify({ ...report, routes: undefined }, null, 1));
}
