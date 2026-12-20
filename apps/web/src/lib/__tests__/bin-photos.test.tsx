import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BinPhotos } from "../../components/bin-photos";

const photo = {
  addedBy: "u-owner",
  bytes: 9,
  code: "BIN-001",
  contentType: "image/jpeg",
  createdAt: "2026-12-20T00:00:00.000Z",
  id: "p1",
};

describe("BinPhotos", () => {
  let photos: (typeof photo)[];
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    photos = [photo];
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith("/bins/BIN-001/photos") && init?.method === "POST") {
        photos = [...photos, { ...photo, id: "p2" }];
        return Promise.resolve(Response.json({ photo }, { status: 201 }));
      }
      if (url.endsWith("/bins/BIN-001/photos")) {
        return Promise.resolve(Response.json({ photos }));
      }
      return Promise.resolve(
        new Response(new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), {
          headers: { "Content-Type": "image/jpeg" },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:photo"),
        revokeObjectURL: vi.fn(),
      })
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists photos with the session cookie and uploads a new one", async () => {
    render(<BinPhotos code="BIN-001" orderId="o1" />);
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findAllByAltText("Inside BIN-001")).toHaveLength(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      credentials: "include",
    });

    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "box.jpg", {
      type: "image/jpeg",
    });
    fireEvent.change(screen.getByLabelText("Add a photo"), {
      target: { files: [file] },
    });
    await waitFor(async () => {
      expect(await screen.findAllByAltText("Inside BIN-001")).toHaveLength(2);
    });
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST"
    );
    expect(post?.[0]).toContain("/api/orders/o1/bins/BIN-001/photos");
    expect(post?.[1]?.headers).toEqual({ "Content-Type": "image/jpeg" });
  });

  it("shows the server's reason when storage is not set up", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        Response.json(
          { error: "Photo storage isn’t set up on this server yet" },
          { status: 503 }
        )
      )
    );
    render(<BinPhotos code="BIN-001" orderId="o1" />);
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByText(/isn’t set up/u)).toBeTruthy();
  });
});
