import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bin, Move } from "../../../../server/src/moves";
import { BinLookup, JoinInvite, MoveBoard } from "../../components/move-board";

const bin = (code: string, patch: Partial<Bin> = {}): Bin => ({
  assigneeId: null,
  code,
  items: [],
  kind: "tote",
  label: null,
  room: null,
  status: "empty",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});

const move = (patch: Partial<Move> = {}): Move => ({
  bins: [bin("BIN-001", { room: "Kitchen" }), bin("BIN-002")],
  helpers: [],
  me: null,
  members: [{ accent: "#000", id: "m1", initials: "AL", name: "Alex" }],
  order: {
    city: "Searcy",
    donationTotes: 1,
    endDate: "2027-01-10",
    id: "ord_1",
    kit: "mini",
    startDate: "2027-01-03",
    status: "delivered",
    totes: 10,
  },
  role: "owner",
  rooms: ["Kitchen", "Bedroom"],
  ...patch,
});

interface Call {
  body?: unknown;
  method: string;
  url: string;
}
let calls: Call[] = [];
const respond = (routes: Record<string, (call: Call) => [number, unknown]>) => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit = {}) => {
      const call = {
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        method: init.method ?? "GET",
        url: url.replace(/^https?:\/\/[^/]+\/api/u, ""),
      };
      calls.push(call);
      const handler = routes[`${call.method} ${call.url}`];
      const [status, body] = handler
        ? handler(call)
        : [500, { error: "unexpected" }];
      return Promise.resolve(Response.json(body, { status }));
    })
  );
};

// Node's own experimental localStorage shadows jsdom's, so give each test a fresh in-memory one.
beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => data.delete(key),
    setItem: (key: string, value: string) => data.set(key, value),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("move board", () => {
  it("shows bins by room, cycles status with a stale-write guard, and adds stickers", async () => {
    const data = move();
    respond({
      "GET /orders/ord_1/move": () => [200, data],
      "PATCH /orders/ord_1/bins/BIN-001": ({ body }) => [
        200,
        {
          ...data.bins[0],
          ...(body as object),
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ],
      "POST /orders/ord_1/bins": () => [
        200,
        {
          added: ["BIN-003"],
          alreadyOnOrder: ["BIN-001"],
          bins: [...data.bins, bin("BIN-003")],
          inUse: ["BIN-009"],
          overLimit: [],
        },
      ],
    });
    render(<MoveBoard orderId="ord_1" />);
    expect(await screen.findByText("Bins · 0 of 2 packed")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Kitchen" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Unassigned" })).toBeTruthy();
    expect(screen.getByText(/never message anyone/u)).toBeTruthy();

    fireEvent.click(
      screen.getAllByRole("button", { name: "Empty → Packing" })[0]
    );
    await screen.findByRole("button", { name: "Packing → Packed" });
    expect(calls.at(-1)?.body).toEqual({
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      status: "packing",
    });

    fireEvent.change(screen.getByLabelText("Add bins by sticker code"), {
      target: { value: "bin-3, BIN-001\nhttps://arkbins.com/q/BIN-009" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add bins" }));
    expect(await screen.findByText(/Added BIN-003\./u)).toBeTruthy();
    expect(screen.getByText(/In use on another move: BIN-009/u)).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({
      codes: ["BIN-003", "BIN-001", "BIN-009"],
    });
  });

  it("gives helpers no invites or remove buttons and waits for delivery before adding", async () => {
    respond({
      "GET /orders/ord_1/move": () => [
        200,
        move({
          helpers: null,
          me: { id: "h1", memberId: null, name: "Sam" },
          order: { ...move().order, status: "booked" },
          role: "helper",
        }),
      ],
    });
    render(<MoveBoard orderId="ord_1" />);
    expect(await screen.findByText(/Helping as Sam/u)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Helpers" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove bin" })).toBeNull();
    expect(screen.queryByLabelText("Add bins by sticker code")).toBeNull();
    expect(screen.getByText(/once your totes are delivered/u)).toBeTruthy();
  });

  it("creates a copy-only invite link and never claims to send it", async () => {
    const data = move();
    respond({
      "GET /orders/ord_1/move": () => [200, data],
      "POST /orders/ord_1/helpers": () => [
        201,
        {
          helper: { id: "h1", name: "Sam", state: "invited" },
          inviteUrl: "http://localhost:3001/join#t=abc",
          sent: false,
        },
      ],
    });
    render(<MoveBoard orderId="ord_1" />);
    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: " Sam " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create invite link" }));
    const link = await screen.findByLabelText<HTMLInputElement>("Invite link");
    expect(link.value).toBe("http://localhost:3001/join#t=abc");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "Sam",
    });
    expect(screen.queryByText(/sent/iu)).toBeNull();
  });
});

describe("bin lookup and joining", () => {
  it("offers the caller's delivered moves for an unclaimed sticker", async () => {
    let claimed = false;
    respond({
      "GET /bins/bin-4": () =>
        claimed
          ? [
              200,
              {
                bin: bin("BIN-004", { room: "Kitchen" }),
                code: "BIN-004",
                orderId: "ord_1",
                role: "owner",
              },
            ]
          : [
              404,
              {
                claimable: [move().order],
                code: "BIN-004",
                error: "Bin not on your moves yet",
              },
            ],
      "POST /orders/ord_1/bins": () => {
        claimed = true;
        return [
          200,
          {
            added: ["BIN-004"],
            alreadyOnOrder: [],
            bins: [],
            inUse: [],
            overLimit: [],
          },
        ];
      },
    });
    render(<BinLookup code="bin-4" />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Add to Searcy move (2027-01-03)",
      })
    );
    expect(await screen.findByText("Empty · Kitchen")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      codes: ["BIN-004"],
    });
  });

  it("redeems the stashed invite token once", async () => {
    const token = "b".repeat(43);
    localStorage.setItem(
      "arkbins.invite",
      JSON.stringify({ at: Date.now(), token })
    );
    respond({
      "POST /invites/accept": () => [
        200,
        { alreadyJoined: false, orderId: "ord_1" },
      ],
    });
    render(<JoinInvite />);
    expect(await screen.findByText(/You’re in/u)).toBeTruthy();
    expect(calls).toEqual([
      { body: { token }, method: "POST", url: "/invites/accept" },
    ]);
    expect(localStorage.getItem("arkbins.invite")).toBeNull();
  });

  it("keeps the token for a retry when the network fails", async () => {
    const token = "c".repeat(43);
    localStorage.setItem(
      "arkbins.invite",
      JSON.stringify({ at: Date.now(), token })
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline")))
    );
    render(<JoinInvite />);
    expect(
      await screen.findByText(/Refresh this page to try again/u)
    ).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem("arkbins.invite") ?? "{}").token
    ).toBe(token);
  });

  it("explains a missing or used link without calling the API", async () => {
    respond({});
    render(<JoinInvite />);
    await waitFor(() =>
      expect(screen.getByText(/missing or was already opened/u)).toBeTruthy()
    );
    expect(calls).toEqual([]);
  });
});
