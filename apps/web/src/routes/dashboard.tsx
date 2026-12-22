import { createFileRoute } from "@tanstack/react-router";

import { privatePageHead } from "../lib/seo";

export const Route = createFileRoute("/dashboard")({
  validateSearch: (
    s: Record<string, unknown>
  ): { tab?: string; order?: string; section?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
    order: typeof s.order === "string" ? s.order : undefined,
    section: typeof s.section === "string" ? s.section : undefined,
  }),
  head: () => privatePageHead("My Move | ArkBins"),
});
