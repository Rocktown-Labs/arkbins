// Pure helper shared by the API, the web app's tests and server tests: no runtime imports.
// Accepts a printed code in any case, with or without the dash or leading zeros, or the sticker
// URL (https://arkbins.com/q/BIN-004?ref=qr). Returns the canonical BIN-004 / DON-04, or null.
export const canonicalBinCode = (raw: string) => {
  const path = raw.trim().split(/[?#]/u)[0] ?? "";
  const tail = path.split("/").findLast(Boolean) ?? "";
  const match = /^(?<kind>BIN|DON)-?(?<digits>\d{1,3})$/iu.exec(tail.trim());
  if (!match) {
    return null;
  }
  const kind = (match.groups?.kind ?? "").toUpperCase();
  const n = Number(match.groups?.digits);
  const max = kind === "BIN" ? 999 : 99;
  if (n < 1 || n > max) {
    return null;
  }
  return `${kind}-${String(n).padStart(kind === "BIN" ? 3 : 2, "0")}`;
};
