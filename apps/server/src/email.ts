// Pluggable transactional email. Resend or Cloudflare Email Sending is used
// when configured. Preview and local runs without credentials log a delivery
// skip and never log secrets, tokens, or magic-link URLs.

import {
  renderDamageChargeEmail,
  renderDeliveryReminderEmail,
  renderMagicLinkEmail,
  renderOrderConfirmationEmail,
  renderPickupNoticeEmail,
  renderRefundReceiptEmail,
  renderReturnProcessedEmail,
  renderReviewRequestEmail,
  renderTotesDeliveredEmail,
} from "@arkbins/emails";
import type {
  DamageChargeEmailInput,
  DeliveryReminderEmailInput,
  EmailContext,
  MagicLinkEmailInput,
  OrderConfirmationEmailInput,
  PickupNoticeEmailInput,
  RefundReceiptEmailInput,
  RenderedEmail,
  ReturnProcessedEmailInput,
  ReviewRequestEmailInput,
  TotesDeliveredEmailInput,
} from "@arkbins/emails";
import type { D1Database } from "@cloudflare/workers-types";

export type EmailProviderName = "resend" | "cloudflare" | "log";

export interface EmailBinding {
  send: (message: {
    from: string | { email: string; name: string };
    to: string | string[];
    subject: string;
    html?: string;
    text?: string;
  }) => Promise<{ messageId?: string } | undefined>;
}

export interface EmailEnv {
  ARKBINS_STAGE?: string;
  // Test stages keep a copy of each email here (migration 022).
  DB?: D1Database;
  EMAIL_PROVIDER?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  EMAIL?: EmailBinding;
  // Web origin used for links and brand images inside emails.
  ORIGIN?: string;
}

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  delivered: boolean;
  provider: EmailProviderName;
}

const FROM_FALLBACK = "ArkBins <noreply@arkbins.example>";
const RESEND_ENDPOINT = "https://api.resend.com/emails";

const redact = (value: string) =>
  value
    .replaceAll(/re_[A-Za-z0-9]+/gu, "[redacted]")
    .replaceAll(/Bearer\s+\S+/giu, "Bearer [redacted]");

const trim = (value: string | undefined) => value?.trim() ?? "";

export const emailFromAddress = (env: EmailEnv) =>
  trim(env.EMAIL_FROM) || trim(env.RESEND_FROM_EMAIL) || FROM_FALLBACK;

const NAMED_ADDRESS =
  /^(?:"([^"]+)"|([^<>"]+))\s*<\s*([^<>\s@]+@[^<>\s@]+)\s*>$/u;
const BARE_BRACKETS = /^<\s*([^<>\s@]+@[^<>\s@]+)\s*>$/u;

export const parseMailbox = (
  raw: string
): { email: string; name?: string } => {
  const trimmed = raw.trim();
  const named = NAMED_ADDRESS.exec(trimmed);
  if (named) {
    const name = (named[1] ?? named[2] ?? "").trim();
    const email = (named[3] ?? "").trim();
    return name ? { email, name } : { email };
  }
  const bare = BARE_BRACKETS.exec(trimmed);
  if (bare?.[1]) {
    return { email: bare[1].trim() };
  }
  return { email: trimmed };
};

export const cloudflareBindingFrom = (
  env: EmailEnv
): string | { email: string; name: string } => {
  const parsed = parseMailbox(emailFromAddress(env));
  return parsed.name ? { email: parsed.email, name: parsed.name } : parsed.email;
};

export const cloudflareRestFrom = (
  env: EmailEnv
): string | { address: string; name: string } => {
  const parsed = parseMailbox(emailFromAddress(env));
  return parsed.name
    ? { address: parsed.email, name: parsed.name }
    : parsed.email;
};

const resendApiKey = (env: EmailEnv) =>
  trim(env.EMAIL_API_KEY) || trim(env.RESEND_API_KEY);

const cloudflareApiKey = (env: EmailEnv) => trim(env.EMAIL_API_KEY);

const requestedProvider = (env: EmailEnv) =>
  trim(env.EMAIL_PROVIDER).toLowerCase();

const cloudflareBindingReady = (env: EmailEnv) =>
  typeof env.EMAIL?.send === "function";

const cloudflareRestReady = (env: EmailEnv) =>
  Boolean(cloudflareApiKey(env) && trim(env.CLOUDFLARE_ACCOUNT_ID));

export const resolveEmailProvider = (env: EmailEnv): EmailProviderName => {
  const requested = requestedProvider(env);
  if (requested === "cloudflare") {
    return cloudflareBindingReady(env) || cloudflareRestReady(env)
      ? "cloudflare"
      : "log";
  }
  if (requested === "resend") {
    return resendApiKey(env) ? "resend" : "log";
  }
  if (trim(env.RESEND_API_KEY) || trim(env.EMAIL_API_KEY)) {
    return "resend";
  }
  return "log";
};

const logFallback = (message: OutboundEmail, reason: string): EmailResult => {
  console.info(
    JSON.stringify({
      event: "email.fallback",
      provider: "log",
      reason,
      toDomain: message.to.split("@")[1] ?? "unknown",
      subject: message.subject,
    })
  );
  return { delivered: false, provider: "log" };
};

const logFailure = (
  provider: Exclude<EmailProviderName, "log">,
  status: number,
  detail: string
) => {
  console.error(
    JSON.stringify({
      event: "email.failed",
      provider,
      status,
      detail: redact(detail),
    })
  );
};

const sendWithResend = async (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const apiKey = resendApiKey(env);
  const from = emailFromAddress(env);
  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html ?? `<p>${message.text}</p>`,
    }),
  });
  if (!response.ok) {
    logFailure("resend", response.status, await response.text());
    return { delivered: false, provider: "resend" };
  }
  return { delivered: true, provider: "resend" };
};

const sendWithCloudflareBinding = async (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const binding = env.EMAIL;
  if (!binding) {
    return logFallback(message, "EMAIL binding unset");
  }
  try {
    await binding.send({
      from: cloudflareBindingFrom(env),
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html ?? `<p>${message.text}</p>`,
    });
    return { delivered: true, provider: "cloudflare" };
  } catch (error) {
    logFailure(
      "cloudflare",
      0,
      error instanceof Error ? error.message : "binding send failed"
    );
    return { delivered: false, provider: "cloudflare" };
  }
};

const sendWithCloudflareRest = async (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const accountId = trim(env.CLOUDFLARE_ACCOUNT_ID);
  const apiKey = cloudflareApiKey(env);
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`,
    {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: cloudflareRestFrom(env),
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html ?? `<p>${message.text}</p>`,
      }),
    }
  );
  if (!response.ok) {
    logFailure("cloudflare", response.status, await response.text());
    return { delivered: false, provider: "cloudflare" };
  }
  return { delivered: true, provider: "cloudflare" };
};

const deliver = (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const provider = resolveEmailProvider(env);
  if (provider === "log") {
    const requested = requestedProvider(env);
    let reason = "email credentials unset";
    if (requested === "cloudflare") {
      reason = "Cloudflare email credentials unset";
    } else if (requested === "resend") {
      reason = "RESEND_API_KEY unset";
    } else if (!trim(env.RESEND_API_KEY) && !trim(env.EMAIL_API_KEY)) {
      reason = "EMAIL_API_KEY and RESEND_API_KEY unset";
    }
    return Promise.resolve(logFallback(message, reason));
  }
  if (provider === "resend") {
    return sendWithResend(env, message).catch(() => ({
      delivered: false,
      provider,
    }));
  }
  if (cloudflareBindingReady(env)) {
    return sendWithCloudflareBinding(env, message).catch(() => ({
      delivered: false,
      provider,
    }));
  }
  return sendWithCloudflareRest(env, message).catch(() => ({
    delivered: false,
    provider,
  }));
};

// Local and pr-* previews copy every email into email_outbox so testers and admins can read
// them, magic links included. Production is never a test stage, so it never stores mail.
export const isOutboxStage = (stage?: string) =>
  /^(?:local|pr-[1-9]\d*)$/u.test(stage ?? "");

/**
 * A simulated (sandbox) order emails nobody on a real stage. On a test copy every email lands
 * in the outbox and the test inbox, so the role-play can read what a customer would get.
 */
export const skipsEmail = (
  env: { ARKBINS_STAGE?: string } | undefined,
  simulated: boolean | number | null | undefined
) => Boolean(simulated) && !isOutboxStage(env?.ARKBINS_STAGE);

const OUTBOX_TEXT_MAX = 20_000;

const keepCopy = async (
  env: EmailEnv,
  message: OutboundEmail,
  result: EmailResult
) => {
  if (!(env.DB && isOutboxStage(env.ARKBINS_STAGE))) {
    return;
  }
  try {
    await env.DB.prepare(
      "INSERT INTO email_outbox(id,to_address,subject,body_text,provider,delivered) VALUES(?,?,?,?,?,?)"
    )
      .bind(
        crypto.randomUUID(),
        message.to,
        message.subject,
        message.text.slice(0, OUTBOX_TEXT_MAX),
        result.provider,
        result.delivered ? 1 : 0
      )
      .run();
  } catch {
    // The outbox is a test aid; a failed copy must never fail the send.
  }
};

export const sendEmail = async (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const result = await deliver(env, message);
  await keepCopy(env, message, result);
  return result;
};

export const emailContext = (env: EmailEnv): EmailContext => {
  const origin = trim(env.ORIGIN);
  return origin ? { origin } : {};
};

const sendRendered = async (
  env: EmailEnv,
  rendered: (ctx: EmailContext) => Promise<RenderedEmail>
): Promise<EmailResult> => {
  const provider = resolveEmailProvider(env);
  let message: RenderedEmail;
  try {
    message = await rendered(emailContext(env));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "email.render_failed",
        provider,
        detail: redact(error instanceof Error ? error.message : String(error)),
      })
    );
    return { delivered: false, provider };
  }
  return sendEmail(env, message);
};

export const sendMagicLinkEmail = (env: EmailEnv, input: MagicLinkEmailInput) =>
  sendRendered(env, (ctx) => renderMagicLinkEmail(input, ctx));

export const sendOrderConfirmationEmail = (
  env: EmailEnv,
  input: OrderConfirmationEmailInput
) => sendRendered(env, (ctx) => renderOrderConfirmationEmail(input, ctx));

export const sendDeliveryReminderEmail = (
  env: EmailEnv,
  input: DeliveryReminderEmailInput
) => sendRendered(env, (ctx) => renderDeliveryReminderEmail(input, ctx));

export const sendPickupNoticeEmail = (
  env: EmailEnv,
  input: PickupNoticeEmailInput
) => sendRendered(env, (ctx) => renderPickupNoticeEmail(input, ctx));

export const sendRefundReceiptEmail = (
  env: EmailEnv,
  input: RefundReceiptEmailInput
) => sendRendered(env, (ctx) => renderRefundReceiptEmail(input, ctx));

export const sendTotesDeliveredEmail = (
  env: EmailEnv,
  input: TotesDeliveredEmailInput
) => sendRendered(env, (ctx) => renderTotesDeliveredEmail(input, ctx));

export const sendReturnProcessedEmail = (
  env: EmailEnv,
  input: ReturnProcessedEmailInput
) => sendRendered(env, (ctx) => renderReturnProcessedEmail(input, ctx));

export const sendReviewRequestEmail = (
  env: EmailEnv,
  input: ReviewRequestEmailInput
) => sendRendered(env, (ctx) => renderReviewRequestEmail(input, ctx));

export const sendDamageChargeEmail = (
  env: EmailEnv,
  input: DamageChargeEmailInput
) => sendRendered(env, (ctx) => renderDamageChargeEmail(input, ctx));
