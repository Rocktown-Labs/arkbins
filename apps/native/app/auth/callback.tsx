// Magic-link return: the server adds the session cookie as ?cookie=..., which the app
// stores like any other Better Auth Expo sign-in, then goes back to the tabs.
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { Button, ErrorText, Loading, Screen } from "@/components/ui";
import { acceptCallbackCookie } from "@/lib/session";

const AuthCallback = () => {
  const { cookie, error } = useLocalSearchParams<{
    cookie?: string;
    error?: string;
  }>();
  const router = useRouter();
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  useEffect(() => {
    if (!cookie) {
      // oxlint-disable-next-line react/set-state-in-effect -- a missing cookie is only known once the link opens the app.
      setState("failed");
      return;
    }
    void acceptCallbackCookie(cookie).then((ok) => {
      setState(ok ? "done" : "failed");
      return null;
    });
  }, [cookie]);
  if (state === "done") {
    return <Redirect href="/account" />;
  }
  if (state === "working") {
    return <Loading label="Signing you in…" />;
  }
  return (
    <Screen>
      <ErrorText>
        {error
          ? "That sign-in link expired or was already used."
          : "Sign-in didn't finish. Send a new link."}
      </ErrorText>
      <Button
        label="Back to sign in"
        onPress={() => router.replace("/account")}
      />
    </Screen>
  );
};

export default AuthCallback;
