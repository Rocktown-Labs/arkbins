// Pluggable transactional email. Resend is used when RESEND_API_KEY is set.
// Preview and local runs without a key log a delivery skip and never log secrets.

export interface EmailEnv {
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
}

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  delivered: boolean;
  provider: "resend" | "log";
}

const FROM_FALLBACK = "ArkBins <noreply@arkbins.example>";

const redact = (value: string) =>
  value.replaceAll(/re_[A-Za-z0-9]+/gu, "[redacted]");

export const sendEmail = async (
  env: EmailEnv,
  message: OutboundEmail
): Promise<EmailResult> => {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.info(
      JSON.stringify({
        event: "email.fallback",
        provider: "log",
        reason: "RESEND_API_KEY unset",
        toDomain: message.to.split("@")[1] ?? "unknown",
        subject: message.subject,
      })
    );
    return { delivered: false, provider: "log" };
  }
  const from = env.RESEND_FROM_EMAIL?.trim() || FROM_FALLBACK;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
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
    console.error(
      JSON.stringify({
        event: "email.failed",
        provider: "resend",
        status: response.status,
        detail: redact(await response.text()),
      })
    );
    return { delivered: false, provider: "resend" };
  }
  return { delivered: true, provider: "resend" };
};

export const sendMagicLinkEmail = (
  env: EmailEnv,
  input: { email: string; url: string }
) =>
  sendEmail(env, {
    to: input.email,
    subject: "Your ArkBins sign-in link",
    text: `Sign in to ArkBins with this one-time link:\n\n${input.url}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Sign in to ArkBins with this one-time link:</p><p><a href="${input.url}">Open your dashboard</a></p><p>If you did not request this, you can ignore this email.</p>`,
  });
