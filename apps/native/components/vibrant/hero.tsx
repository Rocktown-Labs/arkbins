// Hero header, cream sheet and the scroll shell every v2 screen sits in (spec sections 3, 7, 8).
// The hero is full-bleed under the status bar and the transparent native header; the cream
// sheet rises over its bottom edge with a 32pt continuous top radius.
import { Image } from "expo-image";
import type { ImageSource } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import {
  C,
  CLEARANCE,
  PINE_GRADIENT,
  RADIUS,
  SCRIM,
  SCRIM_STOPS,
  SHADOW,
  TYPE,
} from "@/theme/tokens";

// Metro bundles images through require(); there is no ES import form for assets here.
/* oxlint-disable node/global-require, unicorn/prefer-module */
export const PHOTOS = {
  crates: require("@/assets/brand/arkbins-crates-stack.jpg") as ImageSource,
  donation: require("@/assets/brand/arkbins-donation-bin.jpg") as ImageSource,
};
/* oxlint-enable node/global-require, unicorn/prefer-module */

/** Height of the native header row the hero content sits beneath. */
const HEADER_ROW = 56;
const SHEET_OVERLAP = 30;

// The website's tote logo (apps/web/public/assets/arkbins-tote-mark.svg and
// arkbins-tote-mark-dark.svg): a snap lid over a tote body with a recessed handle.
const TOTE_LID = "M0 36V26L7 19H121L128 26V36Z";
const TOTE_BODY = "M6 44H122L114 95L106 103H22L14 95ZM40 56L45 68H83L88 56Z";
const TOTE_COLORS = {
  /** Coral lid and cream body, for pine and photo surfaces. */
  dark: { lid: C.coral, body: C.cream },
  /** Coral lid and pine body, for cream and white surfaces. */
  light: { lid: C.coralText, body: C.pine },
} as const;

/** ArkBins tote mark; `size` is the width (the mark is 128 x 84). */
export const ToteBrandMark = ({
  size = 36,
  variant = "dark",
}: {
  size?: number;
  variant?: keyof typeof TOTE_COLORS;
}) => {
  const colors = TOTE_COLORS[variant];
  return (
    <Svg
      width={size}
      height={(size * 84) / 128}
      viewBox="0 19 128 84"
      accessibilityElementsHidden
    >
      <Path d={TOTE_LID} fill={colors.lid} fillRule="evenodd" />
      <Path d={TOTE_BODY} fill={colors.body} fillRule="evenodd" />
    </Svg>
  );
};

/** Tote mark + ARKBINS (or CREW) wordmark for the header's leading slot. */
export const Wordmark = ({ label = "ARKBINS" }: { label?: string }) => (
  <View
    style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
    accessible
    accessibilityRole="header"
    accessibilityLabel={label === "CREW" ? "ArkBins crew" : "ArkBins"}
  >
    <ToteBrandMark size={34} />
    <Text style={TYPE.wordmark} maxFontSizeMultiplier={1.2}>
      {label}
    </Text>
  </View>
);

export const Eyebrow = ({
  children,
  color = C.coral,
}: {
  children: ReactNode;
  color?: string;
}) => (
  <Text style={[TYPE.eyebrow, { color }]} maxFontSizeMultiplier={1.3}>
    {children}
  </Text>
);

/** Fraunces hero title; `highlight` is drawn in coral right after `title`. */
export const HeroTitle = ({
  title,
  highlight,
}: {
  title: string;
  highlight?: string;
}) => (
  <Text
    style={TYPE.hero}
    accessibilityRole="header"
    maxFontSizeMultiplier={1.3}
  >
    {title}
    {highlight ? (
      <Text style={{ color: C.coral }}>
        {title ? " " : ""}
        {highlight}
      </Text>
    ) : null}
  </Text>
);

export const HeroHeader = ({
  photo,
  eyebrow,
  title,
  highlight,
  minHeight = 232,
  children,
  top,
}: {
  photo?: ImageSource;
  eyebrow?: string;
  title?: string;
  highlight?: string;
  minHeight?: number;
  /** Extra hero content under the title (glass lookup, decal card). */
  children?: ReactNode;
  /** Content above the eyebrow (compact steps on Review). */
  top?: ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        minHeight,
        paddingTop: insets.top + HEADER_ROW,
        paddingBottom: SHEET_OVERLAP + 18,
        paddingHorizontal: 22,
        gap: 8,
        justifyContent: "flex-end",
        backgroundColor: C.pine,
      }}
    >
      {photo ? (
        <>
          <Image
            source={photo}
            contentFit="cover"
            contentPosition={{ left: "60%", top: "40%" }}
            style={{ position: "absolute", inset: 0 }}
            accessibilityIgnoresInvertColors
            transition={0}
          />
          <LinearGradient
            colors={SCRIM}
            locations={SCRIM_STOPS}
            style={{ position: "absolute", inset: 0 }}
          />
        </>
      ) : (
        <LinearGradient
          colors={PINE_GRADIENT}
          style={{ position: "absolute", inset: 0 }}
        />
      )}
      {top}
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      {title || highlight ? (
        <HeroTitle title={title ?? ""} highlight={highlight} />
      ) : null}
      {children}
    </View>
  );
};

/** Cream surface that rises over the hero's bottom edge. */
/**
 * Loading, error and empty states on pushed screens. The native header is
 * transparent with a cream title, so a pine band sits under it to keep the
 * title, back button and status bar readable.
 */
export const PushedFallback = ({ children }: { children: ReactNode }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <View
        style={{ height: insets.top + HEADER_ROW, backgroundColor: C.pineDeep }}
      />
      <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 12 }}>
        {children}
      </View>
    </View>
  );
};

export const CreamSheet = ({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) => (
  <View
    style={[
      {
        marginTop: -SHEET_OVERLAP,
        backgroundColor: C.creamBg,
        borderTopLeftRadius: RADIUS.sheet,
        borderTopRightRadius: RADIUS.sheet,
        borderCurve: "continuous",
        boxShadow: SHADOW.sheet,
        paddingHorizontal: 20,
        paddingTop: 22,
        gap: 14,
        flexGrow: 1,
      },
      style,
    ]}
  >
    {children}
  </View>
);

/** Pine band that keeps the glass header readable once content scrolls under it. */
const HEADER_BAND = HEADER_ROW;

/**
 * Scroll shell: hero goes edge to edge (no automatic top inset), and the bottom padding
 * keeps the last card clear of the floating glass bar and the native tab bar.
 * With `scrim`, a pine band fades in behind the floating header once the hero has
 * scrolled under it, so the cream wordmark never sits on a light card.
 */
export const VibrantScroll = ({
  children,
  clearance,
  refreshing,
  onRefresh,
  ref,
  scrim,
  adjustKeyboardInsets,
}: {
  children: ReactNode;
  clearance: keyof typeof CLEARANCE;
  refreshing?: boolean;
  onRefresh?: () => void;
  ref?: Ref<ScrollView>;
  adjustKeyboardInsets?: boolean;
  /** Hero height; the scrim shows once this much has scrolled under the header. */
  scrim?: number;
}) => {
  const insets = useSafeAreaInsets();
  const band = insets.top + HEADER_BAND;
  const [covered, setCovered] = useState(false);
  return (
    <>
      <ScrollView
        ref={ref}
        style={{ flex: 1, backgroundColor: C.creamBg }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: CLEARANCE[clearance],
          backgroundColor: C.creamBg,
        }}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustKeyboardInsets={adjustKeyboardInsets}
        automaticallyAdjustsScrollIndicatorInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        scrollEventThrottle={32}
        onScroll={
          scrim
            ? (e) => {
                const next =
                  e.nativeEvent.contentOffset.y > scrim - SHEET_OVERLAP - band;
                if (next !== covered) {
                  setCovered(next);
                }
              }
            : undefined
        }
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={Boolean(refreshing)}
              onRefresh={onRefresh}
              tintColor={C.cream}
            />
          ) : undefined
        }
      >
        {/* Pine behind the overscroll bounce at the top, cream below the sheet. */}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -800,
            left: 0,
            right: 0,
            height: 800,
            backgroundColor: C.pine,
          }}
        />
        {children}
      </ScrollView>
      {covered ? (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(160)}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: band,
            backgroundColor: C.pine,
            boxShadow: "0 6px 16px rgba(10, 46, 36, 0.18)",
          }}
        />
      ) : null}
    </>
  );
};
