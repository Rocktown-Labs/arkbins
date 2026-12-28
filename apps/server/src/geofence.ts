// Arrival geofence: the crew can only slide "Arrived" near the delivery address.
// The phone sends its location; the server geocodes the address and compares.

// How close the phone must be to the geocoded building, before GPS slack.
export const GEOFENCE_METERS = 150;
// A phone's reported accuracy widens the fence, up to this much, so a weak GPS fix near the
// house still counts while a phone across town does not.
const MAX_SLACK_METERS = 100;
const EARTH_METERS = 6_371_000;

export interface Point {
  lat: number;
  lng: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in meters. */
export const distanceMeters = (a: Point, b: Point) => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

export const insideGeofence = (meters: number, accuracy: number | undefined) =>
  meters <=
  GEOFENCE_METERS + Math.min(Math.max(accuracy ?? 0, 0), MAX_SLACK_METERS);
