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

export const deploymentTarget = (stage: string, production: boolean) => {
  if (production) {
    if (stage !== "production") {
      throw new Error("The production stack requires the production stage");
    }
    return {
      names: {
        database: "arkbins-production-db",
        photos: "arkbins-production-bin-photos",
        server: "arkbins-production-api",
        web: "arkbins-production-web",
      },
      webOrigin: "https://arkbins.com",
      authUrl: "https://api.arkbins.com",
    };
  }
  const names = stageResourceNames(stage);
  return {
    names,
    webOrigin:
      stage === "local"
        ? "http://localhost:3001"
        : `https://${names.web}.rocktown-labs.workers.dev`,
    authUrl: `https://${names.server}.rocktown-labs.workers.dev`,
  };
};
