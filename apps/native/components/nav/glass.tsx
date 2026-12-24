// ============================================================================
// LIQUID GLASS SET. Look owned by D-Neon (design); spec in
// /Users/newrgm/OpenBot/Shared/arkbins/design. Every floating menu surface reads from
// here, so Stage 2 restyling can change the look without touching screens.
//
// Rendering ladder for every surface:
//   1. iOS 26+: real Liquid Glass (expo-glass-effect GlassView).
//   2. Older iOS / Android: system blur (expo-blur BlurView) with a cream tint.
//   3. "Reduce Transparency" turned on: solid cream fill with a hairline border.
// The tab bar and stack headers are native (NativeTabs + native Stack), so iOS 26
// draws their glass itself. Never stack one glass surface on another.
// ============================================================================
import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import type { SymbolViewProps } from "expo-symbols";
import { cn } from "heroui-native";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { BRAND } from "@/components/ui";
import { FONTS } from "@/lib/fonts";

// Colours come from components/ui BRAND (Ozark Dusk). Do not invent new ones here.
export const GLASS = {
  pine: BRAND.pine,
  sage: BRAND.sage,
  cream: BRAND.cream,
  creamBg: BRAND.creamBg,
  creamBorder: BRAND.creamBorder,
  coral: BRAND.coral,
  coralText: BRAND.coralText,
  donation: BRAND.donation,
  fallbackFill: "rgba(255, 247, 232, 0.94)",
  blurTint: "rgba(255, 240, 214, 0.35)",
  radius: 20,
  radiusRow: 14,
  pressScale: 0.97,
} as const;

// Both checks: some iOS 26 betas report glass but lack the API and would crash.
const liquidGlass =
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
// ---------------------------------------------------------------------------
export const GlassSurface = ({
  children,
  style,
  interactive = false,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
}) => {
  const reduce = useReduceTransparency();
  if (reduce) {
    return <View style={[styles.solid, style]}>{children}</View>;
  }
  if (liquidGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        tintColor={GLASS.blurTint}
        isInteractive={interactive}
        colorScheme="light"
        style={style}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView
      tint="systemMaterialLight"
      intensity={80}
      style={[styles.blur, style]}
    >
      <View style={styles.blurWash} pointerEvents="none" />
      {children}
    </BlurView>
  );
};

// ---------------------------------------------------------------------------
// Native stack headers. On iOS no headerStyle background, so the system draws the
// iOS 26 glass header and the scroll-edge effect. Android gets a solid cream bar.
// ---------------------------------------------------------------------------
export const stackHeaderOptions = {
  headerTintColor: GLASS.pine,
  headerTitleStyle: { color: GLASS.pine, fontFamily: FONTS.bodyBold },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: "minimal" as const,
  headerStyle:
    Platform.OS === "android" ? { backgroundColor: GLASS.creamBg } : undefined,
};

/** Root screen of a tab: big title that folds into the glass header on scroll. */
export const largeTitleOptions = {
  headerLargeTitle: true,
  headerTransparent: Platform.OS === "ios",
  headerLargeTitleShadowVisible: false,
  headerLargeTitleStyle: { color: GLASS.pine, fontFamily: FONTS.display },
};

// ---------------------------------------------------------------------------
// GlassBar: floats above content (booking step bar, crew action bar).
// ---------------------------------------------------------------------------
export const GlassBar = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <GlassSurface style={styles.bar}>
    <View className={cn("gap-2 px-4 pt-3 pb-6", className)}>{children}</View>
  </GlassSurface>
);

// ---------------------------------------------------------------------------
// GlassButton: round glass control with an SF Symbol (Material icon on Android).
// ---------------------------------------------------------------------------
export const GlassButton = ({
  icon,
  label,
  onPress,
  size = 44,
  disabled = false,
}: {
  icon: SymbolViewProps["name"];
  label: string;
  onPress: () => void;
  size?: number;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
    disabled={disabled}
    hitSlop={8}
    onPress={() => {
      Haptics.selectionAsync().catch(() => null);
      onPress();
    }}
    style={({ pressed }) => [
      { opacity: disabled ? 0.4 : 1 },
      { transform: [{ scale: pressed ? GLASS.pressScale : 1 }] },
    ]}
  >
    <GlassSurface
      interactive
      style={[
        styles.round,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      <SymbolView
        name={icon}
        size={Math.round(size * 0.45)}
        tintColor={GLASS.pine}
        fallback={
          <Text style={styles.fallbackGlyph}>
            {label.charAt(0).toUpperCase()}
          </Text>
        }
      />
    </GlassSurface>
  </Pressable>
);

// ---------------------------------------------------------------------------
// GlassMenu: a list of actions on one glass sheet (account menu, bin actions).
// ---------------------------------------------------------------------------
export interface GlassMenuItem {
  key: string;
  label: string;
  detail?: string;
  icon?: ReactNode;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export const GlassMenu = ({
  items,
  title,
}: {
  items: GlassMenuItem[];
  title?: string;
}) => (
  <GlassSurface style={styles.menu}>
    {title ? <Text style={styles.menuTitle}>{title}</Text> : null}
    {items.map((item, index) => (
      <Pressable
        key={item.key}
        accessibilityRole="button"
        accessibilityLabel={item.label}
        accessibilityState={{ disabled: item.disabled }}
        disabled={item.disabled}
        pressRetentionOffset={12}
        onPress={() => {
          Haptics.selectionAsync().catch(() => null);
          item.onPress();
        }}
        style={({ pressed }) => [
          styles.row,
          index > 0 && styles.rowDivider,
          item.disabled && styles.rowDisabled,
          { transform: [{ scale: pressed ? GLASS.pressScale : 1 }] },
        ]}
      >
        {item.icon}
        <View style={styles.rowText}>
          <Text
            style={[
              styles.rowLabel,
              item.destructive && { color: GLASS.donation },
            ]}
          >
            {item.label}
          </Text>
          {item.detail ? (
            <Text style={styles.rowDetail}>{item.detail}</Text>
          ) : null}
        </View>
      </Pressable>
    ))}
  </GlassSurface>
);

const styles = StyleSheet.create({
  solid: {
    backgroundColor: GLASS.fallbackFill,
    borderColor: GLASS.creamBorder,
    borderWidth: StyleSheet.hairlineWidth,
  },
  blur: { overflow: "hidden" },
  blurWash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: GLASS.blurTint,
  },
  bar: {
    borderRadius: GLASS.radius,
    borderCurve: "continuous",
  },
  round: { alignItems: "center", justifyContent: "center" },
  fallbackGlyph: { color: GLASS.pine, fontSize: 18 },
  menu: {
    borderRadius: GLASS.radius,
    borderCurve: "continuous",
    paddingVertical: 8,
    minWidth: 260,
  },
  menuTitle: {
    color: GLASS.sage,
    fontFamily: FONTS.bodySemiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    paddingBottom: 6,
    paddingHorizontal: 16,
    paddingTop: 8,
    textTransform: "uppercase",
  },
  row: {
    alignItems: "center",
    borderCurve: "continuous",
    borderRadius: GLASS.radiusRow,
    flexDirection: "row",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowDivider: {
    borderTopColor: GLASS.creamBorder,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowDisabled: { opacity: 0.4 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: GLASS.pine, fontFamily: FONTS.bodyMedium, fontSize: 17 },
  rowDetail: { color: GLASS.sage, fontFamily: FONTS.body, fontSize: 13 },
});
