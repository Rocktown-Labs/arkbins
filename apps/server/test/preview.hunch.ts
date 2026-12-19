// "Hunch" burst against the isolated auth PREVIEW (never production): a capped mixed rush of
// 200 orders, about 70% good and 30% problem orders, to see how the admin views cope.
// Good: bookings, deliveries, full pickups. Problem: short returns, cancel after delivery,
// capacity conflicts on one date, duplicate-key replays, missing address.
// The server refuses "delivered" before the start date, so every order that gets delivered
// starts today (server time, America/Chicago). Those overlap, and delivered orders hold totes
// until pickup, so the run raises the preview fleet for its duration. Other orders get their
// own 15-day slot far in the future. The run leaves its orders
// in place for admin screenshots. `--cleanup <report.json>` picks up delivered orders, cancels
// booked ones, resolves the run's shortfall issues and restores the fleet.
// Usage: bun test/preview.hunch.ts <server> <web-origin> <out.json> [--cleanup <report.json>]
import { readFileSync, writeFileSync } from "node:fs";

const [server, origin, out, flag, previous] = process.argv.slice(2);
const USAGE =
  "Usage: preview.hunch.ts <server> <web-origin> <out.json> [--cleanup <report.json>]";
if (!(server && origin && out)) {
  throw new Error(USAGE);
}
if (flag !== undefined && !(flag === "--cleanup" && previous)) {
  throw new Error(USAGE);
}
if (!/-auth\.[\w-]+\.workers\.dev$/u.test(new URL(server).host)) {
  throw new Error("Refusing: target is not the auth preview");
}
const MAX_ORDERS = 200;
const CONCURRENCY = 8;
const CUSTOMER = "qa-customer-orders@example.invalid";
const ADMIN = "qa-admin-orders@example.invalid";
const kits = ["1br", "2br", "3br"] as const;
const DAY_MS = 86_400_000;
const FIRST_DAY = 1000;
const SLOT_DAYS = 15;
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
  let status = -1;
  let json: Record<string, unknown> = {};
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
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { text };
    }
  } catch {
    // Network failure: recorded as status -1.
  }
  samples.push({ route, status });
  return { status, body: json };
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
  const results = await Promise.allSettled(
    Array.from({ length: CONCURRENCY }, run)
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed?.status === "rejected") {
    throw failed.reason;
  }
};
const tally = (xs: (string | number)[]) =>
  Object.fromEntries(
    Map.groupBy(xs, (x) => x)
      .entries()
      .toArray()
      .map(([x, all]) => [x, all.length])
  );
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
};
const readFleet = async (admin: string) => {
  const inv = await call(admin, "GET", "/api/admin/inventory", "inventory");
  const items = (inv.body.items ?? []) as {
    sku: string;
    total: number | null;
  }[];
  const fleet = Object.fromEntries(items.map((x) => [x.sku, x.total]));
  if (typeof fleet.tote !== "number" || typeof fleet.dolly !== "number") {
    throw new TypeError("Could not read inventory");
  }
  return { tote: fleet.tote, dolly: fleet.dolly };
};

const customer = await signIn(CUSTOMER);
const admin = await signIn(ADMIN);

const cleanup = async (file: string) => {
  const prior = JSON.parse(readFileSync(file, "utf-8")) as {
    target: string;
    runId: string;
    createdIds: string[];
    shortfallIssueIds: string[];
    fleetBefore?: { tote: number; dolly: number };
  };
  if (prior.target !== server) {
    throw new Error(`Refusing: report is for ${prior.target}, not ${server}`);
  }
  const steps: string[] = [];
  const chicagoToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
  }).format(new Date());
  await pool(prior.createdIds, async (id) => {
    const o = await call(admin, "GET", `/api/orders/${id}`, "GET order");
    if (o.body.status === "delivered") {
      const r = await call(admin, "PATCH", `/api/orders/${id}`, "pickup", {
        action: "advance",
        expectedStatus: "delivered",
        returnedTotes: o.body.totes,
        returnedDollies: o.body.dollies,
        // Synthetic late orders are closed as our delay, so no fee is recorded.
        ...(String(o.body.endDate) < chicagoToday
          ? { lateReason: "arkbins" }
          : {}),
      });
      steps.push(`pickup ${r.status}`);
    } else if (o.body.status === "booked") {
      const r = await call(admin, "PATCH", `/api/orders/${id}`, "cancel", {
        action: "cancel",
        reason: `hunch ${prior.runId} cleanup`,
      });
      steps.push(`cancel ${r.status}`);
    }
  });
  await pool(prior.shortfallIssueIds, async (id) => {
    const r = await call(admin, "PATCH", `/api/issues/${id}`, "resolve", {
      action: "resolve",
      resolution: `Synthetic hunch ${prior.runId}: closed after review`,
    });
    steps.push(`resolve ${r.status}`);
  });
  const failed = steps.filter((step) => !step.endsWith(" 200"));
  if (failed.length > 0) {
    // Orders still holding totes would go negative against the old total.
    steps.push("fleet NOT restored: cleanup steps failed");
    process.exitCode = 1;
  } else if (prior.fleetBefore) {
    await setTotal(admin, "tote", prior.fleetBefore.tote);
    await setTotal(admin, "dolly", prior.fleetBefore.dolly);
    steps.push("fleet restored");
  }
  const health = await call(admin, "GET", "/api/admin/health", "health");
  const summary = {
    runId: prior.runId,
    steps: tally(steps),
    fleetAfter: await readFleet(admin),
    healthAfterCleanup: health.body,
  };
  writeFileSync(out, `${JSON.stringify(summary, null, 1)}\n`);
  console.log(JSON.stringify(summary, null, 1));
};
if (flag === "--cleanup") {
  await cleanup(previous);
  process.exit();
}

const dayFrom = (offset: number) =>
  new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const booking = (slot: number, kit: string, startDate = slotDate(slot)) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  // Run-scoped so a rerun on the same day isn't refused by the duplicate-booking guard.
  deliveryAddress: `${100 + slot} Hunch Test Lane (${runId}), Searcy`,
  deliveryWindow: "10-12",
  kit,
  startDate,
  weeks: ((slot % 2) + 1) as 1 | 2,
  notes: `hunch ${runId} #${slot}`,
});
const slotDate = (slot: number) => dayFrom(FIRST_DAY + slot * SLOT_DAYS);
const key = (prefix: string, i: number) =>
  `hunch-${runId}-${prefix}-${String(i).padStart(3, "0")}`;

type Kind =
  | "good:booked"
  | "good:delivered"
  | "good:picked_up"
  | "problem:short_return"
  | "problem:cancel_after_delivery"
  | "problem:capacity_conflict"
  | "problem:duplicate_replay"
  | "problem:missing_address";
const counts: [Kind, number][] = [
  ["good:booked", 70],
  ["good:delivered", 40],
  ["good:picked_up", 30],
  ["problem:short_return", 12],
  ["problem:cancel_after_delivery", 12],
  ["problem:duplicate_replay", 6],
  ["problem:missing_address", 10],
  ["problem:capacity_conflict", 20],
];
const plan = counts.flatMap(([kind, n]) =>
  Array.from({ length: n }, () => kind)
);
if (plan.length !== MAX_ORDERS) {
  throw new Error(`Plan has ${plan.length} orders, cap is ${MAX_ORDERS}`);
}
const serverToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
}).format(new Date());
const DELIVERED_KINDS = new Set<Kind>([
  "good:delivered",
  "good:picked_up",
  "problem:short_return",
  "problem:cancel_after_delivery",
]);
const KIT_UNITS: Record<string, { totes: number; dollies: number }> = {
  "1br": { totes: 10, dollies: 1 },
  "2br": { totes: 20, dollies: 2 },
  "3br": { totes: 40, dollies: 4 },
  "4br": { totes: 80, dollies: 8 },
};
const HOT_HEADROOM_TOTES = 160;
const rush = plan
  .filter((kind) => kind !== "problem:capacity_conflict")
  .map((kind, slot) => ({ kind, slot, sort: (slot * 7919) % MAX_ORDERS }))
  .toSorted((a, b) => a.sort - b.sort);
// After every slot, so only the held deliveries and the hot orders compete for it.
const hotSlot = rush.length + 1;

interface Outcome {
  kind: Kind;
  steps: Record<string, number>;
  outcome: string;
}
const outcomes: Outcome[] = [];
const createdIds = new Set<string>();
const shortfallIssueIds: string[] = [];

const advance = (
  id: string,
  from: string,
  extra: Record<string, unknown> = {}
) =>
  call(admin, "PATCH", `/api/orders/${id}`, `PATCH advance from ${from}`, {
    action: "advance",
    expectedStatus: from,
    ...extra,
  });
const create = async (
  route: string,
  body: Record<string, unknown>,
  k: string
) => {
  const r = await call(customer, "POST", "/api/orders", route, body, {
    "Idempotency-Key": k,
  });
  const id = typeof r.body.id === "string" ? r.body.id : null;
  if (id) {
    createdIds.add(id);
  }
  return { ...r, id };
};
const kitFor = (kind: Kind, slot: number) =>
  kind === "good:delivered" || kind === "problem:cancel_after_delivery"
    ? "1br"
    : kits[slot % kits.length];

const pickUp = async (kind: Kind, slot: number, id: string, o: Outcome) => {
  const order = await call(admin, "GET", `/api/orders/${id}`, "GET order");
  const short = kind === "problem:short_return" ? 1 + (slot % 3) : 0;
  const picked = await advance(id, "delivered", {
    returnedTotes: Number(order.body.totes) - short,
    returnedDollies: Number(order.body.dollies),
  });
  o.steps.pickup = picked.status;
  if (picked.status !== 200) {
    return `pickup failed ${picked.status}`;
  }
  if (short === 0) {
    return "picked up in full";
  }
  const issues = await call(
    admin,
    "GET",
    `/api/orders/${id}/issues`,
    "GET /orders/:id/issues"
  );
  const list = Array.isArray(issues.body)
    ? (issues.body as { id: string }[])
    : [];
  shortfallIssueIds.push(...list.map((x) => x.id));
  return list.length === 1
    ? `short ${short}: shortfall issue opened`
    : `short ${short}: ${list.length} issues (want 1)`;
};
const fulfil = async (kind: Kind, slot: number, id: string, o: Outcome) => {
  const delivered = await advance(id, "booked");
  o.steps.deliver = delivered.status;
  if (delivered.status !== 200) {
    return `deliver failed ${delivered.status}`;
  }
  if (kind === "good:delivered") {
    return "delivered";
  }
  if (kind === "problem:cancel_after_delivery") {
    const cancel = await call(
      customer,
      "PATCH",
      `/api/orders/${id}`,
      "PATCH cancel after delivery",
      { action: "cancel", reason: "changed my mind (synthetic)" }
    );
    o.steps.cancel = cancel.status;
    return cancel.status === 409
      ? "cancel refused 409 (expected)"
      : `cancel got ${cancel.status}`;
  }
  return pickUp(kind, slot, id, o);
};
const runOne = async ({ kind, slot }: { kind: Kind; slot: number }) => {
  const o: Outcome = { kind, steps: {}, outcome: "" };
  outcomes.push(o);
  const body = booking(
    slot,
    kitFor(kind, slot),
    DELIVERED_KINDS.has(kind) ? serverToday : slotDate(slot)
  );
  if (kind === "problem:missing_address") {
    const r = await create(
      "POST /orders (no address)",
      { ...body, deliveryAddress: "" },
      key("m", slot)
    );
    o.steps.create = r.status;
    o.outcome =
      r.status === 400 ? "rejected 400 (expected)" : `create got ${r.status}`;
    return;
  }
  const k = key("o", slot);
  const made = await create("POST /orders", body, k);
  o.steps.create = made.status;
  if (!made.id) {
    o.outcome = `create failed ${made.status}`;
    return;
  }
  if (kind === "problem:duplicate_replay") {
    const replay = await create("POST /orders (replay)", body, k);
    o.steps.replay = replay.status;
    o.outcome =
      replay.status === 200 && replay.id === made.id
        ? "replayed same order (expected)"
        : `replay got ${replay.status}`;
    return;
  }
  o.outcome =
    kind === "good:booked" ? "booked" : await fulfil(kind, slot, made.id, o);
};
const runHot = async (i: number) => {
  const o: Outcome = {
    kind: "problem:capacity_conflict",
    steps: {},
    outcome: "",
  };
  outcomes.push(o);
  const r = await create(
    "POST /orders (hot)",
    // Distinct addresses: the duplicate-booking guard would refuse the same one.
    {
      ...booking(hotSlot, "4br"),
      deliveryAddress: `${i + 1} Hot Slot Way, Searcy`,
    },
    key("h", i)
  );
  o.steps.create = r.status;
  if (r.status === 201) {
    o.outcome = "got the last totes";
  } else if (r.status === 409) {
    o.outcome = "refused 409 sold out (expected)";
  } else {
    o.outcome = `create got ${r.status}`;
  }
};

// Every order that gets delivered starts today, so all of them can be out at once.
// Orders still out after the rush (delivered, or cancel refused) keep holding their kit.
const STILL_OUT = new Set<Kind>([
  "good:delivered",
  "problem:cancel_after_delivery",
]);
const todayNeeds = { totes: 0, dollies: 0 };
const stillOut = { totes: 0, dollies: 0 };
for (const { kind, slot } of rush) {
  if (DELIVERED_KINDS.has(kind)) {
    const units = KIT_UNITS[kitFor(kind, slot)];
    todayNeeds.totes += units.totes;
    todayNeeds.dollies += units.dollies;
    if (STILL_OUT.has(kind)) {
      stillOut.totes += units.totes;
      stillOut.dollies += units.dollies;
    }
  }
}

const report: Record<string, unknown> = {
  target: server,
  runId,
  caps: { maxOrders: MAX_ORDERS, concurrency: CONCURRENCY },
  startedAt: new Date().toISOString(),
};
const adminProblems: string[] = [];
try {
  const fleetBefore = await readFleet(admin);
  report.fleetBefore = fleetBefore;
  const healthBefore = await call(admin, "GET", "/api/admin/health", "health");
  report.healthBefore = healthBefore.body;
  const fleetDuringRun = {
    tote: fleetBefore.tote + todayNeeds.totes + HOT_HEADROOM_TOTES,
    dolly: fleetBefore.dolly + todayNeeds.dollies + 4,
  };
  report.fleetDuringRun = fleetDuringRun;
  await setTotal(admin, "tote", fleetDuringRun.tote);
  await setTotal(admin, "dolly", fleetDuringRun.dolly);
  const t0 = performance.now();
  await pool(rush, runOne);
  // Same headroom for the hot slot as the earlier runs, so the capacity conflict stays real.
  await setTotal(
    admin,
    "tote",
    fleetBefore.tote + stillOut.totes + HOT_HEADROOM_TOTES
  );
  await setTotal(admin, "dolly", fleetBefore.dolly + stillOut.dollies + 4);
  await pool(
    Array.from({ length: 20 }, (_, i) => i),
    runHot
  );
  report.elapsedMs = Math.round(performance.now() - t0);

  const queue = await call(
    admin,
    "GET",
    "/api/issues?status=open&limit=100",
    "GET /issues"
  );
  const queued = Array.isArray(queue.body)
    ? (queue.body as { id: string }[])
    : [];
  const notQueued = shortfallIssueIds.filter(
    (id) => !queued.some((q) => q.id === id)
  );
  if (notQueued.length > 0) {
    adminProblems.push(
      `${notQueued.length} shortfall issues missing from the open queue`
    );
  }
  const health = await call(admin, "GET", "/api/admin/health", "health");
  report.healthAfter = health.body;
  if (health.body.overbookedDays !== 0) {
    adminProblems.push(
      `health shows ${String(health.body.overbookedDays)} overbooked days`
    );
  }
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.byKind = Object.fromEntries(
    Map.groupBy(outcomes, (o) => o.kind)
      .entries()
      .toArray()
      .map(([kind, xs]) => [kind, tally(xs.map((x) => x.outcome))])
  );
  report.orders = outcomes.length;
  report.statusByRoute = Object.fromEntries(
    Map.groupBy(samples, (s) => s.route)
      .entries()
      .toArray()
      .map(([route, xs]) => [route, tally(xs.map((x) => x.status))])
  );
  report.requests = samples.length;
  report.serverErrors = samples.filter(
    (s) => s.status >= 500 || s.status < 0
  ).length;
  report.adminProblems = adminProblems;
  report.createdIds = [...createdIds];
  report.shortfallIssueIds = shortfallIssueIds;
  report.finishedAt = new Date().toISOString();
  writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`);
  console.log(
    JSON.stringify(
      {
        ...report,
        createdIds: createdIds.size,
        shortfallIssueIds: shortfallIssueIds.length,
      },
      null,
      1
    )
  );
}
