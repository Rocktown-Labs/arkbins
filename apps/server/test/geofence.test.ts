import { describe, expect, test } from "bun:test";

import {
  GEOFENCE_METERS,
  distanceMeters,
  insideGeofence,
} from "../src/geofence";

describe("arrival geofence", () => {
  test("measures short and long distances", () => {
    const house = { lat: 35.2506, lng: -91.7362 };
    expect(distanceMeters(house, house)).toBe(0);
    // About 111 m per 0.001 degree of latitude.
    expect(
      Math.round(distanceMeters(house, { ...house, lat: house.lat + 0.001 }))
    ).toBe(111);
    // Searcy to Little Rock is roughly 75 km.
    const lr = { lat: 34.7465, lng: -92.2896 };
    expect(distanceMeters(house, lr) / 1000).toBeGreaterThan(70);
  });

  test("allows the fence plus capped GPS slack", () => {
    expect(insideGeofence(GEOFENCE_METERS, undefined)).toBe(true);
    expect(insideGeofence(GEOFENCE_METERS + 1, undefined)).toBe(false);
    expect(insideGeofence(GEOFENCE_METERS + 40, 50)).toBe(true);
    // A 2 km accuracy circle only buys 100 m.
    expect(insideGeofence(GEOFENCE_METERS + 150, 2000)).toBe(false);
  });
});
