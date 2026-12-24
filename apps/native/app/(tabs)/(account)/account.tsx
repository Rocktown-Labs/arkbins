// Account: email sign-in link (the same magic link as the website, opened back in the app
// at arkbins://auth/callback), password sign-in on test stages, and sign out.
import { useState } from "react";

import { Turnstile } from "@/components/turnstile";
import {
  Body,
  Button,
  Card,
  ErrorText,
  Field,
  Heading,
  Hint,
  Loading,
  Notice,
  Row,
  Screen,
  Title,
} from "@/components/ui";
import { serverURL } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { failure, send } from "@/lib/http";
import { useMe, useServerInfo } from "@/lib/session";

const CALLBACK_URL = "arkbins://auth/callback";

const AccountScreen = () => {
  const { session, me } = useMe();
  const info = useServerInfo();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const user = session.data?.user;
  if (session.isPending) {
    return <Loading label="Checking your account…" />;
  }
  if (user) {
    return (
      <Screen>
        <Title>Account</Title>
        <Card>
          <Row label="Name" value={user.name || "Not set"} />
          <Row label="Email" value={user.email} />
          {me?.role === "admin" ? (
            <Hint>
              Crew access is on. The Crew tab has Pick & Load, Drop-off and bin
              lookup.
            </Hint>
          ) : null}
          <Button
            label="Sign out"
            tone="secondary"
            onPress={() => {
              setSent("");
              setPassword("");
              void authClient.signOut();
            }}
          />
        </Card>
      </Screen>
    );
  }

  const sendLink = async () => {
    setBusy(true);
    setError("");
    const reply = await send(`${serverURL}/api/auth/sign-in/magic-link`, {
      method: "POST",
      json: {
        email: email.trim(),
        callbackURL: CALLBACK_URL,
        ...(token ? { "cf-turnstile-response": token } : {}),
      },
      headers: token ? { "cf-turnstile-response": token } : {},
    });
    setBusy(false);
    if (reply.ok) {
      setSent(email.trim());
      return;
    }
    setError(failure(reply, "Could not send a sign-in link. Try again."));
    setToken("");
    setResetKey((n) => n + 1);
  };

  const signInWithPassword = async () => {
    setBusy(true);
    setError("");
    const result = await authClient.signIn.email({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (result.error) {
      setError(
        result.error.status === 429
          ? failure({ status: 429, body: null }, "")
          : "Check your email and password, then try again."
      );
    }
  };

  return (
    <Screen>
      <Title>Sign in</Title>
      <Card>
        <Heading>Email me a sign-in link</Heading>
        <Body>Use the email you booked with. The link opens this app.</Body>
        <Field
          label="Email"
          value={email}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          onChangeText={setEmail}
        />
        <Turnstile
          siteKey={info?.turnstileSiteKey ?? ""}
          action="magic-link"
          resetKey={resetKey}
          onToken={setToken}
        />
        <Button
          label="Send sign-in link"
          testID="magic-link"
          busy={busy}
          disabled={
            !email.includes("@") || Boolean(info?.turnstileSiteKey && !token)
          }
          onPress={() => {
            void sendLink();
          }}
        />
        {sent ? <Notice>Check {sent} for your sign-in link.</Notice> : null}
      </Card>
      {info?.testAccountSignIn ? (
        <Card>
          <Heading>Test account</Heading>
          <Hint>Password sign-in works only on test and preview servers.</Hint>
          <Field
            label="Password"
            value={password}
            secureTextEntry
            textContentType="password"
            onChangeText={setPassword}
          />
          <Button
            label="Sign in with password"
            tone="secondary"
            testID="password-sign-in"
            busy={busy}
            disabled={!email.includes("@") || password.length === 0}
            onPress={() => {
              void signInWithPassword();
            }}
          />
        </Card>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
};

export default AccountScreen;
