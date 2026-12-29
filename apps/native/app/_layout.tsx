import "@/global.css";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider } from "heroui-native";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import {
  creamHeaderOptions,
  heroHeaderOptions,
  stackHeaderOptions,
} from "@/components/nav/glass";
import { AppThemeProvider } from "@/contexts/app-theme-context";
import { MoveProvider } from "@/contexts/move-context";
import { FONT_FILES, FONT_LOAD_TIMEOUT_MS } from "@/lib/fonts";
import { usePushNotifications } from "@/lib/push";
import { C } from "@/theme/tokens";

export const unstable_settings = {
  anchor: "(tabs)",
};

// Keep the splash up while fonts load. A rejection here is harmless (for example on a
// Fast Refresh after the splash is already gone).
SplashScreen.preventAutoHideAsync().catch(() => null);

// Fonts load, fail or time out: in every case the splash goes away and the app shows.
const useAppReady = () => {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const [timedOut, setTimedOut] = useState(false);

  const ready = fontsLoaded || Boolean(fontError) || timedOut;

  useEffect(() => {
    if (ready) {
      return;
    }
    const timer = setTimeout(() => setTimedOut(true), FONT_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (fontError) {
      console.warn(
        "Brand fonts failed to load, using system fonts.",
        fontError
      );
    }
  }, [fontError]);

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync().catch(() => null);
    }
  }, [ready]);

  return ready;
};

export default function Layout() {
  const ready = useAppReady();
  usePushNotifications();
  if (!ready) {
    return null;
  }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <AppThemeProvider>
          <HeroUINativeProvider>
            {/* oxlint-disable-next-line react/style-prop-object -- expo-status-bar takes a string style. */}
            <StatusBar style="light" />
            <MoveProvider>
              <Stack screenOptions={stackHeaderOptions}>
                <Stack.Screen
                  name="(tabs)"
                  options={{ headerShown: false, title: "Back" }}
                />
                <Stack.Screen
                  name="checkout"
                  options={{
                    title: "Payment",
                    presentation: "formSheet",
                    sheetGrabberVisible: true,
                    sheetAllowedDetents: [0.55, 1],
                    sheetCornerRadius: 44,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
                <Stack.Screen
                  name="crew/load/[id]"
                  options={{ ...heroHeaderOptions, title: "Pick & Load" }}
                />
                <Stack.Screen
                  name="crew/drop/[id]"
                  options={{ ...heroHeaderOptions, title: "Drop-off" }}
                />
                <Stack.Screen
                  name="crew/pickup/[id]"
                  options={{ ...heroHeaderOptions, title: "Pickup" }}
                />
                <Stack.Screen
                  name="crew/bin/[code]"
                  options={{ ...heroHeaderOptions, title: "Bin record" }}
                />
                <Stack.Screen
                  name="move/setup"
                  options={{ presentation: "modal", headerShown: false }}
                />
                <Stack.Screen
                  name="move/search"
                  options={{
                    presentation: "modal",
                    headerShown: false,
                    contentStyle: { backgroundColor: C.creamBg },
                  }}
                />
                <Stack.Screen
                  name="move/bin/[code]"
                  options={{ ...creamHeaderOptions, title: "" }}
                />
                <Stack.Screen
                  name="notifications"
                  options={{ ...creamHeaderOptions, title: "Notifications" }}
                />
                <Stack.Screen
                  name="ops/order/[id]"
                  options={{ ...creamHeaderOptions, title: "Order" }}
                />
                <Stack.Screen
                  name="auth/callback"
                  options={{ title: "Signing in", headerShown: false }}
                />
              </Stack>
            </MoveProvider>
          </HeroUINativeProvider>
        </AppThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
