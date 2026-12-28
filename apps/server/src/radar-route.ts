import { z } from "zod";

import {
  DISPATCH_HQ_ADDRESS,
  LONG_DISTANCE_FREE_MILES,
} from "../../../packages/config/booking-coverage";

const METERS_PER_MILE = 1609.344;

const address = z.object({
  addressLabel: z.string(),
  city: z.string(),
  stateCode: z.string().length(2),
  postalCode: z.string().regex(/^\d{5}$/u),
  countryCode: z.literal("US"),
  layer: z.literal("address"),
  latitude: z.number(),
  longitude: z.number(),
  number: z.string(),
  unit: z.string().nullish(),
});
const query = z.string().trim().min(4).max(200);
export const routeInput = z.object({
  delivery: query,
  pickup: query.optional(),
});
export const searchInput = z.object({ query });
const request = async (
  key: string,
  path: string,
  params: Record<string, string>
) => {
  const result = await fetch(
    `https://api.radar.io/v1/${path}?${new URLSearchParams(params)}`,
    { headers: { Authorization: key }, signal: AbortSignal.timeout(6000) }
  );
  if (!result.ok) {
    throw new Error("Radar unavailable");
  }
  return result.json();
};
export const suggestions = async (key: string, value: string) => {
  const data = z.object({ addresses: z.array(z.unknown()) }).parse(
    await request(key, "search/autocomplete", {
      query: value,
      country: "US",
      limit: "8",
      layers: "address",
    })
  );
  return data.addresses.flatMap((item) => {
    const parsed = address.safeParse(item);
    if (!parsed.success) {
      return [];
    }
    const a = parsed.data;
    const unit = a.unit?.trim();
    return [
      {
        street: a.addressLabel,
        city: a.stateCode === "AR" ? a.city : `${a.city}, ${a.stateCode}`,
        zip: a.postalCode,
        ...(unit ? { unit } : {}),
      },
    ];
  });
};
const locate = async (key: string, value: string) => {
  const data = z.object({ addresses: z.array(z.unknown()) }).parse(
    await request(key, "geocode/forward", {
      query: value,
      country: "US",
      layers: "address",
    })
  );
  const parsed = address.safeParse(data.addresses[0]);
  if (!parsed.success) {
    return null;
  }
  const a = parsed.data;
  if (
    !value.toLowerCase().startsWith(`${a.number.toLowerCase()} `) ||
    !value.endsWith(`${a.stateCode} ${a.postalCode}`)
  ) {
    return null;
  }
  return a;
};
export const routeFee = (meters: number) =>
  meters > LONG_DISTANCE_FREE_MILES * METERS_PER_MILE;

// Checkout keeps the unit for the driver. Distance is measured to the building,
// so drop any unit or trailing country segment from the formatted address.
const STATE_ZIP = /^[A-Z]{2} \d{5}$/u;
const buildingAddress = (value: string) => {
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const stateZipIndex = parts.findIndex((part) => STATE_ZIP.test(part));
  if (stateZipIndex < 2) {
    return parts.join(", ");
  }
  return `${parts[0]}, ${parts[stateZipIndex - 1]}, ${parts[stateZipIndex]}`;
};

/** The delivery building's coordinates, or null when Radar can't place it exactly. */
export const locateBuilding = async (key: string, value: string) => {
  const found = await locate(key, buildingAddress(value));
  return found ? { lat: found.latitude, lng: found.longitude } : null;
};

let hqLookup: {
  key: string;
  promise: ReturnType<typeof locate>;
} | null = null;

// Geocode the dispatch address once per worker isolate; retry on failure.
const dispatchHq = (key: string) => {
  if (hqLookup?.key === key) {
    return hqLookup.promise;
  }
  const entry = {
    key,
    promise: locate(key, DISPATCH_HQ_ADDRESS),
  };
  hqLookup = entry;
  void entry.promise
    .then((hq) => {
      if (!hq && hqLookup === entry) {
        hqLookup = null;
      }
      return hq;
    })
    .catch(() => {
      if (hqLookup === entry) {
        hqLookup = null;
      }
      return null;
    });
  return entry.promise;
};

/** Clear the cached dispatch geocode between tests. */
export const resetDispatchHqCache = () => {
  hqLookup = null;
};

const drivingMeters = async (
  key: string,
  origin: z.infer<typeof address>,
  stop: z.infer<typeof address>
) => {
  const data = await request(key, "route/distance", {
    origin: `${origin.latitude},${origin.longitude}`,
    destination: `${stop.latitude},${stop.longitude}`,
    modes: "car",
    units: "metric",
  });
  return z
    .object({
      routes: z.object({
        car: z.object({
          distance: z.object({ value: z.number().nonnegative() }),
        }),
      }),
    })
    .parse(data).routes.car.distance.value;
};

export const routeQuote = async (
  key: string,
  input: z.infer<typeof routeInput>
) => {
  const delivery = buildingAddress(input.delivery);
  const pickup = input.pickup ? buildingAddress(input.pickup) : undefined;
  const distinctPickup = pickup && pickup !== delivery ? pickup : undefined;
  const [hq, dropoff, collection] = await Promise.all([
    dispatchHq(key),
    locate(key, delivery),
    distinctPickup ? locate(key, distinctPickup) : null,
  ]);
  if (!hq) {
    throw new Error("Dispatch address unavailable");
  }
  if (!dropoff || (distinctPickup && !collection)) {
    return null;
  }
  const [deliveryMeters, pickupMeters] = await Promise.all([
    drivingMeters(key, hq, dropoff),
    collection ? drivingMeters(key, hq, collection) : 0,
  ]);
  const meters = Math.max(deliveryMeters, pickupMeters);
  const city =
    dropoff.stateCode === "AR"
      ? dropoff.city
      : `${dropoff.city}, ${dropoff.stateCode}`;
  return { city, miles: meters / METERS_PER_MILE, travel: routeFee(meters) };
};

// Bound both provider calls and memory per worker isolate.
const windows = new Map<string, number>();
let bucket = 0;
export const allowRadar = (ip: string, cost: number) => {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== bucket) {
    windows.clear();
    bucket = minute;
  }
  if (windows.size >= 5000 && !windows.has(ip)) {
    return false;
  }
  const next = (windows.get(ip) ?? 0) + cost;
  windows.set(ip, next);
  return next <= 90;
};
