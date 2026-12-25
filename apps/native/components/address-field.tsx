// Street search with the same server lookup as the website. An address counts as verified
// only when the customer picks a suggestion, which is what the route and tax check need.
import type { InferResponseType } from "@arkbins/api-client";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { ErrorText, Field, Hint } from "@/components/ui";
import { api } from "@/lib/api";
import { failure, send } from "@/lib/http";
import { cityState, isOutOfStateCity } from "@/lib/shared";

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
  onChange,
}: {
  label: string;
  value: AddressValue;
  error?: string;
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
        placeholder="Start typing your street address"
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
          ✓ {cityState(value.city)} {value.zip}
          {isOutOfStateCity(value.city)
            ? " · Verified · Out of state"
            : " · Verified"}
        </Hint>
      ) : null}
      {!verified && items.length > 0 ? (
        <View className="border-cream-border overflow-hidden rounded-xl border bg-white">
          {items.map((item) => (
            <Pressable
              key={`${item.street}-${item.city}-${item.zip}-${item.unit ?? ""}`}
              accessibilityRole="button"
              onPress={() => {
                // Re-picking the same address keeps its unit; a different
                // suggestion never inherits the old one (website rule).
                const sameAddress =
                  street.trim().toLowerCase() ===
                    item.street.trim().toLowerCase() &&
                  cityState(value.city) === cityState(item.city) &&
                  value.zip === item.zip;
                onChange({
                  street: item.street,
                  unit: item.unit ?? (sameAddress ? value.unit : ""),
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
