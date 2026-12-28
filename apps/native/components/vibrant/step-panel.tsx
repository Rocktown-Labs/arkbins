// One step of a field task as an accordion panel. The step being worked on is open; a finished
// step folds to one sage line with what was done; the next step stays closed with a lock until
// the one before it is done. A finished step can offer to reopen (for a retake, say).
import { useState } from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { Icon } from "@/components/vibrant/kit";
import { PressScale, useMotion } from "@/components/vibrant/motion";
import type { PanelState } from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

const Badge = ({ n, state }: { n: number; state: PanelState }) => {
  if (state === "done") {
    return (
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 14,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.sage,
        }}
      >
        <Icon name="checkmark" size={13} color={C.white} weight="heavy" />
      </View>
    );
  }
  const open = state === "open";
  return (
    <View
      style={{
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: open ? C.pine : C.creamBg,
        borderWidth: open ? 0 : 1,
        borderColor: C.creamBorder,
      }}
    >
      <Text
        style={{
          fontFamily: FONTS.bodyHeavy,
          fontSize: 13,
          color: open ? C.cream : C.inkSoft,
        }}
      >
        {n}
      </Text>
    </View>
  );
};

const headStyle = {
  flexDirection: "row",
  alignItems: "center",
  gap: 12,
  paddingVertical: 12,
  paddingHorizontal: 14,
} as const;

export const StepPanel = ({
  n,
  title,
  state,
  summary,
  waitingFor,
  reopenable = false,
  testID,
  children,
}: {
  n: number;
  title: string;
  state: PanelState;
  /** The one line a finished step folds to, e.g. "BIN-042". */
  summary?: string;
  /** Shown on a locked step: what it waits for. */
  waitingFor?: string;
  /** A finished step that can open again to redo it. */
  reopenable?: boolean;
  testID?: string;
  children?: ReactNode;
}) => {
  const motion = useMotion();
  const [peek, setPeek] = useState(false);
  const showBody = state === "open" || (state === "done" && peek);
  const done = state === "done";
  const locked = state === "locked";

  const line = (() => {
    if (done) {
      return summary;
    }
    return locked ? waitingFor : undefined;
  })();
  const head = (
    <>
      <Badge n={n} state={state} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text
          style={[
            TYPE.cardTitle,
            {
              fontSize: 16,
              lineHeight: 21,
              color: locked ? C.inkSoft : C.pine,
            },
          ]}
        >
          {title}
        </Text>
        {line ? (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 13,
              color: done ? C.sage : C.inkSoft,
            }}
          >
            {line}
          </Text>
        ) : null}
      </View>
      {locked ? <Icon name="lock.fill" size={13} color={C.inkSoft} /> : null}
      {done && reopenable ? (
        <Icon
          name={peek ? "chevron.up" : "chevron.down"}
          size={13}
          color={C.sage}
        />
      ) : null}
    </>
  );

  return (
    <Animated.View
      testID={testID}
      layout={motion.layout}
      accessibilityState={{ expanded: showBody, disabled: locked }}
      style={{
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: done ? "#C9DDD3" : C.creamBorder,
        backgroundColor: done ? C.sageBg : C.white,
        boxShadow: state === "open" ? SHADOW.card : undefined,
        opacity: locked ? 0.7 : 1,
        overflow: "hidden",
      }}
    >
      {done && reopenable ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`${title}, done. ${peek ? "Close" : "Open"}`}
          feedback="select"
          onPress={() => setPeek(!peek)}
          style={headStyle}
        >
          {head}
        </PressScale>
      ) : (
        <View
          accessible
          accessibilityLabel={[title, line].filter(Boolean).join(". ")}
          style={headStyle}
        >
          {head}
        </View>
      )}
      {showBody ? (
        <Animated.View
          entering={motion.enter}
          style={{ gap: 12, paddingHorizontal: 14, paddingBottom: 14 }}
        >
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};
