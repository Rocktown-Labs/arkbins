import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  formatPackagePickerMeta,
  formatPriceCompact,
} from "../lib/bundles";
import type { PackageKey } from "../lib/bundles";

export const MoveEstimator = () => {
  const [selectedPkg, setSelectedPkg] = useState<PackageKey | null>(null);
  const active = selectedPkg ? MOVE_PACKAGES[selectedPkg] : null;

  return (
    <div className="estimator-card" aria-label="Quick Package Picker">
      <div className="est-header">
        <h2>How much are you moving?</h2>
      </div>

      <p className="est-shared-note">
        Every package includes priority scheduling, delivery, pickup, a two-week
        rental, QR bin tracking, and 1 free red-lid donation bin. Extra weeks:
        $49.99 each.
      </p>

      <div className="pkg-radio-list">
        {PACKAGE_ORDER.map((key) => {
          const pkg = MOVE_PACKAGES[key];
          const isSelected = selectedPkg === key;
          return (
            <button
              key={key}
              type="button"

              aria-pressed={isSelected}
              className={`pkg-radio-row${isSelected ? " selected" : ""}`}
              onClick={() => setSelectedPkg(key)}
            >
              <span className="pkg-radio-dot" aria-hidden="true" />
              <span className="pkg-radio-copy">
                <span className="pkg-radio-title">{pkg.name}</span>
                <span className="pkg-radio-meta">
                  {formatPackagePickerMeta(pkg)}
                </span>
              </span>
              <span className="pkg-radio-price">
                {formatPriceCompact(pkg.basePrice)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="est-footnote">
        <img
          src="/assets/arkbins-donation-mark.svg"
          alt=""
          width={20}
          height={18}
          aria-hidden="true"
        />
        <span>
          Room sizes are guides, not guarantees. Pick a size above to check your
          move dates, or compare all packages below.
        </span>
      </div>

      {active ? (
        <Link
          to="/book"
          search={{ package: active.key, step: "dates" }}
          className="btn btn-primary btn-block btn-lg"
        >
          Check my move dates · {formatPriceCompact(active.basePrice)}
        </Link>
      ) : (
        <Link to="/book" className="btn btn-primary btn-block btn-lg">
          Choose a package
        </Link>
      )}
    </div>
  );
};
