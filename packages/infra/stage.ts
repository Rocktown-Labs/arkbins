const PREVIEW_STAGE = /^pr-[1-9]\d*$/u;

export const isAllowedStage = (stage: string): boolean =>
  stage === "auth" || stage === "local" || PREVIEW_STAGE.test(stage);

export const assertAllowedStage = (stage: string): void => {
  if (!isAllowedStage(stage)) {
    throw new Error("Choose auth, local, or pr-<number>");
  }
};

export const stageResourceNames = (stage: string) => {
  assertAllowedStage(stage);
  const suffix = `-${stage}`;
  return {
    database: `arkbins-sandbox${suffix}`,
    photos: `arkbins-bin-photos${suffix}`,
    server: `arkbins-server${suffix}`,
    web: `arkbins-web${suffix}`,
    eventsQueue: `arkbins-events${suffix}`,
    eventsDlq: `arkbins-events-dlq${suffix}`,
  };
};

export type ProductionDomains = "custom" | "workers-dev";

// Production must say how it is reached. "custom" attaches arkbins.com and
// api.arkbins.com; "workers-dev" leaves DNS alone and serves from workers.dev.
// There is no default, so a deploy can never connect the domains by accident.
export const productionDomainsFrom = (value?: string): ProductionDomains => {
  const domains = value?.trim();
  if (domains === "custom" || domains === "workers-dev") {
    return domains;
  }
  throw new Error(
    "Set ARKBINS_PRODUCTION_DOMAINS to custom or workers-dev for production"
  );
};

const ARKBINS_DOMAIN = "arkbins.com";

const PRODUCTION_NAMES = {
  database: "arkbins-production-db",
  photos: "arkbins-production-bin-photos",
  server: "arkbins-server",
  web: "arkbins-web",
};

const workersDevUrl = (name: string) =>
  `https://${name}.rocktown-labs.workers.dev`;

export type PaymentsMode = "test" | "live";
// Production must also say whether checkout takes real money. "test" runs the
// public order flow against the Stripe sandbox; "live" charges cards. Previews
// are always "test". Like the domains, there is no default for production.
export const paymentsModeFrom = (
  production: boolean,
  value?: string
): PaymentsMode => {
  if (!production) {
    return "test";
  }
  const mode = value?.trim();
  if (mode === "test" || mode === "live") {
    return mode;
  }
  throw new Error("Set ARKBINS_PAYMENTS_MODE to test or live for production");
};

const STRIPE_KEY_FOR_MODE: Record<PaymentsMode, RegExp> = {
  live: /^(?:sk|rk)_live_\S+$/u,
  test: /^(?:sk|rk)_test_\S+$/u,
};
export const stripeKeyMatchesMode = (key: string, mode: PaymentsMode) =>
  STRIPE_KEY_FOR_MODE[mode].test(key.trim());

export const deploymentTarget = (
  stage: string,
  production: boolean,
  domains?: string
) => {
  if (production) {
    if (stage !== "production") {
      throw new Error("The production stack requires the production stage");
    }
    const customDomains = productionDomainsFrom(domains) === "custom";
    return {
      names: PRODUCTION_NAMES,
      webOrigin: customDomains
        ? `https://${ARKBINS_DOMAIN}`
        : workersDevUrl(PRODUCTION_NAMES.web),
      authUrl: customDomains
        ? `https://api.${ARKBINS_DOMAIN}`
        : workersDevUrl(PRODUCTION_NAMES.server),
      customDomains,
    };
  }
  const names = stageResourceNames(stage);
  if (PREVIEW_STAGE.test(stage)) {
    return {
      names,
      webOrigin: `https://${stage}.${ARKBINS_DOMAIN}`,
      authUrl: `https://${stage}-api.${ARKBINS_DOMAIN}`,
      customDomains: true,
    };
  }
  return {
    names,
    webOrigin:
      stage === "local" ? "http://localhost:3001" : workersDevUrl(names.web),
    authUrl: workersDevUrl(names.server),
    customDomains: false,
  };
};
