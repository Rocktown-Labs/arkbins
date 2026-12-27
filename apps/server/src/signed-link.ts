// Short HMAC tokens for links in emails (review page, pay a charge). The token
// proves the link came from us without a sign-in. It is keyed by the auth
// secret and a purpose, so a review token cannot pay a charge or the reverse.
const encoder = new TextEncoder();
const TOKEN_BYTES = 16;

export type LinkPurpose = "review" | "charge";

const hmac = async (secret: string, message: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    // Trimmed here so signing and checking always use the same key.
    encoder.encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(message))
  );
};

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export const linkToken = async (
  secret: string,
  purpose: LinkPurpose,
  id: string
) => {
  const mac = await hmac(secret, `${purpose}:${id}`);
  return hex(mac.slice(0, TOKEN_BYTES));
};

// Compares every character so the time taken does not hint at a match.
export const linkTokenValid = async (
  secret: string,
  purpose: LinkPurpose,
  id: string,
  token: string
) => {
  const expected = await linkToken(secret, purpose, id);
  if (token.length !== expected.length) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) {
    diff += expected.codePointAt(index) === token.codePointAt(index) ? 0 : 1;
  }
  return diff === 0;
};
