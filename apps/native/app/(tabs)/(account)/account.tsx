// Account: email sign-in link (the same magic link as the website, opened back in the app
// at arkbins://auth/callback), password sign-in on test stages, and sign out.
// v2 look: pine hero with a glass avatar, grouped icon-tile settings, vibrant sign-in.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { GlassSurface } from "@/components/nav/glass";
import { AppHeader } from "@/components/nav/header-menu";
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
} from "@/components/ui";
import {
  CreamSheet,
  HeroHeader,
  VibrantScroll,
} from "@/components/vibrant/hero";
import { GroupCard, GroupRow, Icon, Pill } from "@/components/vibrant/kit";
import { haptic, useMotion } from "@/components/vibrant/motion";
import { serverURL } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { FONTS } from "@/lib/fonts";
import { failure, send } from "@/lib/http";
import { forgetPhone } from "@/lib/push";
import { useMe, useServerInfo } from "@/lib/session";
import { C } from "@/theme/tokens";

const CALLBACK_URL = "arkbins://auth/callback";
const AVATAR = 72;

const initials = (name: string, email: string) => {
  const words = (name || email).split(/[\s@._-]+/u).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
};

const GlassAvatar = ({ label }: { label: string }) => (
  <View
    style={{
      width: AVATAR,
      height: AVATAR,
      borderRadius: AVATAR / 2,
      overflow: "hidden",
      boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
    }}
  >
    <GlassSurface
      onPhoto
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: AVATAR / 2,
      }}
    >
      <Text
        style={{ fontFamily: FONTS.display, fontSize: 28, color: C.cream }}
        maxFontSizeMultiplier={1.2}
      >
        {label}
      </Text>
    </GlassSurface>
  </View>
);

const isStaffRole = (role?: string) => role === "admin" || role === "crew";

const AccountScreen = () => {
  const router = useRouter();
  const motion = useMotion();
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
  const isCrew = isStaffRole(me?.role);

  const signOut = async () => {
    haptic.light();
    setSent("");
    setPassword("");
    setError("");
    await forgetPhone();
    const result = await authClient.signOut().catch(() => null);
    if (!result || result.error) {
      haptic.error();
      setError("Could not sign out. Check your connection and try again.");
    }
  };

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
    // Turnstile tokens are single-use, so mint a fresh one after every send.
    setToken("");
    setResetKey((n) => n + 1);
    if (reply.ok) {
      haptic.success();
      setSent(email.trim());
      return;
    }
    haptic.error();
    setError(failure(reply, "Could not send a sign-in link. Try again."));
  };

  const signInWithPassword = async () => {
    setBusy(true);
    setError("");
    const result = await authClient.signIn
      .email({ email: email.trim(), password })
      .catch(() => null);
    setBusy(false);
    if (!result) {
      haptic.error();
      setError("Could not reach ArkBins. Check your connection and try again.");
      return;
    }
    if (result.error) {
      haptic.error();
      setError(
        result.error.status === 429
          ? failure({ status: 429, body: null }, "")
          : "Check your email and password, then try again."
      );
      return;
    }
    haptic.success();
  };

  if (session.isPending) {
    return (
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <Loading label="Checking your account…" />
      </View>
    );
  }

  if (user) {
    return (
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <AppHeader menuTitle="Account" />
        <VibrantScroll clearance="tabsOnly">
          <HeroHeader
            minHeight={250}
            eyebrow="Signed in"
            title="Hi,"
            highlight={`${(user.name || "there").split(" ")[0]}.`}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                marginTop: 16,
              }}
            >
              <GlassAvatar label={initials(user.name, user.email)} />
              <View style={{ flex: 1, gap: 6 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: FONTS.bodyBold,
                    fontSize: 15,
                    color: C.cream,
                  }}
                >
                  {user.email}
                </Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Pill
                    label={isCrew ? "Crew access" : "Customer"}
                    tone={isCrew ? "coral" : "glass"}
                    mono
                  />
                </View>
              </View>
            </View>
          </HeroHeader>
          <CreamSheet>
            <Animated.View entering={motion.enter} style={{ gap: 18 }}>
              <GroupCard title="Profile">
                <GroupRow
                  first
                  icon="person.fill"
                  label="Name"
                  value={user.name || "Not set"}
                />
                <GroupRow
                  icon="envelope.fill"
                  tileBg={C.cream}
                  tileInk={C.coralText}
                  label="Email"
                  value={user.email}
                />
              </GroupCard>
              <GroupCard title="Bookings">
                <GroupRow
                  first
                  icon="shippingbox.fill"
                  tileBg={C.cream}
                  tileInk={C.coralText}
                  label="My orders"
                  detail="Dates, pieces and receipts"
                  onPress={() => router.push("/orders")}
                />
                <GroupRow
                  icon="plus.circle.fill"
                  label="Book more bins"
                  onPress={() => router.push("/")}
                />
                {isCrew ? (
                  <GroupRow
                    icon="truck.box.fill"
                    tileBg={C.pine}
                    tileInk={C.coral}
                    label="Crew board"
                    detail="Pick & Load, Drop-off and bin lookup"
                    onPress={() => router.push("/crew")}
                  />
                ) : null}
              </GroupCard>
              <GroupCard title="Help">
                <GroupRow
                  first
                  icon="globe"
                  label="arkbins.com"
                  detail="Terms, privacy and FAQ"
                  onPress={() => {
                    void Linking.openURL("https://arkbins.com");
                  }}
                />
              </GroupCard>
              <GroupCard>
                <GroupRow
                  first
                  destructive
                  icon="rectangle.portrait.and.arrow.right"
                  label="Sign out"
                  testID="sign-out"
                  onPress={() => {
                    void signOut();
                  }}
                />
              </GroupCard>
            </Animated.View>
          </CreamSheet>
        </VibrantScroll>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <AppHeader menuTitle="Account" />
      <VibrantScroll clearance="tabsOnly">
        <HeroHeader
          minHeight={250}
          eyebrow="Welcome back"
          title="Sign in to"
          highlight="ArkBins."
        >
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 14,
              lineHeight: 20,
              color: "#CFE0D8",
              marginTop: 10,
            }}
          >
            See your orders, dates and receipts. Crew sign in here too.
          </Text>
        </HeroHeader>
        <CreamSheet>
          <Animated.View entering={motion.enter} style={{ gap: 14 }}>
            <Card>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
              >
                <Icon name="envelope.fill" size={18} color={C.coralText} />
                <Heading>Email me a sign-in link</Heading>
              </View>
              <Body>
                Use the email you booked with. The link opens this app.
              </Body>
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
                label="Send me a link"
                testID="magic-link"
                busy={busy}
                icon={<Icon name="paperplane.fill" size={14} color={C.white} />}
                disabled={
                  !email.includes("@") ||
                  Boolean(info?.turnstileSiteKey && !token)
                }
                onPress={() => {
                  void sendLink();
                }}
              />
              {sent ? (
                <Notice tone="sage">Check {sent} for your sign-in link.</Notice>
              ) : null}
            </Card>
            {info?.testAccountSignIn ? (
              <Card tone="cream">
                <Heading>Test account</Heading>
                <Hint>
                  Password sign-in works only on test and preview servers.
                </Hint>
                <Field
                  label="Password"
                  value={password}
                  secureTextEntry
                  textContentType="password"
                  onChangeText={setPassword}
                />
                <Button
                  label="Sign in with password"
                  tone="pine"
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
          </Animated.View>
        </CreamSheet>
      </VibrantScroll>
    </View>
  );
};

export default AccountScreen;
