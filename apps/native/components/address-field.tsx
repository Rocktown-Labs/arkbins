// Street search with the same server lookup as the website. An address counts as verified
// only when the customer picks a suggestion, which is what the route and tax check need.
import type { InferResponseType } from "@arkbins/api-client";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { ErrorText, Field, Hint } from "@/components/ui";
import { api } from "@/lib/api";
import { failure, send } from "@/lib/http";
import { cityState, isOutOfStateCity } from "@/lib/shared";
import { placeLine } from "@/lib/wizard";

type Choice = Extract<
  InferResponseType<(typeof api)["address-search"]["$post"], 200>,
  unknown[]
>[number];

export interface AddressValue {
  street: string;
  unit: string;
  city: string;
  zip: string;
  verified: boolean;
}

export const AddressField = ({
  label,
  value,
  error,
  status,
  onChange,
}: {
  label: string;
  value: AddressValue;
  error?: string;
  /** Route status joined to the verified line, e.g. "Route checked". */
  status?: string;
  onChange: (patch: Partial<AddressValue>) => void;
}) => {
  const [items, setItems] = useState<Choice[]>([]);
  const [notice, setNotice] = useState("");
  const { street, verified } = value;
  useEffect(() => {
    if (verified || street.trim().length < 4) {
      // oxlint-disable-next-line react/set-state-in-effect -- clear suggestions when the search no longer applies.
      setItems([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void send<Choice[]>(api["address-search"].$url(), {
        method: "POST",
        json: { query: street },
      }).then((reply) => {
        if (!active) {
          return null;
        }
        if (!(reply.ok && Array.isArray(reply.body))) {
          setNotice(
            failure(reply, "Address search is unavailable. Try again.")
          );
          return null;
        }
        setItems(reply.body);
        setNotice(
          reply.body.length > 0
            ? ""
            : "Include your street number and city or ZIP."
        );
        return null;
      });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [street, verified]);
  return (
    <View className="gap-2">
      <Field
        label={label}
        value={street}
        autoComplete="street-address"
        textContentType="fullStreetAddress"
        placeholder="Street and city or ZIP"
        error={error}
        onChangeText={(text) =>
          onChange({
            street: text,
            unit: "",
            verified: false,
            city: "",
            zip: "",
          })
        }
      />
      {verified ? (
        <Hint>
          {[
            `✓ ${placeLine(value.city, value.zip)}`,
            "Verified",
            isOutOfStateCity(value.city) && !status?.includes("out-of-town")
              ? "Out of state"
              : "",
            status ?? "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </Hint>
      ) : null}
      {!verified && items.length > 0 ? (
        <View className="border-cream-border overflow-hidden rounded-xl border bg-white">
          {items.map((item) => (
            <Pressable
              key={`${item.street}-${item.city}-${item.zip}-${item.unit ?? ""}`}
              accessibilityRole="button"
              onPress={() => {
                // Typing already cleared the unit, so a suggestion only
                // brings its own (website rule).
                onChange({
                  street: item.street,
                  unit: item.unit ?? "",
                  city: item.city,
                  zip: item.zip,
                  verified: true,
                });
                setItems([]);
              }}
              className="border-cream-border active:bg-cream min-h-12 justify-center border-b px-3 py-2"
            >
              <Text className="text-pine-deep text-base">
                {item.street}
                {item.unit ? `, ${item.unit}` : ""}
              </Text>
              <Text className="text-sage text-sm">
                {cityState(item.city)} {item.zip}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {!verified && <ErrorText>{notice}</ErrorText>}
      {verified ? (
        <Field
          label="Apt, suite or unit (optional)"
          value={value.unit}
          onChangeText={(text) => onChange({ unit: text })}
        />
      ) : null}
    </View>
  );
};
