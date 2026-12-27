import { stripeClient } from "@better-auth/stripe/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const baseURL =
  import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

// One Better Auth client for the whole web app (sign-in, sign-out, billing portal).
export const authClient = createAuthClient({
  baseURL,
  plugins: [magicLinkClient(), stripeClient({ subscription: true })],
});

// Emails a one-time sign-in link. The server checks the Turnstile token.
export const sendMagicLink = async (options: {
  email: string;
  callbackURL: string;
  turnstileToken: string;
}) => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.turnstileToken) {
    headers["cf-turnstile-response"] = options.turnstileToken;
  }
  try {
    const response = await fetch(`${baseURL}/api/auth/sign-in/magic-link`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({
        email: options.email,
        callbackURL: options.callbackURL,
        ...(options.turnstileToken
          ? { "cf-turnstile-response": options.turnstileToken }
          : {}),
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
};
