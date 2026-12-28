import { Stack } from "expo-router/stack";

import { stackHeaderOptions } from "@/components/nav/glass";

// Flat cream screens draw their own header row (title, bell, actions).
const Layout = () => (
  <Stack screenOptions={stackHeaderOptions}>
    <Stack.Screen name="orders" options={{ headerShown: false }} />
  </Stack>
);

export default Layout;
