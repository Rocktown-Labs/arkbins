import { useEffect, useState } from "react";

import { cityState, isOutOfStateCity } from "../lib/address-format";

interface Choice {
  street: string;
  city: string;
  zip: string;
  unit?: string;
}
interface AddressAutocompleteInputProps {
  prefix: "delivery" | "pickup";
  streetLabel: string;
  streetPlaceholder: string;
  street: string;
  unit: string;
  city: string;
  zip: string;
  verified: boolean;
  streetError?: string;
  cityError?: string;
  zipError?: string;
  onChange: (patch: {
    street?: string;
    unit?: string;
    city?: string;
    zip?: string;
    verified?: boolean;
  }) => void;
}

export const AddressAutocompleteInput = (p: AddressAutocompleteInputProps) => {
  const [items, setItems] = useState<Choice[]>([]);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const [searchFailed, setSearchFailed] = useState(false);
  const { street, verified, prefix } = p;
  useEffect(() => {
    if (verified || street.trim().length < 3) {
      return;
    }
    const controller = new AbortController();
    const search = async () => {
      try {
        const r = await fetch(
          `${
            import.meta.env.VITE_SERVER_URL || "http://localhost:3000"
          }/api/address-search`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: street }),
            signal: controller.signal,
          }
        );
        if (!r.ok) {
          if (!controller.signal.aborted) {
            setItems([]);
            setSearchFailed(true);
            setNotice("Couldn’t load address suggestions.");
          }
          return;
        }
        const result: Choice[] = await r.json();
        if (!controller.signal.aborted) {
          setItems(result);
          setSearchFailed(false);
          setNotice(
            result.length
              ? ""
              : "No matching address found. Try adding your city or ZIP."
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setItems([]);
          setSearchFailed(true);
          setNotice("Couldn’t load address suggestions.");
        }
      }
    };
    const timer = setTimeout(
      () => {
        void search();
      },
      retry ? 150 : 200
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [street, verified, retry]);
  const outOfState = isOutOfStateCity(p.city);
  const error = p.streetError || p.cityError || p.zipError;
  return (
    <div className="route-fields">
      <div className="field-group">
        <label htmlFor={`${prefix}-street`}>
          {p.streetLabel}{" "}
          <span className="req-star" aria-hidden="true">
            *
          </span>
        </label>
        <input
          autoComplete="off"
          id={`${prefix}-street`}
          placeholder={p.streetPlaceholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${prefix}-address-error` : undefined}
          aria-required="true"
          value={street}
          onChange={(e) => {
            setItems([]);
            setNotice("");
            setSearchFailed(false);
            p.onChange({
              street: e.target.value,
              unit: "",
              city: "",
              zip: "",
              verified: false,
            });
          }}
        />
      </div>
      <div className="route-options" aria-live="polite">
        {verified && (
          <output className={`route-verified${outOfState ? " is-oos" : ""}`}>
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden="true"
            >
              <path d="M3 8.5 6.5 12 13 4.5" />
            </svg>
            <span>
              {cityState(p.city)} {p.zip}
            </span>
            <small>{outOfState ? "Verified · Out of state" : "Verified"}</small>
          </output>
        )}
        {!verified &&
          items.map((a) => (
            <button
              type="button"
              className="route-option"
              key={a.street + a.city + a.zip + (a.unit ?? "")}
              onClick={() => {
                setNotice("");
                setSearchFailed(false);
                setItems([]);
                // A saved address keeps its unit when re-verifying the exact same
                // address; a different suggestion never inherits the old unit.
                const sameAddress =
                  p.street.trim().toLowerCase() ===
                    a.street.trim().toLowerCase() &&
                  cityState(p.city) === cityState(a.city) &&
                  p.zip === a.zip;
                p.onChange({
                  street: a.street,
                  unit: a.unit ?? (sameAddress ? p.unit : ""),
                  city: a.city,
                  zip: a.zip,
                  verified: true,
                });
              }}
            >
              <strong>{a.street}</strong>
              <span>
                {cityState(a.city)} {a.zip}
              </span>
            </button>
          ))}
        {searchFailed && (
          <div className="route-err-banner">
            <output
              id={error ? `${prefix}-address-error` : undefined}
              className="route-err"
            >
              Couldn’t load address suggestions.
            </output>
            <button
              type="button"
              className="route-retry"
              onClick={() => {
                setSearchFailed(false);
                setNotice("");
                setRetry((x) => x + 1);
              }}
            >
              Try again
            </button>
          </div>
        )}
        {!searchFailed && error && (
          <output id={`${prefix}-address-error`} className="route-err">
            {error}
          </output>
        )}
        {!searchFailed && !error && notice && (
          <output className="route-hint">{notice}</output>
        )}
      </div>
      {verified && (
        <div className="field-group route-unit">
          <label htmlFor={`${prefix}-unit`}>
            Apt / unit <span className="muted-inline">(optional)</span>
          </label>
          <input
            maxLength={32}
            id={`${prefix}-unit`}
            value={p.unit}
            onChange={(e) => p.onChange({ unit: e.target.value })}
            placeholder="Optional, e.g. Apt 4B"
          />
        </div>
      )}
    </div>
  );
};
