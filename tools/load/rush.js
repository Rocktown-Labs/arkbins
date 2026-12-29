// Saturday rush load test for an ArkBins test copy (pr-N stage only).
// Signs up tester accounts on the reserved example.invalid domain, then fires
// many direct bookings at the same start date at once and checks that the
// tote count booked never exceeds what the copy said was free.
//
//   k6 run -e API=https://pr-46-api.arkbins.com -e WEB=https://pr-46.arkbins.com tools/load/rush.js
//
// STOCK (optional) sets the tote total for the run through an ops tester
// (ops-* testers are staff on test copies) and puts the old total back after,
// so the run measures real writes instead of a sold-out day.
// Options: KEEP=1 keeps the bookings after the run. USERS (testers to sign up, default 30), BOOKINGS (default 200),
// START (yyyy-mm-dd, default the second Saturday from today), RUN (tag for the
// tester addresses, default the start time). Never point this at production:
// direct booking answers 403 there, and the script stops if the stage is not a
// test copy.
import { check, fail, sleep } from "k6";
import exec from "k6/execution";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

const { API } = __ENV;
const { WEB } = __ENV;
const USERS = Number(__ENV.USERS ?? 30);
const BOOKINGS = Number(__ENV.BOOKINGS ?? 200);
const RUN = __ENV.RUN ?? String(Date.now()).slice(-6);
const STOCK = __ENV.STOCK ? Number(__ENV.STOCK) : null;
const PASSWORD = `Rush-${RUN}-test-only`;

const booked = new Counter("bookings_created");
const full = new Counter("bookings_full");
const failed = new Counter("bookings_failed");
const bookLatency = new Trend("booking_ms", true);

export const options = {
  // Sign-ups are rate limited per address, so setup paces them.
  setupTimeout: "10m",
  teardownTimeout: "2m",
  scenarios: {
    rush: {
      executor: "shared-iterations",
      vus: Math.min(50, BOOKINGS),
      iterations: BOOKINGS,
      maxDuration: "5m",
    },
  },
  thresholds: {
    bookings_failed: ["count==0"],
    booking_ms: ["p(95)<3000"],
    "bookings_created{kit:1br}": ["count>=0"],
    "bookings_created{kit:2br}": ["count>=0"],
    "bookings_created{kit:3br}": ["count>=0"],
    "bookings_created{kit:4br}": ["count>=0"],
  },
};

const secondSaturday = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7) + 7);
  return d.toISOString().slice(0, 10);
};
const START = __ENV.START ?? secondSaturday();

const kits = ["1br", "2br", "3br", "4br"];
const windows = ["08-10", "10-12", "12-14", "14-16", "16-18"];
const cities = ["Searcy", "Beebe", "Cabot", "Conway"];

const signUp = (email, name) => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = http.post(
      `${API}/api/auth/sign-up/email`,
      JSON.stringify({ email, password: PASSWORD, name }),
      { headers: { "Content-Type": "application/json", Origin: WEB } }
    );
    if (res.status === 200) {
      const cookie = Object.entries(res.cookies)
        .map(([key, list]) => `${key}=${list[0].value}`)
        .join("; ");
      return cookie;
    }
    if (res.status !== 429) {
      fail(`sign-up ${email} answered ${res.status}: ${res.body}`);
    }
    sleep(Number(res.headers["X-Retry-After"] ?? 10));
  }
  fail(`sign-up ${email} kept getting 429`);
};

const setStock = (cookie, sku, total) => {
  const res = http.patch(
    `${API}/api/admin/inventory/${sku}`,
    JSON.stringify({ total }),
    {
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: WEB,
      },
    }
  );
  if (res.status !== 200) {
    fail(`stock ${sku} answered ${res.status}: ${res.body}`);
  }
};

const getJson = (path, cookie) => {
  const res = http.get(`${API}${path}`, {
    headers: cookie ? { Cookie: cookie, Origin: WEB } : { Origin: WEB },
  });
  if (res.status !== 200) {
    fail(`GET ${path} answered ${res.status}: ${res.body}`);
  }
  return res.json();
};

export const setup = () => {
  if (!(API && WEB && /^https:\/\/pr-\d+(?:-api)?\.arkbins\.com$/u.test(API))) {
    fail("Set API and WEB to a pr-N test copy");
  }
  const catalog = getJson("/api/catalog");
  const sizes = Object.fromEntries(
    Object.entries(catalog.kits).map(([id, kit]) => [id, kit.totes])
  );
  const ops = signUp(`ops-rush-${RUN}@example.invalid`, "Rush Ops");
  let stock = null;
  if (STOCK !== null) {
    stock = getJson("/api/admin/inventory", ops).items.filter((row) =>
      ["tote", "dolly"].includes(row.sku)
    );
    setStock(ops, "tote", STOCK);
    setStock(ops, "dolly", Math.ceil(STOCK / 10));
  }
  const before = getJson(`/api/availability?start=${START}&days=7`);
  const users = [];
  for (let i = 0; i < USERS; i += 1) {
    users.push(signUp(`rush-${RUN}-${i}@example.invalid`, `Rush ${i}`));
    sleep(1);
  }
  return { users, sizes, before, ops, stock };
};

const rush = (data) => {
  const n = exec.scenario.iterationInTest;
  const kit = kits[Math.floor(Math.random() * kits.length)];
  const res = http.post(
    `${API}/api/orders`,
    JSON.stringify({
      kit,
      days: 7,
      city: cities[n % cities.length],
      startDate: START,
      deliveryWindow: windows[n % windows.length],
      deliveryAddress: `${100 + n} Rush Test Lane`,
      contactPhone: "501-555-0100",
      notes: `k6 rush ${RUN}`,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Cookie: data.users[n % data.users.length],
        Origin: WEB,
        "Idempotency-Key": `rush-${RUN}-${n}`,
      },
      tags: { kit },
    }
  );
  bookLatency.add(res.timings.duration);
  if (res.status === 201 || res.status === 200) {
    booked.add(1, { kit });
  } else if (res.status === 409) {
    full.add(1);
  } else {
    failed.add(1);
    console.error(`booking ${n} answered ${res.status}: ${res.body}`);
  }
  check(res, { "created or full": (r) => [200, 201, 409].includes(r.status) });
};

// Cancels this run's bookings (KEEP=1 leaves them) and puts the stock back, so
// the test copy is clean for people testing by hand.
export const teardown = (data) => {
  const after = getJson(`/api/availability?start=${START}&days=7`);
  console.log(`free totes after: ${JSON.stringify(after)}`);
  let cancelled = 0;
  while (__ENV.KEEP !== "1") {
    const rows = getJson(
      `/api/orders?status=booked&limit=100&q=rush-${RUN}-`,
      data.ops
    );
    if (rows.length === 0) {
      break;
    }
    for (const row of rows) {
      const res = http.patch(
        `${API}/api/orders/${row.id}`,
        JSON.stringify({ action: "cancel", reason: "Load test cleanup" }),
        {
          headers: {
            "Content-Type": "application/json",
            Cookie: data.ops,
            Origin: WEB,
          },
        }
      );
      if (res.status !== 200) {
        fail(`cancel ${row.id} answered ${res.status}: ${res.body}`);
      }
      cancelled += 1;
    }
  }
  console.log(`cancelled ${cancelled} test bookings`);
  for (const row of data.stock ?? []) {
    setStock(data.ops, row.sku, row.total);
  }
};

// Totes booked come from the created bookings by kit, so a sold-out day that
// reads as 0 free still shows an overbooking.
export const handleSummary = (data) => {
  const { sizes, before } = data.setup_data;
  const count = (kit) =>
    data.metrics[`bookings_created{kit:${kit}}`]?.values.count ?? 0;
  const created = Object.fromEntries(kits.map((kit) => [kit, count(kit)]));
  const totesBooked = kits.reduce(
    (sum, kit) => sum + created[kit] * sizes[kit],
    0
  );
  const latency = data.metrics.booking_ms.values;
  const report = {
    start: START,
    bookingsSent: BOOKINGS,
    created,
    full: data.metrics.bookings_full?.values.count ?? 0,
    failed: data.metrics.bookings_failed?.values.count ?? 0,
    freeTotesBefore: before.availableTotes,
    totesBooked,
    overbooked: totesBooked > before.availableTotes,
    latencyMs: {
      median: Math.round(latency.med),
      p95: Math.round(latency["p(95)"]),
      max: Math.round(latency.max),
    },
  };
  return { stdout: `${JSON.stringify(report, null, 2)}\n` };
};

export default rush;
