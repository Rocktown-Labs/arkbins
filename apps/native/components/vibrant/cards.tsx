// v2 cards: package picker, ticket receipt, crew dispatch and customer order cards
// (vibrant-mobile-spec.md sections 4, 5, 7, 8).
import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
} from "react-native-reanimated";

import { ToteBrandMark } from "@/components/vibrant/hero";
import { Icon, Pill } from "@/components/vibrant/kit";
import type { PillTone } from "@/components/vibrant/kit";
import { PressScale, SPRING, useMotion } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { C, PINE_GRADIENT, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

// ---------------------------------------------------------------------------
// PackageCard
// ---------------------------------------------------------------------------
const Radio = ({ on }: { on: boolean }) => {
  const progress = useDerivedValue(() => withSpring(on ? 1 : 0, SPRING));
  const dot = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.6 + progress.value * 0.4 }],
  }));
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: on ? 0 : 1.5,
        borderColor: C.creamBorder,
        backgroundColor: on ? C.coral : C.white,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Animated.Text
        style={[
          { fontFamily: FONTS.bodyHeavy, fontSize: 13, color: C.pine },
          dot,
        ]}
      >
        ✓
      </Animated.Text>
    </View>
  );
};

export const PackageCard = ({
  name,
  bins,
  dollies,
  blankets,
  benefit,
  price,
  selected,
  popular = false,
  onPress,
}: {
  name: string;
  bins: number;
  dollies: number;
  blankets: boolean;
  benefit: string;
  price: string;
  selected: boolean;
  popular?: boolean;
  onPress: () => void;
}) => {
  const { width } = useWindowDimensions();
  const ink = selected ? C.cream : C.pine;
  const soft = selected ? "rgba(255,240,214,0.72)" : C.inkSoft;
  const parts = [
    `${bins} bins`,
    `${dollies} ${dollies === 1 ? "dolly" : "dollies"}`,
  ];
  if (blankets && width >= 360) {
    parts.push("blankets");
  }
  return (
    <PressScale
      accessibilityRole="radio"
      accessibilityLabel={`${[name, ...parts, ...(blankets && width < 360 ? ["blankets"] : [])].join(", ")}, ${price}${popular ? ", most popular" : ""}`}
      accessibilityState={{ selected }}
      feedback="select"
      onPress={onPress}
      style={{ marginTop: popular ? 10 : 0 }}
    >
      <View
        style={{
          borderRadius: RADIUS.card,
          borderCurve: "continuous",
          borderWidth: selected ? 0 : 1,
          borderColor: C.creamBorder,
          backgroundColor: C.white,
          boxShadow: selected ? SHADOW.selected : SHADOW.card,
          overflow: "hidden",
        }}
      >
        {selected ? (
          <LinearGradient
            colors={PINE_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ position: "absolute", inset: 0 }}
          />
        ) : null}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 14,
            paddingHorizontal: 16,
            paddingTop: popular ? 22 : 14,
          }}
        >
          <Radio on={selected} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text
              numberOfLines={1}
              style={[TYPE.cardTitle, { color: ink }]}
              maxFontSizeMultiplier={1.3}
            >
              {name}
            </Text>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
            >
              <Icon
                name="shippingbox.fill"
                size={11}
                color={selected ? C.coral : C.sage}
              />
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: FONTS.bodyBold,
                  fontSize: 12,
                  color: soft,
                }}
              >
                {parts.join(" · ")}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONTS.bodySemiBold,
                fontSize: 11.5,
                color: selected ? "#A9D1C0" : C.sage,
              }}
            >
              {benefit}
            </Text>
          </View>
          <Text
            style={[
              TYPE.price,
              { color: selected ? C.coral : C.pine, textAlign: "right" },
            ]}
            maxFontSizeMultiplier={1.3}
          >
            {price}
          </Text>
        </View>
      </View>
      {popular ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: 16,
            paddingHorizontal: 10,
            height: 22,
            borderRadius: 11,
            justifyContent: "center",
            backgroundColor: C.coralText,
            boxShadow: SHADOW.cta,
          }}
        >
          <Text
            style={[
              TYPE.eyebrow,
              { fontSize: 9.5, color: C.white, letterSpacing: 1 },
            ]}
          >
            Most popular
          </Text>
        </View>
      ) : null}
    </PressScale>
  );
};

// ---------------------------------------------------------------------------
// ReceiptCard: deep pine ticket with perforations and edge notches.
// ---------------------------------------------------------------------------
export interface ReceiptLine {
  key: string;
  label: string;
  detail?: string;
  value: string;
  /** Square colour marker before the label (red donation bin). */
  dot?: string;
  muted?: boolean;
}

const PERF = 10;

const Perforation = () => (
  <View
    style={{
      height: PERF,
      marginVertical: 2,
      justifyContent: "center",
      marginHorizontal: -16,
    }}
    accessibilityElementsHidden
  >
    <View
      style={{
        marginHorizontal: PERF,
        borderTopWidth: 1.5,
        borderStyle: "dashed",
        borderColor: "rgba(255,240,214,0.28)",
      }}
    />
    {(["left", "right"] as const).map((side) => (
      <View
        key={side}
        style={{
          position: "absolute",
          [side]: -PERF / 2,
          top: 0,
          width: PERF,
          height: PERF,
          borderRadius: PERF / 2,
          backgroundColor: C.creamBg,
        }}
      />
    ))}
  </View>
);

export const ReceiptCard = ({
  lines,
  meta,
  totalLabel,
  total,
  footnote,
}: {
  lines: ReceiptLine[];
  meta: ReceiptLine[];
  totalLabel: string;
  total: string;
  footnote?: string;
}) => (
  <View
    style={{
      borderRadius: RADIUS.receipt,
      borderCurve: "continuous",
      boxShadow: SHADOW.receipt,
      paddingHorizontal: 16,
      paddingVertical: 12,
      overflow: "hidden",
    }}
  >
    <LinearGradient
      colors={[C.pineCard, C.pine, C.pineDeep]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0.4, y: 1 }}
      style={{ position: "absolute", inset: 0 }}
    />
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ToteBrandMark size={30} />
        <Text style={[TYPE.wordmark, { fontSize: 15 }]}>ARKBINS</Text>
      </View>
    </View>
    <Perforation />
    <View style={{ gap: 9 }}>
      {lines.map((l) => (
        <View
          key={l.key}
          style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}
          accessible
          accessibilityLabel={`${l.label}${l.detail ? `, ${l.detail}` : ""}: ${l.value}`}
        >
          {l.dot ? (
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                marginTop: 5,
                backgroundColor: l.dot,
              }}
            />
          ) : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 14.5,
                color: l.muted ? "rgba(255,240,214,0.78)" : C.cream,
              }}
            >
              {l.label}
            </Text>
            {l.detail ? (
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 12,
                  color: "rgba(255,240,214,0.62)",
                }}
              >
                {l.detail}
              </Text>
            ) : null}
          </View>
          <Text
            style={[
              TYPE.mono,
              { fontSize: 14.5, color: l.muted ? "#A9D1C0" : C.cream },
            ]}
          >
            {l.value}
          </Text>
        </View>
      ))}
    </View>
    <Perforation />
    <View style={{ gap: 8 }}>
      {meta.map((m) => (
        <View key={m.key} style={{ gap: 2 }}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              columnGap: 8,
            }}
          >
            <Text style={[TYPE.eyebrow, { color: "rgba(255,240,214,0.7)" }]}>
              {m.label}
            </Text>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 12,
                color: C.cream,
              }}
            >
              {m.value}
            </Text>
          </View>
          {m.detail ? (
            <Text
              style={{
                fontFamily: FONTS.bodyMedium,
                fontSize: 12,
                color: "rgba(255,240,214,0.8)",
              }}
            >
              {m.detail}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
    <Perforation />
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 12,
      }}
      accessible
      accessibilityLabel={`${totalLabel}: ${total}`}
    >
      <View style={{ gap: 4, flexShrink: 1 }}>
        <Text style={[TYPE.eyebrow, { color: "rgba(255,240,214,0.7)" }]}>
          {totalLabel}
        </Text>
        {footnote ? (
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 11.5,
              color: "rgba(255,240,214,0.6)",
            }}
          >
            {footnote}
          </Text>
        ) : null}
      </View>
      <Text
        style={[TYPE.total, { color: C.coral }]}
        maxFontSizeMultiplier={1.3}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {total}
      </Text>
    </View>
  </View>
);

// ---------------------------------------------------------------------------
// Status-striped cards for crew dispatch and customer orders.
// ---------------------------------------------------------------------------
export const STRIPE = {
  coral: { stripe: C.coral, pill: "coral" },
  sage: { stripe: C.sage, pill: "sage" },
  pine: { stripe: C.pine, pill: "pine" },
  neutral: { stripe: C.creamBorder, pill: "neutral" },
  red: { stripe: C.donationRed, pill: "red" },
} as const satisfies Record<string, { stripe: string; pill: PillTone }>;
export type StripeTone = keyof typeof STRIPE;

const StripedCard = ({
  tone,
  children,
}: {
  tone: StripeTone;
  children: ReactNode;
}) => (
  <View
    style={{
      flexDirection: "row",
      borderRadius: RADIUS.card,
      borderCurve: "continuous",
      backgroundColor: C.white,
      borderWidth: 1,
      borderColor: C.creamBorder,
      boxShadow: SHADOW.card,
      overflow: "hidden",
    }}
  >
    <View style={{ width: 6, backgroundColor: STRIPE[tone].stripe }} />
    <View style={{ flex: 1, padding: 14, paddingLeft: 14, gap: 8 }}>
      {children}
    </View>
  </View>
);

const CardTop = ({
  refText,
  status,
  tone,
}: {
  refText: string;
  status: string;
  tone: StripeTone;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    }}
  >
    <Text style={[TYPE.eyebrow, { color: C.sage, fontSize: 11 }]}>
      {refText}
    </Text>
    <Pill label={status} tone={STRIPE[tone].pill} />
  </View>
);

const WhenRow = ({ when, where }: { when: string; where?: string }) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flexWrap: "wrap",
    }}
  >
    <Icon name="calendar" size={12} color={C.sage} />
    <Text
      style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: C.inkSoft }}
    >
      {when}
    </Text>
    {where ? (
      <>
        <Icon name="mappin.and.ellipse" size={12} color={C.sage} />
        <Text
          numberOfLines={1}
          style={{
            fontFamily: FONTS.bodyBold,
            fontSize: 12.5,
            color: C.inkSoft,
            flexShrink: 1,
          }}
        >
          {where}
        </Text>
      </>
    ) : null}
  </View>
);

export interface PieceChip {
  key: string;
  label: string;
  tone: PillTone;
  dot?: string;
}

export const DispatchCard = ({
  refText,
  title,
  status,
  tone,
  when,
  where,
  chips,
  note,
  actions,
}: {
  refText: string;
  title: string;
  status: string;
  tone: StripeTone;
  when: string;
  where?: string;
  chips: PieceChip[];
  note?: string;
  actions?: ReactNode;
}) => {
  const motion = useMotion();
  return (
    <Animated.View layout={motion.layout} entering={motion.enter}>
      <StripedCard tone={tone}>
        <CardTop refText={refText} status={status} tone={tone} />
        <Text style={TYPE.cardTitle} numberOfLines={2}>
          {title}
        </Text>
        <WhenRow when={when} where={where} />
        {chips.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {chips.map((c) => (
              <Pill key={c.key} label={c.label} tone={c.tone} dot={c.dot} />
            ))}
          </View>
        ) : null}
        {note ? (
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 12.5,
              color: C.sage,
            }}
          >
            {note}
          </Text>
        ) : null}
        {actions ? (
          <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
            {actions}
          </View>
        ) : null}
      </StripedCard>
    </Animated.View>
  );
};

export const OrderCard = ({
  refText,
  title,
  status,
  tone,
  when,
  pieces,
  total,
  children,
}: {
  refText: string;
  title: string;
  status: string;
  tone: StripeTone;
  when: string;
  pieces: string;
  total: string;
  children?: ReactNode;
}) => (
  <StripedCard tone={tone}>
    <CardTop refText={refText} status={status} tone={tone} />
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <Text style={[TYPE.cardTitle, { flexShrink: 1 }]} numberOfLines={2}>
        {title}
      </Text>
      <Text style={[TYPE.price, { fontSize: 18, color: C.pine }]}>{total}</Text>
    </View>
    <WhenRow when={when} />
    <Text
      style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: C.sage }}
    >
      {pieces}
    </Text>
    {children}
  </StripedCard>
);
