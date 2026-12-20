import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BinPhotos } from "../../components/bin-photos";

const photo = {
  addedBy: "u-owner",
  bytes: 9,
  canDelete: true,
  code: "BIN-001",
  contentType: "image/jpeg",
  createdAt: "2026-12-20T00:00:00.000Z",
  id: "p1",
};

describe("BinPhotos", () => {
  let photos: (typeof photo)[];
  let fetchMock: ReturnType<typeof vi.fn>;
  const api = (url: string, init?: RequestInit) => {
    if (url.endsWith("/bins/BIN-001/photos") && init?.method === "POST") {
      photos = [...photos, { ...photo, canDelete: false, id: "p2" }];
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
  };
  beforeEach(() => {
    photos = [photo];
    fetchMock = vi.fn(api);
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
    cleanup();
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
    // A helper sees a delete button only on photos the API lets them delete.
    expect(
      screen.getAllByRole("button", { name: "Delete photo from BIN-001" })
    ).toHaveLength(1);
  });

  it("shows a failed image as unavailable and keeps the rest", async () => {
    photos = [photo, { ...photo, id: "p2" }];
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      url.endsWith("/photos/p2")
        ? Promise.reject(new TypeError("network down"))
        : api(url, init)
    );
    render(<BinPhotos code="BIN-001" orderId="o1" />);
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findAllByAltText("Inside BIN-001")).toHaveLength(1);
    expect(screen.getByText("Photo unavailable")).toBeTruthy();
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
