import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  ADDON_PRICING,
  DEFAULT_MATRIX_WEEKS,
  MATRIX_WEEKS,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  formatPriceCompact,
  formatRentalLength,
  getPackagePrice,
  matrixDays,
} from "../lib/bundles";
import type { MatrixWeeks, PackageKey } from "../lib/bundles";

const money = (amount: number) => `$${amount.toFixed(2)}`;

const packageContents = (key: PackageKey) => {
  const pkg = MOVE_PACKAGES[key];
  const parts = [
    `${pkg.bins} bins`,
    `${pkg.dollies} ${pkg.dollies === 1 ? "dolly" : "dollies"}`,
  ];
  if (pkg.includesBlankets) {
    parts.push("moving blankets");
  }
  return parts.join(" · ");
};

/**
 * Package × rental-length price matrix for the homepage. On wide screens every
 * price is a button; on phones a rental-length selector sits above stacked
 * package rows that show only the chosen length's price, so nothing scrolls
 * sideways. The chosen package and length carry into /book.
 */
export const PricingMatrix = () => {
  const [selectedPkg, setSelectedPkg] = useState<PackageKey>("small-home");
  const [weeks, setWeeks] = useState<MatrixWeeks>(DEFAULT_MATRIX_WEEKS);
  const selected = MOVE_PACKAGES[selectedPkg];

  return (
    <div className="pricing-matrix">
      <fieldset className="pm-length">
        <legend className="pm-length-label">Rental length</legend>
        <div className="pm-length-options">
          {MATRIX_WEEKS.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={weeks === w}
              onClick={() => setWeeks(w)}
            >
              {formatRentalLength(matrixDays(w))}
              {w === DEFAULT_MATRIX_WEEKS && (
                <span className="pm-standard"> · Standard</span>
              )}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="pm-table">
        <legend className="visually-hidden">
          Package prices by rental length
        </legend>
        <div className="pm-head" aria-hidden="true">
          <div>Choose your package</div>
          {MATRIX_WEEKS.map((w) => (
            <div
              key={w}
              className={w === DEFAULT_MATRIX_WEEKS ? "is-standard" : undefined}
            >
              {formatRentalLength(matrixDays(w))}
              {w === DEFAULT_MATRIX_WEEKS && <em> · Standard</em>}
            </div>
          ))}
        </div>

        {PACKAGE_ORDER.map((key) => {
          const pkg = MOVE_PACKAGES[key];
          return (
            <div key={key} className="pm-row">
              <div className="pm-pkg">
                <strong>{pkg.name}</strong>
                <span className="pm-pkg-size">{pkg.sizingLabel}</span>
                <span className="pm-pkg-contents">{packageContents(key)}</span>
              </div>
              {MATRIX_WEEKS.map((w) => {
                const price = money(getPackagePrice(key, matrixDays(w)));
                const active = selectedPkg === key && weeks === w;
                const classes = [
                  "pm-price",
                  w === weeks ? "is-current-length" : "",
                  w === DEFAULT_MATRIX_WEEKS ? "is-standard" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <button
                    key={w}
                    type="button"
                    className={classes}
                    aria-pressed={active}
                    aria-label={`${pkg.name}, ${formatRentalLength(matrixDays(w))}, ${price}`}
                    onClick={() => {
                      setSelectedPkg(key);
                      setWeeks(w);
                    }}
                  >
                    {price}
                  </button>
                );
              })}
            </div>
          );
        })}
      </fieldset>

      <div className="pm-summary">
        <output aria-live="polite">
          <span className="pm-summary-name">
            {selected.name} · {formatRentalLength(matrixDays(weeks))} (
            {matrixDays(weeks)} days)
          </span>
          <span className="pm-summary-contents">
            {packageContents(selectedPkg)}
          </span>
        </output>
        <strong className="pm-summary-price">
          {money(getPackagePrice(selectedPkg, matrixDays(weeks)))}
        </strong>
        <Link
          to="/book"
          search={{
            package: selectedPkg,
            days: matrixDays(weeks),
            step: "dates",
          }}
          className="btn btn-primary"
        >
          Check my move dates
        </Link>
      </div>

      <details className="pm-details">
        <summary>What else is included?</summary>
        <p>
          Each bin holds 27 gallons. Moving blankets are included with
          Apartment, Small Home and Large Home. Mini Move customers can add four
          blankets for {formatPriceCompact(ADDON_PRICING.blanketPack)}. Prices
          are before tax.
        </p>
      </details>
    </div>
  );
};
