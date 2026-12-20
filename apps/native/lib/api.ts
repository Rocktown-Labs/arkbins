import Constants from "expo-constants";
import { hc } from "hono/client";
import { Platform } from "react-native";

import { authClient } from "@/lib/auth-client";
import { ENV } from "@/src/env";

import type { AppType } from "../../server/src/index";

const isWeb = Platform.OS === "web";
// Native fetch sends no Origin header, so writes identify the app by its URL scheme, the same
// way the Better Auth Expo client does. Browsers (Expo web) send their own Origin and cookies.
const scheme = Constants.expoConfig?.scheme;
const nativeOrigin = typeof scheme === "string" ? `${scheme}://` : null;

// Fail at startup: a missing scheme would otherwise surface as generic 403s on every write.
if (!(isWeb || nativeOrigin)) {
  throw new Error("apps/native/app.json needs a single app scheme");
}

const nativeHeaders = async (): Promise<Record<string, string>> => ({
  cookie: await authClient.getCookie(),
  "expo-origin": nativeOrigin ?? "",
});

const client = hc<AppType>(ENV.EXPO_PUBLIC_SERVER_URL, {
  headers: async () => (isWeb ? {} : await nativeHeaders()),
  // A custom fetch, because a per-call `init` replaces the client-wide one.
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, credentials: isWeb ? "include" : "omit" }),
});

export const { api } = client;
