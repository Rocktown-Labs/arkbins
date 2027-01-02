// Brand values for email. Mirrors apps/web/src/styles/b1-tokens.css, because
// email clients cannot load the site's CSS or web fonts.

export const color = {
  pine: "#103f36",
  pineSoft: "#3d5f56",
  pineMuted: "#5f7e75",
  cream: "#fff0d6",
  creamBg: "#fff7e8",
  creamBorder: "#e5d7bd",
  coral: "#d86234",
  white: "#ffffff",
} as const;

export const font = {
  display: "Fraunces, Georgia, 'Times New Roman', serif",
  body: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
} as const;

export const SUPPORT_EMAIL = "hello@arkbins.com";
export const COMPANY_LINE =
  "ArkBins · Reusable moving totes · Searcy, Arkansas";
// Better Auth magic links expire after this long (apps/server/src/auth.ts).
export const MAGIC_LINK_MINUTES = 15;

export const DEFAULT_ORIGIN = "https://arkbins.com";

// Placeholders until the store listings exist. Swap in the real listing URLs here.
export const APP_STORE_URL = "https://apps.apple.com/";
export const PLAY_STORE_URL = "https://play.google.com/store/apps";
// Public review page (for example a Google Business review link). Until it
// exists, review links open an email to support with the rating attached.
export const REVIEW_URL = "";

// `origin` is the web app (links). `assetBase` defaults to the same site's
// /assets/email folder; previews can point it somewhere else.
export interface EmailContext {
  origin?: string;
  assetBase?: string;
}

export const linksFor = (ctx: EmailContext = {}) => {
  const origin = (ctx.origin ?? DEFAULT_ORIGIN).replace(/\/+$/u, "");
  const assets = (ctx.assetBase ?? `${origin}/assets/email`).replace(
    /\/+$/u,
    ""
  );
  return {
    site: origin,
    dashboard: `${origin}/dashboard`,
    review: `${origin}/review`,
    book: `${origin}/book`,
    faq: `${origin}/#faq`,
    terms: `${origin}/terms`,
    privacy: `${origin}/privacy`,
    support: `mailto:${SUPPORT_EMAIL}`,
    appStore: APP_STORE_URL,
    playStore: PLAY_STORE_URL,
    asset: (file: string) => `${assets}/${file}`,
  };
};

export type EmailLinks = ReturnType<typeof linksFor>;

const longDate = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

const fullDate = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const formatIso = (iso: string, format: Intl.DateTimeFormat) => {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) {
    return iso;
  }
  const date = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? iso : format.format(date);
};

// "2026-12-22" reads as "Tuesday, December 22". Other strings pass through.
export const dayText = (iso: string) => formatIso(iso, longDate);

// "2026-12-22" reads as "Tue, Dec 22, 2026".
export const dateText = (iso: string) => formatIso(iso, fullDate);

const WINDOW_TEXT: Record<string, string> = {
  "06-08": "6 to 8 AM",
  "08-10": "8 to 10 AM",
  "10-12": "10 AM to noon",
  "12-14": "noon to 2 PM",
  "14-16": "2 to 4 PM",
  "16-18": "4 to 6 PM",
  "18-20": "6 to 8 PM",
};

export const windowText = (code: string) => WINDOW_TEXT[code] ?? code;

export const shortRef = (id: string) => `#${id.slice(0, 8)}`;

// With a signed token the link opens the review page on our site. Without one
// (or with REVIEW_URL set for an outside page) it falls back as before.
export const reviewHref = (options: {
  orderId: string;
  rating?: number;
  token?: string;
  ctx?: EmailContext;
}) => {
  const { orderId, rating, token } = options;
  const external = URL.canParse(REVIEW_URL);
  if (token && !external) {
    const url = new URL(linksFor(options.ctx).review);
    url.searchParams.set("order", orderId);
    url.searchParams.set("t", token);
    if (rating) {
      url.searchParams.set("rating", String(rating));
    }
    return url.toString();
  }
  if (external) {
    const url = new URL(REVIEW_URL);
    url.searchParams.set("order", orderId.slice(0, 8));
    if (rating) {
      url.searchParams.set("rating", String(rating));
    }
    return url.toString();
  }
  const stars = rating ? `: ${rating} of 5` : "";
  const subject = `Review for order ${shortRef(orderId)}${stars}`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
};

export const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const firstName = (name: string) => name.trim().split(/\s+/u)[0] ?? "";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export interface Pieces {
  totes: number;
  dollies: number;
  donationTotes: number;
}

export const piecesText = (pieces: Pieces) =>
  [
    plural(pieces.totes, "tote", "totes"),
    pieces.dollies > 0 ? plural(pieces.dollies, "dolly", "dollies") : "",
    pieces.donationTotes > 0
      ? plural(pieces.donationTotes, "donation bin", "donation bins")
      : "",
  ]
    .filter(Boolean)
    .join(", ");
