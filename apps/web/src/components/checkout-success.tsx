import { createApiClient } from "@arkbins/api-client";
import type { InferResponseType } from "@arkbins/api-client";
import { useCallback, useEffect, useState } from "react";

import { authClient, baseURL, sendMagicLink } from "../lib/auth-client";
import {
  formatCents,
  formatOrderDate,
  pieceSummary,
  shortRef,
  windowText,
} from "../lib/order-display";
import { StoreBadges } from "./store-badges";
import { TurnstileWidget } from "./turnstile-widget";

const client = createApiClient(baseURL, { init: { credentials: "include" } });

type StatusBody = InferResponseType<
  typeof client.api.checkout.status.$get,
  200
>;
type Paid = Omit<Extract<StatusBody, { status: "paid" }>, "status">;
type PaidSummary = Paid["summary"];

type State =
  | { kind: "loading" }
  | { kind: "pending" }
  | { kind: "paid"; paid: Paid }
  | { kind: "not_found" }
  | { kind: "error" }
  | { kind: "slow" };

// Stripe sends the customer back before its webhook always lands, so a
// "pending" answer is checked again for about half a minute.
const POLL_MS = 2000;
const POLL_TRIES = 15;

const fetchStatus = async (sessionId: string): Promise<StatusBody> => {
  const response = await client.api.checkout.status.$get({
    query: { session_id: sessionId },
  });
  if (!response.ok) {
    throw new Error(`Checkout status failed: ${response.status}`);
  }
  return response.json();
};

const useCheckoutStatus = (sessionId?: string) => {
  const [state, setState] = useState<State>(
    sessionId ? { kind: "loading" } : { kind: "not_found" }
  );
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retry = (attempt: number) => {
      if (attempt >= POLL_TRIES) {
        return false;
      }
      timer = setTimeout(() => {
        check(attempt + 1).catch(() => null);
      }, POLL_MS);
      return true;
    };
    const check = async (attempt: number) => {
      let body: StatusBody;
      try {
        body = await fetchStatus(sessionId);
      } catch {
        // A failed request is not a missing checkout: keep trying.
        if (!cancelled) {
          setState(retry(attempt) ? { kind: "pending" } : { kind: "error" });
        }
        return;
      }
      if (cancelled) {
        return;
      }
      if (body.status === "paid") {
        const { status: _status, ...paid } = body;
        setState({ kind: "paid", paid });
        return;
      }
      if (body.status === "pending") {
        // After about half a minute, stop and ask for a refresh.
        setState(retry(attempt) ? { kind: "pending" } : { kind: "slow" });
        return;
      }
      setState({ kind: "not_found" });
    };
    check(1).catch(() => null);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId]);
  return state;
};

// Who is signed in on this browser, and which sign-in methods the server offers.
const useAccess = () => {
  const [signedInEmail, setSignedInEmail] = useState<string | null>();
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const loadMe = async () => {
      try {
        const r = await client.api.me.$get();
        const me =
          r.status === 200 ? ((await r.json()) as { email?: string }) : null;
        return me?.email?.toLowerCase() ?? null;
      } catch {
        return null;
      }
    };
    const loadGoogle = async () => {
      try {
        const r = await client.index.$get();
        const body = await r.json();
        return body.google === true;
      } catch {
        return false;
      }
    };
    loadMe()
      .then((email) => {
        if (!cancelled) {
          setSignedInEmail(email);
        }
        return null;
      })
      .catch(() => null);
    loadGoogle()
      .then((on) => {
        if (!cancelled) {
          setGoogle(on);
        }
        return null;
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, []);
  return { signedInEmail, google };
};

const DASHBOARD = "/dashboard";
const SIGN_IN = "/sign-in";

const SignInLinkButton = ({
  email,
  label,
}: {
  email: string;
  label: string;
}) => {
  const [token, setToken] = useState("");
  const [reset, setReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"" | "sent" | "failed">("");
  const onToken = useCallback((value: string) => setToken(value), []);
  const send = async () => {
    setBusy(true);
    setResult("");
    const sent = await sendMagicLink({
      email,
      callbackURL: `${location.origin}${DASHBOARD}`,
      turnstileToken: token,
    });
    setResult(sent ? "sent" : "failed");
    setReset((value) => value + 1);
    setBusy(false);
  };
  return (
    <div className="booked-link-send">
      <TurnstileWidget
        action="magic-link"
        serverUrl={baseURL}
        resetKey={reset}
        onToken={onToken}
      />
      <button
        type="button"
        className="booked-btn booked-btn-secondary"
        disabled={busy}
        onClick={send}
      >
        {busy ? "Sending…" : label}
      </button>
      {result === "sent" && (
        <output className="booked-small">
          Sent. Check {email} in the next few minutes.
        </output>
      )}
      {result === "failed" && (
        <p className="booked-small booked-error" role="alert">
          That didn’t send. Wait a minute and try again.
        </p>
      )}
    </div>
  );
};

const GoogleButton = ({ email }: { email: string }) => {
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className="booked-btn booked-btn-secondary"
        onClick={async () => {
          try {
            const result = await authClient.signIn.social({
              provider: "google",
              callbackURL: `${location.origin}${DASHBOARD}`,
              errorCallbackURL: `${location.origin}${SIGN_IN}?error=google`,
            });
            if (result.error) {
              setError("Google sign-in didn’t work. Use the email link.");
            }
          } catch {
            setError("Google sign-in didn’t work. Use the email link.");
          }
        }}
      >
        Continue with Google
      </button>
      <p className="booked-small">Use the Google account for {email}.</p>
      {error && (
        <p className="booked-small booked-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};

const AccessPanel = ({ paid }: { paid: Paid }) => {
  const { signedInEmail, google } = useAccess();
  if (signedInEmail === undefined) {
    return (
      <section className="booked-panel" aria-busy="true">
        <h2>Your dashboard</h2>
        <p>Checking this browser…</p>
      </section>
    );
  }
  if (signedInEmail === paid.email.toLowerCase()) {
    return (
      <section className="booked-panel">
        <h2>Your dashboard</h2>
        <p>
          You’re signed in as <strong>{paid.email}</strong>. This rental is
          already in your dashboard.
        </p>
        <a className="booked-btn" href={DASHBOARD}>
          Open my dashboard
        </a>
      </section>
    );
  }
  return (
    <section className="booked-panel">
      <h2>Get into your dashboard</h2>
      <p>
        Your account is set up under <strong>{paid.email}</strong>. There’s no
        password. You sign in with a link we email you.
      </p>
      {paid.signInEmailSent ? (
        <ol className="booked-steps">
          <li>
            Open the email from ArkBins called{" "}
            <strong>“Your ArkBins sign-in link.”</strong>
          </li>
          <li>
            Tap <strong>Open your dashboard</strong>. You’re in.
          </li>
        </ol>
      ) : (
        <p>Send yourself a sign-in link and tap it to open your dashboard.</p>
      )}
      <p className="booked-small">
        Each link works once, for 15 minutes. Next time, use{" "}
        <a href={SIGN_IN}>Sign in</a> at the top of any page with the same
        email.
      </p>
      <div className="booked-actions">
        <SignInLinkButton
          email={paid.email}
          label={
            paid.signInEmailSent
              ? "Email me a new link"
              : "Email me a sign-in link"
          }
        />
        {google && <GoogleButton email={paid.email} />}
      </div>
      {signedInEmail && (
        <p className="booked-small">
          This browser is signed in as {signedInEmail}, a different account.
          Sign in with {paid.email} to see this rental.
        </p>
      )}
    </section>
  );
};

const SummaryCard = ({
  summary,
  orderId,
}: {
  summary: PaidSummary;
  orderId: string | null;
}) => {
  const samePickup = summary.pickupAddress === summary.deliveryAddress;
  return (
    <section className="booked-card booked-lidded" aria-label="Order summary">
      <div className="booked-card-head">
        <h2>{summary.kitName}</h2>
        {orderId && <span className="booked-ref">{shortRef(orderId)}</span>}
      </div>
      <p className="booked-pieces">
        {pieceSummary(summary)} · {summary.rentalLength}
      </p>
      <dl className="booked-facts">
        <div>
          <dt>Delivery</dt>
          <dd>
            {formatOrderDate(summary.startDate)},{" "}
            {windowText(summary.deliveryWindow)}
            <span>{summary.deliveryAddress}</span>
          </dd>
        </div>
        <div>
          <dt>Pickup</dt>
          <dd>
            {formatOrderDate(summary.endDate)}
            <span>{samePickup ? "Same address" : summary.pickupAddress}</span>
          </dd>
        </div>
        {summary.helpers && (
          <div>
            <dt>Packing help</dt>
            <dd>
              {summary.helpers.crew} helper
              {summary.helpers.crew === 1 ? "" : "s"} × {summary.helpers.hours}{" "}
              hrs
              <span>
                {formatOrderDate(summary.helpers.date)},{" "}
                {windowText(summary.helpers.window)}
              </span>
            </dd>
          </div>
        )}
      </dl>
      <dl className="booked-money">
        <div>
          <dt>Subtotal</dt>
          <dd>{formatCents(summary.subtotalCents)}</dd>
        </div>
        <div>
          <dt>Sales tax</dt>
          <dd>{formatCents(summary.taxCents)}</dd>
        </div>
        <div className="booked-total">
          <dt>Paid</dt>
          <dd>{formatCents(summary.totalCents)}</dd>
        </div>
      </dl>
    </section>
  );
};

const NextSteps = ({ summary }: { summary: PaidSummary }) => (
  <section className="booked-next">
    <h2>What happens next</h2>
    <ol className="booked-timeline">
      <li>
        <span className="booked-when">Before delivery</span>
        <p>We email a reminder with your delivery window.</p>
      </li>
      <li>
        <span className="booked-when">
          {formatOrderDate(summary.startDate)}
        </span>
        <p>
          We drop off {pieceSummary(summary)} between{" "}
          {windowText(summary.deliveryWindow)}.
        </p>
      </li>
      <li>
        <span className="booked-when">While you pack</span>
        <p>
          Your dashboard shows your dates, lets you scan each tote’s QR code,
          and keeps track of what’s inside.
        </p>
      </li>
      <li>
        <span className="booked-when">{formatOrderDate(summary.endDate)}</span>
        <p>
          Stack the empty totes and we pick them up. We email you before we
          come.
        </p>
      </li>
    </ol>
  </section>
);

const AppPanel = () => (
  <section className="booked-app" aria-label="ArkBins app">
    <div>
      <h2>Get the ArkBins app</h2>
      <p>Keep your order, delivery window and bins on your phone.</p>
    </div>
    <StoreBadges />
  </section>
);

export const CheckoutSuccess = ({ sessionId }: { sessionId?: string }) => {
  const state = useCheckoutStatus(sessionId);
  if (state.kind === "loading") {
    return <p className="booked-wait">Checking your payment…</p>;
  }
  if (state.kind === "pending") {
    return (
      <div className="booked">
        <h1>Confirming your payment</h1>
        <p className="booked-lead">
          Stripe is still confirming it. This page updates on its own in a few
          seconds. You won’t be charged twice.
        </p>
      </div>
    );
  }
  if (state.kind === "slow") {
    return (
      <div className="booked">
        <h1>Still confirming your payment</h1>
        <p className="booked-lead">
          Stripe is taking longer than usual. Refresh this page in a minute. You
          won’t be charged twice. If it still says this, email{" "}
          <a href="mailto:hello@arkbins.com">hello@arkbins.com</a>.
        </p>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="booked">
        <h1>We couldn’t load your booking</h1>
        <p className="booked-lead">
          Your payment isn’t affected. Refresh this page in a minute. If it
          still doesn’t load, email{" "}
          <a href="mailto:hello@arkbins.com">hello@arkbins.com</a>.
        </p>
      </div>
    );
  }
  if (state.kind === "not_found") {
    return (
      <div className="booked">
        <h1>We couldn’t find this checkout</h1>
        <p className="booked-lead">
          This link doesn’t match a paid ArkBins rental. If you were charged,
          email <a href="mailto:hello@arkbins.com">hello@arkbins.com</a> and
          we’ll sort it out.
        </p>
        <a className="booked-btn" href="/book">
          Back to booking
        </a>
      </div>
    );
  }
  const { paid } = state;
  return (
    <div className="booked">
      <div className="booked-hero">
        <img
          alt=""
          className="booked-hero-mark"
          height={56}
          src="/assets/arkbins-tote-mark-dark.svg"
          width={64}
        />
        <div className="booked-intro">
          <h1>You’re booked.</h1>
          <p className="booked-lead">
            {paid.simulated ? "Test payment received" : "Payment received"}
            {` (${formatCents(paid.summary.totalCents)})`}.
            {paid.simulated
              ? ""
              : ` Your rental details are on the way to ${paid.email}.`}
          </p>
        </div>
      </div>
      {paid.simulated && (
        <p className="test-card-notice" role="note">
          {paid.testInbox
            ? "Test checkout. No money moved and nothing will be delivered. Emails are saved to the test inbox."
            : "Test checkout. No money moved, no emails go out, and nothing will be delivered."}
        </p>
      )}
      <div className="booked-grid">
        <div className="booked-col">
          <AccessPanel paid={paid} />
          <AppPanel />
        </div>
        <SummaryCard orderId={paid.orderId} summary={paid.summary} />
      </div>
      <NextSteps summary={paid.summary} />
      <p className="booked-small booked-help">
        Questions or a wrong address? Email{" "}
        <a href="mailto:hello@arkbins.com">hello@arkbins.com</a> or read the{" "}
        <a href="/#faq">FAQ</a>.
      </p>
    </div>
  );
};
