import { createFileRoute } from "@tanstack/react-router";

import { privatePageHead } from "../../lib/seo";

// The issue queue is rendered by the Rentals admin workspace in the root layout.
// This route exists so /admin/issues resolves instead of returning 404.
export const Route = createFileRoute("/admin/issues")({
  head: () => privatePageHead("Issue queue — ArkBins"),
  component: () => null,
});
