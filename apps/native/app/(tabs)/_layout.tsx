// System tab bar. On iOS 26 this is the real Liquid Glass bar; it shrinks while the
// user scrolls down. Each tab group has its own native Stack for large-title headers.
import { NativeTabs } from "expo-router/native-tabs";
import { DynamicColorIOS, Platform } from "react-native";

import { BRAND } from "@/components/ui";
import { useMe } from "@/lib/session";

const tint =
  Platform.OS === "ios"
    ? DynamicColorIOS({ light: BRAND.pine, dark: BRAND.cream })
    : BRAND.pine;

const TabLayout = () => {
  const { isCrew } = useMe();
  return (
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={tint}>
      <NativeTabs.Trigger name="(book)">
        <NativeTabs.Trigger.Label>Book</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "shippingbox", selected: "shippingbox.fill" }}
          md="inventory_2"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(orders)">
        <NativeTabs.Trigger.Label>My orders</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "list.bullet.clipboard",
            selected: "list.bullet.clipboard.fill",
          }}
          md="assignment"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(crew)" hidden={!isCrew}>
        <NativeTabs.Trigger.Label>Crew</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="qrcode.viewfinder" md="qr_code_scanner" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(account)">
        <NativeTabs.Trigger.Label>Account</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "person.crop.circle",
            selected: "person.crop.circle.fill",
          }}
          md="account_circle"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
};

export default TabLayout;
