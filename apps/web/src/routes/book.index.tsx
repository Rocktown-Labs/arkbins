import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { BookingWizard } from "../components/booking-wizard";
import {
  BOOK_VARIANTS,
  isBookVariant,
} from "../components/prototype/book-flow-variants";
import type { BookVariant } from "../components/prototype/book-flow-variants";
import {
  PrototypeSwitcher,
  isPrototypeStage,
} from "../components/prototype/prototype-switcher";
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
  /** PROTOTYPE: booking-flow variant. Ignored on production. */
  variant?: BookVariant;
}

const BookPage = () => {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/book/" });
  // PROTOTYPE: preview stages default to variant A; production keeps the original flow.
  const variant = isPrototypeStage() ? (search.variant ?? "A") : undefined;
  const setVariant = useCallback(
    (next: BookVariant) => {
      void navigate({
        search: (prev) => ({ ...prev, variant: next }),
        replace: true,
      });
    },
    [navigate]
  );
  return (
    <section className="book-shell">
      <div className="container">
        <div className="book-head">
          <h1>Choose your bins and move dates</h1>
        </div>
        <BookingWizard
          variant={variant}
          initialPackage={search.package}
          initialRentalDays={search.days}
          initialStep={search.package && search.step ? 2 : 1}
        />
      </div>
      {variant && (
        <PrototypeSwitcher
          variants={BOOK_VARIANTS}
          current={variant}
          onChange={setVariant}
        />
      )}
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
    variant: isBookVariant(search.variant) ? search.variant : undefined,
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
