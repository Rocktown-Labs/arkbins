import { afterEach, describe, expect, test } from "bun:test";

import {
  renderDamageChargeEmail,
  renderDeliveryReminderEmail,
  renderMagicLinkEmail,
  renderOrderConfirmationEmail,
  renderPickupNoticeEmail,
  renderRefundReceiptEmail,
  renderReviewRequestEmail,
} from "@arkbins/emails";

import {
  resolveEmailProvider,
  sendDeliveryReminderEmail,
  sendEmail,
  sendMagicLinkEmail,
  sendOrderConfirmationEmail,
  sendPickupNoticeEmail,
} from "../src/email";

const originalFetch = globalThis.fetch;
const originalInfo = console.info;
const originalError = console.error;

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.info = originalInfo;
  console.error = originalError;
});

const ctx = { origin: "https://pr-41.arkbins.com" };

describe("transactional email templates", () => {
  test("renders magic-link, confirmation, delivery reminder, pickup and refund", async () => {
    const magic = await renderMagicLinkEmail(
      {
        email: "guest@example.com",
        url: "https://example.com/magic?token=abc",
      },
      ctx
    );
    expect(magic.subject).toContain("sign-in");
    expect(magic.text).toContain("https://example.com/magic?token=abc");
    expect(magic.html).toContain("https://example.com/magic?token=abc");
    expect(magic.text).toContain("15 minutes");

    const confirmation = await renderOrderConfirmationEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_12345678",
        kitName: "Apartment Move",
        startDate: "2026-12-22",
        endDate: "2027-01-05",
        deliveryAddress: "100 Demo Lane",
        deliveryWindow: "10-12",
        totalCents: 37_910,
      },
      ctx
    );
    expect(confirmation.subject).toContain("confirmed");
    expect(confirmation.text).toContain("#ord_1234");
    expect(confirmation.text).toContain("$379.10");
    expect(confirmation.text).toContain("https://pr-41.arkbins.com/dashboard");
    expect(confirmation.html).toContain(
      'href="https://pr-41.arkbins.com/dashboard"'
    );

    const extended = await renderOrderConfirmationEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        kitName: "Apartment Move",
        startDate: "2026-12-22",
        endDate: "2027-01-12",
        deliveryAddress: "100 Demo Lane",
        variant: "extended",
        totalCents: 37_910,
        extension: {
          weeks: 1,
          weekCents: 4999,
          subtotalCents: 4999,
          taxCents: 412,
          totalCents: 5411,
        },
      },
      ctx
    );
    expect(extended.subject).toContain("extended");
    expect(extended.text).toContain("Extension: 1 extra week at $49.99");
    expect(extended.text).toContain("Tax: $4.12");
    expect(extended.text).toContain("Charged: $54.11");
    expect(extended.text).toContain("New pickup: Tue, Jan 12, 2027");
    // The original booking total is not this charge.
    expect(extended.text).not.toContain("$379.10");

    const delivery = await renderDeliveryReminderEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        startDate: "2026-12-22",
        deliveryWindow: "10-12",
        deliveryAddress: "100 Demo Lane",
      },
      ctx
    );
    expect(delivery.subject).toContain("arrive tomorrow");
    expect(delivery.text).toContain("10 AM to noon");

    const pickup = await renderPickupNoticeEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        pickupDate: "2027-01-05",
        pickupAddress: "100 Demo Lane",
        overdue: true,
        daysOverdue: 2,
      },
      ctx
    );
    expect(pickup.subject).toContain("overdue");
    expect(pickup.text).toContain("2 days overdue");

    const refund = await renderRefundReceiptEmail(
      { email: "guest@example.com", orderId: "ord_123" },
      ctx
    );
    expect(refund.subject).toContain("refund");
  });

  test("brands every email with the logo, wordmark and support links", async () => {
    const mail = await renderPickupNoticeEmail(
      {
        email: "guest@example.com",
        customerName: "Guest <b>",
        orderId: "ord_123",
        pickupDate: "2027-01-05",
        pickupAddress: "100 <script>alert(1)</script> Lane",
        overdue: false,
        daysOverdue: 0,
      },
      ctx
    );
    expect(mail.html).toContain(
      "https://pr-41.arkbins.com/assets/email/arkbins-mark.png"
    );
    expect(mail.html).toContain(
      "https://pr-41.arkbins.com/assets/email/arkbins-wordmark.png"
    );
    expect(mail.html).toContain("mailto:hello@arkbins.com");
    expect(mail.html).toContain("https://pr-41.arkbins.com/terms");
    expect(mail.html).not.toContain("<script>");
  });
});

describe("pluggable email adapter", () => {
  test("falls back to structured logs without leaking secrets or tokens", async () => {
    const lines: string[] = [];
    console.info = (line?: unknown) => {
      lines.push(String(line));
    };
    const result = await sendMagicLinkEmail(
      {},
      {
        email: "guest@example.com",
        url: "https://example.com/magic?token=super-secret-token",
      }
    );
    expect(result).toEqual({ delivered: false, provider: "log" });
    expect(resolveEmailProvider({})).toBe("log");
    const joined = lines.join("\n");
    expect(joined).toContain("email.fallback");
    expect(joined).not.toContain("super-secret-token");
    expect(joined).not.toContain("RESEND_API_KEY=");
  });

  test("posts the Resend payload when Resend is configured", async () => {
    let posted: {
      url: string;
      authorization: string | null;
      body: Record<string, unknown>;
    } | null = null;
    globalThis.fetch = ((input, init) => {
      posted = {
        url: String(input),
        authorization: new Headers(init?.headers).get("Authorization"),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      };
      return Promise.resolve(new Response("{}", { status: 200 }));
    }) as typeof fetch;
    const result = await sendOrderConfirmationEmail(
      {
        EMAIL_PROVIDER: "resend",
        RESEND_API_KEY: "re_test_key",
        RESEND_FROM_EMAIL: "ArkBins <noreply@arkbins.test>",
      },
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        kitName: "Apartment Move",
        startDate: "2026-12-22",
        endDate: "2027-01-05",
        deliveryAddress: "100 Demo Lane",
      }
    );
    expect(result).toEqual({ delivered: true, provider: "resend" });
    expect(posted?.url).toBe("https://api.resend.com/emails");
    expect(posted?.authorization).toBe("Bearer re_test_key");
    expect(posted?.body).toMatchObject({
      from: "ArkBins <noreply@arkbins.test>",
      to: ["guest@example.com"],
      subject: "Your ArkBins rental is confirmed",
    });
  });

  test("posts the Cloudflare Email Sending REST payload", async () => {
    let posted: {
      url: string;
      authorization: string | null;
      body: Record<string, unknown>;
    } | null = null;
    globalThis.fetch = ((input, init) => {
      posted = {
        url: String(input),
        authorization: new Headers(init?.headers).get("Authorization"),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      };
      return Promise.resolve(new Response("{}", { status: 200 }));
    }) as typeof fetch;
    const result = await sendDeliveryReminderEmail(
      {
        EMAIL_PROVIDER: "cloudflare",
        EMAIL_API_KEY: "cf_email_token",
        EMAIL_FROM: "ArkBins <noreply@arkbins.test>",
        CLOUDFLARE_ACCOUNT_ID: "acct_123",
      },
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        startDate: "2026-12-22",
        deliveryWindow: "10-12",
        deliveryAddress: "100 Demo Lane",
      }
    );
    expect(result).toEqual({ delivered: true, provider: "cloudflare" });
    expect(posted?.url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct_123/email/sending/send"
    );
    expect(posted?.authorization).toBe("Bearer cf_email_token");
    expect(posted?.body).toMatchObject({
      from: { address: "noreply@arkbins.test", name: "ArkBins" },
      to: "guest@example.com",
      subject: "Your ArkBins totes arrive tomorrow",
    });
  });

  test("sends through the Cloudflare EMAIL binding when present", async () => {
    const sent: Record<string, unknown>[] = [];
    const result = await sendPickupNoticeEmail(
      {
        EMAIL_PROVIDER: "cloudflare",
        EMAIL_FROM: "noreply@arkbins.test",
        EMAIL: {
          send: (message) => {
            sent.push(message as Record<string, unknown>);
            return Promise.resolve({ messageId: "msg_1" });
          },
        },
      },
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        pickupDate: "2027-01-05",
        pickupAddress: "100 Demo Lane",
        overdue: false,
        daysOverdue: 0,
      }
    );
    expect(result).toEqual({ delivered: true, provider: "cloudflare" });
    expect(sent[0]).toMatchObject({
      from: "noreply@arkbins.test",
      to: "guest@example.com",
      subject: "ArkBins pickup is today",
    });
  });

  test("formats named EMAIL_FROM as an EmailAddress object for the Cloudflare EMAIL binding", async () => {
    const sent: Record<string, unknown>[] = [];
    const result = await sendPickupNoticeEmail(
      {
        EMAIL_PROVIDER: "cloudflare",
        EMAIL_FROM: "ArkBins <hello@notify.arkbins.com>",
        EMAIL: {
          send: (message) => {
            sent.push(message as Record<string, unknown>);
            return Promise.resolve({ messageId: "msg_2" });
          },
        },
      },
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        pickupDate: "2027-01-05",
        pickupAddress: "100 Demo Lane",
        overdue: false,
        daysOverdue: 0,
      }
    );
    expect(result).toEqual({ delivered: true, provider: "cloudflare" });
    expect(sent[0]).toMatchObject({
      from: { email: "hello@notify.arkbins.com", name: "ArkBins" },
      to: "guest@example.com",
      subject: "ArkBins pickup is today",
    });
  });

  test("isolates provider outages from order fulfillment", async () => {
    globalThis.fetch = (() =>
      Promise.reject(new Error("offline"))) as typeof fetch;
    expect(
      await sendEmail(
        { RESEND_API_KEY: "re_test" },
        { to: "guest@example.com", subject: "Test", text: "Test" }
      )
    ).toEqual({ delivered: false, provider: "resend" });
  });
  test("keeps PR #8 Resend env vars working without EMAIL_PROVIDER", async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response("{}", { status: 200 }))) as typeof fetch;
    const result = await sendEmail(
      { RESEND_API_KEY: "re_compat_key" },
      {
        to: "guest@example.com",
        subject: "Compat",
        text: "Hello",
      }
    );
    expect(result.provider).toBe("resend");
    expect(resolveEmailProvider({ RESEND_API_KEY: "re_compat_key" })).toBe(
      "resend"
    );
  });
});

describe("review and damage charge emails", () => {
  test("review stars open the signed review page, or an email without a token", async () => {
    const signed = await renderReviewRequestEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_123",
        reviewToken: "tok_abc",
      },
      ctx
    );
    expect(signed.html).toContain(
      "https://pr-41.arkbins.com/review?order=ord_123&amp;t=tok_abc&amp;rating=5"
    );
    expect(signed.text).toContain(
      "https://pr-41.arkbins.com/review?order=ord_123&t=tok_abc"
    );
    const unsigned = await renderReviewRequestEmail(
      { email: "guest@example.com", customerName: "Guest", orderId: "ord_123" },
      ctx
    );
    expect(unsigned.html).toContain("mailto:hello@arkbins.com");
    expect(unsigned.html).not.toContain("/review?");
  });

  test("damage charge shows the item, amount and pay link", async () => {
    const mail = await renderDamageChargeEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_1234567",
        kind: "damage",
        binCode: "AB-0142",
        description: "Cracked side wall.",
        amountCents: 2500,
        payUrl: "https://pr-41.arkbins.com/api/charges/pay/chg_1?t=tok",
      },
      ctx
    );
    expect(mail.subject).toBe("We found damage on a returned tote");
    expect(mail.text).toContain("Item: Tote AB-0142");
    expect(mail.text).toContain("What we found: Cracked side wall.");
    expect(mail.text).toContain("Amount: $25.00 plus tax");
    expect(mail.text).toContain(
      "Pay securely: https://pr-41.arkbins.com/api/charges/pay/chg_1?t=tok"
    );
    expect(mail.html).toContain("Think this is wrong?");
    const missing = await renderDamageChargeEmail(
      {
        email: "guest@example.com",
        customerName: "Guest",
        orderId: "ord_1234567",
        kind: "missing",
        description: "Not in the stack at pickup.",
        amountCents: 3500,
        payUrl: "https://pr-41.arkbins.com/api/charges/pay/chg_2?t=tok",
      },
      ctx
    );
    expect(missing.subject).toContain("missing");
    expect(missing.text).toContain("Missing: Not in the stack at pickup.");
  });
});
