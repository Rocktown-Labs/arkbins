import { z } from "zod";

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
  unit: z.string().optional(),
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
  const data = z
    .object({ addresses: z.array(z.unknown()) })
    .parse(
      await request(key, "geocode/forward", { query: value, country: "US" })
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
export const routeFee = (meters: number) => meters > 50 * 1609.344;
export const routeQuote = async (
  key: string,
  input: z.infer<typeof routeInput>
) => {
  const [a, b] = await Promise.all([
    locate(key, input.delivery),
    input.pickup ? locate(key, input.pickup) : null,
  ]);
  if (!a || (input.pickup && !b)) {
    return null;
  }
  const city = a.stateCode === "AR" ? a.city : `${a.city}, ${a.stateCode}`;
  if (!b) {
    return { city, miles: 0, travel: false };
  }
  const data = await request(key, "route/distance", {
    origin: `${a.latitude},${a.longitude}`,
    destination: `${b.latitude},${b.longitude}`,
    modes: "car",
    units: "metric",
  });
  const meters = z
    .object({
      routes: z.object({
        car: z.object({
          distance: z.object({ value: z.number().nonnegative() }),
        }),
      }),
    })
    .parse(data).routes.car.distance.value;
  return { city, miles: meters / 1609.344, travel: routeFee(meters) };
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
