import { getPackagePrice, MOVE_PACKAGES, PACKAGE_ORDER } from "./bundles";
import { FAQ_ITEMS } from "./faq";
import {
  OG_IMAGE_URL,
  SITE_DESCRIPTION,
  SITE_LEGAL_NAME,
  SITE_NAME,
  SITE_URL,
  bookPackageUrl,
} from "./seo";

const SERVICE_DESCRIPTION =
  "Reusable 27-gallon moving bins delivered to your door and picked up at your new Arkansas address. Every two-week rental includes rolling dollies, built-in QR bin tracking, and one red-lid donation bin.";

// Structured data mirrors the visible homepage: organization, site, rental
// service with the published package prices, and the on-page FAQ. No invented
// address, phone number, ratings, or reviews.
export const homeStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      legalName: SITE_LEGAL_NAME,
      url: `${SITE_URL}/`,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/assets/arkbins-logo-512.png`,
        width: 512,
        height: 512,
      },
      image: OG_IMAGE_URL,
      description: SITE_DESCRIPTION,
      areaServed: { "@type": "State", name: "Arkansas" },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      inLanguage: "en-US",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "Service",
      "@id": `${SITE_URL}/#bin-rental`,
      name: "Reusable moving bin rental",
      serviceType: "Moving bin rental and delivery",
      description: SERVICE_DESCRIPTION,
      provider: { "@id": `${SITE_URL}/#organization` },
      areaServed: { "@type": "State", name: "Arkansas" },
      hoursAvailable: {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
          "Sunday",
        ],
        opens: "06:00",
        closes: "20:00",
      },
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "ArkBins moving packages",
        itemListElement: PACKAGE_ORDER.map((key) => {
          const pkg = MOVE_PACKAGES[key];
          return {
            "@type": "Offer",
            name: pkg.name,
            description: `${pkg.tagline}. ${pkg.description}`,
            price: getPackagePrice(key),
            priceCurrency: "USD",
            availability: "https://schema.org/InStock",
            url: bookPackageUrl(key),
            itemOffered: {
              "@type": "Service",
              name: `${pkg.name} — 2-week moving bin rental`,
              description: pkg.description,
            },
          };
        }),
      },
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQ_ITEMS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
};
