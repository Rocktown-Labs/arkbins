// The physical ArkBins bin sticker, drawn as a tilted glossy card (spec section 8, mockup 04).
// The QR matrix is real and scannable: it encodes the same /q/<code> link the printed
// stickers use (apps/web/src/lib/stickers.ts), built with the pure-JS qrcode-generator.
import { LinearGradient } from "expo-linear-gradient";
import makeQr from "qrcode-generator";
import { useMemo } from "react";
import { Text, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import Svg, { Path, Rect } from "react-native-svg";

import { DiamondMark } from "@/components/vibrant/hero";
import { useMotion } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { stickerUrl } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

const D = C.qrDecal;

/** One SVG path for every dark module: far fewer native views than a rect per cell. */
const qrPath = (text: string) => {
  const qr = makeQr(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.isDark(r, c)) {
        d += `M${c} ${r}h1v1h-1z`;
      }
    }
  }
  return { d, n };
};

const QUIET = 4;

export const QrMatrix = ({
  value,
  size,
  color = D.qr,
}: {
  value: string;
  size: number;
  color?: string;
}) => {
  const { d, n } = useMemo(() => qrPath(value), [value]);
  return (
    // A 4-module quiet zone lives inside the SVG so scanners lock on at any size.
    <Svg
      width={size}
      height={size}
      viewBox={`${-QUIET} ${-QUIET} ${n + QUIET * 2} ${n + QUIET * 2}`}
    >
      <Rect
        x={-QUIET}
        y={-QUIET}
        width={n + QUIET * 2}
        height={n + QUIET * 2}
        fill="#FFFFFF"
      />
      <Path d={d} fill={color} />
    </Svg>
  );
};

const SideText = ({ text, side }: { text: string; side: "left" | "right" }) => (
  <View
    pointerEvents="none"
    style={{
      position: "absolute",
      top: 0,
      bottom: 0,
      [side]: -2,
      width: 22,
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    <Text
      numberOfLines={1}
      style={[
        TYPE.eyebrow,
        {
          color: D.accent,
          fontSize: 8.5,
          letterSpacing: 1.4,
          width: 140,
          textAlign: "center",
          transform: [{ rotate: side === "left" ? "-90deg" : "90deg" }],
        },
      ]}
    >
      {text}
    </Text>
  </View>
);

export const QrDecalCard = ({
  code,
  size = 250,
  donation = false,
}: {
  code: string;
  size?: number;
  donation?: boolean;
}) => {
  const motion = useMotion();
  const qrSize = Math.round(size * 0.6);
  return (
    <Animated.View
      entering={
        motion.reduce
          ? FadeIn.duration(150)
          : ZoomIn.springify().dampingRatio(1).duration(500)
      }
      // The entering animation owns this view's transform, so the static
      // -3deg tilt lives on the inner view. A tilt is not motion, so it stays
      // on with Reduce Motion.
      style={{ alignSelf: "center" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`ArkBins sticker for ${code}. QR code links to ${stickerUrl(code)}`}
    >
      <View style={{ transform: [{ rotate: "-3deg" }] }}>
        <View
          style={{
            width: size,
            borderRadius: RADIUS.decal,
            borderCurve: "continuous",
            backgroundColor: D.bg,
            borderWidth: 3,
            borderColor: D.border,
            boxShadow: SHADOW.decal,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              backgroundColor: D.topBg,
              paddingVertical: 10,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <DiamondMark size={24} ring={D.topInk} />
            <Text style={[TYPE.wordmark, { fontSize: 16, color: D.topInk }]}>
              ARKBINS
            </Text>
          </View>
          <View style={{ height: 4, backgroundColor: D.accent }} />
          <View style={{ alignItems: "center", paddingVertical: 14 }}>
            <View
              style={{
                padding: 10,
                borderRadius: 12,
                borderCurve: "continuous",
                backgroundColor: "#FFFFFF",
              }}
            >
              <QrMatrix value={stickerUrl(code)} size={qrSize} />
            </View>
            <SideText
              text={donation ? "DONATION · RED LID" : "27 GAL · HDX"}
              side="left"
            />
            <SideText text="SEARCY, AR" side="right" />
          </View>
          <View
            style={{
              backgroundColor: D.codeBg,
              paddingVertical: 9,
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "center",
              gap: 8,
            }}
          >
            {donation ? (
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 3,
                  backgroundColor: C.donationRed,
                }}
              />
            ) : null}
            <Text
              style={{
                fontFamily: FONTS.monoHeavy,
                fontSize: 17,
                letterSpacing: 2,
                color: D.codeInk,
                fontVariant: ["tabular-nums"],
              }}
            >
              {code}
            </Text>
          </View>
          {/* Glossy 115° sheen across the vinyl. */}
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(255,255,255,0)",
              "rgba(255,255,255,0.34)",
              "rgba(255,255,255,0)",
            ]}
            locations={[0.3, 0.45, 0.62]}
            start={{ x: 0, y: 0.1 }}
            end={{ x: 1, y: 0.9 }}
            style={{ position: "absolute", inset: 0 }}
          />
        </View>
      </View>
    </Animated.View>
  );
};
