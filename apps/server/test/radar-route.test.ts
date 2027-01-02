import { afterEach, expect, test } from "bun:test";

import {
  normalizeAutocompleteQuery,
  resetDispatchHqCache,
  routeFee,
  routeQuote,
  suggestions,
} from "../src/radar-route";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetDispatchHqCache();
});

const radarAddress = (over: Record<string, unknown> = {}) => ({
  addressLabel: "123 Main St",
  city: "Searcy",
  stateCode: "AR",
  postalCode: "72143",
  countryCode: "US",
  layer: "address",
  latitude: 35.2506,
  longitude: -91.7362,
  number: "123",
  ...over,
});

test("long-distance pickup applies only above 65 driving miles", () => {
  expect(routeFee(0)).toBe(false);
  expect(routeFee(104_607.36)).toBe(false);
  expect(routeFee(104_608)).toBe(true);
});

test("autocomplete asks for address-layer results and returns optional units", async () => {
  let requested = "";
  let headers: HeadersInit | undefined;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    requested = String(input);
    headers = init?.headers;
    return Promise.resolve(
      Response.json(
        {
          addresses: [
            radarAddress(),
            radarAddress({
              addressLabel: "9 Oak Ave",
              city: "Austin",
              stateCode: "TX",
              postalCode: "78701",
              unit: " Apt 4B ",
            }),
            radarAddress({ addressLabel: "7 Pine Rd", unit: "   " }),
            radarAddress({ addressLabel: "5 Elm St", unit: "" }),
            radarAddress({ addressLabel: "3 Null Unit Way", unit: null }),
            radarAddress({ addressLabel: "1 Broken Row", postalCode: "bad" }),
          ],
        },
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
  }) as typeof fetch;

  const list = await suggestions("radar_test_key", "123 Main St");

  const url = new URL(requested);
  expect(url.origin + url.pathname).toBe(
    "https://api.radar.io/v1/search/autocomplete"
  );
  expect(url.searchParams.get("query")).toBe("123 Main Street");
  expect(url.searchParams.get("countryCode")).toBe("US");
  expect(url.searchParams.get("country")).toBeNull();
  expect(url.searchParams.get("near")).toBe("35.2506,-91.7362");
  expect(url.searchParams.get("limit")).toBe("10");
  expect(url.searchParams.get("layers")).toBe("address");
  expect(headers).toEqual({ Authorization: "radar_test_key" });
  expect(list).toEqual([
    { street: "123 Main St", city: "Searcy", zip: "72143" },
    {
      street: "9 Oak Ave",
      city: "Austin, TX",
      zip: "78701",
      unit: "Apt 4B",
    },
    { street: "7 Pine Rd", city: "Searcy", zip: "72143" },
    { street: "5 Elm St", city: "Searcy", zip: "72143" },
    { street: "3 Null Unit Way", city: "Searcy", zip: "72143" },
  ]);
});

test("normalizes trailing street abbreviations without touching internal words or units", () => {
  expect(normalizeAutocompleteQuery("9 Lawrence dr")).toBe("9 Lawrence Drive");
  expect(normalizeAutocompleteQuery("9 Lawrence Dr.")).toBe("9 Lawrence Drive");
  expect(normalizeAutocompleteQuery("9 Lawrence dr, Little Rock")).toBe(
    "9 Lawrence Drive, Little Rock"
  );
  expect(normalizeAutocompleteQuery("  1200   Main  St  ")).toBe(
    "1200 Main Street"
  );
  expect(normalizeAutocompleteQuery("123 Dr")).toBe("123 Dr");
  expect(normalizeAutocompleteQuery("123 Dr Martin Luther King")).toBe(
    "123 Dr Martin Luther King"
  );
  expect(normalizeAutocompleteQuery("100 St Charles")).toBe("100 St Charles");
  expect(normalizeAutocompleteQuery("100 Main St Apt 4B")).toBe(
    "100 Main St Apt 4B"
  );
  expect(normalizeAutocompleteQuery("9 Lawrence drive")).toBe(
    "9 Lawrence drive"
  );
});

test("trims ZIP+4 codes, deduplicates suggestions, and caps results at 8", async () => {
  globalThis.fetch = (() =>
    Promise.resolve(
      Response.json(
        {
          addresses: [
            radarAddress({
              addressLabel: "9 Lawrence Dr",
              city: "Little Rock",
              postalCode: "72205-1234",
            }),
            radarAddress({
              addressLabel: "9 Lawrence Dr",
              city: "Little Rock",
              postalCode: "72205",
            }),
            ...Array.from({ length: 10 }, (_, idx) =>
              radarAddress({
                addressLabel: `${idx + 10} Lawrence Dr`,
                city: "Little Rock",
                postalCode: "72205",
              })
            ),
          ],
        },
        { status: 200, headers: { "content-type": "application/json" } }
      )
    )) as typeof fetch;

  const list = await suggestions("radar_test_key", "9 Lawrence dr");
  expect(list).toHaveLength(8);
  expect(list[0]).toEqual({
    street: "9 Lawrence Dr",
    city: "Little Rock",
    zip: "72205",
  });
  expect(list[1]).toEqual({
    street: "10 Lawrence Dr",
    city: "Little Rock",
    zip: "72205",
  });
});

test("autocomplete throws when Radar is unavailable", async () => {
  globalThis.fetch = (() =>
    Promise.resolve(new Response("down", { status: 503 }))) as typeof fetch;
  await expect(suggestions("radar_test_key", "123 Main St")).rejects.toThrow(
    "Radar unavailable"
  );
});

test("prices the farthest stop from Searcy HQ even when pickup is local or at drop-off", async () => {
  const hq = "13 Cloverdale Boulevard, Searcy, AR 72143";
  const searcy = "123 Main St, Searcy, AR 72143";
  const littleRock = "1200 Main St, Little Rock, AR 72202";
  const bentonville = "500 Main St, Bentonville, AR 72712";
  const addresses = {
    [hq]: radarAddress({ latitude: 35, number: "13" }),
    [searcy]: radarAddress({ latitude: 36 }),
    [littleRock]: radarAddress({
      latitude: 37,
      number: "1200",
      city: "Little Rock",
      postalCode: "72202",
    }),
    [bentonville]: radarAddress({
      latitude: 38,
      number: "500",
      city: "Bentonville",
      postalCode: "72712",
    }),
  };
  const distances = { 36: 3, 37: 54, 38: 175 };
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/geocode/forward")) {
      const query = url.searchParams.get("query") ?? "";
      return Promise.resolve(
        Response.json({
          addresses: [addresses[query as keyof typeof addresses]],
        })
      );
    }
    expect(url.searchParams.get("origin")).toBe("35,-91.7362");
    const latitude = Number(
      url.searchParams.get("destination")?.split(",")[0]
    ) as keyof typeof distances;
    return Promise.resolve(
      Response.json({
        routes: {
          car: { distance: { value: distances[latitude] * 1609.344 } },
        },
      })
    );
  }) as typeof fetch;

  expect(
    await routeQuote("test", {
      delivery: "1200 Main St, Apt 4B, Little Rock, AR 72202",
      pickup: searcy,
    })
  ).toEqual({ city: "Little Rock", miles: 54, travel: false });
  expect(
    await routeQuote("test", { delivery: bentonville, pickup: searcy })
  ).toMatchObject({ travel: true });
  expect(
    await routeQuote("test", { delivery: searcy, pickup: bentonville })
  ).toMatchObject({ travel: true });
  expect(await routeQuote("test", { delivery: bentonville })).toMatchObject({
    miles: 175,
    travel: true,
  });
});
