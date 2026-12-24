// Ozark Dusk v2 tokens (design/v2-vibrant/vibrant-mobile-spec.md, section 1 and 3).
// Colour jobs: pine gradient for heroes and selected state, cream for sheets, coral for the
// highlight word and price on pine, coral text (#D86234) for the one primary CTA on cream.
import type { TextStyle, ViewStyle } from "react-native";

import { FONTS } from "@/lib/fonts";

export const C = {
  pine: "#103F36",
  pineDeep: "#0B2E27",
  pineCard: "#164C41",
  pineBorder: "#246356",
  sage: "#548674",
  sageBg: "#E6EFEA",
  cream: "#FFF0D6",
  creamBg: "#FFF7E8",
  creamBorder: "#E5D7BD",
  coral: "#FF9868",
  coralText: "#D86234",
  inkSoft: "#315D53",
  white: "#FFFFFF",
  donationRed: "#D92D20",
  donationRedBg: "#FDF2F1",
  donationRedBorder: "#F5C7C3",
  donationRedInk: "#7E2019",
  yellowLid: "#F5C400",
  yellowLidBg: "#FFF6CC",
  yellowLidBorder: "#F1DC7A",
  yellowLidInk: "#6B5500",
  blackTote: "#14161A",
  qrDecal: {
    bg: "#FFF0D6",
    border: "#103F36",
    topBg: "#103F36",
    topInk: "#FFF0D6",
    accent: "#FF9868",
    qr: "#103F36",
    codeBg: "#103F36",
    codeInk: "#FFF0D6",
  },
} as const;

/** Layered boxShadow strings. Never use shadow* or elevation. */
export const SHADOW = {
  card: "0 1px 1px rgba(16,63,54,0.04), 0 10px 20px -10px rgba(16,63,54,0.25)",
  selected:
    "0 14px 28px -10px rgba(11,46,39,0.7), 0 0 0 3px rgba(255,152,104,0.28)",
  receipt:
    "0 24px 40px -14px rgba(11,46,39,0.75), 0 4px 10px rgba(11,46,39,0.3), inset 0 1px 0 rgba(255,255,255,0.12)",
  cta: "0 8px 20px -4px rgba(216,98,52,0.55), inset 0 1px 0 rgba(255,255,255,0.28)",
  sheet: "0 -12px 30px -8px rgba(11,46,39,0.45)",
  decal: "0 28px 26px rgba(0,0,0,0.5)",
  bar: "0 10px 30px -10px rgba(11,46,39,0.45)",
} as const;

export const RADIUS = {
  sheet: 32,
  receipt: 26,
  card: 20,
  chip: 14,
  decal: 22,
  pill: 999,
} as const;

/** Pine hero gradient, top to bottom, over a photo. */
export const SCRIM = [
  "rgba(11,46,39,0.55)",
  "rgba(11,46,39,0.2)",
  C.pine,
] as const;
export const SCRIM_STOPS = [0, 0.3, 0.98] as const;
export const PINE_GRADIENT = [C.pineCard, C.pineDeep] as const;

export const continuous: ViewStyle = { borderCurve: "continuous" };

const tabular: TextStyle["fontVariant"] = ["tabular-nums"];

/** Type scale from spec section 2. Spread into a Text style. */
export const TYPE = {
  hero: {
    fontFamily: FONTS.display,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.95,
    color: C.cream,
  },
  section: {
    fontFamily: FONTS.display,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.6,
    color: C.pine,
  },
  cardTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.45,
    color: C.pine,
  },
  total: {
    fontFamily: FONTS.monoHeavy,
    fontSize: 36,
    letterSpacing: -2.1,
    fontVariant: tabular,
  },
  price: {
    fontFamily: FONTS.monoHeavy,
    fontSize: 20,
    letterSpacing: -1.2,
    fontVariant: tabular,
  },
  mono: { fontFamily: FONTS.monoBold, fontVariant: tabular },
  body: { fontFamily: FONTS.bodyMedium, fontSize: 14, color: C.pine },
  label: { fontFamily: FONTS.bodyBold, fontSize: 12, color: C.inkSoft },
  eyebrow: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    fontVariant: tabular,
  },
  wordmark: {
    fontFamily: FONTS.wordmark,
    fontSize: 19,
    letterSpacing: 1.2,
    color: C.cream,
  },
} as const satisfies Record<string, TextStyle>;

/** Scroll padding that keeps the last card clear of the floating bar and the tab bar. */
export const CLEARANCE = {
  withBar: 220,
  tabsOnly: 130,
  pushedWithBar: 140,
  pushed: 48,
} as const;
