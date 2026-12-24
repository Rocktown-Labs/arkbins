// Small helpers around the typed client: read a JSON reply safely and turn a failed reply
// into a sentence a customer or driver can act on.
import { authHeaders, credentials } from "@/lib/api";

export interface Reply<T> {
  ok: boolean;
  status: number;
  body: T;
}

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

// Typed client calls return a Response whose json() is typed by the route; this keeps the
// type but never throws on an empty or HTML body (a proxy error page, a timeout).
export const settle = async <
  R extends { ok: boolean; status: number; json: () => Promise<unknown> },
>(
  call: Promise<R>
) => {
  type Body = Awaited<ReturnType<R["json"]>>;
  try {
    const response = await call;
    const body = (await readJson(response as unknown as Response)) as Body;
    return {
      ok: response.ok,
      status: response.status,
      body,
    } satisfies Reply<Body>;
  } catch {
    return { ok: false, status: 0, body: null as Body } satisfies Reply<Body>;
  }
};

const MESSAGES: Record<number, string> = {
  0: "Can't reach ArkBins. Check your connection and try again.",
  401: "Sign in again to continue.",
  403: "This account can't do that.",
  429: "Too many tries. Wait a minute, then try again.",
};

export const failure = (
  reply: Pick<Reply<unknown>, "status" | "body">,
  fallback: string
) => {
  const body = reply.body as { error?: unknown } | null;
  if (body && typeof body.error === "string" && body.error) {
    return body.error;
  }
  return MESSAGES[reply.status] ?? fallback;
};

// For routes that read their own body (checkout, route check, address search) and for raw
// uploads: the typed client gives the URL, this sends it with the app's auth headers.
export const send = async <T>(
  url: URL | string,
  init: {
    method: "GET" | "POST";
    json?: unknown;
    body?: BodyInit;
    headers?: Record<string, string>;
  }
) => {
  const headers: Record<string, string> = {
    ...(await authHeaders()),
    ...init.headers,
  };
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  try {
    const response = await fetch(url, {
      method: init.method,
      headers,
      credentials,
      body: init.json === undefined ? init.body : JSON.stringify(init.json),
    });
    return {
      ok: response.ok,
      status: response.status,
      body: (await readJson(response)) as T,
    } satisfies Reply<T>;
  } catch {
    return { ok: false, status: 0, body: null as T } satisfies Reply<T>;
  }
};
