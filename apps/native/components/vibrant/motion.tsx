// Motion and haptics for the v2 design (spec section 6). Only transform and opacity animate,
// springs never bounce (dampingRatio 1), and Reduce Motion swaps every move for a short fade.
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import { Pressable } from "react-native";
import type { PressableProps, StyleProp, ViewStyle } from "react-native";
import {
  createAnimatedComponent,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

export const SPRING = { dampingRatio: 1, duration: 350 } as const;
const PRESS_IN_MS = 120;
const PRESS_SCALE = 0.97;
const REDUCED_FADE_MS = 150;

/** Haptics never block the UI and never throw (Simulator, haptics off). */
export const haptic = {
  select: () => {
    void Haptics.selectionAsync().catch(() => null);
  },
  light: () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
      () => null
    );
  },
  success: () => {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => null);
  },
  error: () => {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Error
    ).catch(() => null);
  },
};

/** Entering, exiting and layout animations that respect Reduce Motion. */
export const useMotion = () => {
  const reduce = useReducedMotion();
  return {
    reduce,
    enter: reduce
      ? FadeIn.duration(REDUCED_FADE_MS)
      : FadeInDown.duration(SPRING.duration).springify().dampingRatio(1),
    /** List entry with a short stagger (capped so long lists never wait). */
    enterAt: (index: number) =>
      reduce
        ? FadeIn.duration(REDUCED_FADE_MS)
        : FadeInDown.duration(SPRING.duration)
            .delay(Math.min(index, 6) * 40)
            .springify()
            .dampingRatio(1),
    exit: FadeOut.duration(PRESS_IN_MS),
    layout: reduce
      ? undefined
      : LinearTransition.springify().dampingRatio(1).duration(SPRING.duration),
  };
};

const AnimatedPressable = createAnimatedComponent(Pressable);

type PressScaleProps = Omit<PressableProps, "style" | "children"> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Haptic on press: "select" for choices, "light" for CTAs. */
  feedback?: "select" | "light" | "none";
};

/** Press feedback: scale 0.97 in 120ms, spring back. Reduce Motion: opacity flash. */
export const PressScale = ({
  children,
  style,
  feedback = "none",
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressScaleProps) => {
  const reduce = useReducedMotion();
  const pressed = useSharedValue(0);
  const animated = useAnimatedStyle(() =>
    reduce
      ? { opacity: 1 - pressed.value * 0.3 }
      : { transform: [{ scale: 1 - pressed.value * (1 - PRESS_SCALE) }] }
  );
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPressIn={(event) => {
        pressed.value = withTiming(1, { duration: PRESS_IN_MS });
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressed.value = withSpring(0, SPRING);
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (feedback !== "none") {
          haptic[feedback]();
        }
        onPress?.(event);
      }}
      style={[style, animated]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
};
