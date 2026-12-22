// Minimal JSON fetch against the API for screens that are not on the typed client.
import { baseURL } from "./auth-client";

export interface Result<T> {
  ok: boolean;
  status: number;
  body: T & { error?: string };
}

export const request = async <T>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<Result<T>> => {
  try {
    const response = await fetch(`${baseURL}/api${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "include",
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
      method,
    });
    const raw: unknown = await response.json().catch(() => ({}));
    const parsed = (raw && typeof raw === "object" ? raw : {}) as T & {
      error?: string;
    };
    return { body: parsed, ok: response.ok, status: response.status };
  } catch {
    return {
      body: { error: "Network error, try again" } as T & { error?: string },
      ok: false,
      status: 0,
    };
  }
};

export const failure = (result: Result<unknown>, fallback: string) =>
  typeof result.body.error === "string" ? result.body.error : fallback;
