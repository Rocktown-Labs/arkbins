import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  REPLACEMENT_FEES,
  getPackagePrice,
} from "../bundles";
import { FAQ_ITEMS } from "../faq";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_PATH,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
  SITE_DESCRIPTION,
  SITE_SOCIAL_DESCRIPTION,
  SITE_TITLE,
  SITE_URL,
  STARTING_PRICE_LABEL,
  absoluteSiteUrl,
  bookPackageUrl,
  jsonLdMeta,
  privatePageHead,
  publicPageHead,
} from "../seo";
import { homeStructuredData } from "../structured-data";

const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf-8");

const metaKey = (entry: unknown) => {
  const record = entry as Record<string, unknown>;
  return (record.name ?? record.property) as string | undefined;
};

const answerFor = (start: string) =>
  FAQ_ITEMS.find((item) => item.q.startsWith(start))?.a ?? "";

const metaMap = (entries: unknown[]) =>
  Object.fromEntries(
    entries.flatMap((entry) => {
      const record = entry as Record<string, unknown>;
      if (typeof record.title === "string") {
        return [["title", record.title]];
      }
      const key = metaKey(entry);
      return key ? [[key, record.content]] : [];
    })
  );

interface OfferNode {
  "@type": string;
  name: string;
  price: number;
  priceCurrency: string;
  url: string;
}

interface FaqEntity {
  "@type": string;
  name: string;
  acceptedAnswer: { "@type": string; text: string };
}

interface GraphNode {
  "@type": string;
  [key: string]: unknown;
  hasOfferCatalog?: { itemListElement: OfferNode[] };
  mainEntity?: FaqEntity[];
}

describe("public page SEO metadata", () => {
  it("sets the canonical URL, robots, Open Graph, and Twitter tags for the homepage", () => {
    const head = publicPageHead({
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      socialDescription: SITE_SOCIAL_DESCRIPTION,
      path: "/",
    });
    const meta = metaMap(head.meta);

    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(SITE_SOCIAL_DESCRIPTION.length).toBeLessThanOrEqual(125);
    expect(meta.title).toBe(SITE_TITLE);
    expect(meta.description).toBe(SITE_DESCRIPTION);
    expect(meta.robots).toBe("index,follow,max-image-preview:large");
    expect(meta["og:title"]).toBe(SITE_TITLE);
    expect(meta["og:description"]).toBe(SITE_SOCIAL_DESCRIPTION);
    expect(meta["og:url"]).toBe("https://arkbins.com/");
    expect(meta["og:image"]).toBe(
      "https://arkbins.com/assets/arkbins-og-image.png"
    );
    expect(meta["og:image:width"]).toBe("1200");
    expect(meta["og:image:height"]).toBe("630");
    expect(meta["og:image:alt"]).toContain("Moving bins, delivered.");
    expect(meta["og:image:alt"]).not.toContain("donation bin");
    expect(meta["twitter:card"]).toBe("summary_large_image");
    expect(meta["twitter:title"]).toBe(SITE_TITLE);
    expect(meta["twitter:description"]).toBe(SITE_SOCIAL_DESCRIPTION);
    expect(meta["twitter:image"]).toBe(OG_IMAGE_URL);
    expect(meta["twitter:image:alt"]).toContain("ArkBins");
    expect(head.links).toEqual([
      { rel: "canonical", href: "https://arkbins.com/" },
    ]);
  });

  it("keeps canonical URLs on the arkbins.com origin for public pages", () => {
    expect(STARTING_PRICE_LABEL).toBe("$129.99");
    expect(SITE_URL).toBe("https://arkbins.com");
    expect(absoluteSiteUrl("/")).toBe("https://arkbins.com/");
    expect(absoluteSiteUrl("/book")).toBe("https://arkbins.com/book");
    expect(absoluteSiteUrl("/book/")).toBe("https://arkbins.com/book");
    expect(absoluteSiteUrl("terms")).toBe("https://arkbins.com/terms");
    expect(absoluteSiteUrl("https://example.com/terms")).toBe(
      "https://example.com/terms"
    );
    expect(bookPackageUrl("small-home")).toBe(
      "https://arkbins.com/book?package=small-home"
    );
    expect(
      publicPageHead({
        title: "Book",
        description: "Reserve bins",
        path: "/book",
      }).links
    ).toEqual([{ rel: "canonical", href: "https://arkbins.com/book" }]);
    expect(privatePageHead("Dashboard").meta).toContainEqual({
      name: "robots",
      content: "noindex,nofollow",
    });
    expect(jsonLdMeta(homeStructuredData)).toEqual({
      "script:ld+json": homeStructuredData,
    });
  });

  it("wires public metadata and private noindex heads into the routes", () => {
    const root = readSource("../../routes/__root.tsx");
    expect(root).toContain('{ name: "robots", content: "noindex,nofollow" }');
    expect(root).not.toContain("socialMeta");
    expect(root).not.toContain("TestModeBanner");

    for (const route of [
      "../../routes/index.tsx",
      "../../routes/book.index.tsx",
      "../../routes/privacy.tsx",
      "../../routes/terms.tsx",
    ]) {
      expect(readSource(route)).toContain("publicPageHead");
    }
    const home = readSource("../../routes/index.tsx");
    expect(home).toContain("jsonLdMeta(homeStructuredData)");
    expect(home).toContain("socialDescription: SITE_SOCIAL_DESCRIPTION");

    const faq = readSource("../../components/statewide-and-faq.tsx");
    expect(faq).toContain("hidden={!isOpen}");
    expect(faq).not.toContain('{isOpen && <p className="faq-answer">');

    for (const route of [
      "../../routes/dashboard.tsx",
      "../../routes/my-move.tsx",
      "../../routes/admin/index.tsx",
      "../../routes/admin/issues.tsx",
      "../../routes/sign-in.tsx",
      "../../routes/book.success.tsx",
      "../../routes/book.cancel.tsx",
    ]) {
      expect(readSource(route)).toContain("privatePageHead");
    }
  });
});

describe("social preview image asset", () => {
  it("ships a 1200x630 PNG at the advertised public path", () => {
    const file = new URL(`../../../public${OG_IMAGE_PATH}`, import.meta.url);
    const image = readFileSync(file);

    expect(OG_IMAGE_PATH).toBe("/assets/arkbins-og-image.png");
    expect(OG_IMAGE_WIDTH).toBe(1200);
    expect(OG_IMAGE_HEIGHT).toBe(630);
    expect(OG_IMAGE_URL).toBe(
      "https://arkbins.com/assets/arkbins-og-image.png"
    );
    expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(image.readUInt32BE(16)).toBe(OG_IMAGE_WIDTH);
    expect(image.readUInt32BE(20)).toBe(OG_IMAGE_HEIGHT);
  });

  it("ships a square raster organization logo for structured data", () => {
    const file = new URL(
      "../../../public/assets/arkbins-logo-512.png",
      import.meta.url
    );
    const image = readFileSync(file);

    expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(image.readUInt32BE(16)).toBe(512);
    expect(image.readUInt32BE(20)).toBe(512);
  });
});

describe("crawl and discovery files", () => {
  it("lets crawlers index the public site and keeps private routes blocked", () => {
    const robots = readSource("../../../public/robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    for (const path of [
      "/api/",
      "/admin",
      "/dashboard",
      "/my-move",
      "/bin/",
      "/q/",
      "/join",
      "/sign-in",
      "/book/success",
      "/book/cancel",
      "/stickers",
    ]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    expect(robots).not.toMatch(/^Disallow:\s*\/\s*$/mu);
  });

  it("lists only public pages in sitemap.xml", () => {
    const sitemap = readSource("../../../public/sitemap.xml");
    for (const loc of [
      "https://arkbins.com/",
      "https://arkbins.com/book",
      "https://arkbins.com/privacy",
      "https://arkbins.com/terms",
    ]) {
      expect(sitemap).toContain(`<loc>${loc}</loc>`);
    }
    for (const hidden of [
      "/admin",
      "/dashboard",
      "/my-move",
      "/book/success",
      "/api/",
    ]) {
      expect(sitemap).not.toContain(hidden);
    }
  });
});

describe("homepage structured data", () => {
  const graph = homeStructuredData["@graph"] as unknown as GraphNode[];

  it("describes the organization, website, rental service, and visible FAQ truthfully", () => {
    expect(graph.map((node) => node["@type"])).toEqual([
      "Organization",
      "WebSite",
      "Service",
      "FAQPage",
    ]);

    const organization = graph.find((node) => node["@type"] === "Organization");
    expect(organization).toMatchObject({
      name: "ArkBins",
      legalName: "ArkBins LLC",
      url: "https://arkbins.com/",
      logo: {
        url: "https://arkbins.com/assets/arkbins-logo-512.png",
        width: 512,
        height: 512,
      },
    });
    expect(organization).not.toHaveProperty("address");
    expect(organization).not.toHaveProperty("aggregateRating");
    expect(organization).not.toHaveProperty("review");

    const service = graph.find((node) => node["@type"] === "Service");
    expect(service).toMatchObject({
      name: "Reusable moving bin rental",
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
    });
    expect(
      service?.hasOfferCatalog?.itemListElement.map((offer) => [
        offer["@type"],
        offer.name,
        offer.price,
        offer.priceCurrency,
        offer.url,
      ])
    ).toEqual(
      PACKAGE_ORDER.map((key) => [
        "Offer",
        MOVE_PACKAGES[key].name,
        getPackagePrice(key),
        "USD",
        `https://arkbins.com/book?package=${key}`,
      ])
    );

    const faq = graph.find((node) => node["@type"] === "FAQPage");
    expect(
      faq?.mainEntity?.map((item) => [
        item["@type"],
        item.name,
        item.acceptedAnswer["@type"],
        item.acceptedAnswer.text,
      ])
    ).toEqual(FAQ_ITEMS.map((item) => ["Question", item.q, "Answer", item.a]));
    expect(() => JSON.stringify(homeStructuredData)).not.toThrow();
  });

  it("keeps FAQ answers aligned with booking rules and current pricing", () => {
    expect(answerFor("Can you deliver")).toContain("6:00 AM – 8:00 PM");
    expect(answerFor("Can you deliver")).toContain(
      "same-day delivery online while a 2-hour window today hasn’t started yet"
    );
    expect(answerFor("Do you deliver outside")).toContain(
      `over ${LONG_DISTANCE_FREE_MILES} driving miles`
    );
    expect(answerFor("What if I need extra time")).toContain(
      `$${ADDON_PRICING.extraWeek}`
    );
    expect(answerFor("What happens if a bin")).toContain(
      `$${REPLACEMENT_FEES.bin} per 27-gallon bin, $${REPLACEMENT_FEES.dolly} per rolling dolly, and $${REPLACEMENT_FEES.blanket} per moving blanket`
    );
    expect(answerFor("How does the free red-lid")).toContain(
      `$${ADDON_PRICING.extraDonationBin} each`
    );
    expect(answerFor("Do you deliver outside")).toContain(
      `$${ADDON_PRICING.outOfTownMove} distance fee`
    );
  });

  it("marks preview stage public pages as noindex,nofollow", () => {
    vi.stubEnv("VITE_ARKBINS_STAGE", "pr-31");
    try {
      const head = publicPageHead({
        title: "ArkBins",
        description: "Test",
        path: "/",
      });
      expect(metaMap(head.meta).robots).toBe("noindex,nofollow");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
