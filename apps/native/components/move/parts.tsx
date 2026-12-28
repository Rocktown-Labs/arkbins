// Building blocks for the customer move screens (prototype customer-app-v2): the flat cream
// page header with the bell, the order card with its Booked / Delivery / Pickup timeline,
// tote cards, avatars, stat tiles and the search field. No gradients: cream, white and pine.
import type { Bin, Order } from "@arkbins/api-client";
import { useRouter } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import type { RefreshControlProps, StyleProp, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, Pill, ToteIcon } from "@/components/vibrant/kit";
import type { SymbolName } from "@/components/vibrant/kit";
import { PressScale } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { itemCount } from "@/lib/move";
import {
  customerStatus,
  formatOrderDate,
  kitName,
  shortRef,
  windowText,
} from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

export const PAGE_PAD = 20;

/** Cream page with the status-bar inset; content scrolls under nothing. */
export const MovePage = ({
  children,
  header,
  refresh,
  scroll = true,
}: {
  children: ReactNode;
  header: ReactNode;
  refresh?: ReactElement<RefreshControlProps>;
  scroll?: boolean;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{ flex: 1, backgroundColor: C.creamBg, paddingTop: insets.top }}
    >
      {header}
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: PAGE_PAD,
            paddingBottom: 140,
            gap: 16,
          }}
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          refreshControl={refresh}
        >
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </View>
  );
};

export const RoundButton = ({
  icon,
  label,
  onPress,
  badge,
  tone = "white",
}: {
  icon: SymbolName;
  label: string;
  onPress: () => void;
  badge?: number;
  tone?: "white" | "pine";
}) => (
  <PressScale
    accessibilityLabel={badge ? `${label}, ${badge} new` : label}
    feedback="select"
    hitSlop={6}
    onPress={onPress}
    style={{
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tone === "pine" ? C.pine : C.white,
      borderWidth: tone === "pine" ? 0 : 1,
      borderColor: C.creamBorder,
      boxShadow: SHADOW.card,
    }}
  >
    <Icon name={icon} size={18} color={tone === "pine" ? C.cream : C.pine} />
    {badge ? (
      <View
        style={{
          position: "absolute",
          top: 9,
          right: 10,
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: C.coral,
          borderWidth: 2,
          borderColor: C.white,
        }}
      />
    ) : null}
  </PressScale>
);

export const BellButton = ({ unread }: { unread: number }) => {
  const router = useRouter();
  return (
    <RoundButton
      icon="bell"
      label="Notifications"
      badge={unread}
      onPress={() => router.push("/notifications")}
    />
  );
};

/** Small line over a Fraunces title, with round buttons on the right. */
export const PageHeader = ({
  over,
  title,
  right,
}: {
  over?: string;
  title: string;
  right?: ReactNode;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: PAGE_PAD,
      paddingTop: 8,
      paddingBottom: 14,
    }}
  >
    <View style={{ flex: 1, gap: 2 }}>
      {over ? (
        <Text
          numberOfLines={1}
          style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: C.sage }}
        >
          {over}
        </Text>
      ) : null}
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={[TYPE.section, { fontSize: 30, lineHeight: 36 }]}
      >
        {title}
      </Text>
    </View>
    {right ? (
      <View style={{ flexDirection: "row", gap: 8 }}>{right}</View>
    ) : null}
  </View>
);

export const WhiteCard = ({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) => (
  <View
    style={[
      {
        padding: 16,
        gap: 12,
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
        boxShadow: SHADOW.card,
      },
      style,
    ]}
  >
    {children}
  </View>
);

type StepState = "done" | "now" | "next";

const stepStates = (
  status: Order["status"]
): [StepState, StepState, StepState] => {
  if (status === "booked") {
    return ["done", "now", "next"];
  }
  if (status === "delivered") {
    return ["done", "done", "now"];
  }
  return ["done", "done", "done"];
};

const DOT: Record<StepState, { bg: string; ink: string; border: string }> = {
  done: { bg: C.pine, ink: C.cream, border: C.pine },
  now: { bg: C.coralText, ink: C.white, border: C.coralText },
  next: { bg: C.white, ink: C.sage, border: C.creamBorder },
};

const TimelineStep = ({
  label,
  when,
  state,
  icon,
}: {
  label: string;
  when: string;
  state: StepState;
  icon: SymbolName;
}) => (
  <View
    style={{ flex: 1, alignItems: "center", gap: 6 }}
    accessible
    accessibilityLabel={`${label}, ${when}${state === "now" ? ", next up" : ""}`}
  >
    <View
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: DOT[state].bg,
        borderWidth: 1.5,
        borderColor: DOT[state].border,
      }}
    >
      <Icon
        name={state === "done" ? "checkmark" : icon}
        size={13}
        color={DOT[state].ink}
        weight="bold"
      />
    </View>
    <Text style={{ fontFamily: FONTS.bodyHeavy, fontSize: 12, color: C.pine }}>
      {label}
    </Text>
    <Text
      numberOfLines={1}
      style={{ fontFamily: FONTS.bodyMedium, fontSize: 11, color: C.sage }}
    >
      {when}
    </Text>
  </View>
);

const shortDay = (iso: string) => formatOrderDate(iso).replace(/, \d{4}$/u, "");

export const Timeline = ({
  order,
}: {
  order: Pick<
    Order,
    "status" | "createdAt" | "startDate" | "endDate" | "deliveryWindow"
  >;
}) => {
  const [booked, delivery, pickup] = stepStates(order.status);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
      <View
        style={{
          position: "absolute",
          left: "16%",
          right: "16%",
          top: 14,
          height: 2,
          backgroundColor: C.creamBorder,
        }}
      />
      <TimelineStep
        label="Booked"
        when={shortDay(order.createdAt.slice(0, 10))}
        state={booked}
        icon="checkmark"
      />
      <TimelineStep
        label="Delivery"
        when={`${shortDay(order.startDate)} · ${windowText(order.deliveryWindow).split(" – ")[0] ?? ""}`}
        state={delivery}
        icon="shippingbox.fill"
      />
      <TimelineStep
        label="Pickup"
        when={shortDay(order.endDate)}
        state={pickup}
        icon="arrow.uturn.left"
      />
    </View>
  );
};

export const OrderSummary = ({
  order,
  onPress,
}: {
  order: Order;
  onPress?: () => void;
}) => {
  const body = (
    <WhiteCard>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={TYPE.cardTitle}>{kitName(order.kit)}</Text>
          <Text style={[TYPE.mono, { fontSize: 12, color: C.sage }]}>
            Order {shortRef(order.id)}
          </Text>
        </View>
        <Pill
          label={customerStatus(order.status).label}
          tone={order.status === "delivered" ? "pine" : "coralSoft"}
        />
      </View>
      <Timeline order={order} />
    </WhiteCard>
  );
  if (!onPress) {
    return body;
  }
  return (
    <PressScale
      accessibilityLabel="Order details"
      onPress={onPress}
      feedback="select"
    >
      {body}
    </PressScale>
  );
};

export const Avatar = ({
  initials,
  accent,
  size = 40,
}: {
  initials: string;
  accent: string;
  size?: number;
}) => (
  <View
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: accent,
      borderWidth: 2,
      borderColor: C.white,
    }}
  >
    <Text
      style={{
        fontFamily: FONTS.bodyHeavy,
        fontSize: size * 0.36,
        color: C.white,
      }}
    >
      {initials || "?"}
    </Text>
  </View>
);

export const StatTile = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => (
  <View
    accessible
    accessibilityLabel={`${value} ${label}`}
    style={{
      flex: 1,
      paddingVertical: 14,
      paddingHorizontal: 12,
      gap: 2,
      borderRadius: RADIUS.chip + 2,
      borderCurve: "continuous",
      backgroundColor: C.white,
      borderWidth: 1,
      borderColor: C.creamBorder,
    }}
  >
    <Text style={[TYPE.price, { color: C.pine }]}>{value}</Text>
    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: C.sage }}>
      {label}
    </Text>
  </View>
);

export const SearchField = ({
  placeholder,
  onPress,
}: {
  placeholder: string;
  onPress: () => void;
}) => (
  <PressScale
    accessibilityRole="search"
    accessibilityLabel={placeholder}
    feedback="select"
    onPress={onPress}
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      height: 48,
      paddingHorizontal: 14,
      borderRadius: RADIUS.chip,
      borderCurve: "continuous",
      backgroundColor: C.white,
      borderWidth: 1,
      borderColor: C.creamBorder,
    }}
  >
    <Icon name="magnifyingglass" size={16} color={C.sage} />
    <Text
      style={{ fontFamily: FONTS.bodyMedium, fontSize: 15, color: "#8AA79C" }}
    >
      {placeholder}
    </Text>
  </PressScale>
);

const TOTE_W = 132;

export const binTone = (bin: Pick<Bin, "kind">) =>
  bin.kind === "donation"
    ? { lid: C.donationRed, label: "Donation" }
    : { lid: C.yellowLid, label: "Tote" };

const STATUS_LABEL: Record<Bin["status"], string> = {
  empty: "Empty",
  packing: "Packing",
  packed: "Packed",
  unpacked: "Unpacked",
};

export const ToteCard = ({
  bin,
  onPress,
  width = TOTE_W,
}: {
  bin: Bin;
  onPress: () => void;
  width?: number;
}) => {
  const n = itemCount(bin);
  const empty = bin.items.length === 0;
  return (
    <PressScale
      accessibilityLabel={`${bin.code}, ${bin.room ?? "no room"}, ${n} items, ${STATUS_LABEL[bin.status]}`}
      feedback="select"
      onPress={onPress}
      style={{
        width,
        padding: 12,
        gap: 8,
        borderRadius: RADIUS.card - 4,
        borderCurve: "continuous",
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
        boxShadow: empty ? undefined : SHADOW.card,
        opacity: empty ? 0.62 : 1,
      }}
    >
      <View
        style={{
          height: 64,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.cream,
        }}
      >
        <ToteIcon size={52} lid={binTone(bin).lid} />
      </View>
      <Text style={[TYPE.mono, { fontSize: 13.5, color: C.pine }]}>
        {bin.code}
      </Text>
      <Text
        numberOfLines={1}
        style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: C.sage }}
      >
        {empty
          ? "Nothing yet"
          : `${n} ${n === 1 ? "item" : "items"} · ${STATUS_LABEL[bin.status]}`}
      </Text>
    </PressScale>
  );
};

export const AddToteCard = ({
  label,
  onPress,
  width = TOTE_W,
}: {
  label: string;
  onPress: () => void;
  width?: number;
}) => (
  <PressScale
    accessibilityLabel={label}
    feedback="select"
    onPress={onPress}
    style={{
      width,
      minHeight: 150,
      padding: 12,
      gap: 8,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: RADIUS.card - 4,
      borderCurve: "continuous",
      borderWidth: 1.5,
      borderStyle: "dashed",
      borderColor: C.creamBorder,
    }}
  >
    <Icon name="qrcode.viewfinder" size={24} color={C.coralText} />
    <Text
      style={{
        textAlign: "center",
        fontFamily: FONTS.bodyBold,
        fontSize: 12.5,
        color: C.pine,
      }}
    >
      {label}
    </Text>
  </PressScale>
);

export const ToteRow = ({ children }: { children: ReactNode }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={{ marginHorizontal: -PAGE_PAD }}
    contentContainerStyle={{
      paddingHorizontal: PAGE_PAD,
      gap: 10,
      paddingVertical: 4,
    }}
  >
    {children}
  </ScrollView>
);

export const RowHead = ({
  title,
  aside,
  onPress,
}: {
  title: string;
  aside?: string;
  onPress?: () => void;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: 12,
      marginTop: 4,
    }}
  >
    <Text style={[TYPE.cardTitle, { fontSize: 19 }]} accessibilityRole="header">
      {title}
    </Text>
    {aside ? (
      <Text
        onPress={onPress}
        suppressHighlighting
        style={{
          fontFamily: FONTS.bodyBold,
          fontSize: 13,
          color: onPress ? C.coralText : C.sage,
        }}
      >
        {aside}
      </Text>
    ) : null}
  </View>
);
