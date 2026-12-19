import { isPackageKey } from "./bundles";
import type { PackageKey } from "./bundles";

export const KIT_IDS = ["1br", "2br", "3br", "4br"] as const;
export type KitId = (typeof KIT_IDS)[number];

export const PACKAGE_TO_KIT: Record<PackageKey, KitId> = {
  mini: "1br",
  apartment: "2br",
  "small-home": "3br",
  "large-home": "4br",
};

const isKitId = (value: string): value is KitId =>
  KIT_IDS.includes(value as KitId);

export const kitFromBookingSearch = (search: string): KitId => {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  const requested = params.get("package") ?? params.get("kit") ?? "";
  if (isPackageKey(requested)) {
    return PACKAGE_TO_KIT[requested];
  }
  if (isKitId(requested)) {
    return requested;
  }
  return "1br";
};
