import { createFileRoute } from "@tanstack/react-router";

// The root account gate renders the admin panel for this URL; `tab` picks the
// panel section and `q` pre-fills the order search.
export const Route = createFileRoute("/admin/")({
  validateSearch: (
    s: Record<string, unknown>
  ): { tab?: string; q?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
    q: typeof s.q === "string" ? s.q : undefined,
  }),
  head: () => ({ meta: [{ title: "Operations | ArkBins" }] }),
});
