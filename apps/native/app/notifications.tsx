// Notifications (prototype screen 5a). Built from what the move records: helpers who joined,
// invites waiting, bins packed and pickup coming up. "Mark all read" is kept on this phone.
import { Stack, useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { PAGE_PAD, WhiteCard } from "@/components/move/parts";
import { EmptyState, Icon } from "@/components/vibrant/kit";
import type { SymbolName } from "@/components/vibrant/kit";
import { PressScale } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { FONTS } from "@/lib/fonts";
import { activityFeed, ago, isToday } from "@/lib/move";
import type { Activity } from "@/lib/move";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C } from "@/theme/tokens";

const ICONS: Record<
  Activity["kind"],
  { icon: SymbolName; bg: string; ink: string }
> = {
  delivered: { icon: "shippingbox.fill", bg: C.sageBg, ink: C.sage },
  invited: { icon: "envelope.fill", bg: C.cream, ink: C.coralText },
  joined: {
    icon: "person.crop.circle.badge.checkmark",
    bg: C.sageBg,
    ink: C.pine,
  },
  packed: { icon: "checkmark.seal.fill", bg: C.cream, ink: C.pine },
  pickup: { icon: "truck.box.fill", bg: "#FFE6D6", ink: C.coralText },
};

const Row = ({
  item,
  unread,
  onPress,
}: {
  item: Activity;
  unread: boolean;
  onPress?: () => void;
}) => {
  const look = ICONS[item.kind];
  return (
    <PressScale
      feedback="select"
      disabled={!onPress}
      onPress={onPress}
      accessibilityLabel={`${unread ? "New. " : ""}${item.title}. ${item.sub}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 10,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: look.bg,
        }}
      >
        <Icon name={look.icon} size={17} color={look.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 14.5, color: C.pine }}
        >
          {item.title}
        </Text>
        <Text
          style={{
            fontFamily: FONTS.bodyMedium,
            fontSize: 12.5,
            color: C.sage,
          }}
        >
          {item.sub}
        </Text>
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        <Text
          style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: C.sage }}
        >
          {ago(item.at)}
        </Text>
        {unread ? (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: C.coral,
            }}
          />
        ) : (
          <View style={{ height: 8 }} />
        )}
      </View>
    </PressScale>
  );
};

const MarkAllRead = ({ onPress }: { onPress: () => void }) => (
  <Text
    onPress={onPress}
    suppressHighlighting
    accessibilityRole="button"
    style={{
      fontFamily: FONTS.bodyBold,
      fontSize: 14,
      color: C.coralText,
      paddingHorizontal: 6,
    }}
  >
    Mark all read
  </Text>
);

const NotificationsScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const { move, seenAt, markAllRead, unread } = useMove();
  const feed = move ? activityFeed(move) : [];
  const today = feed.filter((a) => isToday(a.at));
  const earlier = feed.filter((a) => !isToday(a.at));

  const open = (item: Activity) => {
    if (item.kind !== "packed") {
      return;
    }
    const code = item.title.split(" ")[0] ?? "";
    return () =>
      router.push({ pathname: "/move/bin/[code]", params: { code } });
  };

  const group = (title: string, list: Activity[]) =>
    list.length === 0 ? null : (
      <View style={{ gap: 8 }}>
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: C.sage }}
          accessibilityRole="header"
        >
          {title}
        </Text>
        <WhiteCard style={{ gap: 0, paddingVertical: 6 }}>
          {list.map((item) => (
            <Row
              key={item.id}
              item={item}
              unread={!seenAt || item.at > seenAt}
              onPress={open(item)}
            />
          ))}
        </WhiteCard>
      </View>
    );

  return (
    <>
      <Stack.Screen
        options={{
          // oxlint-disable-next-line react/no-unstable-nested-components -- the header takes a render function; MarkAllRead is defined at the top level.
          headerRight: () =>
            unread > 0 ? <MarkAllRead onPress={markAllRead} /> : null,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ flex: 1, backgroundColor: C.creamBg }}
        contentContainerStyle={{
          padding: PAGE_PAD,
          gap: 18,
          paddingBottom: 60,
        }}
      >
        {feed.length === 0 ? (
          <EmptyState
            icon={<Icon name="bell" size={26} color={C.sage} />}
            title="All quiet"
            body="When a helper joins or a bin gets packed, it shows up here."
          />
        ) : null}
        {group("Today", today)}
        {group("Earlier", earlier)}
      </ScrollView>
    </>
  );
};

export default NotificationsScreen;
