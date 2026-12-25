import { Stack, useRouter } from "expo-router";

import { Body, Button, Card, Screen, Title } from "@/components/ui";

export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <Screen>
        <Card>
          <Title>Page not found</Title>
          <Body>That link doesn’t open anything in the ArkBins app.</Body>
          <Button label="Go to booking" onPress={() => router.replace("/")} />
        </Card>
      </Screen>
    </>
  );
}
