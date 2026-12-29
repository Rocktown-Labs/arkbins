// Phone pushes: ask once after sign-in, hand the Expo push token to the server, and open
// the customer's orders when a push is tapped. The server sends the pushes
// (apps/server/src/push.ts). A build without an EAS project id cannot get a token, so it
// skips quietly and the emails still go out.
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { settle } from "@/lib/http";

Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
});

const projectId = (): string | undefined =>
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

// Ask permission and get this phone's Expo token. Null on a simulator, a refusal, or a
// build that has no EAS project yet.
export const phonePushToken = async (): Promise<string | null> => {
  const id = projectId();
  if (Platform.OS === "web" || !Device.isDevice || !id) {
    console.info("push: skipped", {
      device: Device.isDevice,
      projectId: Boolean(id),
    });
    return null;
  }
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Rental updates",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  const granted = current.granted
    ? current
    : await Notifications.requestPermissionsAsync();
  if (!granted.granted) {
    return null;
  }
  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId: id });
    return token.data;
  } catch (error) {
    console.warn("push: no token", error);
    return null;
  }
};

let registered: string | null = null;

const register = async () => {
  const token = await phonePushToken();
  if (!token) {
    return;
  }
  const platform = Platform.OS === "ios" ? "ios" : "android";
  const reply = await settle(
    api["push-tokens"].$post({ json: { token, platform } })
  );
  if (reply.ok) {
    registered = token;
  }
};

// Call before signing out, while the session still works, so the phone stops getting
// pushes for that account.
export const forgetPhone = async () => {
  if (!registered) {
    return;
  }
  const token = registered;
  registered = null;
  await settle(api["push-tokens"].$delete({ json: { token } }));
};

const openFromPush = (response: Notifications.NotificationResponse | null) => {
  const data = response?.notification.request.content.data;
  if (data && typeof data.orderId === "string") {
    router.push("/orders");
  }
};

export const usePushNotifications = () => {
  const userId = authClient.useSession().data?.user.id;
  useEffect(() => {
    if (userId) {
      void register();
    }
  }, [userId]);
  useEffect(() => {
    openFromPush(Notifications.getLastNotificationResponse());
    const sub =
      Notifications.addNotificationResponseReceivedListener(openFromPush);
    return () => sub.remove();
  }, []);
};
