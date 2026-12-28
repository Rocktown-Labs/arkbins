import { createFileRoute } from "@tanstack/react-router";

import { ReviewPage } from "../components/review-form";
import { privatePageHead } from "../lib/seo";

const ReviewRoute = () => {
  const { order, t, rating } = Route.useSearch();
  return (
    <section className="book-shell rentals">
      <div className="review-shell container">
        <ReviewPage order={order} rating={rating} token={t} />
      </div>
    </section>
  );
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const stars = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0;
};

export const Route = createFileRoute("/review")({
  validateSearch: (search: Record<string, unknown>) => ({
    order: text(search.order),
    t: text(search.t),
    rating: stars(search.rating),
  }),
  head: () => privatePageHead("Review your move — ArkBins"),
  component: ReviewRoute,
});
