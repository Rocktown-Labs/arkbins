// Write requests must come from the website (Origin) or the native app (expo-origin).
import { describe, expect, test } from "bun:test";

import { writeOriginAllowed } from "../src/auth";
import { app } from "../src/index";

const WEB = "https://arkbins-web.example.invalid";
const env = { ORIGIN: WEB, AUTH_URL: "https://api.example.invalid" };

// An auth path outside the allowlist answers 404 once the origin check passes, without
// touching D1, so the status shows which side of the check the request landed on.
const post = async (headers: Record<string, string>) => {
  const res = await app.request(
    "/api/auth/not-a-route",
    { method: "POST", headers },
    env
  );
  return res.status;
};

describe("write origin check", () => {
  test("accepts the website origin", async () => {
    expect(await post({ origin: WEB })).toBe(404);
  });

  test("accepts the native app when no Origin is sent", async () => {
    expect(await post({ "expo-origin": "arkbins://" })).toBe(404);
  });

  test("rejects other browser origins, even with expo-origin", async () => {
    expect(await post({ origin: "https://evil.example" })).toBe(403);
    expect(
      await post({
        origin: "https://evil.example",
        "expo-origin": "arkbins://",
      })
    ).toBe(403);
  });

  test("rejects requests with neither header or another scheme", async () => {
    expect(await post({})).toBe(403);
    expect(await post({ "expo-origin": "exp://192.168.0.2:8081" })).toBe(403);
    expect(await post({ "expo-origin": "arkbins://evil" })).toBe(403);
  });

  test("writeOriginAllowed prefers Origin over expo-origin", () => {
    const headers = new Headers({ origin: WEB, "expo-origin": "arkbins://" });
    expect(writeOriginAllowed(headers, WEB)).toBe(true);
    expect(writeOriginAllowed(new Headers({ origin: "null" }), WEB)).toBe(
      false
    );
  });
});
