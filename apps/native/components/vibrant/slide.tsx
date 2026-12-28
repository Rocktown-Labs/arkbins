// Slide to confirm, for field steps that should not fire on a stray tap: arrive, finish a
// drop-off, finish a pickup. The knob tracks the finger 1:1 and springs back unless it
// passes 85% of the track. VoiceOver users get a plain "activate" action instead.
import { useEffect, useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import { ActivityIndicator, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Icon } from "@/components/vibrant/kit";
import type { SymbolName } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import { C } from "@/theme/tokens";

const HEIGHT = 60;
const KNOB = 52;
const PAD = (HEIGHT - KNOB) / 2;
const COMMIT = 0.85;
const SPRING = { damping: 22, stiffness: 260 };

export const SlideToConfirm = ({
  label,
  onConfirm,
  disabled = false,
  busy = false,
  icon = "chevron.right.2",
  testID,
}: {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  busy?: boolean;
  icon?: SymbolName;
  testID?: string;
}) => {
  const [width, setWidth] = useState(0);
  const travel = useSharedValue(0);
  const x = useSharedValue(0);
  const locked = disabled || busy;

  const fire = () => {
    haptic.success();
    onConfirm();
  };

  const pan = usePanGesture({
    enabled: !locked && width > 0,
    activeOffsetX: [-6, 6],
    failOffsetY: [-14, 14],
    onUpdate: (event) => {
      "worklet";
      x.value = Math.min(Math.max(event.translationX, 0), travel.value);
    },
    onDeactivate: () => {
      "worklet";
      if (travel.value > 0 && x.value >= travel.value * COMMIT) {
        x.value = withSpring(travel.value, SPRING);
        scheduleOnRN(fire);
      } else {
        x.value = withSpring(0, SPRING);
      }
    },
  });

  // Spring back once the parent's save finishes (or fails) so the control can be used again.
  useEffect(() => {
    if (!busy) {
      x.value = withSpring(0, SPRING);
    }
  }, [busy, x]);

  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
  }));
  const fill = useAnimatedStyle(() => ({
    width: x.value + KNOB + PAD,
  }));
  const text = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, Math.max(travel.value, 1) * 0.6], [1, 0]),
  }));

  const onLayout = (event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    setWidth(w);
    travel.value = Math.max(w - KNOB - PAD * 2, 0);
  };

  return (
    <View
      testID={testID}
      onLayout={onLayout}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Slide right, or double tap, to confirm"
      accessibilityState={{ disabled: locked, busy }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "activate" && !locked) {
          fire();
        }
      }}
      style={{
        height: HEIGHT,
        borderRadius: HEIGHT / 2,
        borderCurve: "continuous",
        backgroundColor: locked ? "#D9D1C2" : C.pine,
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          {
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            borderRadius: HEIGHT / 2,
            backgroundColor: C.pineCard,
          },
          fill,
        ]}
      />
      <Animated.Text
        numberOfLines={1}
        style={[
          {
            position: "absolute",
            left: KNOB + PAD * 2,
            right: 18,
            textAlign: "center",
            fontFamily: FONTS.bodyHeavy,
            fontSize: 16,
            color: locked ? "#7A7366" : C.cream,
          },
          text,
        ]}
      >
        {label}
      </Animated.Text>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            {
              position: "absolute",
              left: PAD,
              width: KNOB,
              height: KNOB,
              borderRadius: KNOB / 2,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: locked ? "#EFE8DA" : C.coral,
            },
            knob,
          ]}
        >
          {busy ? (
            <ActivityIndicator color={C.pineDeep} />
          ) : (
            <Icon
              name={icon}
              size={20}
              color={locked ? "#A39C8E" : C.pineDeep}
              weight="bold"
            />
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
};
