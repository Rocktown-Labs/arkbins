// One native Stack per tab: large iOS title that collapses into the glass header
// as the screen scrolls.
import { Stack } from "expo-router/stack";

import { largeTitleOptions, stackHeaderOptions } from "@/components/nav/glass";

export const TabStack = ({
  screen,
  title,
}: {
  screen: "index" | "orders" | "crew" | "account";
  title: string;
}) => (
  <Stack screenOptions={stackHeaderOptions}>
    <Stack.Screen name={screen} options={{ ...largeTitleOptions, title }} />
  </Stack>
);
