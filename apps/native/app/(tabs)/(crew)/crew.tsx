// Crew: booked orders (newest 100, soonest delivery first) with their load and drop-off state, and bin lookup by
// sticker code or camera scan. Shown only to accounts with an admin grant.
import type { Dispatch, Order } from "@arkbins/api-client";
import { canonicalBinCode } from "@arkbins/api-client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { Scanner } from "@/components/scanner";
import {
  Body,
  Button,
  Card,
  ErrorText,
  Field,
  Heading,
  Hint,
  Loading,
  Row,
  Screen,
  Title,
} from "@/components/ui";
import { api } from "@/lib/api";
import { stamp } from "@/lib/crew";
import { failure, settle } from "@/lib/http";
import { useMe } from "@/lib/session";
import {
  formatOrderDate,
  kitName,
  pieceSummary,
  shortRef,
  windowText,
} from "@/lib/shared";

const dispatchLabel = (d: Dispatch | undefined) => {
  if (d?.droppedAt) {
    return `Dropped off ${stamp(d.droppedAt)}`;
  }
  if (d?.arrivedAt) {
    return `Arrived ${stamp(d.arrivedAt)}`;
  }
  if (d?.enRouteAt) {
    return `On the way since ${stamp(d.enRouteAt)}`;
  }
  return d?.loadedAt ? `Loaded ${stamp(d.loadedAt)}` : "Not loaded";
};

const CrewScreen = () => {
  const router = useRouter();
  const { isCrew, me } = useMe();
  const [orders, setOrders] = useState<Order[]>();
  const [dispatch, setDispatch] = useState<Record<string, Dispatch>>({});
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    const [list, board] = await Promise.all([
      settle(api.orders.$get({ query: { status: "booked", limit: "100" } })),
      settle(api.admin.dispatch.$get()),
    ]);
    if (!(list.ok && board.ok && Array.isArray(list.body))) {
      setError(failure(list.ok ? board : list, "Couldn't load booked orders."));
      return;
    }
    const rows =
      (board.body as { dispatch?: Dispatch[] } | null)?.dispatch ?? [];
    // Hermes has no Array#toSorted, so sort a fresh copy.
    const sorted = [...list.body];
    // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is missing on Hermes; `sorted` is a fresh copy.
    sorted.sort((a, b) => a.startDate.localeCompare(b.startDate));
    setOrders(sorted);
    setDispatch(Object.fromEntries(rows.map((d) => [d.orderId, d])));
    setError("");
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (isCrew) {
        void load();
      }
    }, [isCrew, load])
  );

  const openBin = (raw: string) => {
    const canonical = canonicalBinCode(raw);
    if (!canonical) {
      setCodeError(
        "That isn’t an ArkBins sticker code (like BIN-042 or DON-01)."
      );
      return;
    }
    setCodeError("");
    setScanning(false);
    router.push({ pathname: "/crew/bin/[code]", params: { code: canonical } });
  };

  if (!me) {
    return <Loading label="Checking crew access…" />;
  }
  if (!isCrew) {
    return (
      <Screen>
        <Body>This account doesn’t have crew access.</Body>
      </Screen>
    );
  }
  return (
    <Screen>
      <Title>Crew</Title>
      <Card>
        <Heading>Bin lookup</Heading>
        <Field
          label="Sticker code"
          value={code}
          autoCapitalize="characters"
          placeholder="BIN-042"
          error={codeError}
          onChangeText={setCode}
          onSubmitEditing={() => openBin(code)}
        />
        {scanning ? (
          <Scanner onScan={openBin} onClose={() => setScanning(false)} />
        ) : (
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Button
                label="Look up"
                testID="bin-lookup"
                onPress={() => openBin(code)}
              />
            </View>
            <View className="flex-1">
              <Button
                label="Scan sticker"
                tone="secondary"
                onPress={() => setScanning(true)}
              />
            </View>
          </View>
        )}
      </Card>
      <Heading>Booked orders</Heading>
      <Hint>The 100 most recent bookings, sorted by delivery date.</Hint>
      <ErrorText>{error}</ErrorText>
      {orders === undefined && !error ? (
        <Loading label="Loading orders…" />
      ) : null}
      {orders?.length === 0 ? <Hint>No booked orders right now.</Hint> : null}
      {orders?.map((order) => (
        <Card key={order.id}>
          <View className="flex-row items-center justify-between">
            <Heading>{shortRef(order.id)}</Heading>
            <Hint>
              {order.payment === "test" ? "TEST ORDER" : kitName(order.kit)}
            </Hint>
          </View>
          <Row
            label="Delivery"
            value={`${formatOrderDate(order.startDate)}, ${windowText(order.deliveryWindow)}`}
          />
          <Row label="City" value={order.city} />
          <Row label="Pieces" value={pieceSummary(order)} />
          <Row label="Status" value={dispatchLabel(dispatch[order.id])} />
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Button
                label="Pick & Load"
                onPress={() =>
                  router.push({
                    pathname: "/crew/load/[id]",
                    params: { id: order.id },
                  })
                }
              />
            </View>
            <View className="flex-1">
              <Button
                label="Drop-off"
                tone="secondary"
                onPress={() =>
                  router.push({
                    pathname: "/crew/drop/[id]",
                    params: { id: order.id },
                  })
                }
              />
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  );
};

export default CrewScreen;
