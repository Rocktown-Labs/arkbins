// One native Stack per tab. The root screen opens on a full-bleed pine hero, so its header is
// transparent with no title (the hero carries it); AppHeader adds the glass wordmark and menu.
import { Stack } from "expo-router/stack";

import { heroHeaderOptions, stackHeaderOptions } from "@/components/nav/glass";

export const TabStack = ({
  screen,
  title,
}: {
  screen: "index" | "orders" | "crew" | "account";
  /** Back-button label for screens pushed on top; not drawn in the header itself. */
  title: string;
}) => (
  <Stack screenOptions={stackHeaderOptions}>
    <Stack.Screen
      name={screen}
      options={{ ...heroHeaderOptions, headerBackTitle: title }}
    />
  </Stack>
);
