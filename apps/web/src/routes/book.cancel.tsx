import { createFileRoute } from "@tanstack/react-router";

import { CheckoutCancel } from "../components/rentals";
import { privatePageHead } from "../lib/seo";

const CancelPage = () => {
  const { order_id: orderId } = Route.useSearch();
  return (
    <section className="book-shell rentals">
      <div className="container">
        <CheckoutCancel orderId={orderId} />
      </div>
    </section>
  );
};

export const Route = createFileRoute("/book/cancel")({
  validateSearch: (search: Record<string, unknown>) => ({
    order_id: typeof search.order_id === "string" ? search.order_id : undefined,
  }),
  head: () => privatePageHead("Checkout cancelled — ArkBins"),
  component: CancelPage,
});
