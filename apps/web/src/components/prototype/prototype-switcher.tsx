// PROTOTYPE: throwaway variant switcher for UI prototypes. Never shown on production.
import { useEffect } from "react";

export interface PrototypeVariant<K extends string> {
  key: K;
  name: string;
}

interface PrototypeSwitcherProps<K extends string> {
  variants: PrototypeVariant<K>[];
  current: K;
  onChange: (key: K) => void;
  /** Live state of the prototype, so a reviewer sees what changed. */
  state?: string;
}

export const isPrototypeStage = () =>
  import.meta.env.VITE_ARKBINS_STAGE !== "production";

const isTyping = (el: Element | null) =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLElement && el.isContentEditable);

export const PrototypeSwitcher = <K extends string>({
  variants,
  current,
  onChange,
  state,
}: PrototypeSwitcherProps<K>) => {
  const index = Math.max(
    0,
    variants.findIndex((v) => v.key === current)
  );
  const go = (step: number) => {
    const next = variants[(index + step + variants.length) % variants.length];
    onChange(next.key);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      if (isTyping(document.activeElement)) {
        return;
      }
      event.preventDefault();
      const step = event.key === "ArrowLeft" ? -1 : 1;
      const next = variants[(index + step + variants.length) % variants.length];
      onChange(next.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, onChange, variants]);

  if (!isPrototypeStage()) {
    return null;
  }
  const active = variants[index];
  return (
    <div
      className="proto-switcher"
      role="toolbar"
      aria-label="Prototype variants"
    >
      <button
        type="button"
        className="proto-switcher-arrow"
        aria-label="Previous variant"
        onClick={() => go(-1)}
      >
        ←
      </button>
      <div className="proto-switcher-label">
        <strong>
          {variants.map((v) => v.key).join(" / ")}: {active.key}
        </strong>
        <span>{active.name}</span>
        {state && <small>{state}</small>}
      </div>
      <button
        type="button"
        className="proto-switcher-arrow"
        aria-label="Next variant"
        onClick={() => go(1)}
      >
        →
      </button>
    </div>
  );
};
