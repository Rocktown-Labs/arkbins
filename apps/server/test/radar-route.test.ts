import { afterEach, expect, test } from "bun:test";

import { routeFee, suggestions } from "../src/radar-route";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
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

test("long-distance pickup applies only above 50 driving miles", () => {
  expect(routeFee(0)).toBe(false);
  expect(routeFee(80_467.2)).toBe(false);
  expect(routeFee(80_468)).toBe(true);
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
  expect(url.searchParams.get("query")).toBe("123 Main St");
  expect(url.searchParams.get("country")).toBe("US");
  expect(url.searchParams.get("limit")).toBe("8");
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

test("autocomplete throws when Radar is unavailable", async () => {
  globalThis.fetch = (() =>
    Promise.resolve(new Response("down", { status: 503 }))) as typeof fetch;
  await expect(suggestions("radar_test_key", "123 Main St")).rejects.toThrow(
    "Radar unavailable"
  );
});
