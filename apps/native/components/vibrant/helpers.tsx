// Packing & Loading Help (labor only, no truck) for the native Book flow: the Extras
// card and the coral strip on Sign & Pay. Copy and rules match the website
// (apps/web/src/components/booking-wizard.tsx and booking-review-step.tsx).
import { ScrollView, Switch, Text, View } from "react-native";

import { Chip, ErrorText, Hint, Stepper } from "@/components/ui";
import { IconTile } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { FONTS } from "@/lib/fonts";
import {
  helperDayChoices,
  helperLabor,
  helperPriceLabel,
  helperWhen,
  resetHelper,
  setHelperDate,
  setHelperDay,
  stepHelperCrew,
  stepHelperHours,
  toggleHelper,
} from "@/lib/helpers";
import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  formatCurrency,
  formatReadableDate,
  getAvailableDeliveryWindows,
  helperCountLabel,
  helperLine,
  helperMinHours,
  packageShortName,
  shortWindowLabel,
} from "@/lib/shared";
import type { BookingFormValues, FieldErrors } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

type Update = (fn: (v: BookingFormValues) => BookingFormValues) => void;

const DayPill = ({
  label,
  small,
  selected,
  onPress,
}: {
  label: string;
  small: string;
  selected: boolean;
  onPress: () => void;
}) => (
  <PressScale
    accessibilityLabel={`${label}, ${small}`}
    accessibilityState={{ selected }}
    feedback="select"
    onPress={onPress}
    style={{
      flex: 1,
      minHeight: 56,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 2,
      justifyContent: "center",
      borderRadius: RADIUS.chip,
      borderCurve: "continuous",
      borderWidth: selected ? 1.5 : 1,
      borderColor: selected ? C.pine : C.creamBorder,
      backgroundColor: selected ? C.cream : C.white,
    }}
  >
    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: C.pine }}>
      {label}
    </Text>
    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: C.sage }}>
      {small}
    </Text>
  </PressScale>
);

export const HelperCard = ({
  values,
  errors,
  update,
}: {
  values: BookingFormValues;
  errors: FieldErrors;
  update: Update;
}) => {
  const on = values.helperOn;
  const windows = getAvailableDeliveryWindows(values.helperOtherDate);
  return (
    <View
      testID="helper-card"
      style={{
        gap: 12,
        padding: 16,
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        borderWidth: on ? 1.5 : 1,
        borderColor: on ? C.pine : C.creamBorder,
        backgroundColor: C.white,
        boxShadow: on ? SHADOW.selected : SHADOW.card,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile icon="person.2.fill" size={40} />
        <Text style={[TYPE.cardTitle, { flex: 1 }]} accessibilityRole="header">
          Packing & Loading Help
        </Text>
        <Switch
          testID="helper-switch"
          accessibilityLabel="Add Packing and Loading Help"
          value={on}
          trackColor={{ true: C.pine, false: C.creamBorder }}
          onValueChange={() => {
            haptic.select();
            update(toggleHelper);
          }}
        />
      </View>
      <Hint>
        Labor only · Available nationwide: pack your home and load bins &
        furniture into your vehicle. No truck.
      </Hint>
      <Text
        style={{
          fontFamily: FONTS.bodyBold,
          fontSize: 13.5,
          color: C.coralText,
        }}
      >
        {helperPriceLabel(values)}
      </Text>
      {on ? (
        <View
          style={{
            gap: 12,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: C.creamBorder,
          }}
        >
          <Stepper
            label="Helpers"
            detail={`${HELPER_MIN_CREW} to ${HELPER_MAX_CREW}`}
            value={values.helperCrew}
            min={HELPER_MIN_CREW}
            max={HELPER_MAX_CREW}
            onChange={(n) => update((v) => stepHelperCrew(v, n - v.helperCrew))}
          />
          <ErrorText>{errors.helperCrew}</ErrorText>
          <Stepper
            label="Hours"
            detail={`At least ${helperMinHours(values.helperCrew)} hrs for ${helperCountLabel(values.helperCrew)}`}
            value={values.helperHours}
            min={helperMinHours(values.helperCrew)}
            max={HELPER_MAX_HOURS}
            onChange={(n) =>
              update((v) => stepHelperHours(v, n - v.helperHours))
            }
          />
          <ErrorText>{errors.helperHours}</ErrorText>
          <Text style={[TYPE.body, { fontSize: 13, lineHeight: 19 }]}>
            <Text style={{ fontFamily: FONTS.bodyBold }}>
              {helperLine(values.helperCrew, values.helperHours)} ={" "}
              {formatCurrency(helperLabor(values))}
            </Text>{" "}
            · Recommended for {packageShortName(values.pkg)}
            {values.helperEdited ? (
              <Text
                accessibilityRole="button"
                accessibilityLabel="Reset helpers to the recommendation"
                suppressHighlighting
                onPress={() => {
                  haptic.select();
                  update(resetHelper);
                }}
                style={{ fontFamily: FONTS.bodyBold, color: C.coralText }}
              >
                {"  "}Reset
              </Text>
            ) : null}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <DayPill
              label="Same day as drop-off"
              small={formatReadableDate(values.deliveryDate)}
              selected={values.helperDay === "same"}
              onPress={() => update((v) => setHelperDay(v, "same"))}
            />
            <DayPill
              label="Pick another day"
              small="Choose date & time"
              selected={values.helperDay === "other"}
              onPress={() => update((v) => setHelperDay(v, "other"))}
            />
          </View>
          {values.helperDay === "other" ? (
            <View style={{ gap: 8 }}>
              <Text style={[TYPE.eyebrow, { color: C.sage }]}>Day</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -16 }}
                contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
              >
                {helperDayChoices(values).map((iso) => {
                  const [weekday, ...rest] =
                    formatReadableDate(iso).split(", ");
                  return (
                    <Chip
                      key={iso}
                      sublabel={weekday}
                      label={rest.join(", ") || weekday}
                      selected={values.helperOtherDate === iso}
                      onPress={() => update((v) => setHelperDate(v, iso))}
                    />
                  );
                })}
              </ScrollView>
              <ErrorText>{errors.helperOtherDate}</ErrorText>
              <Text style={[TYPE.eyebrow, { color: C.sage }]}>
                Arrival window
              </Text>
              {windows.length === 0 ? (
                <Hint>No windows left. Choose a later day.</Hint>
              ) : (
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {windows.map((w) => (
                    <Chip
                      key={w}
                      label={shortWindowLabel(w)}
                      selected={values.helperOtherWindow === w}
                      onPress={() =>
                        update((v) => ({ ...v, helperOtherWindow: w }))
                      }
                    />
                  ))}
                </View>
              )}
              <ErrorText>{errors.helperOtherWindow}</ErrorText>
            </View>
          ) : null}
          <Hint>
            You bring and drive the SUV, truck, or container. Helpers bring
            hands only.
          </Hint>
        </View>
      ) : null}
    </View>
  );
};

/** Coral strip on Sign & Pay with its own Edit, under the receipt. */
export const HelperStrip = ({
  values,
  onEdit,
}: {
  values: BookingFormValues;
  onEdit: () => void;
}) => (
  <View
    testID="helper-strip"
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 14,
      borderRadius: RADIUS.card,
      borderCurve: "continuous",
      backgroundColor: C.pineCard,
      borderWidth: 1,
      borderColor: C.pineBorder,
      boxShadow: SHADOW.card,
    }}
  >
    <View
      style={{
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: C.coral,
        alignSelf: "flex-start",
        marginTop: 5,
      }}
    />
    <View style={{ flex: 1, gap: 3 }}>
      <Text
        style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: C.cream }}
      >
        Packing & Loading Help
      </Text>
      <Text
        style={{
          fontFamily: FONTS.bodyMedium,
          fontSize: 12.5,
          color: "rgba(255,240,214,0.7)",
        }}
      >
        Labor only · {helperWhen(values)}
      </Text>
      <Text style={[TYPE.mono, { fontSize: 13, color: C.coral }]}>
        {helperCountLabel(values.helperCrew)} × {values.helperHours} hrs
      </Text>
    </View>
    <PressScale
      accessibilityLabel="Edit Packing and Loading Help"
      feedback="select"
      onPress={onEdit}
      style={{
        paddingHorizontal: 14,
        height: 34,
        justifyContent: "center",
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: "rgba(255,240,214,0.35)",
        backgroundColor: "rgba(255,240,214,0.12)",
      }}
    >
      <Text
        style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: C.cream }}
      >
        Edit
      </Text>
    </PressScale>
  </View>
);
