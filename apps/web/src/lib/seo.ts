import type { JSX } from "react";

import { formatPriceCompact, getPackagePrice } from "./bundles";
import type { PackageKey } from "./bundles";
import { PRODUCTION_ORIGIN } from "./site";

export { SITE_LEGAL_NAME } from "./site";
export const SITE_URL = PRODUCTION_ORIGIN;
export const SITE_NAME = "ArkBins";
export const SITE_TITLE =
  "ArkBins — Reusable Moving Bin Rentals Across Arkansas";
export const STARTING_PRICE_LABEL = formatPriceCompact(getPackagePrice("mini"));

// Search description stays within 155 characters; social copy stays within 125.
export const SITE_DESCRIPTION = `Reusable 27-gallon moving bins delivered and picked up across Arkansas. Two-week rentals from ${STARTING_PRICE_LABEL}, with dollies and a free donation bin included.`;
export const SITE_SOCIAL_DESCRIPTION = `Reusable moving bins delivered and picked up across Arkansas. Two-week rentals from ${STARTING_PRICE_LABEL}, with a free donation bin.`;

export const OG_IMAGE_PATH = "/assets/arkbins-og-image.png";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT =
  "ArkBins reusable moving bins stacked on a rolling dolly by an open front door, with the headline Moving bins, delivered.";
export const OG_IMAGE_URL = `${SITE_URL}${OG_IMAGE_PATH}`;

export const bookPackageUrl = (key: PackageKey) =>
  `${SITE_URL}/book?package=${encodeURIComponent(key)}`;

export const absoluteSiteUrl = (path = "/") => {
  if (/^https?:\/\//u.test(path)) {
    return path;
  }
  const normalized = path.replace(/^\/+/u, "").replace(/\/+$/u, "");
  return normalized ? `${SITE_URL}/${normalized}` : `${SITE_URL}/`;
};

// TanStack's head renderer handles `script:ld+json`, but its React route-head
// type only lists HTML meta attributes. Keep the workaround in one place.
export const jsonLdMeta = (data: object) =>
  ({ "script:ld+json": data }) as unknown as JSX.IntrinsicElements["meta"];

export const socialMeta = (title: string, description: string) => [
  { property: "og:type", content: "website" },
  { property: "og:site_name", content: SITE_NAME },
  { property: "og:locale", content: "en_US" },
  { property: "og:title", content: title },
  { property: "og:description", content: description },
  { property: "og:image", content: OG_IMAGE_URL },
  { property: "og:image:type", content: "image/png" },
  { property: "og:image:width", content: String(OG_IMAGE_WIDTH) },
  { property: "og:image:height", content: String(OG_IMAGE_HEIGHT) },
  { property: "og:image:alt", content: OG_IMAGE_ALT },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: title },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: OG_IMAGE_URL },
  { name: "twitter:image:alt", content: OG_IMAGE_ALT },
];

const isPreviewBuild = () => {
  const stage = import.meta.env.VITE_ARKBINS_STAGE;
  return Boolean(stage) && stage !== "production";
};

export const publicPageHead = ({
  title,
  description,
  socialDescription = description,
  path,
}: {
  title: string;
  description: string;
  socialDescription?: string;
  path: string;
}) => {
  const url = absoluteSiteUrl(path);
  return {
    meta: [
      { title },
      { name: "description", content: description },
      {
        name: "robots",
        content: isPreviewBuild()
          ? "noindex,nofollow"
          : "index,follow,max-image-preview:large",
      },
      { property: "og:url", content: url },
      ...socialMeta(title, socialDescription),
    ],
    links: [{ rel: "canonical", href: url }],
  };
};

export const privatePageHead = (title: string) => ({
  meta: [{ title }, { name: "robots", content: "noindex,nofollow" }],
});
