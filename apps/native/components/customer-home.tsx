import type { InferResponseType } from "hono/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { api } from "@/lib/api";

import type { Order } from "../../server/src/orders";

type Catalog = InferResponseType<typeof api.catalog.$get, 200>;
type OrderList = InferResponseType<typeof api.orders.$get, 200>;

interface BookingDraft {
  kit: Order["kit"];
  weeks: Order["weeks"];
  city: Order["city"];
  startDate: string;
  deliveryWindow: Order["deliveryWindow"];
  contactPhone: string;
  deliveryAddress: string;
}

const windows: readonly Order["deliveryWindow"][] = [
  "08-10",
  "10-12",
  "12-14",
  "14-16",
  "16-18",
];
// The API's default page size; it allows up to 100.
const ORDER_PAGE = 50;
const weekOptions: readonly Order["weeks"][] = [1, 2, 3];

const kitKeys = (catalog: Catalog): Order["kit"][] =>
  Object.keys(catalog.kits) as Order["kit"][];

const tomorrow = () =>
  new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

const bookingError = (status: number, body: unknown) => {
  if (
    status === 409 &&
    typeof body === "object" &&
    body !== null &&
    "error" in body
  ) {
    return String((body as { error: unknown }).error);
  }
  if (status === 422) {
    return "This booking was already sent with other details. Try again.";
  }
  if (status === 400) {
    return "Check your dates and details.";
  }
  if (status === 401) {
    return "Sign in again.";
  }
  return "Request failed. Check your orders before retrying.";
};

const Chip = ({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ selected }}
    onPress={onPress}
    className={`rounded-full border px-3 py-2 ${selected ? "bg-accent border-accent" : "border-muted"}`}
  >
    <Text className={selected ? "text-accent-foreground" : "text-foreground"}>
      {label}
    </Text>
  </Pressable>
);

const Field = ({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "phone-pad";
}) => (
  <View className="gap-1">
    <Text className="text-foreground text-sm">{label}</Text>
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      keyboardType={keyboardType}
      autoCapitalize="none"
      className="border-muted text-foreground rounded-lg border px-3 py-2"
    />
  </View>
);

const sendBooking = async (
  json: Parameters<typeof api.orders.$post>[0]["json"],
  key: string
): Promise<{ ok: true } | { ok: false; status: number; message: string }> => {
  try {
    const response = await api.orders.$post(
      { json },
      { headers: { "Idempotency-Key": key } }
    );
    const status: number = response.status;
    if (status === 200 || status === 201) {
      return { ok: true };
    }
    const body: unknown = await response.json().catch(() => null);
    return { ok: false, status, message: bookingError(status, body) };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "Request failed. Check your orders before retrying.",
    };
  }
};

const BookRental = ({
  catalog,
  catalogError,
  onBooked,
}: {
  catalog: Catalog | undefined;
  catalogError: string;
  onBooked: () => void;
}) => {
  const [draft, setDraft] = useState<BookingDraft>({
    kit: "1br",
    weeks: 2,
    city: "Searcy",
    startDate: tomorrow(),
    deliveryWindow: "10-12",
    contactPhone: "",
    deliveryAddress: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const update = <K extends keyof BookingDraft>(
    key: K,
    value: BookingDraft[K]
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const submit = async () => {
    if (busy) {
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    const json = {
      kit: draft.kit,
      weeks: draft.weeks,
      city: draft.city,
      startDate: draft.startDate,
      deliveryWindow: draft.deliveryWindow,
      contactPhone: draft.contactPhone.trim(),
      deliveryAddress: draft.deliveryAddress.trim(),
    };
    const fingerprint = JSON.stringify(json);
    const previous = attemptRef.current;
    const attempt =
      previous && previous.fingerprint === fingerprint
        ? previous
        : {
            fingerprint,
            key: `m-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
          };
    attemptRef.current = attempt;
    const outcome = await sendBooking(json, attempt.key);
    if (outcome.ok) {
      attemptRef.current = null;
      setNotice("Booked. It now shows in your orders.");
      setBusy(false);
      onBooked();
      return;
    }
    if (outcome.status === 422) {
      attemptRef.current = null;
    }
    setError(outcome.message);
    setBusy(false);
  };

  return (
    <View className="gap-4">
      <Text className="text-foreground text-lg font-semibold">
        Book a test rental
      </Text>
      {catalog ? (
        <>
          <Text className="text-foreground text-sm">Kit</Text>
          <View className="flex-row flex-wrap gap-2">
            {kitKeys(catalog).map((key) => (
              <Chip
                key={key}
                label={`${catalog.kits[key].name} · ${catalog.kits[key].totes} totes`}
                selected={draft.kit === key}
                onPress={() => update("kit", key)}
              />
            ))}
          </View>
          <Text className="text-foreground text-sm">Weeks</Text>
          <View className="flex-row gap-2">
            {weekOptions.map((weeks) => (
              <Chip
                key={weeks}
                label={`${weeks}`}
                selected={draft.weeks === weeks}
                onPress={() => update("weeks", weeks)}
              />
            ))}
          </View>
          <Text className="text-foreground text-sm">City</Text>
          <View className="flex-row flex-wrap gap-2">
            {catalog.cities.map((city) => (
              <Chip
                key={city}
                label={city}
                selected={draft.city === city}
                onPress={() => update("city", city)}
              />
            ))}
          </View>
          <Text className="text-foreground text-sm">Delivery window</Text>
          <View className="flex-row flex-wrap gap-2">
            {windows.map((window) => (
              <Chip
                key={window}
                label={window}
                selected={draft.deliveryWindow === window}
                onPress={() => update("deliveryWindow", window)}
              />
            ))}
          </View>
          <Field
            label="Delivery date (YYYY-MM-DD)"
            value={draft.startDate}
            onChangeText={(value) => update("startDate", value)}
          />
          <Field
            label="Phone"
            value={draft.contactPhone}
            onChangeText={(value) => update("contactPhone", value)}
            placeholder="501-555-0100"
            keyboardType="phone-pad"
          />
          <Field
            label="Delivery address"
            value={draft.deliveryAddress}
            onChangeText={(value) => update("deliveryAddress", value)}
          />
          {error ? <Text className="text-danger text-sm">{error}</Text> : null}
          {notice ? (
            <Text className="text-success text-sm">{notice}</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={submit}
            disabled={busy}
            className="bg-accent self-start rounded-lg px-4 py-3 active:opacity-70"
          >
            <Text className="text-accent-foreground font-medium">
              {busy ? "Booking…" : "Book rental"}
            </Text>
          </Pressable>
        </>
      ) : (
        <Text
          className={
            catalogError ? "text-danger text-sm" : "text-muted text-sm"
          }
        >
          {catalogError || "Loading kits…"}
        </Text>
      )}
    </View>
  );
};

const statusLabels: Record<Order["status"], string> = {
  booked: "Booked",
  delivered: "Delivered",
  picked_up: "Picked up",
  cancelled: "Cancelled",
};

const MyOrders = ({ catalog }: { catalog: Catalog | undefined }) => {
  const [orders, setOrders] = useState<OrderList>();
  const [error, setError] = useState("");

  useEffect(() => {
    const loadOrders = async () => {
      try {
        const response = await api.orders.$get(
          { query: { limit: String(ORDER_PAGE) } },
          { init: { cache: "no-store" } }
        );
        if (response.status !== 200) {
          setError("Could not load orders.");
          return;
        }
        setOrders(await response.json());
        setError("");
      } catch {
        setError("Could not load orders.");
      }
    };
    loadOrders();
  }, []);

  return (
    <View className="gap-3">
      <Text className="text-foreground text-lg font-semibold">My orders</Text>
      {error ? <Text className="text-danger text-sm">{error}</Text> : null}
      {orders && orders.length === 0 ? (
        <Text className="text-muted text-sm">No orders yet.</Text>
      ) : null}
      {orders?.map((order) => (
        <View
          key={order.id}
          className="border-muted gap-1 rounded-lg border p-3"
        >
          <Text className="text-foreground font-medium">
            {catalog?.kits[order.kit].name ?? order.kit} · {order.weeks} wk ·{" "}
            {order.city}
          </Text>
          <Text className="text-muted text-sm">
            Starts {order.startDate} · window {order.deliveryWindow}
          </Text>
          <Text className="text-foreground text-sm">
            Status: {statusLabels[order.status]}
          </Text>
        </View>
      ))}
    </View>
  );
};

export const CustomerHome = () => {
  const [version, setVersion] = useState(0);
  const [catalog, setCatalog] = useState<Catalog>();
  const [catalogError, setCatalogError] = useState("");

  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const response = await api.catalog.$get();
        if (response.status !== 200) {
          setCatalogError(
            "Cannot load kits. Check your connection and reopen the app."
          );
          return;
        }
        setCatalog(await response.json());
      } catch {
        setCatalogError(
          "Cannot load kits. Check your connection and reopen the app."
        );
      }
    };
    loadCatalog();
  }, []);

  return (
    <View className="gap-8">
      <BookRental
        catalog={catalog}
        catalogError={catalogError}
        onBooked={() => setVersion((current) => current + 1)}
      />
      <MyOrders key={version} catalog={catalog} />
    </View>
  );
};
