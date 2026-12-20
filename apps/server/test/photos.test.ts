// Bin photos (src/photos.ts, migration 011) on workerd + local D1 + local R2.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import type { Order } from "../src/orders";
import { MAX_PHOTOS_PER_BIN, sniffImage } from "../src/photo-store";
import type { BinPhoto } from "../src/photo-store";
import { customer, future, startWorker } from "./harness";

const owner = customer("u-owner");
const kim = customer("u-kim");
const stranger = customer("u-stranger");
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);
const html = new TextEncoder().encode("<html><script>alert(1)</script>");

const statusOf = async (pending: Promise<{ status: number }>) => {
  const { status } = await pending;
  return status;
};
const photoOf = async (pending: Promise<Response>) => {
  const res = await pending;
  const { photo } = (await res.json()) as { photo: BinPhoto };
  return photo;
};

let worker: Awaited<ReturnType<typeof startWorker>>;
let bare: Awaited<ReturnType<typeof startWorker>>;

const deliveredMove = async () => {
  const { body } = await worker.request(
    owner,
    "POST",
    "/api/orders",
    {
      city: "Searcy",
      contactPhone: "501-555-0100",
      deliveryAddress: `${crypto.randomUUID().slice(0, 6)} Demo Lane, Searcy`,
      deliveryWindow: "10-12",
      kit: "1br",
      startDate: future(3),
      weeks: 2,
    },
    { "Idempotency-Key": `k-${crypto.randomUUID()}` }
  );
  const { id } = body as Order;
  await worker.db
    .prepare("UPDATE rental_orders SET status='delivered' WHERE id=?")
    .bind(id)
    .run();
  await worker.request(owner, "POST", `/api/orders/${id}/bins`, {
    codes: ["BIN-001", "BIN-002"],
  });
  return id;
};
const addHelper = async (id: string) => {
  const { body } = await worker.request(
    owner,
    "POST",
    `/api/orders/${id}/helpers`,
    {
      contact: "kim@example.test",
      name: "Kim",
    }
  );
  const token = new URL((body as { inviteUrl: string }).inviteUrl).hash.replace(
    "#t=",
    ""
  );
  await worker.request(kim, "POST", "/api/invites/accept", { token });
};
const post = (
  id: string,
  code: string,
  bytes: Uint8Array,
  type: string,
  user = owner
) =>
  worker.upload(user, "POST", `/api/orders/${id}/bins/${code}/photos`, bytes, {
    "Content-Type": type,
  });

beforeAll(async () => {
  [worker, bare] = await Promise.all([
    startWorker(),
    startWorker({ photos: false }),
  ]);
});
beforeEach(async () => {
  await worker.reset();
});
afterAll(async () => {
  await Promise.all([worker.dispose(), bare.dispose()]);
});

describe("sniffImage", () => {
  test("recognises JPEG, PNG and WebP by their bytes only", () => {
    expect(sniffImage(jpeg)).toBe("image/jpeg");
    expect(sniffImage(png)).toBe("image/png");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe(
      "image/webp"
    );
    expect(sniffImage(html)).toBeNull();
  });
});

describe("bin photos", () => {
  test("owner uploads, lists and views a photo; bytes and type round-trip", async () => {
    const id = await deliveredMove();
    const res = await post(id, "bin-1", jpeg, "image/jpeg");
    expect(res.status).toBe(201);
    const { photo } = (await res.json()) as { photo: BinPhoto };
    expect(photo).toMatchObject({
      bytes: jpeg.byteLength,
      code: "BIN-001",
      contentType: "image/jpeg",
    });
    const list = await worker.request(
      owner,
      "GET",
      `/api/orders/${id}/bins/BIN-001/photos`
    );
    expect(
      (list.body as { photos: BinPhoto[] }).photos.map((p) => p.id)
    ).toEqual([photo.id]);
    const view = await worker.upload(
      owner,
      "GET",
      `/api/orders/${id}/photos/${photo.id}`
    );
    expect(view.status).toBe(200);
    expect(view.headers.get("Content-Type")).toBe("image/jpeg");
    expect(view.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await view.arrayBuffer())).toEqual(jpeg);
  });

  test("rejects files that are not the image they claim to be", async () => {
    const id = await deliveredMove();
    expect(await statusOf(post(id, "BIN-001", html, "image/jpeg"))).toBe(415);
    expect(await statusOf(post(id, "BIN-001", html, "text/html"))).toBe(415);
    expect(await statusOf(post(id, "BIN-001", png, "image/jpeg"))).toBe(415);
  });

  test("rejects photos over 5 MB", async () => {
    const id = await deliveredMove();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(jpeg);
    expect(await statusOf(post(id, "BIN-001", big, "image/jpeg"))).toBe(413);
  });

  test("caps photos per bin and refuses bins not on the order", async () => {
    const id = await deliveredMove();
    for (let i = 0; i < MAX_PHOTOS_PER_BIN; i += 1) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await statusOf(post(id, "BIN-002", jpeg, "image/jpeg"))).toBe(201);
    }
    expect(await statusOf(post(id, "BIN-002", jpeg, "image/jpeg"))).toBe(409);
    expect(await statusOf(post(id, "BIN-099", jpeg, "image/jpeg"))).toBe(404);
    const keys = await worker.db
      .prepare("SELECT count(*) AS n FROM bin_photos WHERE order_id=?")
      .bind(id)
      .first<{ n: number }>();
    expect(keys?.n).toBe(MAX_PHOTOS_PER_BIN);
  });

  test("strangers see nothing; helpers add and delete only their own", async () => {
    const id = await deliveredMove();
    const photo = await photoOf(post(id, "BIN-001", jpeg, "image/jpeg"));
    expect(
      await statusOf(post(id, "BIN-001", jpeg, "image/jpeg", stranger))
    ).toBe(404);
    expect(
      await statusOf(
        worker.upload(stranger, "GET", `/api/orders/${id}/photos/${photo.id}`)
      )
    ).toBe(404);
    await addHelper(id);
    const mine = await photoOf(post(id, "BIN-001", png, "image/png", kim));
    expect(
      await statusOf(
        worker.request(kim, "DELETE", `/api/orders/${id}/photos/${photo.id}`)
      )
    ).toBe(403);
    expect(
      await statusOf(
        worker.request(kim, "DELETE", `/api/orders/${id}/photos/${mine.id}`)
      )
    ).toBe(200);
    expect(
      await statusOf(
        worker.upload(owner, "GET", `/api/orders/${id}/photos/${mine.id}`)
      )
    ).toBe(404);
  });

  test("removing a bin removes its photos and their stored files", async () => {
    const id = await deliveredMove();
    const photo = await photoOf(post(id, "BIN-001", jpeg, "image/jpeg"));
    const bucket = await worker.mf.getR2Bucket("PHOTOS");
    const stored = async () => {
      const { objects } = await bucket.list({ prefix: `orders/${id}/` });
      return objects;
    };
    expect(await stored()).toHaveLength(1);
    expect(
      await statusOf(
        worker.request(owner, "DELETE", `/api/orders/${id}/bins/BIN-001`)
      )
    ).toBe(200);
    expect(await stored()).toHaveLength(0);
    const row = await worker.db
      .prepare("SELECT 1 FROM bin_photos WHERE id=?")
      .bind(photo.id)
      .first();
    expect(row).toBeNull();
  });

  test("a closed move takes no new photos", async () => {
    const id = await deliveredMove();
    await worker.db
      .prepare("UPDATE rental_orders SET status='picked_up' WHERE id=?")
      .bind(id)
      .run();
    expect(await statusOf(post(id, "BIN-001", jpeg, "image/jpeg"))).toBe(409);
  });

  test("without photo storage the API says so instead of failing", async () => {
    const res = await bare.upload(
      owner,
      "POST",
      "/api/orders/x/bins/BIN-001/photos",
      jpeg,
      {
        "Content-Type": "image/jpeg",
      }
    );
    expect(res.status).toBe(503);
  });
});
