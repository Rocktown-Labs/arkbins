import Constants from "expo-constants";
import { hc } from "hono/client";
import { Platform } from "react-native";

import { authClient } from "@/lib/auth-client";
import { ENV } from "@/src/env";

import type { AppType } from "../../server/src/index";

const isWeb = Platform.OS === "web";
// Native fetch sends no Origin header, so writes identify the app by its URL scheme, the same
// way the Better Auth Expo client does. Browsers (Expo web) send their own Origin and cookies.
const nativeOrigin = `${Constants.expoConfig?.scheme as string}://`;

const client = hc<AppType>(ENV.EXPO_PUBLIC_SERVER_URL, {
  headers: async (): Promise<Record<string, string>> =>
    isWeb
      ? {}
      : {
          cookie: await authClient.getCookie(),
          "expo-origin": nativeOrigin,
        },
  // A custom fetch, because a per-call `init` replaces the client-wide one.
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, credentials: isWeb ? "include" : "omit" }),
});

export const { api } = client;
