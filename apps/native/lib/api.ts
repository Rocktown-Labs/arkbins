import { hc } from "hono/client";

import { authClient } from "@/lib/auth-client";
import { ENV } from "@/src/env";

import type { AppType } from "../../server/src/index";

const client = hc<AppType>(ENV.EXPO_PUBLIC_SERVER_URL, {
  headers: async () => ({ cookie: await authClient.getCookie() }),
});

export const { api } = client;
