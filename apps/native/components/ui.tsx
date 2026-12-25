// Shared form and text primitives in the v2 Ozark Dusk look (vibrant-mobile-spec.md).
// Every screen uses these, so fonts, radii and colours come from theme/tokens only.
// Hero, sheet and card building blocks live in components/vibrant.
import { cn } from "heroui-native";
import { useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputProps } from "react-native";

import { PressScale } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { C, CLEARANCE, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

export const BRAND = {
  pine: C.pine,
  sage: C.sage,
  cream: C.cream,
  creamBg: C.creamBg,
  creamBorder: C.creamBorder,
  coral: C.coral,
  coralText: C.coralText,
  donation: C.donationRed,
} as const;

/** Plain cream scroll screen for pushed screens without a hero (sign-in callback, 404). */
export const Screen = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <ScrollView
    className={cn("flex-1", className)}
    style={{ backgroundColor: C.creamBg }}
    contentContainerStyle={{
      gap: 16,
      padding: 20,
      paddingBottom: CLEARANCE.pushed,
    }}
    contentInsetAdjustmentBehavior="automatic"
    keyboardShouldPersistTaps="handled"
  >
    {children}
  </ScrollView>
);

/** White 20pt continuous card with a hairline cream border. */
export const Card = ({
  children,
  tone = "white",
}: PropsWithChildren<{ tone?: "white" | "cream" }>) => (
  <View
    style={{
      gap: 12,
      padding: 16,
      borderRadius: RADIUS.card,
      borderCurve: "continuous",
      borderWidth: 1,
      borderColor: C.creamBorder,
      backgroundColor: tone === "white" ? C.white : C.cream,
      boxShadow: tone === "white" ? SHADOW.card : undefined,
    }}
  >
    {children}
  </View>
);

export const Title = ({ children }: PropsWithChildren) => (
  <Text style={TYPE.section} accessibilityRole="header">
    {children}
  </Text>
);

export const Heading = ({ children }: PropsWithChildren) => (
  <Text style={TYPE.cardTitle} accessibilityRole="header">
    {children}
  </Text>
);

export const Body = ({
  children,
  strong = false,
}: PropsWithChildren<{ strong?: boolean }>) => (
  <Text
    style={[
      TYPE.body,
      { lineHeight: 21 },
      strong && { fontFamily: FONTS.bodyBold },
    ]}
  >
    {children}
  </Text>
);

export const Hint = ({
  children,
  color = C.sage,
}: PropsWithChildren<{ color?: string }>) => (
  <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13, color }}>
    {children}
  </Text>
);

export const ErrorText = ({ children }: PropsWithChildren) =>
  children ? (
    <Text
      style={{
        fontFamily: FONTS.bodySemiBold,
        fontSize: 13,
        color: C.donationRed,
      }}
      accessibilityRole="alert"
    >
      {children}
    </Text>
  ) : null;

const NOTICE = {
  cream: { bg: C.cream, border: C.creamBorder },
  coral: { bg: "#FFEBDD", border: "#F8C3A6" },
  sage: { bg: C.sageBg, border: "#C9DDD3" },
} as const;

/** Soft note; `tone="coral"` for test mode and warnings. */
export const Notice = ({
  children,
  tone = "cream",
}: PropsWithChildren<{ tone?: keyof typeof NOTICE }>) =>
  children ? (
    <View
      accessibilityLiveRegion="polite"
      style={{
        padding: 14,
        borderRadius: RADIUS.chip,
        borderCurve: "continuous",
        borderWidth: 1,
        backgroundColor: NOTICE[tone].bg,
        borderColor: NOTICE[tone].border,
      }}
    >
      <Text style={[TYPE.body, { fontSize: 13, lineHeight: 19 }]}>
        {children}
      </Text>
    </View>
  ) : null;

type Tone = "primary" | "pine" | "secondary" | "danger" | "soft";

const TONE: Record<
  Tone,
  { bg: string; ink: string; border?: string; shadow?: string }
> = {
  primary: { bg: C.coralText, ink: C.white, shadow: SHADOW.cta },
  pine: { bg: C.pine, ink: C.cream, shadow: SHADOW.card },
  secondary: { bg: C.white, ink: C.pine, border: C.pine },
  danger: { bg: C.white, ink: C.donationRed, border: C.donationRedBorder },
  soft: { bg: C.sageBg, ink: C.pine },
};

/** Capsule button. Primary is the one coral CTA per screen. */
export const Button = ({
  label,
  onPress,
  disabled = false,
  busy = false,
  tone = "primary",
  testID,
  icon,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: Tone;
  testID?: string;
  icon?: ReactNode;
  compact?: boolean;
}) => {
  const t = TONE[tone];
  const off = disabled || busy;
  return (
    <PressScale
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      feedback={tone === "primary" || tone === "pine" ? "light" : "select"}
      onPress={onPress}
      testID={testID}
      style={{
        minHeight: compact ? 40 : 52,
        paddingHorizontal: compact ? 16 : 22,
        borderRadius: RADIUS.pill,
        borderCurve: "continuous",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        backgroundColor: t.bg,
        borderWidth: t.border ? 1.5 : 0,
        borderColor: t.border,
        boxShadow: off ? undefined : t.shadow,
        opacity: off ? 0.45 : 1,
      }}
    >
      {busy ? <ActivityIndicator color={t.ink} /> : icon}
      <Text
        numberOfLines={1}
        style={{
          fontFamily: FONTS.bodyHeavy,
          fontSize: compact ? 13.5 : 15.5,
          color: t.ink,
          letterSpacing: -0.1,
        }}
      >
        {label}
      </Text>
    </PressScale>
  );
};

/** 52pt input, radius 14, coral focus ring. */
export const Field = ({
  label,
  error,
  multiline,
  onFocus,
  onBlur,
  style,
  ...input
}: TextInputProps & { label: string; error?: string }) => {
  const [focused, setFocused] = useState(false);
  let border: string = C.creamBorder;
  if (error) {
    border = C.donationRed;
  } else if (focused) {
    border = C.coral;
  }
  return (
    <View style={{ gap: 6 }}>
      <Text style={TYPE.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#8AA79C"
        multiline={multiline}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          {
            minHeight: multiline ? 96 : 52,
            paddingHorizontal: 14,
            paddingTop: multiline ? 14 : 0,
            textAlignVertical: multiline ? "top" : "center",
            borderRadius: RADIUS.chip,
            borderCurve: "continuous",
            borderWidth: focused ? 2 : 1,
            borderColor: border,
            backgroundColor: C.white,
            fontFamily: FONTS.bodyMedium,
            fontSize: 16,
            color: C.pine,
            boxShadow: focused ? "0 0 0 4px rgba(255,152,104,0.18)" : undefined,
          },
          // Caller styles layer on top so the box, border and focus ring stay.
          style,
        ]}
        {...input}
      />
      <ErrorText>{error}</ErrorText>
    </View>
  );
};

/** Choice tile: selected is solid pine with cream text. */
export const Chip = ({
  label,
  selected,
  onPress,
  disabled = false,
  sublabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  sublabel?: string;
}) => (
  <PressScale
    accessibilityLabel={sublabel ? `${sublabel} ${label}` : label}
    accessibilityState={{ selected, disabled }}
    disabled={disabled}
    feedback="select"
    onPress={onPress}
    style={{
      minHeight: 44,
      paddingHorizontal: 16,
      paddingVertical: sublabel ? 8 : 0,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: RADIUS.chip,
      borderCurve: "continuous",
      borderWidth: 1,
      borderColor: selected ? C.pine : C.creamBorder,
      backgroundColor: selected ? C.pine : C.white,
      boxShadow: selected ? SHADOW.card : undefined,
      opacity: disabled ? 0.4 : 1,
    }}
  >
    {sublabel ? (
      <Text
        style={[
          TYPE.eyebrow,
          { fontSize: 9.5, color: selected ? C.coral : C.sage },
        ]}
      >
        {sublabel}
      </Text>
    ) : null}
    <Text
      numberOfLines={1}
      style={{
        fontFamily: FONTS.bodyBold,
        fontSize: 13.5,
        color: selected ? C.cream : C.pine,
      }}
    >
      {label}
    </Text>
  </PressScale>
);

const RoundStep = ({
  glyph,
  label,
  disabled,
  onPress,
}: {
  glyph: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) => (
  <PressScale
    accessibilityLabel={label}
    disabled={disabled}
    feedback="select"
    hitSlop={4}
    onPress={onPress}
    style={{
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: disabled ? C.creamBg : C.pine,
      borderWidth: disabled ? 1 : 0,
      borderColor: C.creamBorder,
    }}
  >
    <Text
      style={{
        fontFamily: FONTS.bodyHeavy,
        fontSize: 20,
        lineHeight: 22,
        color: disabled ? "#B9C8C1" : C.cream,
      }}
    >
      {glyph}
    </Text>
  </PressScale>
);

export const Stepper = ({
  label,
  detail,
  value,
  min,
  max,
  onChange,
  leading,
}: {
  label: string;
  detail?: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  leading?: ReactNode;
}) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
    {leading}
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold, fontSize: 15 }]}>
        {label}
      </Text>
      {detail ? <Hint>{detail}</Hint> : null}
    </View>
    <RoundStep
      glyph="−"
      label={`Fewer ${label}`}
      disabled={value <= min}
      onPress={() => onChange(value - 1)}
    />
    <Text
      style={[TYPE.price, { width: 30, textAlign: "center", color: C.pine }]}
      accessibilityLabel={`${label}: ${value}`}
    >
      {value}
    </Text>
    <RoundStep
      glyph="+"
      label={`More ${label}`}
      disabled={value >= max}
      onPress={() => onChange(value + 1)}
    />
  </View>
);

/** Checkbox row: pine fill with a coral check when on. */
export const Toggle = ({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) => (
  <PressScale
    accessibilityRole="checkbox"
    accessibilityLabel={label}
    accessibilityState={{ checked: value, disabled }}
    disabled={disabled}
    feedback="select"
    onPress={() => onChange(!value)}
    style={{
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    }}
  >
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: 8,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        borderWidth: value ? 0 : 1.5,
        borderColor: C.sage,
        backgroundColor: value ? C.pine : C.white,
      }}
    >
      {value ? (
        <Text
          style={{ color: C.coral, fontFamily: FONTS.bodyHeavy, fontSize: 15 }}
        >
          ✓
        </Text>
      ) : null}
    </View>
    <Text style={[TYPE.body, { flex: 1, lineHeight: 20 }]}>{label}</Text>
  </PressScale>
);

export const Row = ({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
}) => (
  <View
    style={{ flexDirection: "row", justifyContent: "space-between", gap: 16 }}
  >
    <Text style={[TYPE.body, { color: C.sage }]}>{label}</Text>
    <Text
      style={[
        TYPE.body,
        { flexShrink: 1, textAlign: "right", fontFamily: FONTS.bodyBold },
        mono && { fontFamily: FONTS.monoBold, fontVariant: ["tabular-nums"] },
      ]}
    >
      {value}
    </Text>
  </View>
);

export const Loading = ({ label }: { label: string }) => (
  <View
    style={{
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      padding: 32,
      backgroundColor: C.creamBg,
    }}
  >
    <ActivityIndicator color={C.coralText} />
    <Hint>{label}</Hint>
  </View>
);

/** Coral progress line on whatever surface it sits on. */
export const ProgressLine = ({
  done,
  total,
  track = "rgba(255,240,214,0.18)",
}: {
  done: number;
  total: number;
  track?: string;
}) => (
  <View
    style={{
      height: 6,
      borderRadius: 3,
      backgroundColor: track,
      overflow: "hidden",
    }}
    accessibilityRole="progressbar"
    accessibilityValue={{ min: 0, max: Math.max(1, total), now: done }}
  >
    <View
      style={{
        height: 6,
        borderRadius: 3,
        backgroundColor: C.coral,
        width: `${Math.min(100, Math.round((done / Math.max(1, total)) * 100))}%`,
      }}
    />
  </View>
);

export const Progress = ({
  label,
  done,
  total,
  hint,
}: {
  label: string;
  done: number;
  total: number;
  hint: string;
}) => (
  <Card>
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>{label}</Text>
      <Text style={[TYPE.mono, { fontSize: 15, color: C.pine }]}>
        {done} / {total}
      </Text>
    </View>
    <ProgressLine done={done} total={total} track={C.cream} />
    <Hint>{hint}</Hint>
  </Card>
);
