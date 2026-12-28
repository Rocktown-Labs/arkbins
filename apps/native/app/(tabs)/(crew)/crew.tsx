// Crew: booked orders (newest 100, soonest delivery first) with their load and drop-off state,
// delivered orders waiting for pickup, and bin lookup by sticker code or camera scan. Shown
// only to accounts with an admin grant.
// v2 look (mockup 03): donation-bin hero, glass lookup, filter pills, colour-coded dispatch cards
// and a floating glass Scan sticker | Next stop bar.
import type { Dispatch, Order } from "@arkbins/api-client";
import { canonicalBinCode } from "@arkbins/api-client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { ScrollView } from "react-native";

import { GlassBar, GlassSurface } from "@/components/nav/glass";
import { AppHeader } from "@/components/nav/header-menu";
import { Scanner } from "@/components/scanner";
import { Body, Button, ErrorText, Loading } from "@/components/ui";
import { DispatchCard } from "@/components/vibrant/cards";
import type { PieceChip, StripeTone } from "@/components/vibrant/cards";
import {
  CreamSheet,
  HeroHeader,
  PHOTOS,
  VibrantScroll,
} from "@/components/vibrant/hero";
import { EmptyState, Icon, Pill } from "@/components/vibrant/kit";
import type { PillTone } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { stamp } from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { useMe } from "@/lib/session";
import { kitName, shortRef, windowText } from "@/lib/shared";
import { C } from "@/theme/tokens";

type Stage = "needs" | "loaded" | "delivered" | "pickup";
type Filter = Stage | "all";

const STAGE: Record<
  Stage,
  { label: string; tone: StripeTone; pill: PillTone }
> = {
  needs: { label: "Needs load", tone: "coral", pill: "coral" },
  loaded: { label: "Loaded", tone: "sage", pill: "sage" },
  delivered: { label: "Delivered", tone: "pine", pill: "pine" },
  pickup: { label: "Pickup", tone: "coral", pill: "coral" },
};
const STAGES: Stage[] = ["needs", "loaded", "pickup", "delivered"];

const isToday = (iso: string | null | undefined) =>
  iso ? new Date(iso).toDateString() === new Date().toDateString() : false;

// A delivered order stays on the board until it's picked up: today's drop-offs sit under
// Delivered, older ones under Pickup.
const stageOf = (order: Order, d: Dispatch | undefined): Stage => {
  if (order.status === "delivered") {
    return isToday(d?.droppedAt) ? "delivered" : "pickup";
  }
  return d?.loadedAt ? "loaded" : "needs";
};

// The date that orders a card on the board: delivery for booked, return for pickup.
const boardDate = (order: Order) =>
  order.status === "delivered" ? order.endDate : order.startDate;

const dispatchNote = (d: Dispatch | undefined) => {
  if (d?.droppedAt) {
    return `Dropped off ${stamp(d.droppedAt)}`;
  }
  if (d?.arrivedAt) {
    return `Arrived ${stamp(d.arrivedAt)}`;
  }
  if (d?.enRouteAt) {
    return `On the way since ${stamp(d.enRouteAt)}`;
  }
  return d?.loadedAt ? `Loaded ${stamp(d.loadedAt)}` : undefined;
};

const chipsFor = (order: Order): PieceChip[] => {
  const chips: PieceChip[] = [
    {
      key: "totes",
      label: `${order.totes} totes`,
      tone: "yellow",
      dot: C.yellowLid,
    },
    {
      key: "dollies",
      label: `${order.dollies} ${order.dollies === 1 ? "dolly" : "dollies"}`,
      tone: "neutral",
    },
  ];
  if (order.donationTotes > 0) {
    chips.push({
      key: "donation",
      label: `${order.donationTotes} red donation`,
      tone: "red",
      dot: C.donationRed,
    });
  }
  if (order.payment === "test") {
    chips.push({ key: "test", label: "Test order", tone: "coralSoft" });
  }
  return chips;
};

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const TODAY = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const dayLabel = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
const todayEyebrow = () => TODAY.format(new Date()).replace(",", " ·");

/** Glass bin lookup over the hero: Mono code field plus a coral scan / look-up button. */
const GlassLookup = ({
  code,
  onChange,
  onSubmit,
  onScan,
}: {
  code: string;
  onChange: (t: string) => void;
  onSubmit: () => void;
  onScan: () => void;
}) => {
  const typed = code.trim().length > 0;
  return (
    <GlassSurface
      interactive
      onPhoto
      style={{
        marginTop: 18,
        height: 56,
        borderRadius: 28,
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: 18,
        paddingRight: 8,
        gap: 10,
      }}
    >
      <Icon name="magnifyingglass" size={16} color={C.cream} />
      <TextInput
        accessibilityLabel="Sticker code"
        value={code}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="search"
        placeholder="BIN-042"
        placeholderTextColor="rgba(255,240,214,0.6)"
        style={{
          flex: 1,
          height: 56,
          fontFamily: FONTS.monoBold,
          fontSize: 16,
          letterSpacing: 1,
          color: C.cream,
          fontVariant: ["tabular-nums"],
        }}
      />
      <PressScale
        testID={typed ? "bin-lookup" : "bin-scan"}
        accessibilityLabel={typed ? "Look up bin" : "Scan sticker"}
        feedback="light"
        hitSlop={6}
        onPress={typed ? onSubmit : onScan}
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.coralText,
          boxShadow: "0 6px 16px rgba(216,98,52,0.45)",
        }}
      >
        <Icon
          name={typed ? "arrow.right" : "qrcode.viewfinder"}
          size={18}
          color={C.white}
          weight="bold"
        />
      </PressScale>
    </GlassSurface>
  );
};

// oxlint-disable-next-line complexity -- one board: lookup, filters, list and the floating bar.
const CrewScreen = () => {
  const router = useRouter();
  const { isCrew, me, session } = useMe();
  const [orders, setOrders] = useState<Order[]>();
  const [dispatch, setDispatch] = useState<Record<string, Dispatch>>({});
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // The camera opens at the top of the sheet, so bring it into view from any scroll offset.
  const startScan = () => {
    setScanning(true);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const load = useCallback(async () => {
    const [list, done, board] = await Promise.all([
      settle(api.orders.$get({ query: { status: "booked", limit: "100" } })),
      settle(api.orders.$get({ query: { status: "delivered", limit: "50" } })),
      settle(api.admin.dispatch.$get()),
    ]);
    if (!(list.ok && board.ok && Array.isArray(list.body))) {
      setError(failure(list.ok ? board : list, "Couldn't load booked orders."));
      return;
    }
    const rows =
      (board.body as { dispatch?: Dispatch[] } | null)?.dispatch ?? [];
    const byOrder = Object.fromEntries(rows.map((d) => [d.orderId, d]));
    // The server marks an order delivered when it is dropped off; it stays delivered until
    // the crew picks the totes back up.
    const delivered = done.ok && Array.isArray(done.body) ? done.body : [];
    // Hermes has no Array#toSorted, so sort a fresh copy.
    const sorted = [...list.body, ...delivered];
    // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is missing on Hermes; `sorted` is a fresh copy.
    sorted.sort((a, b) => boardDate(a).localeCompare(boardDate(b)));
    setOrders(sorted);
    setDispatch(byOrder);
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
      haptic.error();
      setCodeError(
        "That isn’t an ArkBins sticker code (like BIN-042 or DON-01)."
      );
      return;
    }
    haptic.success();
    setCodeError("");
    setScanning(false);
    router.push({ pathname: "/crew/bin/[code]", params: { code: canonical } });
  };
  const openLoad = (id: string) =>
    router.push({ pathname: "/crew/load/[id]", params: { id } });
  const openDrop = (id: string) =>
    router.push({ pathname: "/crew/drop/[id]", params: { id } });
  const openPickup = (id: string) =>
    router.push({ pathname: "/crew/pickup/[id]", params: { id } });

  if (!(me || session.isPending || session.data?.user)) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 24,
          backgroundColor: C.creamBg,
        }}
      >
        <EmptyState
          icon={<Icon name="person.crop.circle" size={30} color={C.coral} />}
          title="Sign in for crew tools"
          body="Sign in with a crew account on the Account tab."
          action={
            <Button
              label="Go to Account"
              onPress={() => router.navigate("/account")}
            />
          }
        />
      </View>
    );
  }
  if (!me) {
    return (
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <Loading label="Checking crew access…" />
      </View>
    );
  }
  if (!isCrew) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 24,
          backgroundColor: C.creamBg,
        }}
      >
        <EmptyState
          icon={<Icon name="lock.fill" size={30} color={C.coral} />}
          title="Crew only"
          body="This account doesn’t have crew access."
        />
      </View>
    );
  }

  const actionsFor = (stage: Stage, id: string) => {
    if (stage === "delivered") {
      return;
    }
    if (stage === "pickup") {
      return (
        <View style={{ flex: 1 }}>
          <Button
            compact
            label="Start pickup"
            testID={`pickup-${id}`}
            icon={
              <Icon name="arrow.uturn.backward" size={14} color={C.white} />
            }
            onPress={() => openPickup(id)}
          />
        </View>
      );
    }
    return (
      <>
        <View style={{ flex: 1 }}>
          {stage === "needs" ? (
            <Button
              compact
              label="Pick & Load"
              icon={<Icon name="qrcode.viewfinder" size={14} color={C.white} />}
              onPress={() => openLoad(id)}
            />
          ) : (
            <Button
              compact
              tone="pine"
              label="Start drop-off"
              icon={<Icon name="truck.box" size={14} color={C.cream} />}
              onPress={() => openDrop(id)}
            />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            tone="secondary"
            label={stage === "needs" ? "Drop-off" : "Details"}
            onPress={() => (stage === "needs" ? openDrop(id) : openLoad(id))}
          />
        </View>
      </>
    );
  };

  const staged = (orders ?? []).map((order) => ({
    order,
    stage: stageOf(order, dispatch[order.id]),
  }));
  const counts = Object.fromEntries(
    STAGES.map((s) => [s, staged.filter((x) => x.stage === s).length])
  ) as Record<Stage, number>;
  const shown =
    filter === "all" ? staged : staged.filter((x) => x.stage === filter);
  const next =
    staged.find((x) => x.stage === "loaded") ??
    staged.find((x) => x.stage === "needs");

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <AppHeader
        wordmark="CREW"
        menuTitle="Crew"
        actions={[
          {
            key: "scan",
            label: "Scan sticker",
            icon: "qrcode.viewfinder",
            onPress: startScan,
          },
          {
            key: "refresh",
            label: "Refresh board",
            icon: "arrow.clockwise",
            onPress: () => {
              void load();
            },
          },
        ]}
      />
      <VibrantScroll
        ref={scrollRef}
        clearance="withBar"
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void load().finally(() => setRefreshing(false));
        }}
      >
        <HeroHeader
          photo={PHOTOS.donation}
          minHeight={300}
          eyebrow={todayEyebrow()}
          title="Today's"
          highlight="runs."
        >
          <GlassLookup
            code={code}
            onChange={(t) => {
              setCode(t);
              setCodeError("");
            }}
            onSubmit={() => openBin(code)}
            onScan={startScan}
          />
          {codeError ? (
            <Text
              accessibilityLiveRegion="polite"
              style={{
                marginTop: 8,
                fontFamily: FONTS.bodyBold,
                fontSize: 12.5,
                color: C.coral,
              }}
            >
              {codeError}
            </Text>
          ) : null}
        </HeroHeader>
        <CreamSheet>
          {scanning ? (
            <Scanner onScan={openBin} onClose={() => setScanning(false)} />
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {STAGES.map((s) => {
              const on = filter === "all" || filter === s;
              return (
                <PressScale
                  key={s}
                  feedback="select"
                  accessibilityRole="button"
                  accessibilityLabel={`${counts[s]} ${STAGE[s].label}`}
                  accessibilityState={{ selected: filter === s }}
                  onPress={() => setFilter(filter === s ? "all" : s)}
                  style={{ opacity: on ? 1 : 0.45 }}
                >
                  <Pill
                    label={`${counts[s]} ${STAGE[s].label}`}
                    tone={STAGE[s].pill}
                  />
                </PressScale>
              );
            })}
          </View>
          <ErrorText>{error}</ErrorText>
          {orders === undefined && !error ? (
            <Loading label="Loading orders…" />
          ) : null}
          {orders?.length === 0 ? (
            <EmptyState
              icon={<Icon name="truck.box" size={30} color={C.coral} />}
              title="No runs booked"
              body="New bookings show up here, soonest delivery first."
            />
          ) : null}
          {orders && orders.length > 0 && shown.length === 0 ? (
            <Body>No orders in this group.</Body>
          ) : null}
          {shown.map(({ order, stage }) => (
            <DispatchCard
              key={order.id}
              refText={shortRef(order.id)}
              title={kitName(order.kit)}
              status={STAGE[stage].label}
              tone={STAGE[stage].tone}
              when={
                stage === "pickup"
                  ? `Pickup ${dayLabel(order.endDate)}`
                  : `${dayLabel(order.startDate)} · ${windowText(order.deliveryWindow)}`
              }
              where={order.city}
              chips={chipsFor(order)}
              note={dispatchNote(dispatch[order.id])}
              actions={actionsFor(stage, order.id)}
            />
          ))}
        </CreamSheet>
      </VibrantScroll>
      <GlassBar>
        <View style={{ flex: 1, flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              label="Scan sticker"
              icon={<Icon name="qrcode.viewfinder" size={15} color={C.white} />}
              onPress={startScan}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Next stop"
              tone="soft"
              disabled={!next}
              icon={<Icon name="truck.box.fill" size={15} color={C.pine} />}
              onPress={() => {
                if (!next) {
                  return;
                }
                if (next.stage === "loaded") {
                  openDrop(next.order.id);
                } else {
                  openLoad(next.order.id);
                }
              }}
            />
          </View>
        </View>
      </GlassBar>
    </View>
  );
};

export default CrewScreen;
