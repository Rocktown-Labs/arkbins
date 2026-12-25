// Native client for the ArkBins API. Same typed Hono RPC client as the web app
// (@arkbins/api-client), plus the headers a native request needs.
import { createApiClient } from "@arkbins/api-client";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { authClient } from "@/lib/auth-client";
import { ENV } from "@/src/env";

const isWeb = Platform.OS === "web";

// Native fetch sends no Origin header, so writes name the app by its URL scheme, the same way
// the Better Auth Expo client does. The server accepts only "arkbins://" (apps/server/src/auth.ts).
const appOrigin = () => {
  const scheme = Constants.expoConfig?.scheme;
  if (typeof scheme !== "string") {
    throw new TypeError("apps/native/app.json needs a single app scheme");
  }
  return `${scheme}://`;
};
export const nativeOrigin = isWeb ? null : appOrigin();
export const serverURL = ENV.EXPO_PUBLIC_SERVER_URL;
// The web build signs in with the browser cookie; native sends the stored cookie by hand.
export const credentials: RequestCredentials = isWeb ? "include" : "omit";

export const authHeaders = async (): Promise<Record<string, string>> => {
  if (!nativeOrigin) {
    return {};
  }
  const cookie = await authClient.getCookie();
  return cookie
    ? { cookie, "expo-origin": nativeOrigin }
    : { "expo-origin": nativeOrigin };
};

export const client = createApiClient(serverURL, {
  headers: authHeaders,
  // A custom fetch, because a per-call `init` replaces the client-wide one.
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, credentials }),
});

export const { api } = client;
