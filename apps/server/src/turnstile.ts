// Server-side Turnstile verification. Preview and local runs bypass when
// TURNSTILE_SECRET_KEY is unset. Never log the secret or the widget token.

export const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;
const SITEVERIFY_TIMEOUT_MS = 10_000;

export interface TurnstileEnv {
  ARKBINS_STAGE?: string;

  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
}

export interface TurnstileFailure {
  ok: false;
  status: 400 | 403 | 503;
  body: { error: string };
}

export interface TurnstileSuccess {
  ok: true;
  bypassed: boolean;
}

export type TurnstileResult = TurnstileFailure | TurnstileSuccess;

export const turnstileConfigured = (env: TurnstileEnv) =>
  Boolean(env.TURNSTILE_SECRET_KEY?.trim());

export const turnstileSiteKey = (env: TurnstileEnv) =>
  env.TURNSTILE_SITE_KEY?.trim() || null;

export const readTurnstileToken = (
  body: unknown,
  header?: string | null
): string => {
  const fromHeader = header?.trim() ?? "";
  if (fromHeader) {
    return fromHeader;
  }
  if (typeof body !== "object" || body === null) {
    return "";
  }
  const record = body as Record<string, unknown>;
  const fromBody = record["cf-turnstile-response"] ?? record.turnstileToken;
  return typeof fromBody === "string" ? fromBody.trim() : "";
};

export const isPreviewStage = (stage?: string) =>
  /^(?:auth|local|pr-[1-9]\d*)$/u.test(stage ?? "");

export const verifyTurnstile = async (options: {
  env: TurnstileEnv;
  token: string;
  remoteip?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileResult> => {
  const secret = options.env.TURNSTILE_SECRET_KEY?.trim();
  const preview = isPreviewStage(options.env.ARKBINS_STAGE);
  if (!preview && (!secret || !options.env.TURNSTILE_SITE_KEY?.trim())) {
    return {
      ok: false,
      status: 503,
      body: { error: "Verification is unavailable" },
    };
  }
  if (!secret) {
    return { ok: true, bypassed: true };
  }
  if (!options.token || options.token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    return {
      ok: false,
      status: 400,
      body: { error: "Turnstile verification required" },
    };
  }
  const params = new URLSearchParams({
    secret,
    response: options.token,
  });
  const remoteip = options.remoteip?.trim();
  if (remoteip) {
    params.set("remoteip", remoteip);
  }
  try {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: 403,
        body: { error: "Turnstile verification failed" },
      };
    }
    const result = (await response.json()) as { success?: boolean };
    if (result.success !== true) {
      return {
        ok: false,
        status: 403,
        body: { error: "Turnstile verification failed" },
      };
    }
    return { ok: true, bypassed: false };
  } catch {
    return {
      ok: false,
      status: 503,
      body: { error: "Verification is unavailable" },
    };
  }
};
