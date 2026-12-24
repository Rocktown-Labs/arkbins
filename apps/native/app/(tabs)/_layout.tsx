import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";

import { tabBarOptions } from "@/components/nav/glass";
import { useMe } from "@/lib/session";

type IconName = ComponentProps<typeof Ionicons>["name"];
const tabIcon =
  (name: IconName) =>
  // oxlint-disable-next-line react/display-name -- small icon renderers for the tab bar.
  ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} size={size} color={color} />
  );
const BOOK_ICON = tabIcon("cube-outline");
const ORDERS_ICON = tabIcon("receipt-outline");
const CREW_ICON = tabIcon("qr-code-outline");
const ACCOUNT_ICON = tabIcon("person-circle-outline");

// Tab look comes from components/nav/glass.tsx (Liquid Glass placeholder, owned by D-Neon).
const TabLayout = () => {
  const { isCrew } = useMe();
  return (
    <Tabs screenOptions={tabBarOptions}>
      <Tabs.Screen
        name="index"
        options={{ title: "Book", tabBarIcon: BOOK_ICON }}
      />
      <Tabs.Screen
        name="orders"
        options={{ title: "My orders", tabBarIcon: ORDERS_ICON }}
      />
      <Tabs.Screen
        name="crew"
        options={{
          title: "Crew",
          href: isCrew ? undefined : null,
          tabBarIcon: CREW_ICON,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: "Account", tabBarIcon: ACCOUNT_ICON }}
      />
    </Tabs>
  );
};

export default TabLayout;
