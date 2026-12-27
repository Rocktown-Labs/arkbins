import { createApiClient } from "@arkbins/api-client";
import { useCallback, useEffect, useState } from "react";

import { authClient, baseURL } from "../lib/auth-client";
import {
  formatOrderDate,
  pieceSummary,
  shortRef,
  windowText,
} from "../lib/order-display";
import { TurnstileWidget } from "./turnstile-widget";

const client = createApiClient(baseURL, { init: { credentials: "include" } });

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

interface PaidSummary {
  kitName: string;
  rentalLength: string;
  totes: number;
  dollies: number;
  donationTotes: number;
  startDate: string;
  endDate: string;
  deliveryWindow: string;
  deliveryAddress: string;
  pickupAddress: string;
  helpers: { crew: number; hours: number; date: string } | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

interface StatusBody {
  status?: string;
  orderId?: string | null;
  email?: string;
  simulated?: boolean;
  signInEmailSent?: boolean;
  summary?: PaidSummary;
}

type Paid = Required<Pick<StatusBody, "email">> & {
  orderId: string | null;
  simulated: boolean;
  signInEmailSent: boolean;
  summary?: PaidSummary;
};

type State =
  | { kind: "loading" }
  | { kind: "pending" }
  | { kind: "paid"; paid: Paid }
  | { kind: "not_found" };

// Stripe sends the customer back before its webhook always lands, so a
// "pending" answer is checked again for about half a minute.
const POLL_MS = 2000;
const POLL_TRIES = 15;

const fetchStatus = async (sessionId: string): Promise<StatusBody> => {
  const response = await fetch(
    `${baseURL}/api/checkout/status?session_id=${encodeURIComponent(sessionId)}`
  );
  return (await response.json()) as StatusBody;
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
    const check = async (attempt: number) => {
      try {
        const body = await fetchStatus(sessionId);
        if (cancelled) {
          return;
        }
        if (body.status === "paid" && body.email) {
          setState({
            kind: "paid",
            paid: {
              email: body.email,
              orderId: body.orderId ?? null,
              simulated: body.simulated === true,
              signInEmailSent: body.signInEmailSent === true,
              summary: body.summary,
            },
          });
          return;
        }
        if (body.status === "pending") {
          setState({ kind: "pending" });
          if (attempt < POLL_TRIES) {
            timer = setTimeout(() => {
              check(attempt + 1).catch(() => null);
            }, POLL_MS);
          }
          return;
        }
        setState({ kind: "not_found" });
      } catch {
        if (!cancelled) {
          setState({ kind: "not_found" });
        }
      }
    };
    void check(1);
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
    client.api.me
      .$get()
      .then(async (r) => {
        if (r.status === 200) {
          const me = (await r.json()) as { email?: string };
          setSignedInEmail(me.email?.toLowerCase() ?? null);
        } else {
          setSignedInEmail(null);
        }
        return null;
      })
      .catch(() => setSignedInEmail(null));
    client.index
      .$get()
      .then((r) => r.json())
      .then((r) => setGoogle(r.google === true))
      .catch(() => setGoogle(false));
  }, []);
  return { signedInEmail, google };
};

const DASHBOARD = "/dashboard";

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
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (token) {
        headers["cf-turnstile-response"] = token;
      }
      const response = await fetch(`${baseURL}/api/auth/sign-in/magic-link`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          email,
          callbackURL: `${location.origin}${DASHBOARD}`,
        }),
      });
      setResult(response.ok ? "sent" : "failed");
    } catch {
      setResult("failed");
    }
    setReset((value) => value + 1);
    setBusy(false);
  };
  return (
    <div className="confirm-link-send">
      <TurnstileWidget
        action="magic-link"
        serverUrl={baseURL}
        resetKey={reset}
        onToken={onToken}
      />
      <button
        type="button"
        className="confirm-btn confirm-btn-secondary"
        disabled={busy}
        onClick={send}
      >
        {busy ? "Sending…" : label}
      </button>
      {result === "sent" && (
        <output className="confirm-small">
          Sent. Check {email} in the next few minutes.
        </output>
      )}
      {result === "failed" && (
        <p className="confirm-small confirm-error" role="alert">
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
        className="confirm-btn confirm-btn-secondary"
        onClick={async () => {
          try {
            const result = await authClient.signIn.social({
              provider: "google",
              callbackURL: `${location.origin}${DASHBOARD}`,
              errorCallbackURL: `${location.origin}/sign-in?error=google`,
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
      <p className="confirm-small">Use the Google account for {email}.</p>
      {error && (
        <p className="confirm-small confirm-error" role="alert">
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
      <section className="confirm-panel" aria-busy="true">
        <h2>Your dashboard</h2>
        <p>Checking this browser…</p>
      </section>
    );
  }
  if (signedInEmail === paid.email.toLowerCase()) {
    return (
      <section className="confirm-panel">
        <h2>Your dashboard</h2>
        <p>
          You’re signed in as <strong>{paid.email}</strong>. This rental is
          already in your dashboard.
        </p>
        <a className="confirm-btn" href={DASHBOARD}>
          Open my dashboard
        </a>
      </section>
    );
  }
  return (
    <section className="confirm-panel">
      <h2>Get into your dashboard</h2>
      <p>
        Your account is set up under <strong>{paid.email}</strong>. There’s no
        password. You sign in with a link we email you.
      </p>
      {paid.signInEmailSent ? (
        <ol className="confirm-steps">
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
      <p className="confirm-small">
        Each link works once, for 15 minutes. Later on, sign in from{" "}
        <a href="/sign-in">arkbins.com/sign-in</a> with the same email.
      </p>
      <div className="confirm-actions">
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
        <p className="confirm-small">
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
    <section className="confirm-card" aria-label="Order summary">
      <div className="confirm-card-head">
        <h2>{summary.kitName}</h2>
        {orderId && <span className="confirm-ref">{shortRef(orderId)}</span>}
      </div>
      <p className="confirm-pieces">
        {pieceSummary(summary)} · {summary.rentalLength}
      </p>
      <dl className="confirm-facts">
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
              <span>{formatOrderDate(summary.helpers.date)}</span>
            </dd>
          </div>
        )}
      </dl>
      <dl className="confirm-money">
        <div>
          <dt>Subtotal</dt>
          <dd>{money(summary.subtotalCents)}</dd>
        </div>
        <div>
          <dt>Sales tax</dt>
          <dd>{money(summary.taxCents)}</dd>
        </div>
        <div className="confirm-total">
          <dt>Paid</dt>
          <dd>{money(summary.totalCents)}</dd>
        </div>
      </dl>
    </section>
  );
};

const NextSteps = ({ summary }: { summary: PaidSummary }) => (
  <section className="confirm-next">
    <h2>What happens next</h2>
    <ol>
      <li>
        <strong>Before delivery.</strong> We email a reminder with your delivery
        window.
      </li>
      <li>
        <strong>{formatOrderDate(summary.startDate)}.</strong> We drop off{" "}
        {pieceSummary(summary)} between {windowText(summary.deliveryWindow)}.
      </li>
      <li>
        <strong>While you pack.</strong> Your dashboard shows your dates, lets
        you scan each tote’s QR code, and keeps track of what’s inside.
      </li>
      <li>
        <strong>{formatOrderDate(summary.endDate)}.</strong> Stack the empty
        totes and we pick them up. We email you before we come.
      </li>
    </ol>
  </section>
);

export const CheckoutSuccess = ({ sessionId }: { sessionId?: string }) => {
  const state = useCheckoutStatus(sessionId);
  if (state.kind === "loading") {
    return <p className="confirm-wait">Checking your payment…</p>;
  }
  if (state.kind === "pending") {
    return (
      <div className="confirm">
        <h1>Confirming your payment</h1>
        <p className="confirm-lead">
          Stripe is still confirming it. This page updates on its own. If it
          doesn’t after a minute, refresh it. You won’t be charged twice.
        </p>
      </div>
    );
  }
  if (state.kind === "not_found") {
    return (
      <div className="confirm">
        <h1>We couldn’t find this checkout</h1>
        <p className="confirm-lead">
          This link doesn’t match a paid ArkBins rental. If you were charged,
          email <a href="mailto:hello@arkbins.com">hello@arkbins.com</a> and
          we’ll sort it out.
        </p>
        <a className="confirm-btn" href="/book">
          Back to booking
        </a>
      </div>
    );
  }
  const { paid } = state;
  return (
    <div className="confirm">
      <div className="confirm-intro">
        <h1>You’re booked.</h1>
        <p className="confirm-lead">
          {paid.simulated ? "Test payment received" : "Payment received"}
          {paid.summary ? ` (${money(paid.summary.totalCents)})` : ""}.
          {paid.simulated
            ? ""
            : ` Your rental details are on the way to ${paid.email}.`}
        </p>
        {paid.simulated && (
          <p className="test-card-notice" role="note">
            Test checkout. No money moved, no emails go out, and nothing will be
            delivered.
          </p>
        )}
      </div>
      <div className="confirm-grid">
        <AccessPanel paid={paid} />
        {paid.summary && (
          <SummaryCard summary={paid.summary} orderId={paid.orderId} />
        )}
      </div>
      {paid.summary && <NextSteps summary={paid.summary} />}
      <p className="confirm-small confirm-help">
        Questions or a wrong address? Email{" "}
        <a href="mailto:hello@arkbins.com">hello@arkbins.com</a>.
      </p>
    </div>
  );
};
