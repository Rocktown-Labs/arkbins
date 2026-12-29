// Who is signed in, and whether they are ArkBins crew (an admin grant on the server).
import { getSetCookie, storageAdapter } from "@better-auth/expo/client";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";

import { api, client, nativeOrigin } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { settle } from "@/lib/http";

export interface Me {
  id: string;
  email: string;
  name: string;
  role: "customer" | "admin" | "crew";
}

const RETRIES = 3;
const retryDelay = (tries: number) => 1500 * (tries + 1);

export const useMe = () => {
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const [me, setMe] = useState<Me | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!userId) {
      // oxlint-disable-next-line react/set-state-in-effect -- clear the crew profile when the session ends.
      setMe(null);
      setTries(0);
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void settle(api.me.$get()).then((reply) => {
      if (!active) {
        return null;
      }
      if (reply.ok && reply.body) {
        setMe(reply.body);
      } else if (tries < RETRIES) {
        timer = setTimeout(() => setTries((n) => n + 1), retryDelay(tries));
      }
      return null;
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId, tries]);
  return { session, me, isCrew: me?.role === "admin" };
};

// The magic link opens arkbins://auth/callback?cookie=... (added by the server's Expo
// plugin). Store that cookie where the Better Auth Expo client keeps it, then refresh.
export const acceptCallbackCookie = async (cookie: string) => {
  if (!nativeOrigin) {
    return false;
  }
  const storage = storageAdapter(SecureStore);
  const name = `${nativeOrigin.replace("://", "")}_cookie`;
  try {
    const previous = await storage.getItemAsync(name);
    await storage.setItemAsync(
      name,
      getSetCookie(cookie, previous ?? undefined)
    );
  } catch {
    return false;
  }
  authClient.$store.notify("$sessionSignal");
  return true;
};

// Public server settings: which sign-in options and which Turnstile site key apply.
export const useServerInfo = () => {
  const [info, setInfo] = useState<{
    google: boolean;
    testAccountSignIn: boolean;
    turnstileSiteKey: string;
    testPayments: boolean;
  }>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void settle(client.index.$get()).then((reply) => {
      // A 200 without a JSON body (for example an HTML error page) counts as a failed try.
      const loaded = reply.ok && reply.body;
      if (active && !loaded && tries < RETRIES) {
        timer = setTimeout(() => setTries((n) => n + 1), retryDelay(tries));
      } else if (active && reply.ok && reply.body) {
        setInfo({
          google: reply.body.google,
          testAccountSignIn: reply.body.testAccountSignIn === true,
          turnstileSiteKey: reply.body.turnstileSiteKey ?? "",
          testPayments: reply.body.paymentsMode !== "live",
        });
      }
      return null;
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tries]);
  return info;
};
