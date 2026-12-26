import { createFileRoute } from "@tanstack/react-router";

import { BookingWizard } from "../components/booking-wizard";
import { isPackageKey, isRentalDays } from "../lib/bundles";
import type { PackageKey, RentalDays } from "../lib/bundles";
import {
  SITE_SOCIAL_DESCRIPTION,
  STARTING_PRICE_LABEL,
  publicPageHead,
} from "../lib/seo";

interface BookSearchParams {
  package?: PackageKey;
  days?: RentalDays;
  step?: "dates";
  /** "1" pre-enables Packing & Loading Help (homepage #helpers CTA). */
  helpers?: "1";
}

const BookPage = () => {
  const search = Route.useSearch();
  return (
    <section className="book-shell">
      <div className="container">
        <div className="book-head">
          <h1>Choose your bins and move dates</h1>
        </div>
        <BookingWizard
          initialPackage={search.package}
          initialRentalDays={search.days}
          initialStep={search.package && search.step ? 2 : 1}
          initialHelpers={search.helpers === "1"}
        />
      </div>
    </section>
  );
};

export const Route = createFileRoute("/book/")({
  validateSearch: (search: Record<string, unknown>): BookSearchParams => ({
    package: isPackageKey(search.package) ? search.package : undefined,
    days: isRentalDays(Number(search.days))
      ? (Number(search.days) as RentalDays)
      : undefined,
    step: search.step === "dates" ? "dates" : undefined,
    helpers:
      search.helpers === "1" ||
      search.helpers === "true" ||
      search.helpers === 1 ||
      search.helpers === true
        ? "1"
        : undefined,
  }),
  head: () =>
    publicPageHead({
      title: "Reserve Moving Bins — ArkBins Arkansas",
      description: `Choose a moving bin package, delivery date, and 2-hour window. Reusable 27-gallon bins across Arkansas, from ${STARTING_PRICE_LABEL} for two weeks.`,
      socialDescription: SITE_SOCIAL_DESCRIPTION,
      path: "/book",
    }),
  component: BookPage,
});
