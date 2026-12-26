// Packing & Loading Help (labor only, no truck) for the native Book flow: the Extras
// card and the coral strip on Sign & Pay. Copy and rules match the website
// (apps/web/src/components/booking-wizard.tsx and booking-review-step.tsx).
import { useState } from "react";
import { Switch, Text, View } from "react-native";

import { Button, Hint } from "@/components/ui";
import { Icon, IconTile, Segments } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { DatePickerField, SelectField } from "@/components/vibrant/pickers";
import { FONTS } from "@/lib/fonts";
import {
  helperCrewOptions,
  helperHourOptions,
  helperLabor,
  helperPriceLabel,
  helperWhen,
  resetHelper,
  setHelperCrew,
  setHelperDate,
  setHelperDay,
  setHelperHours,
  toggleHelper,
} from "@/lib/helpers";
import {
  formatCurrency,
  formatReadableDate,
  getAvailableDeliveryWindows,
  getMaxDeliveryDate,
  helperCountLabel,
  helperLaborTotal,
  helperLine,
  packageShortName,
  shortWindowLabel,
} from "@/lib/shared";
import type { BookingFormValues, FieldErrors } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

type Update = (fn: (v: BookingFormValues) => BookingFormValues) => void;

const DAY_OPTIONS = [
  { key: "same", label: "Drop-off day" },
  { key: "other", label: "Another day" },
] as const;

const HelperPlan = ({
  values,
  errors,
  update,
}: {
  values: BookingFormValues;
  errors: FieldErrors;
  update: Update;
}) => {
  const crew = values.helperCrew;
  const windows = getAvailableDeliveryWindows(values.helperOtherDate);
  return (
    <View
      style={{
        gap: 12,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: C.creamBorder,
      }}
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        <SelectField
          style={{ flex: 1 }}
          label="Helpers"
          sheetTitle="How many helpers?"
          testID="helper-crew"
          value={crew}
          options={helperCrewOptions().map((n) => ({
            value: n,
            label: helperCountLabel(n),
          }))}
          error={errors.helperCrew}
          onChange={(n) => update((v) => setHelperCrew(v, n))}
        />
        <SelectField
          style={{ flex: 1 }}
          label="Hours"
          sheetTitle={`Hours for ${helperCountLabel(crew)}`}
          testID="helper-hours"
          value={values.helperHours}
          options={helperHourOptions(crew).map((h) => ({
            value: h,
            label: `${h} hrs`,
            detail: formatCurrency(helperLaborTotal(true, crew, h)),
          }))}
          error={errors.helperHours}
          onChange={(h) => update((v) => setHelperHours(v, h))}
        />
      </View>
      <Text style={[TYPE.body, { fontSize: 13, lineHeight: 18 }]}>
        <Text style={{ fontFamily: FONTS.bodyBold }}>
          {helperLine(crew, values.helperHours)} ={" "}
          {formatCurrency(helperLabor(values))}
        </Text>
        {values.helperEdited ? null : (
          <> · Recommended for {packageShortName(values.pkg)}</>
        )}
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
      <Segments
        label="When helpers come"
        options={DAY_OPTIONS}
        value={values.helperDay}
        onChange={(day) => update((v) => setHelperDay(v, day))}
      />
      {values.helperDay === "other" ? (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <DatePickerField
            style={{ flex: 1 }}
            label="Move day"
            sheetTitle="When are you moving?"
            testID="helper-date"
            value={values.helperOtherDate}
            minDate={values.deliveryDate}
            maxDate={getMaxDeliveryDate()}
            anchorDate={values.deliveryDate}
            anchorLabel="Drop-off"
            error={errors.helperOtherDate}
            onChange={(iso) => update((v) => setHelperDate(v, iso))}
          />
          <SelectField
            style={{ flex: 1 }}
            label="Arrival"
            sheetTitle={`Arrival on ${formatReadableDate(values.helperOtherDate)}`}
            testID="helper-window"
            value={values.helperOtherWindow}
            options={windows.map((w) => ({
              value: w,
              label: shortWindowLabel(w),
            }))}
            emptyText="No windows left"
            error={errors.helperOtherWindow}
            onChange={(w) => update((v) => ({ ...v, helperOtherWindow: w }))}
          />
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="calendar" size={14} color={C.sage} />
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: FONTS.bodyBold,
              fontSize: 13.5,
              color: C.pine,
            }}
          >
            With bin drop-off · {formatReadableDate(values.deliveryDate)} ·{" "}
            {shortWindowLabel(values.deliveryWindow)}
          </Text>
        </View>
      )}
      {values.helperDay === "other" && windows.length === 0 ? (
        <Hint>No arrival windows left that day. Pick a later day.</Hint>
      ) : null}
      <Hint>You bring and drive the vehicle. Helpers bring hands only.</Hint>
    </View>
  );
};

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
  const [open, setOpen] = useState(false);
  const expanded =
    open ||
    Boolean(
      errors.helperCrew ||
      errors.helperHours ||
      errors.helperOtherDate ||
      errors.helperOtherWindow
    );
  return (
    <View
      testID="helper-card"
      style={{
        gap: 10,
        padding: 14,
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
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={[TYPE.cardTitle, { fontSize: 16 }]}
            accessibilityRole="header"
          >
            Packing & Loading Help
          </Text>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: FONTS.bodyBold,
              fontSize: 13,
              color: C.coralText,
            }}
          >
            {helperPriceLabel(values)}
          </Text>
        </View>
        <Switch
          testID="helper-switch"
          accessibilityLabel="Add Packing and Loading Help"
          value={on}
          trackColor={{ true: C.pine, false: C.creamBorder }}
          onValueChange={() => {
            haptic.select();
            setOpen(!on);
            update(toggleHelper);
          }}
        />
      </View>
      {on ? (
        <>
          <PressScale
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setOpen(!expanded)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              minHeight: 40,
            }}
          >
            <Text
              style={{ flex: 1, fontFamily: FONTS.bodyMedium, color: C.pine }}
            >
              {helperWhen(values)}
            </Text>
            <Icon
              name={expanded ? "chevron.up" : "chevron.down"}
              size={14}
              color={C.pine}
            />
          </PressScale>
          {expanded ? (
            <>
              <HelperPlan values={values} errors={errors} update={update} />
              <Button
                label="Done"
                compact
                tone="soft"
                onPress={() => setOpen(false)}
              />
            </>
          ) : null}
        </>
      ) : (
        <Text
          style={{
            fontFamily: FONTS.bodyMedium,
            fontSize: 12.5,
            color: C.sage,
          }}
        >
          Labor only · We pack and load your vehicle.
        </Text>
      )}
    </View>
  );
};
