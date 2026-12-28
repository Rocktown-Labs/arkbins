// Orders tab (prototype screen 1): shown when signed in with no active move. A flat cream
// "Welcome back" header with the bell, then past and cancelled bookings, newest first.
// Once an order is booked or delivered the Move tab takes over.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, RefreshControl, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import {
  BellButton,
  MovePage,
  OrderSummary,
  PageHeader,
  WhiteCard,
} from "@/components/move/parts";
import { Button, ErrorText, Loading, Notice } from "@/components/ui";
import { EmptyState, Icon, ToteIcon } from "@/components/vibrant/kit";
import { useMotion } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { FONTS } from "@/lib/fonts";
import { firstName } from "@/lib/move";
import { formatCents, mapsHref, pieceSummary } from "@/lib/shared";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C } from "@/theme/tokens";

const OrdersScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const motion = useMotion();
  const { orders, name, unread, error, refresh } = useMove();
  const [refreshing, setRefreshing] = useState(false);
  const first = firstName(name);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  let body = <Loading label="Loading orders" />;
  if (orders && orders.length === 0) {
    body = (
      <EmptyState
        icon={<ToteIcon size={40} />}
        title="No bins on the way"
        body="Book a package and your delivery, pickup and receipt will live here."
        action={<Button label="Book bins" onPress={() => router.push("/")} />}
      />
    );
  } else if (orders) {
    body = (
      <>
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: C.sage }}
        >
          {orders.length === 1 ? "1 booking" : `${orders.length} bookings`}
        </Text>
        {orders.map((order, i) => (
          <Animated.View
            key={order.id}
            entering={motion.enterAt(i)}
            style={{ gap: 8 }}
          >
            <OrderSummary order={order} />
            <WhiteCard
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 12,
              }}
            >
              <Text
                style={{
                  flex: 1,
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 13.5,
                  color: C.inkSoft,
                }}
              >
                {pieceSummary(order)}
              </Text>
              <Text
                style={{
                  fontFamily: FONTS.bodyBold,
                  fontSize: 14,
                  color: C.pine,
                }}
              >
                {order.totalCents === null
                  ? "Set at checkout"
                  : formatCents(order.totalCents)}
              </Text>
              <Text
                onPress={() => {
                  void Linking.openURL(mapsHref(order.deliveryAddress));
                }}
                suppressHighlighting
                accessibilityRole="link"
                accessibilityLabel="Open address in Maps"
              >
                <Icon name="map.fill" size={15} color={C.coralText} />
              </Text>
            </WhiteCard>
            {order.payment === "test" ? (
              <Notice tone="cream">TEST ORDER. No money moved.</Notice>
            ) : null}
          </Animated.View>
        ))}
        <Button
          label="Book another move"
          tone="soft"
          onPress={() => router.push("/")}
        />
      </>
    );
  }

  return (
    <MovePage
      header={
        <PageHeader
          title={first ? `Welcome back, ${first}` : "Welcome back"}
          right={<BellButton unread={unread} />}
        />
      }
      refresh={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void onRefresh();
          }}
          tintColor={C.pine}
        />
      }
    >
      <ErrorText>{error}</ErrorText>
      <View style={{ gap: 12 }}>{body}</View>
    </MovePage>
  );
};

export default OrdersScreen;
