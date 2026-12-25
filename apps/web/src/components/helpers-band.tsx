import { Link } from "@tanstack/react-router";

import { PACKAGE_ORDER, formatPriceCompact } from "../lib/bundles";
import {
  HELPER_MAX_CREW,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE,
  HELPER_RECOMMENDATIONS,
  helperCountLabel,
  helperLaborTotal,
  helperMinHours,
  packageShortName,
} from "../lib/packing-help";

// Crew sizes whose minimum hours exceed the base minimum, e.g. 3 -> 3 hrs, 4 -> 4 hrs.
const LARGER_CREW_MINS = Array.from(
  { length: HELPER_MAX_CREW - HELPER_MIN_CREW + 1 },
  (_, index) => HELPER_MIN_CREW + index
).filter((crew) => helperMinHours(crew) > HELPER_MIN_HOURS);
const LARGER_CREW_NOTE = LARGER_CREW_MINS.map(
  (crew) => `${crew} helpers require at least ${helperMinHours(crew)} hours`
).join(" and ");
const LARGER_CREW_LABEL = `${LARGER_CREW_MINS[0]}–${LARGER_CREW_MINS.at(-1)}`;
const HELPER_RATE_LABEL = formatPriceCompact(HELPER_RATE);

const TOTE_SYMBOL = (
  <symbol id="helpers-tote" viewBox="0 0 120 96">
    <rect x="3" y="4" width="114" height="22" rx="6" fill="#F5C400" />
    <rect x="3" y="4" width="114" height="6" rx="3" fill="#FFD83A" />
    <rect x="40" y="13" width="40" height="6" rx="3" fill="#B98F00" />
    <path d="M10 26h100l-8 64a5 5 0 0 1-5 4H23a5 5 0 0 1-5-4z" fill="#1B1D1C" />
    <path d="M10 26h100l-1.2 9H11.2z" fill="#2A2D2B" />
    <rect x="42" y="42" width="36" height="36" rx="4" fill="#FFF7E8" />
    <g fill="#1B1D1C">
      <rect x="46" y="46" width="10" height="10" />
      <rect x="64" y="46" width="10" height="10" />
      <rect x="46" y="64" width="10" height="10" />
      <rect x="60" y="60" width="5" height="5" />
      <rect x="68" y="66" width="6" height="8" />
      <rect x="58" y="68" width="5" height="6" />
    </g>
    <g fill="#FFF7E8">
      <rect x="48" y="48" width="6" height="6" />
      <rect x="66" y="48" width="6" height="6" />
      <rect x="48" y="66" width="6" height="6" />
    </g>
  </symbol>
);

const CHECK_SYMBOL = (
  <symbol id="helpers-check" viewBox="0 0 24 24">
    <path
      d="M5 12.5l4.5 4.5L19 7.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </symbol>
);

/** Homepage band directly below PackagesAndSizing and above HowItWorksBand. */
export const HelpersBand = () => (
  <section
    className="band band-white"
    id="helpers"
    aria-labelledby="helpers-title"
  >
    <svg className="helpers-sprite" aria-hidden="true">
      <defs>
        {TOTE_SYMBOL}
        {CHECK_SYMBOL}
      </defs>
    </svg>
    <div className="container">
      <div className="helpers-grid">
        <div className="helpers-copy">
          <p className="hero-eyebrow">
            Optional add-on · Labor only · Nationwide
          </p>
          <h2 id="helpers-title">Need hands to pack and load?</h2>
          <p>
            Add ArkBins helpers nationwide in checkout when you book your bins.
            We pack your home and load your bins and furniture into your
            vehicle. No truck included.
          </p>
          <ul className="helpers-pts">
            <li>
              <svg width="20" height="20" aria-hidden="true">
                <use href="#helpers-check" />
              </svg>
              <span>
                <strong>We pack and load</strong> your bins, couches, beds,
                dressers, and tables.
              </span>
            </li>
            <li>
              <svg width="20" height="20" aria-hidden="true">
                <use href="#helpers-check" />
              </svg>
              <span>
                <strong>You bring and drive</strong> the SUV, truck, or
                container.
              </span>
            </li>
            <li>
              <svg width="20" height="20" aria-hidden="true">
                <use href="#helpers-check" />
              </svg>
              <span>
                <strong>Pay by the helper-hour,</strong> as its own line at
                checkout.
              </span>
            </li>
          </ul>
          <div className="helpers-cta">
            <Link
              to="/book"
              search={{ helpers: "1" }}
              className="btn btn-primary btn-lg"
            >
              Book bins &amp; add helpers →
            </Link>
          </div>
          <p className="helpers-micro">
            Available nationwide as an optional add-on in the Extras step.
            Nothing is charged until you sign and pay.
          </p>
        </div>

        <div className="helpers-rates">
          <div className="donation-editorial">
            <figure className="donation-photo-frame">
              <svg
                viewBox="0 0 640 320"
                role="img"
                aria-label="Illustration: ArkBins totes and a couch to be loaded into your own vehicle, drawn as a dashed outline labeled Your vehicle"
              >
                <rect width="640" height="320" fill="#0e372f" />
                <path
                  d="M0 262c90-40 170-34 250-12s170 20 250-14 110-14 140 4V320H0z"
                  fill="#154A3F"
                />
                <circle cx="560" cy="64" r="30" fill="#FF9868" opacity=".9" />
                <g
                  fill="none"
                  stroke="#FFF0D6"
                  strokeWidth="3"
                  strokeDasharray="9 7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity=".85"
                >
                  <path d="M318 246v-58a14 14 0 0 1 14-14h50l34-46a16 16 0 0 1 13-7h92a16 16 0 0 1 14 9l24 44h26a14 14 0 0 1 14 14v58z" />
                  <circle cx="400" cy="250" r="20" />
                  <circle cx="560" cy="250" r="20" />
                </g>
                <text
                  x="478"
                  y="160"
                  textAnchor="middle"
                  fill="#FFF0D6"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="13"
                  fontWeight="600"
                  letterSpacing=".08em"
                >
                  YOUR VEHICLE
                </text>
                <use
                  href="#helpers-tote"
                  x="40"
                  y="168"
                  width="104"
                  height="83"
                />
                <use
                  href="#helpers-tote"
                  x="130"
                  y="168"
                  width="104"
                  height="83"
                />
                <use
                  href="#helpers-tote"
                  x="85"
                  y="104"
                  width="104"
                  height="83"
                />
                <g>
                  <rect
                    x="232"
                    y="196"
                    width="76"
                    height="46"
                    rx="10"
                    fill="#D86234"
                  />
                  <rect
                    x="236"
                    y="182"
                    width="68"
                    height="22"
                    rx="8"
                    fill="#E8794B"
                  />
                  <rect
                    x="226"
                    y="206"
                    width="14"
                    height="36"
                    rx="6"
                    fill="#B24E26"
                  />
                  <rect
                    x="300"
                    y="206"
                    width="14"
                    height="36"
                    rx="6"
                    fill="#B24E26"
                  />
                </g>
              </svg>
            </figure>
            <div className="donation-editorial-body">
              <span className="donation-included-note">
                {`${HELPER_RATE_LABEL} per helper, per hour`}
              </span>
              <h3>Suggested crew by package</h3>
              <p className="rate-sub">
                {`Flat ${HELPER_RATE_LABEL}/helper-hr · Crew and hours are adjustable in checkout. ${HELPER_MIN_HOURS}-hour minimum, higher for ${LARGER_CREW_LABEL} helper crews.`}
              </p>
              <div className="rate-rows">
                {PACKAGE_ORDER.map((key) => {
                  const rec = HELPER_RECOMMENDATIONS[key];
                  return (
                    <div className="rate-row" key={key}>
                      <strong>{packageShortName(key)}</strong>
                      <span>
                        {helperCountLabel(rec.crew)} × {rec.hours} hrs
                      </span>
                      <em>
                        +
                        {formatPriceCompact(
                          helperLaborTotal(true, rec.crew, rec.hours)
                        )}
                      </em>
                    </div>
                  );
                })}
              </div>
              <p className="rate-foot">
                {`Labor is billed as its own line at checkout, separate from bin rental. ${LARGER_CREW_NOTE}.`}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
);
