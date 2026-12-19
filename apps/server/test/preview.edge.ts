// Targeted edge cases against the isolated auth PREVIEW (never production): double bookings,
// sold-out dates, past dates, missing addresses and a late return. Capped at 30 orders.
// Leaves its orders in place for screenshots; the report uses the same shape as
// preview.hunch.ts, so `bun test/preview.hunch.ts ... --cleanup <this report>` removes them.
// The late-return order is left delivered; backdate it in D1 to make it overdue.
// Usage: bun test/preview.edge.ts <server> <web-origin> <out.json>
import { writeFileSync } from "node:fs";

const [server, origin, out] = process.argv.slice(2);
if (!(server && origin && out)) {
  throw new Error("Usage: preview.edge.ts <server> <web-origin> <out.json>");
}
if (!/-auth\.[\w-]+\.workers\.dev$/u.test(new URL(server).host)) {
  throw new Error("Refusing: target is not the auth preview");
}
const MAX_ORDERS = 30;
const CUSTOMER = "qa-customer-orders@example.invalid";
const CUSTOMER2 = "qa-customer2-orders@example.invalid";
const ADMIN = "qa-admin-orders@example.invalid";
const DAY_MS = 86_400_000;
const runId = Date.now().toString(36);
const KITS = [
  ["4br", 75],
  ["3br", 55],
  ["2br", 35],
  ["1br", 20],
] as const;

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

const statuses: number[] = [];
const call = async (
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {}
) => {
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
  const text = await res.text();
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { text };
  }
  statuses.push(res.status);
  return { status: res.status, body: json };
};
const setTotal = async (admin: string, sku: string, total: number) => {
  const r = await call(admin, "PATCH", `/api/admin/inventory/${sku}`, {
    total,
  });
  if (r.status !== 200) {
    throw new Error(`Inventory ${sku} -> ${total} failed: ${r.status}`);
  }
};
const readFleet = async (admin: string) => {
  const inv = await call(admin, "GET", "/api/admin/inventory");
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
const customer2 = await signIn(CUSTOMER2);
const admin = await signIn(ADMIN);

// Dates count from the server's "today" (America/Chicago), not UTC.
const serverToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
}).format(new Date());
const dayFrom = (offset: number) =>
  new Date(Date.parse(`${serverToday}T00:00:00Z`) + offset * DAY_MS)
    .toISOString()
    .slice(0, 10);
const dates = {
  race: dayFrom(3000),
  duplicate: dayFrom(3020),
  overCapacity: dayFrom(3040),
  totesGone: dayFrom(3060),
  dolliesGone: dayFrom(3080),
  past: dayFrom(-1),
  late: dayFrom(0),
};
const booking = (startDate: string, kit: string, label: string) => ({
  city: "Searcy",
  contactPhone: "501-555-0100",
  deliveryAddress: `7 Edge Case Way (${label}), Searcy`,
  deliveryWindow: "10-12",
  kit,
  startDate,
  weeks: 1 as const,
  notes: `edge ${runId} ${label}`,
});
let made = 0;
let fillers = 0;
let keys = 0;
const createdIds = new Set<string>();
const create = async (
  who: string,
  body: Record<string, unknown>,
  key = `edge-${runId}-${(keys += 1)}`
) => {
  made += 1;
  if (made > MAX_ORDERS) {
    throw new Error(`Cap of ${MAX_ORDERS} orders reached`);
  }
  const r = await call(who, "POST", "/api/orders", body, {
    "Idempotency-Key": key,
  });
  const id = typeof r.body.id === "string" ? r.body.id : null;
  if (id) {
    createdIds.add(id);
  }
  return { ...r, id, key };
};
const free = async (date: string) => {
  const r = await call(
    customer,
    "GET",
    `/api/availability?start=${date}&weeks=1`
  );
  const { availableTotes, availableDollies } = r.body;
  if (
    r.status !== 200 ||
    typeof availableTotes !== "number" ||
    typeof availableDollies !== "number"
  ) {
    throw new Error(`Availability for ${date} failed: ${r.status}`);
  }
  return { availableTotes, availableDollies };
};
// Books big kits on `date` until fewer than `limit` totes are left, keeping at least `floor`.
const fillUntil = async (date: string, limit: number, floor: number) => {
  const start = await free(date);
  let left = start.availableTotes;
  while (left >= limit) {
    const room = left - floor;
    const fit = KITS.find(([, totes]) => totes <= room);
    if (!fit) {
      break;
    }
    // Distinct addresses: the duplicate-booking guard would refuse a repeated one.
    fillers += 1;
    // oxlint-disable-next-line no-await-in-loop
    const r = await create(admin, booking(date, fit[0], `filler ${fillers}`));
    if (r.status !== 201) {
      throw new Error(`Filler booking failed: ${r.status}`);
    }
    left -= fit[1];
  }
  return left;
};
const short = (r: { status: number; body: Record<string, unknown> }) => ({
  status: r.status,
  body: r.body.id
    ? { id: r.body.id, status: r.body.status, totes: r.body.totes }
    : r.body,
});

interface Case {
  id: string;
  name: string;
  expected: string;
  pass: boolean;
  responses: unknown;
  note?: string;
}
const cases: Case[] = [];
const report: Record<string, unknown> = {
  target: server,
  runId,
  dates,
  startedAt: new Date().toISOString(),
};

const raceForLastSlot = async () => {
  const left = await fillUntil(dates.race, 40, 20);
  const [a, b] = await Promise.all([
    create(customer, booking(dates.race, "1br", "race A")),
    create(customer2, booking(dates.race, "1br", "race B")),
  ]);
  const wins = [a, b].filter((r) => r.status === 201).length;
  cases.push({
    id: "1a",
    name: `Two customers race for the last ${left} totes`,
    expected: "exactly one 201, the other 409",
    pass: wins === 1 && [a, b].some((r) => r.status === 409),
    responses: { customerA: short(a), customerB: short(b), totesLeft: left },
  });
};
const sameBookingTwice = async () => {
  const body = booking(dates.duplicate, "2br", "double submit");
  const first = await create(customer, body);
  const second = await create(customer, body);
  const replay = await create(customer, body, first.key);
  const both = first.status === 201 && second.status === 201;
  const caught =
    first.status === 201 &&
    second.status === 409 &&
    second.body.code === "duplicate_booking" &&
    replay.status === 200 &&
    replay.id === first.id;
  cases.push({
    id: "1b",
    name: "Same customer submits the same booking twice with different keys",
    expected: "second refused 409 duplicate_booking; same key replays 200",
    pass: caught,
    responses: {
      first: short(first),
      second: short(second),
      sameKeyReplay: short(replay),
    },
    note: both
      ? "Both succeeded: two identical orders, two holds on the fleet"
      : undefined,
  });
};
const overCapacity = async () => {
  const big = await create(customer, booking(dates.overCapacity, "4br", "big"));
  const tooMany = await create(
    customer,
    booking(dates.overCapacity, "3br", "past capacity")
  );
  cases.push({
    id: "2a",
    name: "Book past capacity for a date (75 booked, then 55 more)",
    expected: "409 Insufficient totes",
    pass: big.status === 201 && tooMany.status === 409,
    responses: { first: short(big), second: short(tooMany) },
  });
  if (!big.id) {
    throw new Error(`2c setup failed: first booking returned ${big.status}`);
  }
  const cancel = await call(customer, "PATCH", `/api/orders/${big.id}`, {
    action: "cancel",
    reason: "edge: cancel then rebook",
  });
  const rebook = await create(
    customer,
    booking(dates.overCapacity, "3br", "rebook")
  );
  cases.push({
    id: "2c",
    name: "Cancel the 75-tote booking, then rebook the refused 55",
    expected: "cancel 200, rebook 201",
    pass: cancel.status === 200 && rebook.status === 201,
    responses: { cancel: short(cancel), rebook: short(rebook) },
  });
};
const totesGone = async () => {
  const left = await fillUntil(dates.totesGone, 20, 0);
  const r = await create(customer, booking(dates.totesGone, "1br", "no totes"));
  cases.push({
    id: "2b-totes",
    name: `All totes reserved (${left} left), book 20`,
    expected: "409 Insufficient totes",
    pass: r.status === 409 && r.body.error === "Insufficient totes",
    responses: { attempt: short(r), totesLeft: left },
  });
};
const dolliesGone = async (fleet: { tote: number; dolly: number }) => {
  // Raise totes so dollies run out first; restored right after.
  await setTotal(admin, "tote", fleet.tote + 500);
  const held: string[] = [];
  try {
    // Re-reads availability before each filler so concurrent changes can't overshoot.
    for (let i = 0; i < MAX_ORDERS; i += 1) {
      // oxlint-disable-next-line no-await-in-loop
      const now = await free(dates.dolliesGone);
      if (now.availableDollies < 2) {
        break;
      }
      // oxlint-disable-next-line no-await-in-loop
      const r = await create(
        admin,
        booking(dates.dolliesGone, "4br", `dolly filler ${i}`)
      );
      if (!r.id) {
        throw new Error(`Dolly filler failed: ${r.status}`);
      }
      held.push(r.id);
    }
    const left = await free(dates.dolliesGone);
    const r = await create(
      customer,
      booking(dates.dolliesGone, "1br", "no dollies")
    );
    cases.push({
      id: "2b-dollies",
      name: `All dollies reserved (${left.availableDollies} left, ${left.availableTotes} totes free)`,
      expected: "409 Insufficient dollies",
      pass: r.status === 409 && r.body.error === "Insufficient dollies",
      responses: { attempt: short(r), left },
    });
  } finally {
    const cancels = await Promise.all(
      held.map((id) =>
        call(admin, "PATCH", `/api/orders/${id}`, {
          action: "cancel",
          reason: "edge: dolly filler",
        })
      )
    );
    // Lowering totes while fillers still hold them would overbook the date.
    if (cancels.every((c) => c.status === 200)) {
      await setTotal(admin, "tote", fleet.tote);
    } else {
      report.toteRestoreSkipped = `filler cancel failed; totes left at ${fleet.tote + 500}`;
      process.exitCode = 1;
    }
  }
};
const pastDate = async () => {
  const r = await create(customer, booking(dates.past, "1br", "past date"));
  cases.push({
    id: "3a",
    name: `Booking with a past start date (${dates.past})`,
    expected: "400 Start date must be today or later",
    pass: r.status === 400,
    responses: { attempt: short(r) },
  });
};
const missingAddress = async () => {
  const empty = await create(customer, {
    ...booking(dates.race, "1br", "x"),
    deliveryAddress: "",
  });
  const { deliveryAddress: _, ...noField } = booking(dates.race, "1br", "x");
  const omitted = await create(customer, noField);
  cases.push({
    id: "3b",
    name: "Booking with a missing address (empty, and field left out)",
    expected: "400 for both",
    pass: empty.status === 400 && omitted.status === 400,
    responses: { empty: short(empty), omitted: short(omitted) },
  });
};
const lateReturnSetup = async () => {
  const r = await create(customer, booking(dates.late, "1br", "late return"));
  const delivered = r.id
    ? await call(admin, "PATCH", `/api/orders/${r.id}`, {
        action: "advance",
        expectedStatus: "booked",
      })
    : null;
  report.lateOrderId = r.id;
  cases.push({
    id: "3c",
    name: "Return after the due date (setup: booked today, delivered)",
    expected: "set up for D1 backdate, then pickup",
    pass: r.status === 201 && delivered?.status === 200,
    responses: {
      create: short(r),
      deliver: delivered ? short(delivered) : null,
    },
  });
};

try {
  const fleet = await readFleet(admin);
  report.fleetBefore = fleet;
  await raceForLastSlot();
  await sameBookingTwice();
  await overCapacity();
  await totesGone();
  await dolliesGone(fleet);
  await pastDate();
  await missingAddress();
  await lateReturnSetup();
  report.fleetAfter = await readFleet(admin);
  const health = await call(admin, "GET", "/api/admin/health");
  report.health = health.body;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.cases = cases;
  report.ordersAttempted = made;
  report.serverErrors = statuses.filter((s) => s >= 500).length;
  report.statusCounts = Object.fromEntries(
    Map.groupBy(statuses, (s) => s)
      .entries()
      .toArray()
      .map(([s, xs]) => [s, xs.length])
  );
  report.createdIds = [...createdIds];
  report.shortfallIssueIds = [];
  report.finishedAt = new Date().toISOString();
  writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`);
  console.log(
    JSON.stringify({ ...report, createdIds: createdIds.size }, null, 1)
  );
}
