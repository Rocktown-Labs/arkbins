// Crew time per delivery window: bookings weigh by kit size and a full window answers 409.
// Runs against workerd + local D1 through Miniflare (test/harness.ts).
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { dropMinutes, pickupMinutes } from "../src/crew-windows";
import {
  admin,
  customer,
  future,
  HOOK_TIMEOUT_MS,
  startWorker,
} from "./harness";

let worker: Awaited<ReturnType<typeof startWorker>>;
let n = 0;

const book = async (kit: string, deliveryWindow = "10-12") => {
  n += 1;
  const { status, body } = await worker.request(
    customer(`u-crew-${n}`),
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: `${n} Crew Lane, Searcy`,
      deliveryWindow,
      kit,
      startDate: future(5),
      days: 14,
    },
    { "Idempotency-Key": `crew-key-${n}-${crypto.randomUUID()}` }
  );
  return { status, body: body as { code?: string; error?: string } };
};

const statusOf = async (kit: string, deliveryWindow?: string) => {
  const { status } = await book(kit, deliveryWindow);
  return status;
};
// One at a time on purpose: each booking must see the ones before it.
const bookMany = async (kit: string, count: number): Promise<number[]> => {
  if (count === 0) {
    return [];
  }
  const first = await statusOf(kit);
  return [first, ...(await bookMany(kit, count - 1))];
};

const setCrews = async (crews: number | null, driveMinutes = 20) => {
  const { status } = await worker.request(
    admin,
    "PATCH",
    "/api/admin/crew-plan",
    {
      crews,
      driveMinutes,
    }
  );
  expect(status).toBe(200);
};

beforeAll(async () => {
  worker = await startWorker({ photos: false });
}, HOOK_TIMEOUT_MS);
afterAll(() => worker.dispose());
beforeEach(async () => {
  await worker.reset();
  await worker.db
    .prepare(
      "UPDATE inventory SET total=CASE sku WHEN 'tote' THEN 5000 WHEN 'dolly' THEN 500 END"
    )
    .run();
  await setCrews(null);
});

describe("crew windows", () => {
  test("big kits take more crew time than small ones", () => {
    expect(pickupMinutes(80)).toBeGreaterThan(pickupMinutes(10) * 1.5);
    expect(dropMinutes(80)).toBeGreaterThan(dropMinutes(10));
  });

  test("with no crew count set, a window takes any number of bookings", async () => {
    expect(await bookMany("2br", 6)).toEqual([201, 201, 201, 201, 201, 201]);
  });

  test("a full window refuses the next booking and leaves other windows open", async () => {
    // One crew: 120 minutes. A 2br pickup is 15 + 20 x 0.35 + 20 drive = 42 minutes, so two
    // pickups fit on the end day and a third (126) does not.
    await setCrews(1);
    expect(await statusOf("2br")).toBe(201);
    expect(await statusOf("2br")).toBe(201);
    const third = await book("2br");
    expect(third.status).toBe(409);
    expect(third.body.code).toBe("window_full");
    expect(await statusOf("2br", "12-14")).toBe(201);

    const { body } = await worker.request(
      undefined,
      "GET",
      `/api/availability/windows?start=${future(5)}&days=14&kit=2br`
    );
    const open = Object.fromEntries(
      (body as { windows: { window: string; open: boolean }[] }).windows.map(
        (w) => [w.window, w.open]
      )
    );
    expect(open["06-08"]).toBe(true);
    expect(open["10-12"]).toBe(false);
    expect(open["12-14"]).toBe(true);
    expect(open["08-10"]).toBe(true);
    expect(open["18-20"]).toBe(true);
  });

  test("a large move uses the room of several small ones", async () => {
    // 4br pickup: 15 + 28 + 20 = 63. 1br pickup: 15 + 3.5 + 20 = 38.5. 63 + 38.5 fits in 120,
    // a second 1br (140) does not, though two 1br alone would have fit three times over.
    await setCrews(1);
    expect(await statusOf("4br")).toBe(201);
    expect(await statusOf("1br")).toBe(201);
    expect(await statusOf("1br")).toBe(409);
  });

  test("more crews open more room", async () => {
    await setCrews(2);
    // 240 minutes / 42 per pickup = 5 bookings.
    expect(await bookMany("2br", 6)).toEqual([201, 201, 201, 201, 201, 409]);
  });

  test("only staff can change the crew plan", async () => {
    const { status } = await worker.request(
      customer("u-nosy"),
      "PATCH",
      "/api/admin/crew-plan",
      { crews: 1 }
    );
    expect(status).toBe(403);
  });
});
