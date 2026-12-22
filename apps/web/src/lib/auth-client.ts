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
