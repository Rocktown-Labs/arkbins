// Move tab (prototype screens 2 and 5). Before setup: the order card, its timeline and a
// "Set up your move" card with three steps. Once set up: search, stats, recently packed bins
// and the people helping. Both show how the delivery is received (contactless, code or scan).
import type { Bin } from "@arkbins/api-client";
import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import {
  AddToteCard,
  Avatar,
  BellButton,
  MovePage,
  OrderSummary,
  PageHeader,
  RowHead,
  SearchField,
  StatTile,
  ToteCard,
  ToteRow,
  WhiteCard,
} from "@/components/move/parts";
import { ReceivingCard } from "@/components/move/receiving-card";
import { Button, ErrorText, Loading, Notice } from "@/components/ui";
import { Icon } from "@/components/vibrant/kit";
import { useMotion } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { FONTS } from "@/lib/fonts";
import { binCounts, daysLeft, firstName, sortedCopy } from "@/lib/move";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, TYPE } from "@/theme/tokens";

const RECENT = 8;

const SETUP_STEPS = [
  { icon: "person.2.fill", text: "Add the people helping you pack" },
  { icon: "square.grid.2x2.fill", text: "Pick the rooms you're packing" },
  { icon: "hand.raised.fill", text: "Choose how you receive the delivery" },
  {
    icon: "qrcode.viewfinder",
    text: "Scan a sticker on each tote as you fill it",
  },
] as const;

const SetupCard = ({ onStart }: { onStart: () => void }) => (
  <WhiteCard>
    <Text style={TYPE.cardTitle}>Set up your move</Text>
    <Text style={[TYPE.body, { color: C.inkSoft }]}>
      Three quick steps, so every bin knows its room and who packed it, and the
      crew knows how to hand them over.
    </Text>
    {SETUP_STEPS.map((step, i) => (
      <View
        key={step.text}
        style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
      >
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: C.cream,
          }}
        >
          <Text style={[TYPE.mono, { fontSize: 13, color: C.pine }]}>
            {i + 1}
          </Text>
        </View>
        <Icon name={step.icon} size={15} color={C.sage} />
        <Text style={[TYPE.body, { flex: 1 }]}>{step.text}</Text>
      </View>
    ))}
    <Button label="Start setup" onPress={onStart} testID="start-setup" />
  </WhiteCard>
);

const recentBins = (bins: readonly Bin[]) =>
  sortedCopy(
    bins.filter((b) => b.items.length > 0),
    (a, b) => b.updatedAt.localeCompare(a.updatedAt)
  ).slice(0, RECENT);

const MoveScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const motion = useMotion();
  const { name, order, move, error, refresh, unread } = useMove();
  const [refreshing, setRefreshing] = useState(false);
  const hello = firstName(name);

  if (!order) {
    return (
      <MovePage header={<PageHeader title="Your move" />}>
        <Loading label="Loading your move…" />
      </MovePage>
    );
  }
  const setUp = Boolean(move && move.rooms.length > 0);
  const counts = move ? binCounts(move.bins, move.order) : null;
  const recent = move ? recentBins(move.bins) : [];
  const delivered = order.status === "delivered";
  const left = daysLeft(order.endDate);

  return (
    <MovePage
      header={
        <PageHeader
          title={hello ? `Welcome, ${hello}` : "Welcome"}
          right={<BellButton unread={unread} />}
        />
      }
      refresh={
        <RefreshControl
          refreshing={refreshing}
          tintColor={C.pine}
          onRefresh={() => {
            setRefreshing(true);
            void refresh().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <ErrorText>{error}</ErrorText>
      {setUp ? (
        <SearchField
          placeholder="Find anything you packed"
          onPress={() => router.push("/move/search")}
        />
      ) : null}
      <Animated.View entering={motion.enterAt(0)}>
        <OrderSummary order={order} />
      </Animated.View>
      <ReceivingCard />
      {move && !setUp && move.role === "owner" ? (
        <Animated.View entering={motion.enterAt(1)}>
          <SetupCard onStart={() => router.push("/move/setup")} />
        </Animated.View>
      ) : null}
      {setUp && counts ? (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <StatTile
              value={`${counts.labeled}/${counts.rented}`}
              label="labeled"
            />
            <StatTile value={String(counts.items)} label="items" />
            <StatTile
              value={String(left)}
              label={left === 1 ? "day left" : "days left"}
            />
          </View>
          {delivered ? null : (
            <Notice tone="sage">
              Your totes arrive on delivery day. Scan a sticker on each one as
              you start packing it.
            </Notice>
          )}
          <RowHead
            title="Recently packed"
            aside="All bins"
            onPress={() => router.navigate("/bins")}
          />
          <ToteRow>
            {recent.map((bin) => (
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
            {delivered ? (
              <AddToteCard
                label="Scan a sticker to start a bin"
                onPress={() => router.navigate("/scan")}
              />
            ) : null}
          </ToteRow>
        </>
      ) : null}
      {move && move.members.length > 0 ? (
        <>
          <RowHead
            title="Helpers"
            aside={move.role === "owner" ? "Edit" : undefined}
            onPress={
              move.role === "owner"
                ? () => router.push("/move/setup")
                : undefined
            }
          />
          <WhiteCard
            style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <View style={{ flexDirection: "row" }}>
              {move.members.slice(0, 5).map((m, i) => (
                <View key={m.id} style={{ marginLeft: i === 0 ? 0 : -10 }}>
                  <Avatar initials={m.initials} accent={m.accent} size={38} />
                </View>
              ))}
            </View>
            <Text
              numberOfLines={2}
              style={{
                flex: 1,
                fontFamily: FONTS.bodyBold,
                fontSize: 13.5,
                color: C.pine,
              }}
            >
              {move.members.map((m) => m.name).join(", ")}
            </Text>
          </WhiteCard>
        </>
      ) : null}
    </MovePage>
  );
};

export default MoveScreen;
