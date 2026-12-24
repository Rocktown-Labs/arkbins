import "@/global.css";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider } from "heroui-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { stackHeaderOptions } from "@/components/nav/glass";
import { AppThemeProvider } from "@/contexts/app-theme-context";

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function Layout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <AppThemeProvider>
          <HeroUINativeProvider>
            {/* oxlint-disable-next-line react/style-prop-object -- expo-status-bar takes a string style. */}
            <StatusBar style="dark" />
            <Stack screenOptions={stackHeaderOptions}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="checkout"
                options={{ title: "Payment", presentation: "modal" }}
              />
              <Stack.Screen
                name="crew/load/[id]"
                options={{ title: "Pick & Load" }}
              />
              <Stack.Screen
                name="crew/drop/[id]"
                options={{ title: "Drop-off" }}
              />
              <Stack.Screen
                name="crew/bin/[code]"
                options={{ title: "Bin record" }}
              />
              <Stack.Screen
                name="auth/callback"
                options={{ title: "Signing in", headerShown: false }}
              />
            </Stack>
          </HeroUINativeProvider>
        </AppThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
