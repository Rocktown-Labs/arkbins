// Street search with the same server lookup as the website. An address counts as verified
// only when the customer picks a suggestion, which is what the route and tax check need.
import type { InferResponseType } from "@arkbins/api-client";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, ErrorText, Field, Hint } from "@/components/ui";
import { api } from "@/lib/api";
import { send } from "@/lib/http";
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
  onChange,
}: {
  label: string;
  value: AddressValue;
  error?: string;
  onChange: (patch: Partial<AddressValue>) => void;
}) => {
  const [items, setItems] = useState<Choice[]>([]);
  const [notice, setNotice] = useState("");
  const [searchFailed, setSearchFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const { street, verified } = value;
  useEffect(() => {
    if (verified || street.trim().length < 3) {
      // oxlint-disable-next-line react/set-state-in-effect -- clear suggestions when the search no longer applies.
      setItems([]);
      return;
    }
    let active = true;
    const timer = setTimeout(
      () => {
        void send<Choice[]>(api["address-search"].$url(), {
          method: "POST",
          json: { query: street },
        }).then((reply) => {
          if (!active) {
            return null;
          }
          if (!(reply.ok && Array.isArray(reply.body))) {
            setItems([]);
            setSearchFailed(true);
            setNotice("Couldn’t load address suggestions.");
            return null;
          }
          setItems(reply.body);
          setSearchFailed(false);
          setNotice(
            reply.body.length > 0
              ? ""
              : "No matching address found. Try adding your city or ZIP."
          );
          return null;
        });
      },
      retry ? 150 : 200
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [street, verified, retry]);
  return (
    <View className="gap-2">
      <Field
        label={label}
        value={street}
        autoComplete="street-address"
        textContentType="fullStreetAddress"
        placeholder="Street and city or ZIP"
        error={error}
        onChangeText={(text) => {
          setItems([]);
          setNotice("");
          setSearchFailed(false);
          onChange({
            street: text,
            unit: "",
            verified: false,
            city: "",
            zip: "",
          });
        }}
      />
      {verified ? (
        <Hint>✓ {placeLine(value.city, value.zip)} · Verified</Hint>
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
                setNotice("");
                setSearchFailed(false);
                setItems([]);
                onChange({
                  street: item.street,
                  unit: item.unit ?? "",
                  city: item.city,
                  zip: item.zip,
                  verified: true,
                });
              }}
              className="border-cream-border active:bg-cream min-h-12 justify-center border-b px-3 py-2"
            >
              <Text className="text-pine-deep text-base">
                {item.street}
                {item.unit ? `, ${item.unit}` : ""}
              </Text>
              <Text className="text-sage text-sm">
                {placeLine(item.city, item.zip)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {!verified && searchFailed ? (
        <View className="gap-2 rounded-xl border border-[#fecdca] bg-[#fef3f2] p-3">
          <ErrorText>Couldn’t load address suggestions.</ErrorText>
          <Button
            compact
            tone="secondary"
            label="Try again"
            onPress={() => {
              setSearchFailed(false);
              setNotice("");
              setRetry((n) => n + 1);
            }}
          />
        </View>
      ) : null}
      {!verified && !searchFailed && !error && notice ? (
        <Hint>{notice}</Hint>
      ) : null}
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
