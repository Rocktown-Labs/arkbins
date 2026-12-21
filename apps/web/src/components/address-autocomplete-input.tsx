import { useEffect, useState } from "react";

interface Choice {
  street: string;
  city: string;
  zip: string;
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
  const { street, verified, prefix } = p;
  useEffect(() => {
    if (verified || street.trim().length < 4) {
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
          setNotice("Address search unavailable. Try again.");
          return;
        }
        const result: Choice[] = await r.json();
        if (!controller.signal.aborted) {
          setItems(result);
          setNotice(
            result.length ? "" : "Include your street number and city or ZIP."
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setNotice("Address search is unavailable. Please try again.");
        }
      }
    };
    const timer = setTimeout(
      () => {
        void search();
      },
      retry ? 200 : 300
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [street, verified, retry]);
  return (
    <div className="route-fields">
      <div className="field-group">
        <label htmlFor={`${prefix}-street`}>{p.streetLabel} *</label>
        <input
          autoComplete="off"
          id={`${prefix}-street`}
          placeholder={p.streetPlaceholder}
          value={street}
          onChange={(e) => {
            setItems([]);
            setNotice("");
            p.onChange({
              street: e.target.value,
              city: "",
              zip: "",
              verified: false,
            });
          }}
        />
      </div>
      <div className="field-group">
        <label htmlFor={`${prefix}-unit`}>Apt / unit</label>
        <input
          maxLength={32}
          id={`${prefix}-unit`}
          value={p.unit}
          onChange={(e) => p.onChange({ unit: e.target.value })}
          placeholder="Optional"
        />
      </div>
      <div className="route-options" aria-live="polite">
        {verified && (
          <span>
            {p.city.includes(",") ? p.city : `${p.city}, AR`} {p.zip}
          </span>
        )}
        {!verified &&
          items.map((a) => (
            <button
              type="button"
              key={a.street + a.city + a.zip}
              onClick={() => {
                setNotice("");
                p.onChange({ ...a, verified: true });
              }}
            >
              {a.street}, {a.city.includes(",") ? a.city : `${a.city}, AR`}{" "}
              {a.zip}
            </button>
          ))}
        <output>{notice || p.streetError || p.cityError || p.zipError}</output>
        {notice.includes("unavailable") && (
          <button type="button" onClick={() => setRetry((x) => x + 1)}>
            Retry search
          </button>
        )}
      </div>
    </div>
  );
};
