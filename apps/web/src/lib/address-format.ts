// Shared city/state formatting for US delivery addresses. Kept dependency-free
// so presentational address components do not import packing-help pricing rules.
const SERVICE_STATE = "AR";
const CITY_STATE_PATTERN = /^(?<city>.*?),\s*(?<state>\p{L}{2})$/u;

const splitCityState = (
  city: string | undefined
): { city: string; state: string } | null => {
  const match = CITY_STATE_PATTERN.exec((city ?? "").trim());
  const name = match?.groups?.city;
  const state = match?.groups?.state;
  return name && state ? { city: name, state: state.toUpperCase() } : null;
};

/** True when the verified city carries a state suffix other than Arkansas, e.g. "Memphis, TN". */
export const isOutOfStateCity = (city: string | undefined): boolean => {
  const parsed = splitCityState(city);
  return Boolean(parsed && parsed.state !== SERVICE_STATE);
};

/** "Little Rock" -> "Little Rock, AR"; "Memphis, TN" stays "Memphis, TN". */
export const cityState = (city: string | undefined): string => {
  const clean = (city ?? "").trim();
  if (!clean) {
    return "";
  }
  const parsed = splitCityState(clean);
  if (parsed) {
    return `${parsed.city}, ${parsed.state}`;
  }
  return `${clean}, ${SERVICE_STATE}`;
};
