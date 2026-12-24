// ============================================================================
// LIQUID GLASS PLACEHOLDER. Owner: D-Neon (design).
//
// Every menu surface in the app reads its look from this one file: the tab bar, the
// screen headers and the floating step bar in the booking flow. These are plain, solid
// stand-ins so the flows can ship and be tested. Swap in the Liquid Glass design here
// (for example NativeTabs from expo-router/unstable-native-tabs, or expo-glass-effect
// surfaces) without touching the screens. Keep the exported names and props stable.
// Spec: /Users/newrgm/OpenBot/Shared/arkbins/design (D-Neon).
// ============================================================================
import type { Tabs } from "expo-router";
import { cn } from "heroui-native";
import type { ComponentProps, PropsWithChildren } from "react";
import { View } from "react-native";

import { BRAND } from "@/components/ui";

// PLACEHOLDER: solid tab bar.
type TabOptions = Extract<
  ComponentProps<typeof Tabs>["screenOptions"],
  { headerShown?: boolean }
>;

export const tabBarOptions: TabOptions = {
  headerShown: true,
  headerStyle: { backgroundColor: BRAND.creamBg },
  headerTintColor: BRAND.pine,
  headerTitleStyle: { color: BRAND.pine, fontWeight: "700" },
  headerShadowVisible: false,
  tabBarActiveTintColor: BRAND.pine,
  tabBarInactiveTintColor: BRAND.sage,
  tabBarStyle: {
    backgroundColor: "#FFFFFF",
    borderTopColor: BRAND.creamBorder,
  },
};

// PLACEHOLDER: solid stack header for pushed screens (crew steps, checkout result).
export const stackHeaderOptions = {
  headerStyle: { backgroundColor: BRAND.creamBg },
  headerTintColor: BRAND.pine,
  headerTitleStyle: { color: BRAND.pine, fontWeight: "700" as const },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: "minimal" as const,
};

// PLACEHOLDER: the bar that floats above content (booking step bar, crew action bar).
export const GlassBar = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <View
    className={cn(
      "border-cream-border gap-2 border-t bg-white px-4 pt-3 pb-6",
      className
    )}
  >
    {children}
  </View>
);
