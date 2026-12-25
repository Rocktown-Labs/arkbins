// My orders: the signed-in customer's bookings, newest first (GET /api/orders).
// v2 look: crates hero, colour-striped order cards and a vibrant empty state.
import type { Order } from "@arkbins/api-client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { Linking, View } from "react-native";
import Animated from "react-native-reanimated";

import { AppHeader } from "@/components/nav/header-menu";
import { Button, ErrorText, Loading, Notice } from "@/components/ui";
import { OrderCard } from "@/components/vibrant/cards";
import type { StripeTone } from "@/components/vibrant/cards";
import {
  CreamSheet,
  HeroHeader,
  PHOTOS,
  VibrantScroll,
} from "@/components/vibrant/hero";
import {
  EmptyState,
  Icon,
  SectionHead,
  ToteIcon,
} from "@/components/vibrant/kit";
import { useMotion } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { failure, settle } from "@/lib/http";
import { useMe } from "@/lib/session";
import {
  customerStatus,
  formatCents,
  formatOrderDate,
  kitName,
  mapsHref,
  pieceSummary,
  shortRef,
  windowText,
} from "@/lib/shared";
import { C } from "@/theme/tokens";

const TONE: Record<Order["status"], StripeTone> = {
  booked: "coral",
  delivered: "pine",
  picked_up: "sage",
  cancelled: "neutral",
};

const arrow = <Icon name="arrow.right" size={14} color={C.white} />;

/** The newest orders shown. The count reads "50+" when the list may be capped. */
const PAGE_SIZE = 50;
const totalText = (n: number) => `${n}${n >= PAGE_SIZE ? "+" : ""} total`;

const OrdersScreen = () => {
  const router = useRouter();
  const motion = useMotion();
  const { session } = useMe();
  const signedIn = Boolean(session.data?.user);
  const [orders, setOrders] = useState<Order[]>();
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const reply = await settle(
      api.orders.$get({ query: { limit: String(PAGE_SIZE) } })
    );
    if (reply.ok && Array.isArray(reply.body)) {
      setOrders(reply.body);
      setError("");
      return;
    }
    setError(failure(reply, "Could not load your orders."));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) {
        void load();
      }
    }, [load, signedIn])
  );

  // Signed out: drop the last account's orders (React's guarded
  // "adjust state during render" pattern, no effect needed).
  if (!(signedIn || session.isPending) && (orders !== undefined || error)) {
    setOrders(undefined);
    setError("");
  }
  const upcoming = orders?.filter((o) => o.status === "booked").length ?? 0;

  let body: ReactNode = null;
  if (session.isPending) {
    body = <Loading label="Checking your account…" />;
  } else if (!signedIn) {
    body = (
      <EmptyState
        icon={<Icon name="person.crop.circle.fill" size={34} color={C.coral} />}
        title="Sign in to see your orders"
        body="Use the email you booked with. Your bins, dates and receipts show up here."
        action={
          <Button
            label="Sign in"
            icon={arrow}
            onPress={() => router.push("/account")}
          />
        }
      />
    );
  } else if (orders === undefined) {
    body = error ? null : <Loading label="Loading orders…" />;
  } else if (orders.length === 0) {
    body = (
      <EmptyState
        icon={<ToteIcon size={40} />}
        title="No bins on the way"
        body="Book a package and your delivery, pickup and receipt will live here."
        action={
          <Button
            label="Book bins"
            icon={arrow}
            onPress={() => router.push("/")}
          />
        }
      />
    );
  } else {
    body = (
      <>
        <SectionHead title="Your bookings" aside={totalText(orders.length)} />
        {orders.map((order, i) => (
          <Animated.View
            key={order.id}
            entering={motion.enterAt(i)}
            layout={motion.layout}
          >
            <OrderCard
              refText={shortRef(order.id)}
              title={kitName(order.kit)}
              status={customerStatus(order.status).label}
              tone={TONE[order.status]}
              when={`${formatOrderDate(order.startDate)} · ${windowText(order.deliveryWindow)} → ${formatOrderDate(order.endDate)}`}
              pieces={pieceSummary(order)}
              total={
                order.totalCents === null
                  ? "Set at checkout"
                  : formatCents(order.totalCents)
              }
            >
              {order.payment === "test" ? (
                <Notice tone="cream">TEST ORDER. No money moved.</Notice>
              ) : null}
              <Button
                label="Open address in Maps"
                tone="soft"
                compact
                icon={<Icon name="map.fill" size={14} color={C.pine} />}
                onPress={() => {
                  void Linking.openURL(mapsHref(order.deliveryAddress));
                }}
              />
            </OrderCard>
          </Animated.View>
        ))}
      </>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <AppHeader menuTitle="My orders" />
      <VibrantScroll
        clearance="tabsOnly"
        refreshing={refreshing}
        onRefresh={
          signedIn
            ? () => {
                setRefreshing(true);
                void load().finally(() => setRefreshing(false));
              }
            : undefined
        }
      >
        <HeroHeader
          photo={PHOTOS.crates}
          eyebrow={
            signedIn && orders
              ? `${upcoming} upcoming · ${totalText(orders.length)}`
              : "Your bookings"
          }
          title="My"
          highlight="orders."
        />
        <CreamSheet>
          <ErrorText>{error}</ErrorText>
          {body}
        </CreamSheet>
      </VibrantScroll>
    </View>
  );
};

export default OrdersScreen;
