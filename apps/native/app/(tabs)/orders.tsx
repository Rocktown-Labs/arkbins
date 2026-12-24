// My orders: the signed-in customer's bookings, newest first (GET /api/orders).
import type { Order } from "@arkbins/api-client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, RefreshControl, ScrollView, View } from "react-native";

import {
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  Hint,
  Loading,
  Row,
} from "@/components/ui";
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

const OrdersScreen = () => {
  const router = useRouter();
  const { session } = useMe();
  const signedIn = Boolean(session.data?.user);
  const [orders, setOrders] = useState<Order[]>();
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const reply = await settle(api.orders.$get({ query: { limit: "50" } }));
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

  if (session.isPending) {
    return <Loading label="Checking your account…" />;
  }
  if (!signedIn) {
    if (orders !== undefined) {
      setOrders(undefined);
    }
    return (
      <View className="bg-cream-bg flex-1 justify-center gap-4 p-6">
        <Heading>Sign in to see your orders</Heading>
        <Body>Use the email you booked with.</Body>
        <Button label="Sign in" onPress={() => router.push("/account")} />
      </View>
    );
  }
  return (
    <ScrollView
      className="bg-cream-bg flex-1"
      contentContainerClassName="gap-4 p-4 pb-32"
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <ErrorText>{error}</ErrorText>
      {orders === undefined && !error ? (
        <Loading label="Loading orders…" />
      ) : null}
      {orders?.length === 0 ? (
        <Card>
          <Heading>No orders yet</Heading>
          <Button label="Book bins" onPress={() => router.push("/")} />
        </Card>
      ) : null}
      {orders?.map((order) => (
        <Card key={order.id}>
          <View className="flex-row items-center justify-between">
            <Heading>{kitName(order.kit)}</Heading>
            <Hint>{customerStatus(order.status).label}</Hint>
          </View>
          <Row label="Order" value={shortRef(order.id)} />
          <Row
            label="Delivery"
            value={`${formatOrderDate(order.startDate)}, ${windowText(order.deliveryWindow)}`}
          />
          <Row label="Pickup" value={formatOrderDate(order.endDate)} />
          <Row label="Pieces" value={pieceSummary(order)} />
          <Row
            label="Total"
            value={
              order.totalCents === null
                ? "Set at checkout"
                : formatCents(order.totalCents)
            }
          />
          {order.payment === "test" ? (
            <Hint>TEST ORDER. No money moved.</Hint>
          ) : null}
          <Button
            label="Open address in Maps"
            tone="secondary"
            onPress={() => {
              void Linking.openURL(mapsHref(order.deliveryAddress));
            }}
          />
        </Card>
      ))}
    </ScrollView>
  );
};

export default OrdersScreen;
