// ============================================================================
// LIQUID GLASS SET (v2 vibrant, design/v2-vibrant/vibrant-mobile-spec.md section 3).
//
// Rendering ladder for every surface:
//   1. iOS 26+: real Liquid Glass (expo-glass-effect GlassView, interactive on controls).
//   2. Older iOS / Android: system blur (expo-blur BlurView, intensity 60) with a cream wash.
//   3. "Reduce Transparency" on: solid rgba(255,247,232,.94) + 1px cream border + shadow.
// Rules: text on glass is pine, coral never sits on glass except the CTA capsule itself,
// and glass never stacks on glass. Tab bar and headers are native, so iOS draws theirs.
// ============================================================================
import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { PressScale, useMotion } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { C, SHADOW } from "@/theme/tokens";

export const GLASS = {
  fallbackFill: "rgba(255, 247, 232, 0.94)",
  wash: "rgba(255, 240, 214, 0.35)",
  onPhoto: "rgba(255, 255, 255, 0.12)",
} as const;

// Both checks: some iOS 26 betas report glass but lack the API and would crash.
export const liquidGlass =
  Platform.OS === "ios" &&
  isLiquidGlassAvailable() &&
  isGlassEffectAPIAvailable();

/** True while the user has Reduce Transparency on; follows changes live. */
export const useReduceTransparency = () => {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    const read = async () => {
      try {
        const value = await AccessibilityInfo.isReduceTransparencyEnabled();
        if (active) {
          setReduce(value);
        }
      } catch {
        // Unknown means keep the glass on.
      }
    };
    void read();
    const sub = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduce
    );
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduce;
};

// ---------------------------------------------------------------------------
// GlassSurface: the base for every floating glass shape.
// `onPhoto` is the clear variant for controls that sit on a pine hero.
// ---------------------------------------------------------------------------
export const GlassSurface = ({
  children,
  style,
  interactive = false,
  onPhoto = false,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
  onPhoto?: boolean;
}) => {
  const reduce = useReduceTransparency();
  if (reduce) {
    return (
      <View style={[onPhoto ? styles.solidDark : styles.solid, style]}>
        {children}
      </View>
    );
  }
  if (liquidGlass) {
    return (
      <GlassView
        glassEffectStyle={onPhoto ? "clear" : "regular"}
        tintColor={onPhoto ? GLASS.onPhoto : GLASS.wash}
        isInteractive={interactive}
        colorScheme={onPhoto ? "dark" : "light"}
        style={style}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView
      tint={onPhoto ? "dark" : "light"}
      intensity={60}
      style={[styles.blur, style]}
    >
      {onPhoto ? null : <View style={styles.blurWash} pointerEvents="none" />}
      {children}
    </BlurView>
  );
};

// ---------------------------------------------------------------------------
// Native stack headers.
// ---------------------------------------------------------------------------
export const stackHeaderOptions = {
  headerTintColor: C.pine,
  headerTitleStyle: { color: C.pine, fontFamily: FONTS.bodyBold },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: "minimal" as const,
  headerStyle:
    Platform.OS === "android" ? { backgroundColor: C.creamBg } : undefined,
};

/** Flat cream pushed screens (bin detail, notifications, ops order): cream bar, pine text. */
export const creamHeaderOptions = {
  ...stackHeaderOptions,
  headerStyle: { backgroundColor: C.creamBg },
  contentStyle: { backgroundColor: C.creamBg },
};

/**
 * Screens that open on a pine hero: the header floats transparent over the photo with
 * cream glass controls, and the in-screen hero carries the title (no duplicate title).
 */
export const heroHeaderOptions = {
  headerTransparent: true,
  headerTintColor: C.cream,
  headerTitleStyle: { color: C.cream, fontFamily: FONTS.bodyBold },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: "minimal" as const,
  title: "",
};

// ---------------------------------------------------------------------------
// GlassBar: floating capsule above the native tab bar (or the home indicator).
// The safe-area view inside a tab includes the tab bar inset, so the bar floats over it.
// ---------------------------------------------------------------------------
export const GlassBar = ({
  children,
  height = 68,
}: {
  children: ReactNode;
  height?: number;
}) => {
  const motion = useMotion();
  return (
    <SafeAreaView
      edges={["bottom"]}
      pointerEvents="box-none"
      style={styles.barDock}
    >
      <Animated.View
        entering={motion.enter}
        style={[styles.barShadow, { borderRadius: height / 2 }]}
      >
        <GlassSurface
          interactive
          style={[styles.bar, { minHeight: height, borderRadius: height / 2 }]}
        >
          {children}
        </GlassSurface>
      </Animated.View>
    </SafeAreaView>
  );
};

/** Two-line summary on the left of a glass bar: small label over a Mono figure. */
export const BarSummary = ({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: SymbolViewProps["name"];
}) => (
  <View
    style={styles.summary}
    accessible
    accessibilityLabel={`${label}, ${value}`}
  >
    <View style={styles.summaryTop}>
      {icon ? <SymbolView name={icon} size={11} tintColor={C.inkSoft} /> : null}
      <Text numberOfLines={1} style={styles.summaryLabel}>
        {label}
      </Text>
    </View>
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={1.3}
      style={styles.summaryValue}
    >
      {value}
    </Text>
  </View>
);

// ---------------------------------------------------------------------------
// GlassButton: round 44pt glass control with an SF Symbol.
// ---------------------------------------------------------------------------
export const GlassButton = ({
  icon,
  label,
  onPress,
  size = 44,
  disabled = false,
  onPhoto = true,
}: {
  icon: SymbolViewProps["name"];
  label: string;
  onPress: () => void;
  size?: number;
  disabled?: boolean;
  onPhoto?: boolean;
}) => (
  <PressScale
    accessibilityLabel={label}
    disabled={disabled}
    feedback="select"
    hitSlop={8}
    onPress={onPress}
    style={{ opacity: disabled ? 0.4 : 1 }}
  >
    <GlassSurface
      interactive
      onPhoto={onPhoto}
      style={[
        styles.round,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      <SymbolView
        name={icon}
        size={Math.round(size * 0.42)}
        weight="semibold"
        tintColor={onPhoto ? C.cream : C.pine}
        fallback={
          <Text style={styles.fallbackGlyph}>
            {label.charAt(0).toUpperCase()}
          </Text>
        }
      />
    </GlassSurface>
  </PressScale>
);

const styles = StyleSheet.create({
  solid: {
    backgroundColor: GLASS.fallbackFill,
    borderColor: C.creamBorder,
    borderWidth: 1,
    boxShadow: SHADOW.sheet,
  },
  solidDark: {
    backgroundColor: "rgba(11,46,39,0.82)",
    borderColor: "rgba(255,240,214,0.3)",
    borderWidth: 1,
  },
  blur: { overflow: "hidden" },
  blurWash: { ...StyleSheet.absoluteFill, backgroundColor: GLASS.wash },
  barDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  barShadow: { boxShadow: SHADOW.bar, borderCurve: "continuous" },
  bar: {
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 8,
    overflow: "hidden",
  },
  summary: { flex: 1, gap: 1 },
  summaryTop: { flexDirection: "row", alignItems: "center", gap: 5 },
  summaryLabel: { fontFamily: FONTS.bodyBold, fontSize: 12, color: C.inkSoft },
  summaryValue: {
    fontFamily: FONTS.monoHeavy,
    fontSize: 22,
    letterSpacing: -1.2,
    color: C.pine,
    fontVariant: ["tabular-nums"],
  },
  round: { alignItems: "center", justifyContent: "center" },
  fallbackGlyph: { color: C.cream, fontSize: 18 },
});
