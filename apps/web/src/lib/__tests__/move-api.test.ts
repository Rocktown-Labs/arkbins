import { describe, expect, it } from "vitest";

import type { Bin } from "../../../../server/src/moves";
import {
  addScannedCode,
  binCodeFromPath,
  clearInviteToken,
  groupBinsByRoom,
  inviteTokenFromHash,
  nextBinStatus,
  packedCount,
  parseBinCodes,
  peekInviteToken,
  safeStorage,
  scanNote,
  stashInviteToken,
  withoutCodes,
} from "../move-api";

const bin = (
  code: string,
  room: string | null,
  status: Bin["status"] = "empty"
): Bin => ({
  assigneeId: null,
  code,
  items: [],
  kind: code.startsWith("DON") ? "donation" : "tote",
  label: null,
  room,
  status,
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const memory = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => data.delete(key),
    setItem: (key: string, value: string) => data.set(key, value),
  };
};
const token = `${"a".repeat(40)}_-Z`;

describe("move board helpers", () => {
  it("cycles bin status empty → packing → packed → unpacked → empty", () => {
    expect(nextBinStatus("empty")).toBe("packing");
    expect(nextBinStatus("packing")).toBe("packed");
    expect(nextBinStatus("packed")).toBe("unpacked");
    expect(nextBinStatus("unpacked")).toBe("empty");
  });

  it("parses pasted, scanned and sloppy sticker codes once each", () => {
    expect(
      parseBinCodes(
        "bin-1, BIN002\nhttps://arkbins.com/q/BIN-003?src=sticker DON-1; don07 BIN-001 BIN-1000 DON-100 BIN-0 hello"
      )
    ).toEqual(["BIN-001", "BIN-002", "BIN-003", "DON-01", "DON-07"]);
  });

  it("groups bins by the customer's rooms, extra rooms, then unassigned", () => {
    const groups = groupBinsByRoom(
      [
        bin("BIN-002", null),
        bin("BIN-003", "Garage"),
        bin("BIN-001", "Kitchen", "packed"),
      ],
      ["Kitchen", "Bedroom"]
    );
    expect(groups.map((g) => [g.room, g.bins.map((b) => b.code)])).toEqual([
      ["Kitchen", ["BIN-001"]],
      ["Bedroom", []],
      ["Garage", ["BIN-003"]],
      ["Unassigned", ["BIN-002"]],
    ]);
    expect(
      packedCount([
        bin("BIN-001", null, "packed"),
        bin("BIN-002", null, "unpacked"),
        bin("BIN-003", null),
      ])
    ).toBe(2);
  });

  it("reads bin codes from /q/ and /bin/ paths only", () => {
    expect(binCodeFromPath("/q/BIN-001")).toBe("BIN-001");
    expect(binCodeFromPath("/bin/DON-02/")).toBe("DON-02");
    expect(binCodeFromPath("/bin/%E0%A4%A")).toBe("");
    expect(binCodeFromPath("/dashboard")).toBe("");
  });
});

describe("invite token handoff", () => {
  it("only accepts a well-formed token from the fragment", () => {
    expect(inviteTokenFromHash(`#t=${token}`)).toBe(token);
    expect(inviteTokenFromHash("#t=short")).toBe("");
    expect(inviteTokenFromHash("")).toBe("");
  });

  it("keeps the token across the sign-in redirect and hands it over once", () => {
    const storage = memory();
    expect(stashInviteToken(`#t=${token}`, storage, 1000)).toBe(token);
    expect(peekInviteToken(storage, 2000)).toBe(token);
    clearInviteToken(storage);
    expect(peekInviteToken(storage, 2000)).toBe("");
  });

  it("drops a stale or tampered stash and stores nothing without a token", () => {
    const storage = memory();
    expect(stashInviteToken("", storage)).toBe("");
    expect(storage.data.size).toBe(0);
    stashInviteToken(`#t=${token}`, storage, 0);
    expect(peekInviteToken(storage, 2 * 60 * 60 * 1000)).toBe("");
    expect(peekInviteToken(storage, -1)).toBe("");
    storage.setItem("arkbins.invite", "not json");
    expect(peekInviteToken(storage)).toBe("");
    storage.setItem("arkbins.invite", JSON.stringify({ at: 0, token: "x" }));
    expect(peekInviteToken(storage, 1)).toBe("");
  });

  it("survives storage that throws", () => {
    const broken = safeStorage({
      getItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(stashInviteToken(`#t=${token}`, broken)).toBe(token);
    expect(peekInviteToken(broken)).toBe("");
    expect(() => clearInviteToken(broken)).not.toThrow();
    expect(peekInviteToken(safeStorage(null))).toBe("");
  });
});

describe("addScannedCode", () => {
  it("appends a scanned sticker once and ignores other QR codes", () => {
    let draft = addScannedCode("", "https://arkbins.com/q/BIN-004?src=sticker");
    expect(draft).toBe("BIN-004");
    draft = addScannedCode(draft, "https://arkbins.com/q/DON-02");
    expect(draft).toBe("BIN-004, DON-02");
    expect(addScannedCode(draft, "https://arkbins.com/q/bin-4")).toBe(draft);
    expect(addScannedCode(draft, "https://example.com/menu")).toBe(draft);
  });

  it("says whether a scan was added, already listed, or not a sticker", () => {
    expect(scanNote("", "https://arkbins.com/q/BIN-004")).toBe(
      "Added BIN-004 to the list."
    );
    expect(scanNote("BIN-004", "https://arkbins.com/q/BIN-004")).toBe(
      "BIN-004 is already in the list."
    );
    expect(scanNote("", "https://example.com/menu")).toBe(
      "That QR code isn’t an ArkBins sticker."
    );
  });

  it("keeps codes scanned during a submit when clearing the sent ones", () => {
    expect(
      withoutCodes("BIN-001, BIN-002, BIN-007", ["BIN-001", "BIN-002"])
    ).toBe("BIN-007");
    expect(withoutCodes("BIN-001", ["BIN-001"])).toBe("");
  });
});
