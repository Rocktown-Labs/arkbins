// Bins tab (prototype screen 6): every sticker on the order, one horizontal row per room.
// Empty bins are dimmed; Donations comes last with a card that opens the scanner.
import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, Text, View } from "react-native";

import {
  AddToteCard,
  BellButton,
  MovePage,
  PageHeader,
  RoundButton,
  RowHead,
  SearchField,
  ToteCard,
  ToteRow,
} from "@/components/move/parts";
import { ErrorText, Loading } from "@/components/ui";
import { EmptyState, Icon, Segments } from "@/components/vibrant/kit";
import { useMove } from "@/contexts/move-context";
import { FONTS } from "@/lib/fonts";
import { binsByRoom, filterBins } from "@/lib/move";
import type { BinFilter } from "@/lib/move";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C } from "@/theme/tokens";

const FILTERS: readonly { key: BinFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "packed", label: "Packed" },
  { key: "empty", label: "Empty" },
];

const BinsScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const { move, unread, error, refresh } = useMove();
  const [filter, setFilter] = useState<BinFilter>("all");
  const [refreshing, setRefreshing] = useState(false);

  if (!move) {
    return <Loading label="Loading your bins" />;
  }
  const delivered = move.order.status === "delivered";
  const shown = filterBins(move.bins, filter);
  const groups = binsByRoom(shown, move.rooms, { keepEmpty: filter === "all" });
  const scan = () => router.push("/scan");

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  let body = (
    <EmptyState
      icon={<Icon name="shippingbox" size={28} color={C.sage} />}
      title="No bins yet"
      body={
        delivered
          ? "Scan the sticker on a tote to add it to this order."
          : "Your totes arrive on delivery day. Scan each sticker then."
      }
    />
  );
  if (move.bins.length > 0 && shown.length === 0) {
    body = (
      <Text
        style={{
          fontFamily: FONTS.bodyMedium,
          fontSize: 14,
          color: C.sage,
          textAlign: "center",
          paddingVertical: 24,
        }}
      >
        {filter === "packed"
          ? "No bins are marked packed yet."
          : "Every bin has something in it."}
      </Text>
    );
  }

  return (
    <MovePage
      header={
        <PageHeader
          title="Bins"
          right={
            <>
              <BellButton unread={unread} />
              {delivered ? (
                <RoundButton
                  icon="plus"
                  label="Add a bin"
                  tone="pine"
                  onPress={scan}
                />
              ) : null}
            </>
          }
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
      <SearchField
        placeholder={`Search ${move.bins.length} ${move.bins.length === 1 ? "bin" : "bins"}`}
        onPress={() => router.push("/move/search")}
      />
      <Segments
        options={FILTERS}
        value={filter}
        onChange={setFilter}
        label="Show bins"
      />
      <ErrorText>{error}</ErrorText>
      {shown.length === 0
        ? body
        : groups.map((group) => {
            const count = group.bins.length;
            return (
              <View key={group.room} style={{ gap: 8 }}>
                <RowHead
                  title={group.room}
                  aside={`${count} ${count === 1 ? "bin" : "bins"}`}
                />
                <ToteRow>
                  {group.bins.map((bin) => (
                    <ToteCard
                      key={bin.code}
                      bin={bin}
                      onPress={() =>
                        router.push({
                          pathname: "/move/bin/[code]",
                          params: { code: bin.code },
                        })
                      }
                    />
                  ))}
                  {group.donation && delivered ? (
                    <AddToteCard
                      label="Scan a sticker to add a bin"
                      onPress={scan}
                    />
                  ) : null}
                </ToteRow>
              </View>
            );
          })}
    </MovePage>
  );
};

export default BinsScreen;
