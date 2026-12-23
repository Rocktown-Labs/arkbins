// PROTOTYPE: three throwaway ways to merge "package" and "length + dates" into one
// booking step on the existing /book route, switchable with ?variant=A|B|C.
// Question: how should a customer pick bins, rental length and dates so the price
// they see is always the price for the length they chose?
// Downstream steps (Details, Extras, Sign & Pay) and checkout stay the real ones.
import { useState } from "react";

import {
  DELIVERY_WINDOWS,
  addDaysToIsoDate,
  formatReadableDate,
} from "../../lib/booking-validation";
import type {
  BookingFormValues,
  FieldErrors,
} from "../../lib/booking-validation";
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_DAYS_OPTIONS,
  formatPackagePickerMeta,
  formatRentalLength,
  getPackagePrice,
} from "../../lib/bundles";
import type { PackageKey, RentalDays } from "../../lib/bundles";
import { formatCurrency } from "../../lib/tax";
import { RentalCalendar } from "../rental-calendar";
import type { PrototypeVariant } from "./prototype-switcher";

export type BookVariant = "A" | "B" | "C";

export const BOOK_VARIANTS: PrototypeVariant<BookVariant>[] = [
  { key: "A", name: "Unified: length, bins & calendar on one step" },
  { key: "B", name: "Dates first, then exact prices" },
  { key: "C", name: "Express configurator (accordion)" },
];

export const isBookVariant = (value: unknown): value is BookVariant =>
  value === "A" || value === "B" || value === "C";

export type PlannerStage = "when" | "what";

export interface PlannerProps {
  values: BookingFormValues;
  errors: FieldErrors;
  now: Date;
  pickupDate: string;
  deliveryWindowOptions: string[];
  timingNotice: string;
  stage: PlannerStage;
  onStage: (stage: PlannerStage) => void;
  onField: <K extends keyof BookingFormValues>(
    field: K,
    value: BookingFormValues[K]
  ) => void;
  onContinue: () => void;
}

const lengthNote = (days: RentalDays) => {
  if (days === 7) {
    return "Short move";
  }
  if (days === 14) {
    return "Most popular";
  }
  if (days === 30) {
    return "2 days free";
  }
  return `+${formatCurrency(ADDON_PRICING.extraWeek * (days / 7 - 2))}`;
};

const perDay = (pkg: PackageKey, days: RentalDays) =>
  formatCurrency(getPackagePrice(pkg, days) / days);

const pickupFor = (values: BookingFormValues, days: RentalDays) =>
  formatReadableDate(addDaysToIsoDate(values.deliveryDate, days));

const DateErrors = ({
  errors,
  timingNotice,
}: Pick<PlannerProps, "errors" | "timingNotice">) => (
  <>
    {errors.deliveryDate && (
      <p className="field-error" style={{ marginTop: 8 }}>
        {errors.deliveryDate}
      </p>
    )}
    {timingNotice && <output className="field-hint">{timingNotice}</output>}
  </>
);

const WindowSelects = ({
  values,
  errors,
  deliveryWindowOptions,
  onField,
}: Pick<
  PlannerProps,
  "values" | "errors" | "deliveryWindowOptions" | "onField"
>) => (
  <div className="field-grid-2 proto-windows">
    <div className="field-group">
      <label htmlFor="delivery-window">Delivery time window</label>
      <select
        id="delivery-window"
        value={values.deliveryWindow}
        onChange={(e) => onField("deliveryWindow", e.target.value)}
      >
        {deliveryWindowOptions.map((w) => (
          <option key={w} value={w}>
            {w}
          </option>
        ))}
      </select>
      {errors.deliveryWindow && (
        <p className="field-error">{errors.deliveryWindow}</p>
      )}
    </div>
    <div className="field-group">
      <label htmlFor="pickup-window">Pickup time window</label>
      <select
        id="pickup-window"
        value={values.pickupWindow}
        onChange={(e) => onField("pickupWindow", e.target.value)}
      >
        {DELIVERY_WINDOWS.map((w) => (
          <option key={w} value={w}>
            {w}
          </option>
        ))}
      </select>
    </div>
  </div>
);

/** A: one step, top to bottom: length pills, packages priced for that length, calendar. */
export const VariantA = (props: PlannerProps) => {
  const { values, now, onField } = props;
  return (
    <div className="proto-a">
      <h3 className="proto-section-label">How long do you need the bins?</h3>
      <div className="proto-pills">
        {RENTAL_DAYS_OPTIONS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={values.rentalDays === d}
            className={`proto-pill${values.rentalDays === d ? " is-on" : ""}`}
            onClick={() => onField("rentalDays", d)}
          >
            <strong>{formatRentalLength(d)}</strong>
            <small>{lengthNote(d)}</small>
          </button>
        ))}
      </div>

      <h3 className="proto-section-label">
        Pick your bins{" "}
        <span>prices for {formatRentalLength(values.rentalDays)}</span>
      </h3>
      <div className="pkg-radio-list">
        {PACKAGE_ORDER.map((key) => {
          const pkg = MOVE_PACKAGES[key];
          const selected = values.pkg === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              className={`pkg-radio-row${selected ? " selected" : ""}`}
              onClick={() => onField("pkg", key)}
            >
              <span className="pkg-radio-dot" aria-hidden="true" />
              <span className="pkg-radio-copy">
                <span className="pkg-radio-title">{pkg.name}</span>
                <span className="pkg-radio-meta">
                  {formatPackagePickerMeta(pkg)}
                </span>
              </span>
              <span className="pkg-radio-price proto-price-stack">
                {formatCurrency(getPackagePrice(key, values.rentalDays))}
                <small>{formatRentalLength(values.rentalDays)}</small>
              </span>
            </button>
          );
        })}
      </div>

      <h3 className="proto-section-label">Pick your delivery day</h3>
      <RentalCalendar
        deliveryDate={values.deliveryDate}
        rentalDays={values.rentalDays}
        now={now}
        onSelectDeliveryDate={(iso) => onField("deliveryDate", iso)}
      />
      <DateErrors {...props} />
      <WindowSelects {...props} />
    </div>
  );
};

/** B: "When?" first (calendar + length with pickup dates), then every package priced for those dates. */
export const VariantB = (props: PlannerProps) => {
  const { values, now, pickupDate, stage, onStage, onField, onContinue } =
    props;
  if (stage === "when") {
    return (
      <div className="proto-b">
        <p className="proto-kicker">Step 1a · When are you moving?</p>
        <div className="proto-b-when">
          <div>
            <h3 className="proto-section-label">Delivery day</h3>
            <RentalCalendar
              deliveryDate={values.deliveryDate}
              rentalDays={values.rentalDays}
              now={now}
              onSelectDeliveryDate={(iso) => onField("deliveryDate", iso)}
            />
            <DateErrors {...props} />
          </div>
          <div>
            <h3 className="proto-section-label">Keep the bins until</h3>
            <div className="proto-b-lengths">
              {RENTAL_DAYS_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={values.rentalDays === d}
                  className={`proto-b-length${values.rentalDays === d ? " is-on" : ""}`}
                  onClick={() => onField("rentalDays", d)}
                >
                  <span>
                    <strong>{pickupFor(values, d)}</strong>
                    <small>{formatRentalLength(d)}</small>
                  </span>
                  <em>{lengthNote(d)}</em>
                </button>
              ))}
            </div>
          </div>
        </div>
        <WindowSelects {...props} />
        <button
          type="button"
          className="btn btn-primary btn-lg proto-wide-cta"
          onClick={onContinue}
        >
          See bin prices for these dates →
        </button>
      </div>
    );
  }
  return (
    <div className="proto-b">
      <p className="proto-kicker">Step 1b · How much are you moving?</p>
      <div className="proto-recap">
        <span>
          <strong>
            {formatReadableDate(values.deliveryDate)} →{" "}
            {formatReadableDate(pickupDate)}
          </strong>
          <small>
            {formatRentalLength(values.rentalDays)} · delivery{" "}
            {values.deliveryWindow}
          </small>
        </span>
        <button
          type="button"
          className="login-text-btn"
          onClick={() => onStage("when")}
        >
          Change dates
        </button>
      </div>
      <div className="proto-b-cards">
        {PACKAGE_ORDER.map((key) => {
          const pkg = MOVE_PACKAGES[key];
          const selected = values.pkg === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              className={`proto-b-card${selected ? " is-on" : ""}`}
              onClick={() => onField("pkg", key)}
            >
              <span className="proto-b-card-name">{pkg.name}</span>
              <span className="proto-b-card-size">{pkg.sizingLabel}</span>
              <span className="proto-b-card-meta">
                {formatPackagePickerMeta(pkg).split("\n")[0]}
              </span>
              <span className="proto-b-card-price">
                {formatCurrency(getPackagePrice(key, values.rentalDays))}
              </span>
              <span className="proto-b-card-note">
                total for your dates · {perDay(key, values.rentalDays)}/day
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="btn btn-primary btn-lg proto-wide-cta"
        onClick={onContinue}
      >
        Continue with {MOVE_PACKAGES[values.pkg].name} →
      </button>
    </div>
  );
};

type Section = 1 | 2 | 3 | 4;

/** C: one workspace; each choice collapses to a summary line and opens the next. */
export const VariantC = (props: PlannerProps) => {
  const { values, now, pickupDate, onField, onContinue } = props;
  const [open, setOpen] = useState<Section>(1);
  const [touched, setTouched] = useState<Set<Section>>(() => new Set());
  const done = (s: Section, next: Section) => {
    setTouched((prev) => new Set(prev).add(s));
    setOpen(next);
  };
  const lengthIndex = RENTAL_DAYS_OPTIONS.indexOf(values.rentalDays);
  const pkg = MOVE_PACKAGES[values.pkg];

  const header = (s: Section, title: string, summary: string) => (
    <button
      type="button"
      className="proto-c-head"
      aria-expanded={open === s}
      onClick={() => setOpen(s)}
    >
      <span className={`proto-c-num${touched.has(s) ? " is-done" : ""}`}>
        {touched.has(s) ? "✓" : s}
      </span>
      <span className="proto-c-title">{title}</span>
      <span className="proto-c-summary">{summary}</span>
      <span className="proto-c-edit">{open === s ? "" : "Edit"}</span>
    </button>
  );

  return (
    <div className="proto-c">
      <section className={`proto-c-sec${open === 1 ? " is-open" : ""}`}>
        {header(1, "Bins", `${pkg.name} · ${pkg.bins} bins`)}
        {open === 1 && (
          <div className="proto-c-body proto-c-tiles">
            {PACKAGE_ORDER.map((key) => {
              const p = MOVE_PACKAGES[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={values.pkg === key}
                  className={`proto-c-tile${values.pkg === key ? " is-on" : ""}`}
                  onClick={() => {
                    onField("pkg", key);
                    done(1, 2);
                  }}
                >
                  <strong>{p.name.replace(" Move", "")}</strong>
                  <span>{p.bins} bins</span>
                  <small>{p.sizingLabel.replace("Best for ", "")}</small>
                  <em>
                    {formatCurrency(getPackagePrice(key, values.rentalDays))}
                  </em>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className={`proto-c-sec${open === 2 ? " is-open" : ""}`}>
        {header(2, "Length", formatRentalLength(values.rentalDays))}
        {open === 2 && (
          <div className="proto-c-body">
            <input
              type="range"
              className="proto-c-range"
              min={0}
              max={RENTAL_DAYS_OPTIONS.length - 1}
              step={1}
              value={lengthIndex}
              aria-label="Rental length"
              aria-valuetext={formatRentalLength(values.rentalDays)}
              onChange={(e) =>
                onField(
                  "rentalDays",
                  RENTAL_DAYS_OPTIONS[Number(e.target.value)]
                )
              }
            />
            <div className="proto-c-ticks">
              {RENTAL_DAYS_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={values.rentalDays === d ? "is-on" : undefined}
                  onClick={() => onField("rentalDays", d)}
                >
                  {formatRentalLength(d)}
                </button>
              ))}
            </div>
            <p className="proto-c-readout">
              <strong>
                {formatCurrency(getPackagePrice(values.pkg, values.rentalDays))}
              </strong>{" "}
              for {formatRentalLength(values.rentalDays)} ·{" "}
              {lengthNote(values.rentalDays)}
            </p>
            <button
              type="button"
              className="btn btn-outline-clean"
              onClick={() => done(2, 3)}
            >
              Next: delivery day
            </button>
          </div>
        )}
      </section>

      <section className={`proto-c-sec${open === 3 ? " is-open" : ""}`}>
        {header(
          3,
          "Dates",
          `${formatReadableDate(values.deliveryDate)} → ${formatReadableDate(pickupDate)}`
        )}
        {open === 3 && (
          <div className="proto-c-body">
            <RentalCalendar
              deliveryDate={values.deliveryDate}
              rentalDays={values.rentalDays}
              now={now}
              onSelectDeliveryDate={(iso) => {
                onField("deliveryDate", iso);
                done(3, 4);
              }}
            />
            <DateErrors {...props} />
          </div>
        )}
      </section>

      <section className={`proto-c-sec${open === 4 ? " is-open" : ""}`}>
        {header(
          4,
          "Times",
          `Drop-off ${values.deliveryWindow} · pickup ${values.pickupWindow}`
        )}
        {open === 4 && (
          <div className="proto-c-body">
            <WindowSelects {...props} />
          </div>
        )}
      </section>

      <div className="proto-c-receipt">
        <div>
          <span>
            {pkg.name} · {formatRentalLength(values.rentalDays)}
          </span>
          <small>
            {formatReadableDate(values.deliveryDate)} →{" "}
            {formatReadableDate(pickupDate)}
          </small>
        </div>
        <strong>
          {formatCurrency(getPackagePrice(values.pkg, values.rentalDays))}
        </strong>
        <button type="button" className="btn btn-primary" onClick={onContinue}>
          Continue to details →
        </button>
      </div>
    </div>
  );
};

const VARIANTS = { A: VariantA, B: VariantB, C: VariantC };

export const BookPlanner = ({
  variant,
  ...props
}: PlannerProps & { variant: BookVariant }) => {
  const Variant = VARIANTS[variant];
  const { values, pickupDate, stage } = props;
  return (
    <>
      <Variant {...props} />
      {/* PROTOTYPE: live state so reviewers can see what each control changed. */}
      <p className="proto-state">
        Prototype state: {variant}
        {variant === "B" ? `/${stage}` : ""} · {values.pkg} ·{" "}
        {values.rentalDays} days · {values.deliveryDate} → {pickupDate} ·{" "}
        {values.deliveryWindow}
      </p>
    </>
  );
};
