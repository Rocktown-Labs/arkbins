// One-time code input in the shadcn InputOTP style: a joined group of slots, a ring and a
// blinking caret on the active slot. One hidden TextInput owns the value and the keyboard, so
// paste and iOS code autofill work; the slots only draw it. The parent sets the status:
// "checking" while the server looks, "valid" (sage) or "invalid" (red, with a shake).
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { Icon } from "@/components/vibrant/kit";
import { FONTS } from "@/lib/fonts";
import { C, RADIUS } from "@/theme/tokens";

export type OtpStatus = "idle" | "checking" | "valid" | "invalid";

const SLOT_W = 58;
const SLOT_H = 66;
const SHAKE = 7;
const DIGITS = /\D/gu;

const toneOf = (status: OtpStatus) => {
  if (status === "valid") {
    return { border: C.sage, bg: C.sageBg, ink: C.pine };
  }
  if (status === "invalid") {
    return {
      border: C.donationRed,
      bg: C.donationRedBg,
      ink: C.donationRedInk,
    };
  }
  return { border: C.creamBorder, bg: C.white, ink: C.pine };
};

const Caret = () => {
  const reduce = useReducedMotion();
  const on = useSharedValue(1);
  useEffect(() => {
    if (!reduce) {
      on.value = withRepeat(
        withSequence(
          withTiming(0, { duration: 500 }),
          withTiming(1, { duration: 500 })
        ),
        -1
      );
    }
  }, [on, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: on.value }));
  return (
    <Animated.View
      style={[
        { width: 2, height: 28, borderRadius: 1, backgroundColor: C.pine },
        style,
      ]}
    />
  );
};

const StatusLine = ({
  status,
  message,
}: {
  status: OtpStatus;
  message?: string;
}) => {
  if (status === "checking") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ActivityIndicator size="small" color={C.sage} />
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: C.sage }}
        >
          Checking the code…
        </Text>
      </View>
    );
  }
  if (!message) {
    return null;
  }
  const good = status === "valid";
  let icon: "checkmark.circle.fill" | "xmark.circle.fill" | "info.circle.fill" =
    "info.circle.fill";
  if (status === "valid") {
    icon = "checkmark.circle.fill";
  } else if (status === "invalid") {
    icon = "xmark.circle.fill";
  }
  const color = good ? C.sage : C.donationRedInk;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon name={icon} size={15} color={color} />
      <Text
        style={{ flex: 1, fontFamily: FONTS.bodyBold, fontSize: 13.5, color }}
      >
        {message}
      </Text>
    </View>
  );
};

export const OtpInput = ({
  value,
  onChange,
  status = "idle",
  message,
  length = 4,
  label,
  testID,
  autoFocus = false,
}: {
  value: string;
  /** Digits only, at most `length` of them. */
  onChange: (digits: string) => void;
  status?: OtpStatus;
  message?: string;
  length?: number;
  label: string;
  testID?: string;
  autoFocus?: boolean;
}) => {
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(autoFocus);
  const reduce = useReducedMotion();
  const shake = useSharedValue(0);
  const locked = status === "checking" || status === "valid";

  useEffect(() => {
    if (status !== "invalid" || reduce) {
      return;
    }
    shake.value = withSequence(
      withTiming(-SHAKE, { duration: 50 }),
      withTiming(SHAKE, { duration: 70 }),
      withTiming(-SHAKE / 2, { duration: 70 }),
      withTiming(0, { duration: 60 })
    );
  }, [status, reduce, shake]);
  const shaken = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }],
  }));

  const tone = toneOf(status);
  const active = Math.min(value.length, length - 1);
  const slots = Array.from({ length }, (_, i) => i);

  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessible={false}
        disabled={locked}
        onPress={() => input.current?.focus()}
        style={{ alignSelf: "center" }}
      >
        <Animated.View style={[{ flexDirection: "row" }, shaken]}>
          {slots.map((i) => {
            const first = i === 0;
            const last = i === length - 1;
            const ring =
              focused && !locked && status !== "invalid" && i === active;
            const char = value[i];
            const corners = {
              borderTopLeftRadius: first ? RADIUS.chip : 0,
              borderBottomLeftRadius: first ? RADIUS.chip : 0,
              borderTopRightRadius: last ? RADIUS.chip : 0,
              borderBottomRightRadius: last ? RADIUS.chip : 0,
            };
            return (
              <View
                key={i}
                style={{
                  width: SLOT_W,
                  height: SLOT_H,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: tone.bg,
                  borderWidth: 1.5,
                  borderLeftWidth: first ? 1.5 : 0,
                  borderColor: tone.border,
                  zIndex: ring ? 1 : 0,
                  ...corners,
                }}
              >
                {ring ? (
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      top: -1.5,
                      bottom: -1.5,
                      left: first ? -1.5 : -1,
                      right: -1.5,
                      borderWidth: 2,
                      borderColor: C.coral,
                      boxShadow: "0 0 0 3px rgba(255,152,104,0.25)",
                      ...corners,
                    }}
                  />
                ) : null}
                {char ? (
                  <Text
                    style={{
                      fontFamily: FONTS.bodyHeavy,
                      fontSize: 30,
                      color: tone.ink,
                    }}
                  >
                    {char}
                  </Text>
                ) : null}
                {!char && ring ? <Caret /> : null}
              </View>
            );
          })}
        </Animated.View>
        <TextInput
          ref={input}
          testID={testID}
          accessibilityLabel={label}
          value={value}
          editable={!locked}
          autoFocus={autoFocus}
          caretHidden
          contextMenuHidden={false}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={length}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={(text) =>
            onChange(text.replaceAll(DIGITS, "").slice(0, length))
          }
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: 0,
            color: "transparent",
          }}
        />
      </Pressable>
      <View
        accessibilityLiveRegion="polite"
        style={{ minHeight: 20, alignItems: "center" }}
      >
        <StatusLine status={status} message={message} />
      </View>
    </View>
  );
};
