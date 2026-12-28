import { createFileRoute } from "@tanstack/react-router";

import { CheckoutSuccess } from "../components/checkout-success";
import { privatePageHead } from "../lib/seo";

const SuccessPage = () => {
  const { session_id: sessionId } = Route.useSearch();
  return (
    <section className="book-shell rentals">
      <div className="container">
        <CheckoutSuccess sessionId={sessionId} />
      </div>
    </section>
  );
};

export const Route = createFileRoute("/book/success")({
  validateSearch: (search: Record<string, unknown>) => ({
    session_id:
      typeof search.session_id === "string" ? search.session_id : undefined,
  }),
  head: () => privatePageHead("Checkout status — ArkBins"),
  component: SuccessPage,
});
