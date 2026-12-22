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

const PRODUCTION_NAMES = {
  database: "arkbins-production-db",
  photos: "arkbins-production-bin-photos",
  server: "arkbins-production-api",
  web: "arkbins-production-web",
};

const workersDevUrl = (name: string) =>
  `https://${name}.rocktown-labs.workers.dev`;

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
        ? "https://arkbins.com"
        : workersDevUrl(PRODUCTION_NAMES.web),
      authUrl: customDomains
        ? "https://api.arkbins.com"
        : workersDevUrl(PRODUCTION_NAMES.server),
      customDomains,
    };
  }
  const names = stageResourceNames(stage);
  return {
    names,
    webOrigin:
      stage === "local" ? "http://localhost:3001" : workersDevUrl(names.web),
    authUrl: workersDevUrl(names.server),
    customDomains: false,
  };
};
