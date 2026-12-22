import { createFileRoute } from "@tanstack/react-router";

import { privatePageHead } from "../lib/seo";

// The sign-in form is rendered by the Rentals session gate in the root layout.
// This route exists so /sign-in resolves instead of returning 404.
export const Route = createFileRoute("/sign-in")({
  head: () => privatePageHead("Sign in — ArkBins"),
  component: () => null,
});
