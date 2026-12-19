import { createFileRoute } from "@tanstack/react-router";

// The sign-in form is rendered by the Rentals session gate in the root layout.
// This route exists so /sign-in resolves instead of returning 404.
export const Route = createFileRoute("/sign-in")({
  head: () => ({
    meta: [{ title: "Sign in — ArkBins" }],
  }),
  component: () => null,
});
