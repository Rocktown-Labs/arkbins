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
