import { MOVE_PACKAGES, PACKAGE_ORDER } from "../lib/bundles";
import { PricingMatrix } from "./pricing-matrix";

export const PackagesAndSizing = () => (
  <section className="band band-cream" id="packages">
    <div className="container">
      <div className="section-head">
        <h2>How much are you moving?</h2>
        <p>
          Pick the size closest to your move, starting at $129.99 for two weeks.
          Room sizes are a guide, not a guarantee.
        </p>
      </div>

      <div
        className="pricing-shared-strip"
        aria-label="Included in every package"
      >
        <span>
          <strong>Included in every package:</strong> Delivery &amp; pickup ·
          2-week rental · QR bin tracking · 1 free red-lid donation bin
        </span>
        <span className="pricing-extra-week">Extra weeks: $49.99 each</span>
      </div>

      <PricingMatrix />

      <div className="sizing-guide" aria-label="Sizing Guide">
        <h3>Room-size guide (not a guarantee)</h3>

        <div className="sizing-rows">
          {PACKAGE_ORDER.map((key) => {
            const pkg = MOVE_PACKAGES[key];
            return (
              <div key={key} className="sizing-row">
                <span className="sizing-move">{pkg.sizingLabel}</span>
                <span className="sizing-rec">
                  <strong>{pkg.name}</strong> · {pkg.bins} bins + {pkg.dollies}{" "}
                  {pkg.dollies === 1 ? "dolly" : "dollies"}
                </span>
              </div>
            );
          })}
        </div>

        <p className="sizing-note">
          Every household packs differently. Full garages, closets, and
          bookshelves take more space than room counts alone suggest. Start with
          the closest package and add extra sets of 10 bins ($49.99) or extra
          dollies ($15) at checkout. Extra weeks are $49.99 each.
        </p>
      </div>
    </div>
  </section>
);
