// Small v2 building blocks: step header, section heads, pills, segments, icon tiles and
// grouped settings rows (vibrant-mobile-spec.md sections 4, 5, 7, 8).
import { SymbolView } from "expo-symbols";
import type { SFSymbol, SymbolViewProps } from "expo-symbols";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { PressScale } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

export type SymbolName = SFSymbol;

export const Icon = ({
  name,
  size = 18,
  color = C.pine,
  weight = "semibold",
}: {
  name: SymbolName;
  size?: number;
  color?: string;
  weight?: SymbolViewProps["weight"];
}) => (
  <SymbolView
    name={name}
    size={size}
    tintColor={color}
    weight={weight}
    accessibilityElementsHidden
    fallback={<View style={{ width: size, height: size }} />}
  />
);

/** Red-lid donation tote (assets/brand/b1-donation-tote-icon.svg); `lid` recolours it. */
export const ToteIcon = ({
  size = 20,
  lid = C.donationRed,
  body = C.blackTote,
}: {
  size?: number;
  lid?: string;
  body?: string;
}) => (
  <Svg
    width={size}
    height={(size * 34) / 40}
    viewBox="0 0 40 34"
    accessibilityElementsHidden
  >
    <Rect x={2} y={2} width={36} height={9} rx={2.5} fill={lid} />
    <Path d="M 5 13 L 35 13 L 32 32 L 8 32 Z" fill={body} />
    <Rect x={13} y={17} width={14} height={4} rx={1.5} fill="#FFFFFF" />
  </Svg>
);

// ---------------------------------------------------------------------------
// StepHeader: one row of numbered circles joined by lines. Never wraps: labels shrink.
// ---------------------------------------------------------------------------
export interface StepItem {
  key: string | number;
  label: string;
}

const Dot = ({
  state,
  index,
  onDark,
}: {
  state: "done" | "current" | "upcoming";
  index: number;
  onDark: boolean;
}) => {
  const filled = state !== "upcoming";
  let filledBg: string = C.white;
  let numberInk: string = C.sage;
  if (filled) {
    filledBg = C.pine;
    numberInk = C.coral;
  } else if (onDark) {
    filledBg = "transparent";
    numberInk = C.cream;
  }
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: filledBg,
        borderWidth: filled && !onDark ? 0 : 1.5,
        borderColor: onDark ? "rgba(255,240,214,0.45)" : C.creamBorder,
        boxShadow:
          state === "current" ? "0 0 0 3px rgba(255,152,104,0.35)" : undefined,
      }}
    >
      <Text
        style={{
          fontFamily: FONTS.monoHeavy,
          fontSize: 11.5,
          color: numberInk,
        }}
      >
        {state === "done" ? "✓" : index + 1}
      </Text>
    </View>
  );
};

export const StepHeader = ({
  steps,
  current,
  onJump,
  onDark = false,
  compact = false,
}: {
  steps: readonly StepItem[];
  current: number;
  onJump?: (index: number) => void;
  onDark?: boolean;
  /** Only the current step shows its label, so five steps fit a phone. */
  compact?: boolean;
}) => (
  <View
    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
    accessibilityRole="tablist"
    accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current]?.label ?? ""}`}
  >
    {steps.map((s, i) => {
      let state: "done" | "current" | "upcoming" = "upcoming";
      if (i < current) {
        state = "done";
      } else if (i === current) {
        state = "current";
      }
      const ink = onDark ? C.cream : C.pine;
      const upcomingInk = onDark ? "#BFD3CA" : C.sage;
      const trackInk = onDark ? "rgba(255,240,214,0.25)" : C.creamBorder;
      return (
        <Fragment key={s.key}>
          <PressScale
            accessibilityRole="tab"
            accessibilityLabel={`${i + 1}. ${s.label}`}
            accessibilityState={{ selected: state === "current" }}
            disabled={!onJump}
            feedback="select"
            hitSlop={6}
            onPress={() => onJump?.(i)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              // On narrow phones the other labels truncate; the current one stays whole.
              flexShrink: state === "current" ? 0 : 1,
              minWidth: 0,
            }}
          >
            <Dot state={state} index={i} onDark={onDark} />
            {compact && state !== "current" ? null : (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
                style={{
                  flexShrink: 1,
                  fontFamily:
                    state === "current" ? FONTS.bodyHeavy : FONTS.bodyBold,
                  fontSize: 12,
                  color: state === "upcoming" ? upcomingInk : ink,
                }}
              >
                {s.label}
              </Text>
            )}
          </PressScale>
          {i < steps.length - 1 ? (
            <View
              style={{
                flex: 1,
                minWidth: 4,
                height: 2,
                borderRadius: 1,
                backgroundColor: i < current ? C.coral : trackInk,
              }}
            />
          ) : null}
        </Fragment>
      );
    })}
  </View>
);

/** Review form of the step header: done dots, a coral current number and its label. */
export const CompactSteps = ({
  total,
  current,
  label,
}: {
  total: number;
  current: number;
  label: string;
}) => (
  <View
    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
    accessible
    accessibilityLabel={`Step ${current + 1} of ${total}: ${label}`}
  >
    {Array.from({ length: total }, (_, i) => (
      <View
        key={i}
        style={{
          width: i === current ? 22 : 8,
          height: i === current ? 22 : 8,
          borderRadius: 11,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: i === current ? C.coral : "rgba(255,240,214,0.55)",
        }}
      >
        {i === current ? (
          <Text
            style={{ fontFamily: FONTS.monoHeavy, fontSize: 11, color: C.pine }}
          >
            {i + 1}
          </Text>
        ) : null}
      </View>
    ))}
    <Text
      style={{
        fontFamily: FONTS.bodyBold,
        fontSize: 12.5,
        color: C.cream,
        marginLeft: 4,
      }}
    >
      {label}
    </Text>
  </View>
);

export const SectionHead = ({
  title,
  aside,
}: {
  title: string;
  aside?: ReactNode;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: 12,
      marginTop: 6,
    }}
  >
    <Text style={TYPE.section} accessibilityRole="header">
      {title}
    </Text>
    {typeof aside === "string" ? (
      <Text style={[TYPE.eyebrow, { color: C.sage }]}>{aside}</Text>
    ) : (
      aside
    )}
  </View>
);

// ---------------------------------------------------------------------------
// Pills and chips.
// ---------------------------------------------------------------------------
export type PillTone =
  | "coral"
  | "coralSoft"
  | "sage"
  | "pine"
  | "yellow"
  | "red"
  | "neutral"
  | "glass";

const PILL: Record<PillTone, { bg: string; ink: string; border?: string }> = {
  coral: { bg: C.coralText, ink: C.white },
  coralSoft: { bg: "#FFE6D6", ink: C.coralText, border: "#F8C3A6" },
  sage: { bg: C.sageBg, ink: C.sage, border: "#C9DDD3" },
  pine: { bg: C.pine, ink: C.cream },
  yellow: { bg: C.yellowLidBg, ink: C.yellowLidInk, border: C.yellowLidBorder },
  red: {
    bg: C.donationRedBg,
    ink: C.donationRedInk,
    border: C.donationRedBorder,
  },
  neutral: { bg: C.creamBg, ink: C.inkSoft, border: C.creamBorder },
  glass: {
    bg: "rgba(255,240,214,0.16)",
    ink: C.cream,
    border: "rgba(255,240,214,0.3)",
  },
};

export const Pill = ({
  label,
  tone = "neutral",
  dot,
  leading,
  mono = false,
}: {
  label: string;
  tone?: PillTone;
  /** Small colour dot before the label (yellow lid, red donation). */
  dot?: string;
  leading?: ReactNode;
  mono?: boolean;
}) => {
  const t = PILL[tone];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        alignSelf: "flex-start",
        paddingHorizontal: 10,
        height: 26,
        borderRadius: RADIUS.pill,
        borderCurve: "continuous",
        backgroundColor: t.bg,
        borderWidth: t.border ? 1 : 0,
        borderColor: t.border,
      }}
    >
      {dot ? (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 2,
            backgroundColor: dot,
          }}
        />
      ) : null}
      {leading}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={
          mono
            ? [TYPE.eyebrow, { color: t.ink, fontSize: 10, letterSpacing: 1 }]
            : { fontFamily: FONTS.bodyHeavy, fontSize: 11.5, color: t.ink }
        }
      >
        {label}
      </Text>
    </View>
  );
};

/** Equal-width segmented choice, 42pt, selected solid pine. */
export const Segments = <K extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
}) => (
  <View
    accessibilityRole="radiogroup"
    accessibilityLabel={label}
    style={{
      flexDirection: "row",
      gap: 4,
      padding: 4,
      borderRadius: RADIUS.chip + 4,
      borderCurve: "continuous",
      backgroundColor: C.white,
      borderWidth: 1,
      borderColor: C.creamBorder,
      boxShadow: SHADOW.card,
    }}
  >
    {options.map((o) => {
      const on = o.key === value;
      return (
        <PressScale
          key={o.key}
          accessibilityRole="radio"
          accessibilityLabel={o.label}
          accessibilityState={{ selected: on }}
          feedback="select"
          onPress={() => onChange(o.key)}
          style={{
            flex: 1,
            height: 42,
            borderRadius: RADIUS.chip,
            borderCurve: "continuous",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: on ? C.pine : "transparent",
          }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={{
              fontFamily: on ? FONTS.bodyHeavy : FONTS.bodyBold,
              fontSize: 13,
              color: on ? C.cream : C.pine,
            }}
          >
            {o.label}
          </Text>
        </PressScale>
      );
    })}
  </View>
);

// ---------------------------------------------------------------------------
// Grouped settings: icon tile rows inside one card.
// ---------------------------------------------------------------------------
export const IconTile = ({
  icon,
  bg = C.sageBg,
  color = C.pine,
  size = 34,
}: {
  icon: SymbolName;
  bg?: string;
  color?: string;
  size?: number;
}) => (
  <View
    style={{
      width: size,
      height: size,
      borderRadius: 10,
      borderCurve: "continuous",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: bg,
    }}
  >
    <Icon name={icon} size={Math.round(size * 0.5)} color={color} />
  </View>
);

export const GroupCard = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <View style={{ gap: 8 }}>
    {title ? (
      <Text style={[TYPE.eyebrow, { color: C.sage, marginLeft: 6 }]}>
        {title}
      </Text>
    ) : null}
    <View
      style={{
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
        boxShadow: SHADOW.card,
        overflow: "hidden",
      }}
    >
      {children}
    </View>
  </View>
);

export const GroupRow = ({
  icon,
  tileBg,
  tileInk,
  label,
  detail,
  value,
  onPress,
  destructive = false,
  first = false,
  testID,
}: {
  icon: SymbolName;
  tileBg?: string;
  tileInk?: string;
  label: string;
  detail?: string;
  value?: string;
  onPress?: () => void;
  destructive?: boolean;
  first?: boolean;
  testID?: string;
}) => {
  const content = (
    <>
      <IconTile
        icon={icon}
        bg={destructive ? C.donationRedBg : tileBg}
        color={destructive ? C.donationRed : tileInk}
      />
      <View style={{ flex: 1, gap: 1 }}>
        <Text
          style={{
            fontFamily: FONTS.bodyBold,
            fontSize: 15,
            color: destructive ? C.donationRed : C.pine,
          }}
        >
          {label}
        </Text>
        {detail ? (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 12.5,
              color: C.sage,
            }}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[TYPE.mono, { fontSize: 12, color: C.sage }]}>
          {value}
        </Text>
      ) : null}
      {onPress && !destructive ? (
        <Icon name="chevron.right" size={13} color="#A9BDB5" weight="bold" />
      ) : null}
    </>
  );
  const style = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: first ? 0 : 1,
    borderTopColor: "#F1E6D2",
  };
  if (!onPress) {
    return (
      <View
        style={style}
        accessible
        accessibilityLabel={`${label} ${value ?? detail ?? ""}`}
      >
        {content}
      </View>
    );
  }
  return (
    <PressScale
      accessibilityLabel={label}
      accessibilityHint={detail}
      feedback="select"
      onPress={onPress}
      testID={testID}
      style={style}
    >
      {content}
    </PressScale>
  );
};

/** Empty or info state: icon disc, Fraunces line, body and an optional action. */
export const EmptyState = ({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) => (
  <View
    style={{
      alignItems: "center",
      gap: 10,
      paddingVertical: 28,
      paddingHorizontal: 18,
      borderRadius: RADIUS.card,
      borderCurve: "continuous",
      backgroundColor: C.white,
      borderWidth: 1,
      borderColor: C.creamBorder,
      boxShadow: SHADOW.card,
    }}
  >
    <View
      style={{
        width: 72,
        height: 72,
        borderRadius: 36,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: C.cream,
      }}
    >
      {icon}
    </View>
    <Text style={[TYPE.section, { textAlign: "center", fontSize: 22 }]}>
      {title}
    </Text>
    <Text style={[TYPE.body, { textAlign: "center", color: C.inkSoft }]}>
      {body}
    </Text>
    {action ? (
      <View style={{ alignSelf: "stretch", marginTop: 6 }}>{action}</View>
    ) : null}
  </View>
);
