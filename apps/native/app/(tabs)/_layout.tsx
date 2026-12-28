// System tab bar. On iOS 26 this is the real Liquid Glass bar; it shrinks while the
// user scrolls down. Each tab group has its own native Stack.
// Which tabs show (prototype customer-app-v2):
//   signed out:            Book · Account
//   signed in, no move:    Book · Orders · Account
//   active move:           Move · Bins · Account, plus Scan as the separate round button
//   staff (an admin grant):  Crew · Ops · Account. The customer tabs are hidden so the crew
//   app stays about runs, not booking.
import { NativeTabs } from "expo-router/native-tabs";
import { DynamicColorIOS, Platform } from "react-native";

import { BRAND } from "@/components/ui";
import { useMove } from "@/contexts/move-context";
import { useMe } from "@/lib/session";

const tint =
  Platform.OS === "ios"
    ? DynamicColorIOS({ light: BRAND.pine, dark: BRAND.cream })
    : BRAND.pine;

const TabLayout = () => {
  const { isCrew } = useMe();
  const { signedIn, order } = useMove();
  // Staff see only their tools, even if their account also has a move.
  const moving = Boolean(order) && !isCrew;
  const customer = !isCrew;
  return (
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={tint}>
      <NativeTabs.Trigger name="(move)" hidden={!moving}>
        <NativeTabs.Trigger.Label>Move</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "house", selected: "house.fill" }}
          md="home"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(bins)" hidden={!moving}>
        <NativeTabs.Trigger.Label>Bins</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "shippingbox", selected: "shippingbox.fill" }}
          md="inventory_2"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(book)" hidden={moving || !customer}>
        <NativeTabs.Trigger.Label>Book</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "shippingbox", selected: "shippingbox.fill" }}
          md="inventory_2"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="(orders)"
        hidden={moving || !signedIn || !customer}
      >
        <NativeTabs.Trigger.Label>Orders</NativeTabs.Trigger.Label>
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
        <NativeTabs.Trigger.Icon sf="truck.box" md="local_shipping" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(ops)" hidden={!isCrew}>
        <NativeTabs.Trigger.Label>Ops</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "tray.full", selected: "tray.full.fill" }}
          md="inbox"
        />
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
      <NativeTabs.Trigger
        name="(scan)"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- NativeTabs role sets the iOS tab slot, not an ARIA role.
        role="search"
        hidden={!moving}
        disableAutomaticSearchActivation
      >
        <NativeTabs.Trigger.Label>Scan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="qrcode.viewfinder" md="qr_code_scanner" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
};

export default TabLayout;
