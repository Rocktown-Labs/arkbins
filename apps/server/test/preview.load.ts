// Capped synthetic load against the isolated auth PREVIEW (never production).
// Hard caps: at most 300 booking POSTs, concurrency 8. Books far-future dates, then cancels
// everything it booked so the preview fleet is left as it was. Synthetic @example.invalid users only.
// Passwords come from the macOS Keychain and are never printed.
// Usage: bun test/preview.load.ts <server-url> <web-origin> <out.json>
import { writeFileSync } from "node:fs";

const [server, origin, out] = process.argv.slice(2);
if (!(server && origin && out)) {
  throw new Error(
    "Usage: preview.load.ts <server-url> <web-origin> <out.json>"
  );
}
if (!/-auth\.[\w-]+\.workers\.dev$/u.test(new URL(server).host)) {
  throw new Error("Refusing: target is not the auth preview");
}
const MAX_BOOKINGS = 300;
const CONCURRENCY = 8;
const SPREAD = 250;
const HOT = 30;
const REPLAYS = MAX_BOOKINGS - SPREAD - HOT;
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
  requestId: string | null;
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
  const ms = performance.now() - t0;
  const text = await res.text();
  samples.push({
    route,
    status: res.status,
    ms,
    requestId: res.headers.get("x-request-id"),
  });
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return {
    status: res.status,
    body: json as Record<string, unknown>,
    headers: res.headers,
  };
};

const pool = async <T>(items: T[], worker: (item: T) => Promise<void>) => {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      // oxlint-disable-next-line no-await-in-loop
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, run));
};

const pct = (xs: number[], p: number) => {
  const s = xs.toSorted((a, b) => a - b);
  return s.length
    ? Math.round(
        s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10
      ) / 10
    : null;
};
const summarize = () => {
  const routes: Record<
    string,
    {
      count: number;
      codes: Record<number, number>;
      p50: number | null;
      p95: number | null;
      p99: number | null;
    }
  > = {};
  const byRoute = Map.groupBy(samples, (s) => s.route);
  for (const [route, xs] of byRoute) {
    const codes: Record<number, number> = {};
    for (const x of xs) {
      codes[x.status] = (codes[x.status] ?? 0) + 1;
    }
    const ms = xs.map((x) => x.ms);
    routes[route] = {
      count: xs.length,
      codes,
      p50: pct(ms, 50),
      p95: pct(ms, 95),
      p99: pct(ms, 99),
    };
  }
  return routes;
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
  notes: `preview-load ${runId}`,
});
const key = (prefix: string, i: number) =>
  `pl-${runId}-${prefix}-${String(i).padStart(4, "0")}`;

const report: Record<string, unknown> = {
  target: server,
  runId,
  caps: { maxBookings: MAX_BOOKINGS, concurrency: CONCURRENCY },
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
  if (bookingPosts >= MAX_BOOKINGS) {
    throw new Error("Booking cap reached");
  }
  bookingPosts += 1;
  const r = await call(
    cookie,
    "POST",
    "/api/orders",
    route,
    booking(i, startDate),
    {
      "Idempotency-Key": k,
    }
  );
  if ((r.status === 201 || r.status === 200) && typeof r.body.id === "string") {
    created.add(r.body.id);
  }
  return r;
};

const customer = await signIn(CUSTOMER);
const admin = await signIn(ADMIN);
try {
  const before = await call(
    admin,
    "GET",
    "/api/admin/health",
    "GET /admin/health"
  );
  report.healthBefore = before.body;
  const t0 = performance.now();

  // 1. Spread: 250 bookings over days 200..560 (far future, clear of real bookings).
  await pool(
    Array.from({ length: SPREAD }, (_, i) => i),
    async (i) => {
      await post(
        customer,
        "POST /orders (spread)",
        i,
        dayFrom(200 + ((i * 3) % 360)),
        key("s", i)
      );
    }
  );
  // 2. Hot date: 30 attempts at one date; the real fleet (100 totes) fits only a few.
  const hot = dayFrom(600);
  await pool(
    Array.from({ length: HOT }, (_, i) => i),
    async (i) => {
      await post(customer, "POST /orders (hot)", i, hot, key("h", i));
    }
  );
  // 3. Replays: resend 20 spread bookings with the same key; each must replay (200), not duplicate.
  const replays: number[] = [];
  await pool(
    Array.from({ length: REPLAYS }, (_, i) => i),
    async (i) => {
      const r = await post(
        customer,
        "POST /orders (replay)",
        i,
        dayFrom(200 + ((i * 3) % 360)),
        key("s", i)
      );
      replays.push(r.status);
    }
  );
  report.loadElapsedMs = Math.round(performance.now() - t0);
  report.bookingPosts = bookingPosts;
  report.replayStatuses = Map.groupBy(replays, (s) => s)
    .entries()
    .toArray()
    .map(([s, xs]) => [s, xs.length]);

  const mine = await call(
    customer,
    "GET",
    "/api/orders?limit=100",
    "GET /orders"
  );
  report.listedFirstPage = Array.isArray(mine.body)
    ? mine.body.length
    : mine.status;

  // 4. Admin issue journey on one booked order: customer reports, admin lists, resolves, audit shows it.
  const [first] = created;
  const issueKey = key("i", 0);
  const issueBody = {
    category: "damaged_tote",
    description: "Synthetic preview check: cracked lid",
  };
  const issue = await call(
    customer,
    "POST",
    `/api/orders/${first}/issues`,
    "POST /orders/:id/issues",
    issueBody,
    { "Idempotency-Key": issueKey }
  );
  const issueReplay = await call(
    customer,
    "POST",
    `/api/orders/${first}/issues`,
    "POST /orders/:id/issues",
    issueBody,
    { "Idempotency-Key": issueKey }
  );
  const queue = await call(
    admin,
    "GET",
    "/api/issues?status=open",
    "GET /issues"
  );
  const issueId = issue.body.id as string;
  const resolved = await call(
    admin,
    "PATCH",
    `/api/issues/${issueId}`,
    "PATCH /issues/:id",
    { action: "resolve", resolution: "Replaced lid (synthetic)" }
  );
  const customerResolve = await call(
    customer,
    "PATCH",
    `/api/issues/${issueId}`,
    "PATCH /issues/:id",
    { action: "reopen" }
  );
  const audit = await call(
    admin,
    "GET",
    `/api/admin/audit?entity=issue&entityId=${issueId}`,
    "GET /admin/audit"
  );
  report.issueJourney = {
    created: issue.status,
    replay: issueReplay.status,
    replayHeader: issueReplay.headers.get("idempotent-replayed"),
    inAdminQueue:
      Array.isArray(queue.body) &&
      queue.body.some((x: { id?: string }) => x.id === issueId),
    resolved: resolved.status,
    resolvedStatus: resolved.body.status,
    customerReopenBlocked: customerResolve.status,
    auditActions: Array.isArray(audit.body)
      ? audit.body.map((a: { action?: string }) => a.action)
      : audit.status,
  };

  // 5. Lifecycle: deliver and pick up 2 orders, one short by 1 tote -> automatic shortfall issue.
  const [, a, b] = created;
  const life: Record<string, number> = {};
  for (const [id, short] of [
    [a, false],
    [b, true],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop
    const d = await call(admin, "PATCH", `/api/orders/${id}`, "PATCH deliver", {
      action: "advance",
      expectedStatus: "booked",
    });
    // oxlint-disable-next-line no-await-in-loop
    const o = await call(admin, "GET", `/api/orders/${id}`, "GET /orders/:id");
    const totes = Number(o.body.totes);
    // oxlint-disable-next-line no-await-in-loop
    const p = await call(admin, "PATCH", `/api/orders/${id}`, "PATCH pickup", {
      action: "advance",
      expectedStatus: "delivered",
      returnedTotes: short ? totes - 1 : totes,
      returnedDollies: Number(o.body.dollies),
    });
    life[`${short ? "short" : "full"}Deliver`] = d.status;
    life[`${short ? "short" : "full"}Pickup`] = p.status;
    created.delete(id);
  }
  const shortIssues = await call(
    admin,
    "GET",
    `/api/orders/${b}/issues`,
    "GET /orders/:id/issues"
  );
  life.shortfallIssuesOpened = Array.isArray(shortIssues.body)
    ? shortIssues.body.length
    : -1;
  report.lifecycle = life;

  const mid = await call(
    admin,
    "GET",
    "/api/admin/health",
    "GET /admin/health"
  );
  report.healthAfterLoad = mid.body;
} finally {
  // 6. Cleanup: cancel every order this run booked, so the preview fleet is free again.
  const cancels: number[] = [];
  await pool([...created], async (id) => {
    const r = await call(
      admin,
      "PATCH",
      `/api/orders/${id}`,
      "PATCH cancel (cleanup)",
      { action: "cancel", reason: "preview load cleanup" }
    );
    cancels.push(r.status);
  });
  report.cleanupCancels = Map.groupBy(cancels, (s) => s)
    .entries()
    .toArray()
    .map(([s, xs]) => [s, xs.length]);
  const after = await call(
    admin,
    "GET",
    "/api/admin/health",
    "GET /admin/health"
  );
  report.healthAfterCleanup = after.body;
  report.routes = summarize();
  report.requests = samples.length;
  report.errors5xx = samples.filter((s) => s.status >= 500).length;
  report.finishedAt = new Date().toISOString();
  writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`);
  console.log(JSON.stringify(report, null, 1));
}
