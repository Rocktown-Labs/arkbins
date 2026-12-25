import { describe, expect, test } from "bun:test";

import {
  hasScrolledToBottom,
  isAgreementSigned,
  signatureError,
} from "./agreement";

describe("hasScrolledToBottom", () => {
  test("waits until the reader reaches the end", () => {
    expect(hasScrolledToBottom(0, 500, 1400)).toBe(false);
    expect(hasScrolledToBottom(870, 500, 1400)).toBe(false);
    expect(hasScrolledToBottom(880, 500, 1400)).toBe(true);
    expect(hasScrolledToBottom(900, 500, 1400)).toBe(true);
  });

  test("a short agreement counts as read", () => {
    expect(hasScrolledToBottom(0, 600, 610)).toBe(true);
    expect(hasScrolledToBottom(0, 600, 300)).toBe(true);
  });

  test("not yet measured is never read", () => {
    expect(hasScrolledToBottom(0, 0, 1400)).toBe(false);
    expect(hasScrolledToBottom(0, 500, 0)).toBe(false);
  });
});

describe("isAgreementSigned", () => {
  const signed = {
    acceptedPolicy: true,
    eSignature: "  alex   carter ",
    fullName: "Alex Carter",
  };

  test("matches the full name ignoring case and spacing", () => {
    expect(isAgreementSigned(signed)).toBe(true);
  });

  test("needs consent", () => {
    expect(isAgreementSigned({ ...signed, acceptedPolicy: false })).toBe(false);
  });

  test("needs a signature", () => {
    expect(isAgreementSigned({ ...signed, eSignature: "  " })).toBe(false);
  });

  test("a changed name needs a new signature", () => {
    expect(
      isAgreementSigned({ ...signed, fullName: "Alex Carter-Jones" })
    ).toBe(false);
  });
});

describe("signatureError", () => {
  test("asks for a signature when blank", () => {
    expect(signatureError("  ", "Alex Carter")).toBe(
      "Type your full name to sign."
    );
  });

  test("names the expected full name on a mismatch", () => {
    expect(signatureError("Alex", "Alex Carter")).toBe(
      "Signature must match your full name (Alex Carter)."
    );
  });

  test("accepts a match ignoring case and spacing", () => {
    expect(signatureError(" alex  carter ", "Alex Carter")).toBe("");
  });

  test("does not print an empty name when the full name is blank", () => {
    expect(signatureError("Alex Carter", "")).toBe("");
    expect(
      isAgreementSigned({
        acceptedPolicy: true,
        eSignature: "Alex Carter",
        fullName: "",
      })
    ).toBe(false);
  });
});
