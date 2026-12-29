// Phone push notifications through Expo's push service. The native app sends its Expo push
// token after sign-in (POST /api/push-tokens) and removes it on sign-out. Every push goes out
// next to an email that says the same thing, so a push is best effort: a failure is logged and
// dropped, never retried. A token Expo reports as no longer registered is deleted.
// EXPO_ACCESS_TOKEN is optional; it is needed only when the Expo project turns on enhanced push
// security.
import type { D1Database } from "@cloudflare/workers-types";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import type { Role } from "./order-policy";
import { parse } from "./validation";

export interface PushEnv {
  DB: D1Database;
  EXPO_ACCESS_TOKEN?: string;
}

export interface PushMessage {
  title: string;
  body: string;
  // Read by the app when the push is tapped, for example { orderId }.
  data?: Record<string, string>;
}

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const TOKEN = /^Expo(?:nent)?PushToken\[[\w-]{10,200}\]$/u;

interface Ticket {
  status: "ok" | "error";
  details?: { error?: string };
}

const logPush = (event: string, detail: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, ...detail }));

/** Sends one push to every phone the user signed in on. Never throws. */
export const sendPush = async (
  env: PushEnv,
  userId: string | null | undefined,
  message: PushMessage
) => {
  if (!userId) {
    return { sent: 0 };
  }
  try {
    const rows = await env.DB.prepare(
      "SELECT token FROM push_tokens WHERE user_id=?1"
    )
      .bind(userId)
      .all<{ token: string }>();
    const tokens = rows.results.map((row) => row.token);
    if (tokens.length === 0) {
      return { sent: 0 };
    }
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(env.EXPO_ACCESS_TOKEN
          ? { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` }
          : {}),
      },
      body: JSON.stringify(
        tokens.map((to) => ({ to, sound: "default", ...message }))
      ),
    });
    if (!res.ok) {
      logPush("push.failed", { status: res.status, phones: tokens.length });
      return { sent: 0 };
    }
    const reply = (await res.json()) as { data?: Ticket[] };
    const tickets = reply.data ?? [];
    const gone = tokens.filter(
      (_, i) => tickets[i]?.details?.error === "DeviceNotRegistered"
    );
    if (gone.length > 0) {
      await env.DB.batch(
        gone.map((token) =>
          env.DB.prepare("DELETE FROM push_tokens WHERE token=?1").bind(token)
        )
      );
    }
    const sent = tickets.filter((ticket) => ticket.status === "ok").length;
    logPush("push.sent", { sent, phones: tokens.length, removed: gone.length });
    return { sent };
  } catch (error) {
    logPush("push.failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: 0 };
  }
};

const tokenInput = z.strictObject({
  token: z.string().regex(TOKEN),
  platform: z.enum(["ios", "android"]),
});
const removeInput = z.strictObject({ token: z.string().regex(TOKEN) });

interface PushTokenEnv {
  Bindings: PushEnv;
  Variables: {
    user: { id: string; email: string; name: string; role: Role };
    requestId: string;
  };
}

export const pushTokens = new Hono<PushTokenEnv>()
  .post(
    "/push-tokens",
    validator("json", parse(tokenInput, "Invalid push token")),
    async (c) => {
      const { token, platform } = c.req.valid("json");
      // A phone that signs in to another account moves its token to that account.
      await c.env.DB.prepare(
        `INSERT INTO push_tokens(token,user_id,platform) VALUES (?1,?2,?3)
 ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,platform=excluded.platform,
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`
      )
        .bind(token, c.var.user.id, platform)
        .run();
      return c.json({ ok: true }, 200);
    }
  )
  .delete(
    "/push-tokens",
    validator("json", parse(removeInput, "Invalid push token")),
    async (c) => {
      const { token } = c.req.valid("json");
      await c.env.DB.prepare(
        "DELETE FROM push_tokens WHERE token=?1 AND user_id=?2"
      )
        .bind(token, c.var.user.id)
        .run();
      return c.json({ ok: true }, 200);
    }
  );

const HOUR_LABEL: Record<string, string> = {
  "06": "6 AM",
  "08": "8 AM",
  "10": "10 AM",
  "12": "noon",
  "14": "2 PM",
  "16": "4 PM",
  "18": "6 PM",
  "20": "8 PM",
};
/** "10-12" reads as "10 AM and noon". */
export const windowText = (window: string) => {
  const [from = "", to = ""] = window.split("-");
  return `${HOUR_LABEL[from] ?? from} and ${HOUR_LABEL[to] ?? to}`;
};
/** "2027-01-09" reads as "Saturday, January 9". */
export const dayText = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
