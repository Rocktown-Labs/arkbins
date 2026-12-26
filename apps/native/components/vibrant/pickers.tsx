// Compact form controls for the Book flow (Ozark Dusk): a dropdown field that opens a
// sheet of options, a date field that opens a month calendar, and a collapsible card.
// Picking closes the sheet right away, so each choice is one tap after opening.
import { useState } from "react";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorText } from "@/components/ui";
import { Icon } from "@/components/vibrant/kit";
import type { SymbolName } from "@/components/vibrant/kit";
import { PressScale, haptic, useMotion } from "@/components/vibrant/motion";
import {
  WEEKDAYS,
  addMonths,
  canShowMonth,
  isBetween,
  isBookable,
  monthLabel,
  monthOf,
  visibleWeeks,
} from "@/lib/calendar";
import { FONTS } from "@/lib/fonts";
import { formatReadableDate } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

/** Breathing room under the last row, on top of the home-indicator inset. */
const SHEET_BOTTOM_GAP = 12;

// ---------------------------------------------------------------------------
// Shared pieces: the dropdown-styled trigger and the bottom sheet.
// ---------------------------------------------------------------------------
const FieldTrigger = ({
  label,
  value,
  icon,
  hint,
  error,
  disabled = false,
  testID,
  onPress,
}: {
  label: string;
  value: string;
  icon: SymbolName;
  hint: string;
  error?: string;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) => (
  // Dim the wrapper, not PressScale: its Reduce Motion style resets opacity.
  <View style={{ gap: 6, opacity: disabled ? 0.5 : 1 }}>
    <Text style={[TYPE.eyebrow, { color: C.sage, fontSize: 10.5 }]}>
      {label}
    </Text>
    <PressScale
      testID={testID}
      accessibilityLabel={`${label}: ${value}`}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={onPress}
      style={{
        height: 50,
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: RADIUS.chip,
        borderCurve: "continuous",
        borderWidth: error ? 1.5 : 1,
        borderColor: error ? C.donationRed : C.creamBorder,
        backgroundColor: C.white,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontFamily: FONTS.bodyBold,
          fontSize: 15,
          color: C.pine,
        }}
      >
        {value}
      </Text>
      <Icon name={icon} size={13} color={C.sage} />
    </PressScale>
  </View>
);

const Sheet = ({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "rgba(11,46,39,0.45)",
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: "80%",
            paddingTop: 10,
            paddingBottom: insets.bottom + SHEET_BOTTOM_GAP,
            borderTopLeftRadius: RADIUS.sheet,
            borderTopRightRadius: RADIUS.sheet,
            borderCurve: "continuous",
            backgroundColor: C.creamBg,
            boxShadow: SHADOW.sheet,
          }}
        >
          <View
            style={{
              alignSelf: "center",
              width: 40,
              height: 5,
              borderRadius: 3,
              backgroundColor: C.creamBorder,
            }}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 20,
              paddingTop: 12,
              paddingBottom: 10,
            }}
          >
            <Text accessibilityRole="header" style={TYPE.cardTitle}>
              {title}
            </Text>
            <PressScale
              accessibilityLabel="Close"
              feedback="select"
              onPress={onClose}
              hitSlop={10}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: C.cream,
              }}
            >
              <Icon name="xmark" size={12} color={C.pine} />
            </PressScale>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// SelectField: dropdown-styled field with a sheet of options.
// ---------------------------------------------------------------------------
export interface SelectOption<T> {
  value: T;
  label: string;
  detail?: string;
}

export const SelectField = <T extends string | number>({
  label,
  value,
  options,
  onChange,
  sheetTitle,
  error,
  testID,
  emptyText = "Nothing to choose",
  style,
}: {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  sheetTitle?: string;
  error?: string;
  testID?: string;
  /** Shown in the field when there are no options. */
  emptyText?: string;
  /** Pass { flex: 1 } to sit side by side in a row. */
  style?: StyleProp<ViewStyle>;
}) => {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  const empty = options.length === 0;
  return (
    <View style={[{ gap: 4 }, style]}>
      <FieldTrigger
        label={label}
        value={empty ? emptyText : (current?.label ?? "Choose")}
        icon="chevron.down"
        hint="Opens a list to choose from"
        error={error}
        disabled={empty}
        testID={testID}
        onPress={() => setOpen(true)}
      />
      <ErrorText>{error}</ErrorText>
      <Sheet
        open={open}
        title={sheetTitle ?? label}
        onClose={() => setOpen(false)}
      >
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <PressScale
                key={String(o.value)}
                accessibilityRole="radio"
                accessibilityLabel={
                  o.detail ? `${o.label}, ${o.detail}` : o.label
                }
                accessibilityState={{ selected: on }}
                onPress={() => {
                  haptic.select();
                  onChange(o.value);
                  setOpen(false);
                }}
                style={{
                  minHeight: 52,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  borderRadius: RADIUS.chip,
                  borderCurve: "continuous",
                  borderWidth: on ? 1.5 : 1,
                  borderColor: on ? C.pine : C.creamBorder,
                  backgroundColor: on ? C.cream : C.white,
                }}
              >
                <View style={{ flex: 1, gap: 1 }}>
                  <Text
                    style={{
                      fontFamily: FONTS.bodyBold,
                      fontSize: 15.5,
                      color: C.pine,
                    }}
                  >
                    {o.label}
                  </Text>
                  {o.detail ? (
                    <Text
                      style={{
                        fontFamily: FONTS.bodyMedium,
                        fontSize: 12.5,
                        color: C.sage,
                      }}
                    >
                      {o.detail}
                    </Text>
                  ) : null}
                </View>
                {on ? (
                  <Icon name="checkmark" size={15} color={C.coralText} />
                ) : null}
              </PressScale>
            );
          })}
        </ScrollView>
      </Sheet>
    </View>
  );
};

// ---------------------------------------------------------------------------
// CalendarSheet + DatePickerField.
// ---------------------------------------------------------------------------
interface CalendarProps {
  value: string;
  minDate?: string;
  maxDate?: string;
  /** A fixed reference day, such as the bin drop-off, with a small badge. */
  anchorDate?: string;
  anchorLabel?: string;
  /** End of a span drawn from `value` (Step 1 rental: delivery to pickup). */
  rangeEndDate?: string;
}

const NavButton = ({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: SymbolName;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) => (
  <View style={{ opacity: disabled ? 0.35 : 1 }}>
    <PressScale
      accessibilityLabel={label}
      feedback="select"
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
      }}
    >
      <Icon name={icon} size={13} color={C.pine} />
    </PressScale>
  </View>
);

/** How one calendar day looks: selection, drop-off anchor and pickup end. */
const dayLook = (iso: string, props: CalendarProps) => {
  const { value, minDate, maxDate, anchorDate, anchorLabel, rangeEndDate } =
    props;
  const selected = iso === value;
  const anchor = iso === anchorDate && !selected;
  const end = iso === rangeEndDate && !selected;
  let badge: string | undefined;
  let ink: string = C.pine;
  if (selected) {
    ink = C.cream;
    badge = rangeEndDate ? "Delivery" : undefined;
  } else if (anchor) {
    badge = anchorLabel;
    ink = C.coralText;
  } else if (end) {
    badge = "Pickup";
  }
  return {
    selected,
    anchor,
    ring: anchor || end,
    between: isBetween(iso, value, rangeEndDate),
    bookable: isBookable(iso, minDate, maxDate),
    badge,
    ink,
  };
};

const DayCell = ({
  iso,
  props,
  onPick,
}: {
  iso: string | null;
  props: CalendarProps;
  onPick: (iso: string) => void;
}) => {
  if (!iso) {
    return <View style={{ flex: 1, height: 48 }} />;
  }
  const { selected, anchor, ring, between, bookable, badge, ink } = dayLook(
    iso,
    props
  );
  return (
    <View style={{ flex: 1, height: 48, alignItems: "center" }}>
      {between ? (
        <View
          style={{
            position: "absolute",
            top: 4,
            left: 0,
            right: 0,
            height: 36,
            backgroundColor: C.sageBg,
          }}
        />
      ) : null}
      <View style={{ marginTop: 4, opacity: bookable || ring ? 1 : 0.3 }}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`${formatReadableDate(iso)}${badge ? `, ${badge}` : ""}`}
          accessibilityState={{ selected, disabled: !bookable }}
          disabled={!bookable}
          hitSlop={4}
          onPress={() => onPick(iso)}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: selected ? C.pine : "transparent",
            borderWidth: ring ? 1.5 : 0,
            borderColor: anchor ? C.coralText : C.pine,
          }}
        >
          <Text
            style={{
              fontFamily: selected || anchor ? FONTS.bodyHeavy : FONTS.bodyBold,
              fontSize: 15,
              color: ink,
              fontVariant: ["tabular-nums"],
            }}
          >
            {Number(iso.slice(8))}
          </Text>
        </PressScale>
      </View>
      {badge ? (
        <Text
          numberOfLines={1}
          style={{
            position: "absolute",
            bottom: -3,
            fontFamily: FONTS.bodyHeavy,
            fontSize: 8.5,
            letterSpacing: 0.2,
            color: anchor ? C.coralText : C.pine,
          }}
        >
          {badge}
        </Text>
      ) : null}
    </View>
  );
};

/**
 * Inline month grid with prev/next. `lastShown` lets navigation reach a day
 * past `maxDate` (the pickup of a long rental) while only `maxDate` stays
 * bookable, like the web RentalCalendar.
 */
export const MonthCalendar = ({
  onPick,
  lastShown,
  ...props
}: CalendarProps & {
  onPick: (iso: string) => void;
  lastShown?: string;
}) => {
  const { value, minDate, maxDate, rangeEndDate } = props;
  const navMax =
    lastShown && (!maxDate || lastShown > maxDate) ? lastShown : maxDate;
  const [month, setMonth] = useState(() =>
    monthOf(value || minDate || new Date().toISOString().slice(0, 10))
  );
  // A parent-driven date change brings its month into view.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value) {
      setMonth(monthOf(value));
    }
  }
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const endMonth = rangeEndDate ? monthOf(rangeEndDate) : undefined;
  const pickupLater = Boolean(endMonth && endMonth > month);
  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <NavButton
          icon="chevron.left"
          label="Previous month"
          disabled={!canShowMonth(prev, minDate, navMax)}
          onPress={() => setMonth(prev)}
        />
        <Text
          accessibilityRole="header"
          style={{ fontFamily: FONTS.bodyHeavy, fontSize: 16, color: C.pine }}
        >
          {monthLabel(month)}
        </Text>
        <NavButton
          icon="chevron.right"
          label="Next month"
          disabled={!canShowMonth(next, minDate, navMax)}
          onPress={() => setMonth(next)}
        />
      </View>
      <View style={{ flexDirection: "row" }}>
        {WEEKDAYS.map((d) => (
          <Text
            key={d}
            style={[
              TYPE.eyebrow,
              { flex: 1, textAlign: "center", color: C.sage, fontSize: 10.5 },
            ]}
          >
            {d}
          </Text>
        ))}
      </View>
      <View
        style={{
          padding: 6,
          borderRadius: RADIUS.card,
          borderCurve: "continuous",
          backgroundColor: C.white,
          borderWidth: 1,
          borderColor: C.creamBorder,
        }}
      >
        {visibleWeeks(month, minDate, navMax).map((week) => (
          <View key={week.find(Boolean)} style={{ flexDirection: "row" }}>
            {week.map((iso, i) => (
              <DayCell
                // Empty cells have no date; their place in the week is stable.
                key={iso ?? `pad-${i}`}
                iso={iso}
                props={props}
                onPick={(day) => {
                  haptic.select();
                  onPick(day);
                }}
              />
            ))}
          </View>
        ))}
      </View>
      {pickupLater && endMonth && rangeEndDate ? (
        <PressScale
          accessibilityRole="button"
          feedback="select"
          hitSlop={8}
          onPress={() => setMonth(endMonth)}
          style={{ alignSelf: "flex-end", paddingVertical: 2 }}
        >
          <Text
            style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: C.pine }}
          >
            {`Continues to pickup ${formatReadableDate(rangeEndDate)} →`}
          </Text>
        </PressScale>
      ) : null}
    </View>
  );
};

export const CalendarSheet = ({
  open,
  title,
  onClose,
  onPick,
  ...props
}: CalendarProps & {
  open: boolean;
  title: string;
  onClose: () => void;
  onPick: (iso: string) => void;
}) => (
  <Sheet open={open} title={title} onClose={onClose}>
    <View style={{ paddingHorizontal: 16 }}>
      <MonthCalendar
        {...props}
        onPick={(day) => {
          onPick(day);
          onClose();
        }}
      />
    </View>
  </Sheet>
);

/** Dropdown-styled date field that opens the month calendar. */
export const DatePickerField = ({
  label,
  sheetTitle,
  onChange,
  error,
  testID,
  style,
  ...calendar
}: CalendarProps & {
  label: string;
  sheetTitle?: string;
  onChange: (iso: string) => void;
  error?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) => {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  return (
    <View style={[{ gap: 4 }, style]}>
      <FieldTrigger
        label={label}
        value={formatReadableDate(calendar.value)}
        icon="calendar"
        hint="Opens a calendar"
        error={error}
        testID={testID}
        onPress={() => {
          // Each opening starts on the selected month.
          setSession((n) => n + 1);
          setOpen(true);
        }}
      />
      <ErrorText>{error}</ErrorText>
      <CalendarSheet
        key={session}
        {...calendar}
        open={open}
        title={sheetTitle ?? label}
        onClose={() => setOpen(false)}
        onPick={onChange}
      />
    </View>
  );
};

// ---------------------------------------------------------------------------
// AccordionCard: compact header that opens and closes its body.
// ---------------------------------------------------------------------------
export const AccordionCard = ({
  title,
  summary,
  leading,
  open,
  onToggle,
  testID,
  dense = false,
  children,
}: {
  title: string;
  /** Tighter body spacing for stacked form fields (Details). */
  dense?: boolean;
  /** One line shown while closed. */
  summary?: string;
  leading?: ReactNode;
  open: boolean;
  onToggle: () => void;
  testID?: string;
  children: ReactNode;
}) => {
  const motion = useMotion();
  return (
    <Animated.View
      layout={motion.layout}
      testID={testID}
      style={{
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
        boxShadow: SHADOW.card,
        overflow: "hidden",
      }}
    >
      <PressScale
        accessibilityLabel={`${title}${summary && !open ? `, ${summary}` : ""}`}
        accessibilityState={{ expanded: open }}
        accessibilityHint={open ? "Closes this section" : "Opens this section"}
        feedback="select"
        onPress={onToggle}
        style={{
          minHeight: 64,
          paddingHorizontal: 14,
          paddingVertical: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        {leading}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[TYPE.cardTitle, { fontSize: 16 }]}>{title}</Text>
          {summary && !open ? (
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONTS.bodyMedium,
                fontSize: 13,
                color: C.sage,
              }}
            >
              {summary}
            </Text>
          ) : null}
        </View>
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: C.cream,
          }}
        >
          <Icon
            name={open ? "chevron.up" : "chevron.down"}
            size={12}
            color={C.pine}
          />
        </View>
      </PressScale>
      {open ? (
        <Animated.View
          entering={motion.enter}
          style={{
            paddingHorizontal: 14,
            paddingBottom: 14,
            paddingTop: 12,
            gap: dense ? 10 : 14,
            borderTopWidth: 1,
            borderTopColor: C.creamBorder,
          }}
        >
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};
