import { createFileRoute } from "@tanstack/react-router";

import { privatePageHead } from "../../lib/seo";

// The root account gate renders the admin panel for this URL; `tab` picks the
// panel section, `q` pre-fills the order search and `fleet` filters the
// inventory tab's fleet table.
export const Route = createFileRoute("/admin/")({
  validateSearch: (
    s: Record<string, unknown>
  ): { tab?: string; q?: string; fleet?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
    q: typeof s.q === "string" ? s.q : undefined,
    fleet: typeof s.fleet === "string" ? s.fleet : undefined,
  }),
  head: () => privatePageHead("Operations | ArkBins"),
});
