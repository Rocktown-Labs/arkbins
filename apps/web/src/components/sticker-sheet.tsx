import { useMemo, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { getQrMatrix } from "../lib/qr";
import type { StickerSpec } from "../lib/stickers";
import {
  MAX_SHEET_STICKERS,
  STICKER_SHEET_DEFAULTS,
  chunk,
  clampCount,
  stickerRun,
  stickerUrl,
} from "../lib/stickers";
import { QrCameraScanner } from "./QrCameraScanner";

const GREEN = "#103F36";
const CREAM = "#FFF0D6";
const ORANGE = "#FF9868";
const BRICK = "#8B261C";
// Must match the 2 columns x 3 rows of `.sticker-page` in app.css (US Letter, 0.5in margins).
const PER_PAGE = 6;

// The brand's 3"×3" waterproof decal (public/assets/b1-qr-decal-BIN-042.svg), drawn in a
// 300-unit box with a live QR. The SVG is sized in inches so print and the stack demo are true size.
export const StickerDecal = ({
  sticker,
  origin,
  inches = 3,
}: {
  sticker: StickerSpec;
  origin?: string;
  inches?: number;
}) => {
  const url = stickerUrl(sticker.code, origin);
  const matrix = getQrMatrix(url, "Q");
  // White plate 168 units; leave a 2-module quiet zone inside it, plus the cream margin outside.
  const plate = 168;
  const module = plate / (matrix.size + 4);
  const band = sticker.kind === "donation" ? BRICK : GREEN;
  // The stack view's size slider re-renders every decal, so build each path once per QR.
  const path = useMemo(
    () =>
      matrix.data
        .flatMap((row, r) =>
          row.map((dark, c) =>
            dark
              ? `M${(66 + (c + 2) * module).toFixed(2)},${(76 + (r + 2) * module).toFixed(2)}h${module.toFixed(2)}v${module.toFixed(2)}h-${module.toFixed(2)}z`
              : ""
          )
        )
        .join(""),
    [matrix, module]
  );
  const clip = `decal-${sticker.code}`;
  return (
    <svg
      aria-label={`ArkBins sticker ${sticker.code}, QR code for ${url}`}
      className="sticker-decal"
      data-code={sticker.code}
      height={`${inches}in`}
      role="img"
      viewBox="0 0 300 300"
      width={`${inches}in`}
    >
      <defs>
        <clipPath id={clip}>
          <rect height="296" rx="22" width="296" x="2" y="2" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect fill={CREAM} height="300" width="300" />
        <rect fill={band} height="62" width="300" />
        <g transform="translate(36, 11) scale(0.40)">
          <rect
            fill={CREAM}
            height="64"
            rx="12"
            stroke={ORANGE}
            strokeWidth="6"
            transform="rotate(45 50 50)"
            width="64"
            x="18"
            y="18"
          />
          <rect fill={ORANGE} height="8" rx="2" width="44" x="28" y="34" />
          <path d="M 32 46 L 68 46 L 65 56 L 35 56 Z" fill={band} />
          <path d="M 34 60 L 66 60 L 63 70 L 37 70 Z" fill={band} />
        </g>
        <text
          fill={CREAM}
          fontFamily="'Barlow Condensed', 'Archivo Black', Arial, sans-serif"
          fontSize="34"
          fontWeight="900"
          letterSpacing="1.8"
          textAnchor="middle"
          x="172"
          y="42"
        >
          ARKBINS
        </text>
        <rect fill={ORANGE} height="4" width="300" y="62" />
        <rect
          fill="#FFFFFF"
          height={plate}
          rx="10"
          width={plate}
          x="66"
          y="76"
        />
        <path
          className="sticker-qr-modules"
          d={path}
          fill={GREEN}
          shapeRendering="crispEdges"
        />
        <text
          fill={ORANGE}
          fontFamily="'JetBrains Mono', monospace"
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="1.6"
          textAnchor="middle"
          transform="rotate(-90 34 160)"
          x="34"
          y="160"
        >
          {sticker.kind === "donation" ? "DONATION" : "27 GAL · HDX"}
        </text>
        <text
          fill={ORANGE}
          fontFamily="'JetBrains Mono', monospace"
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="1.6"
          textAnchor="middle"
          transform="rotate(90 266 160)"
          x="266"
          y="160"
        >
          SCAN TO TRACK
        </text>
        <rect
          fill={band}
          height="36"
          rx="7"
          stroke={ORANGE}
          strokeWidth="2"
          width="260"
          x="20"
          y="251"
        />
        <text
          fill={CREAM}
          fontFamily="'JetBrains Mono', monospace"
          fontSize="22"
          fontWeight="800"
          letterSpacing="3"
          textAnchor="middle"
          x="150"
          y="276"
        >
          {sticker.code}
        </text>
      </g>
      <rect
        fill="none"
        height="294"
        rx="20"
        stroke={band}
        strokeWidth="6"
        width="294"
        x="3"
        y="3"
      />
    </svg>
  );
};

export interface StickerSettings {
  count: number;
  don: number;
  start: string;
  target: "here" | "live";
}

const numberFrom = (value: unknown, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n)
    ? n
    : fallback;
};

// Parses the page's search params (?start=&count=&don=&target=here) on server and client alike.
export const stickerSettings = (
  search: Record<string, unknown>
): StickerSettings => ({
  count: clampCount(
    numberFrom(search.count, STICKER_SHEET_DEFAULTS.count),
    MAX_SHEET_STICKERS
  ),
  don: clampCount(
    numberFrom(search.don, STICKER_SHEET_DEFAULTS.don),
    MAX_SHEET_STICKERS
  ),
  start:
    typeof search.start === "string"
      ? search.start
      : STICKER_SHEET_DEFAULTS.start,
  target: search.target === "here" ? "here" : STICKER_SHEET_DEFAULTS.target,
});

// The page origin never changes while mounted; the server render has none (null) so hydration
// matches, then the client swaps in its own origin.
const noSubscribe = () => () => null;

// Sticker codes a scan resolves to, from any URL the QR encodes.
const scannedCode = (raw: string) => /(?:BIN|DON)-\d+/u.exec(raw)?.[0] ?? "";

export const StickerSheet = ({ initial }: { initial: StickerSettings }) => {
  const [settings, setSettings] = useState(initial);
  const [view, setView] = useState<"sheet" | "stack">("sheet");
  const [scale, setScale] = useState(40);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<string[]>([]);
  const stickers = useMemo(
    () => stickerRun({ ...settings, donations: settings.don }),
    [settings]
  );
  const here = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => null
  );
  const origin = settings.target === "here" && here ? here : undefined;
  const set = (patch: Partial<typeof settings>) =>
    setSettings((prev) => ({ ...prev, ...patch }));
  // Codes scanned before the settings changed no longer count toward this sheet.
  const onSheet = scanned.filter((code) =>
    stickers.some((sticker) => sticker.code === code)
  );
  // The stack demo has no decals to print, so printing always prints the sheet.
  const print = () => {
    flushSync(() => setView("sheet"));
    window.print();
  };
  const onScan = (raw: string) => {
    const code = scannedCode(raw);
    if (code) {
      setScanned((prev) => (prev.includes(code) ? prev : [...prev, code]));
    }
  };
  return (
    <section aria-label="Sticker sheet" className="sticker-sheet-page">
      <div className="sticker-controls">
        <h1>QR bin stickers</h1>
        <p>
          Real, scannable 3″ × 3″ decals. Print at 100% (Actual size, not Fit to
          page) on US Letter: six per sheet. On screen, check the ruler below
          measures one inch.
        </p>
        <div className="sticker-control-row">
          <label>
            First tote code
            <input
              value={settings.start}
              onChange={(event) => set({ start: event.target.value })}
            />
          </label>
          <label>
            Totes
            <input
              max={120}
              min={0}
              type="number"
              value={settings.count}
              onChange={(event) =>
                set({
                  count: clampCount(
                    Number(event.target.value),
                    MAX_SHEET_STICKERS
                  ),
                })
              }
            />
          </label>
          <label>
            Donation totes
            <input
              max={20}
              min={0}
              type="number"
              value={settings.don}
              onChange={(event) =>
                set({
                  don: clampCount(
                    Number(event.target.value),
                    MAX_SHEET_STICKERS
                  ),
                })
              }
            />
          </label>
          <label className="sticker-check">
            <input
              checked={settings.target === "here"}
              type="checkbox"
              onChange={(event) =>
                set({ target: event.target.checked ? "here" : "live" })
              }
            />
            QR opens this site (for testing a preview) instead of arkbins.com
          </label>
        </div>
        <div className="sticker-control-row">
          <button
            aria-pressed={view === "sheet"}
            type="button"
            onClick={() => setView("sheet")}
          >
            Print sheet
          </button>
          <button
            aria-pressed={view === "stack"}
            type="button"
            onClick={() => setView("stack")}
          >
            Stacked totes demo
          </button>
          <button className="btn btn-primary" type="button" onClick={print}>
            Print
          </button>
          <button type="button" onClick={() => setScanning((on) => !on)}>
            {scanning ? "Stop scan test" : "Scan test"}
          </button>
        </div>
        {view === "stack" && (
          <label className="sticker-scale">
            Sticker size on screen: {scale}% (shrink to mimic standing farther
            back)
            <input
              max={100}
              min={25}
              step={5}
              type="range"
              value={scale}
              onChange={(event) => setScale(Number(event.target.value))}
            />
          </label>
        )}
        <div aria-hidden="true" className="sticker-ruler">
          <span>1 inch</span>
        </div>
        <p className="sticker-target">
          QR target: {stickerUrl(stickers[0]?.code ?? "BIN-001", origin)}
        </p>
        {scanning && (
          <div className="sticker-scan-test">
            <QrCameraScanner
              autoStart
              compact
              cooldownMs={600}
              title="Scan test"
              onClose={() => setScanning(false)}
              onScan={onScan}
            />
            <output>
              Point at the stack; each new sticker is ticked off. Scanned{" "}
              {onSheet.length} of {stickers.length}:{" "}
              {onSheet.join(", ") || "none yet"}
            </output>
            <button type="button" onClick={() => setScanned([])}>
              Reset
            </button>
          </div>
        )}
      </div>
      {view === "sheet" ? (
        <div className="sticker-pages">
          {chunk(stickers, PER_PAGE).map((page) => (
            <div className="sticker-page" key={page[0]?.code}>
              {page.map((sticker) => (
                <StickerDecal
                  key={sticker.code}
                  origin={origin}
                  sticker={sticker}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="tote-stack">
          {chunk(stickers, 3).map((column) => (
            <div className="tote-column" key={column[0]?.code}>
              {column.map((sticker, i) => (
                <div
                  className={`tote-end${sticker.kind === "donation" ? " is-donation" : ""}`}
                  key={sticker.code}
                  style={{
                    // A 27-gal tote end is ~19in x 11in; keep it in proportion to the sticker.
                    padding: `${(1.2 * scale) / 100}in ${(2.6 * scale) / 100}in`,
                    transform: `rotate(${(i % 2 ? -1 : 1) * (1 + (i % 3))}deg)`,
                  }}
                >
                  <StickerDecal
                    inches={(3 * scale) / 100}
                    origin={origin}
                    sticker={sticker}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
