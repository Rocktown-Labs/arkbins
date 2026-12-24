import { createApiClient } from "@arkbins/api-client";
import type { InferResponseType } from "@arkbins/api-client";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState, useEffect, useCallback, useRef } from "react";
import type { FormEvent } from "react";

import type { Order, Issue } from "../../../server/src/orders";
import { authClient, baseURL } from "../lib/auth-client";
import { kitFromBookingSearch } from "../lib/booking-kit";
import {
  formatReadableDate,
  getAvailableDeliveryWindowCodes,
  getDefaultDeliveryDate,
  getMaxDeliveryDate,
  getMinDeliveryDate,
} from "../lib/booking-validation";
import {
  binCodeFromPath,
  browserStorage,
  JOIN_PATH,
  safeStorage,
  stashInviteToken,
} from "../lib/move-api";
import { createFreshOrderWorkspace } from "../lib/move-store";
import type { OrderMoveWorkspace } from "../lib/move-store";
import { customerStatus, isActiveOrder, kitName } from "../lib/order-display";
import { STICKER_SHEET_DEFAULTS } from "../lib/stickers";
import { useNow } from "../lib/use-now";
import {
  DropOffPage,
  FleetPanel,
  FleetUnitPage,
  PickLoadPage,
  fleetFilterFrom,
} from "./admin-field";
import { AdminOverview } from "./admin-overview";
import { AdminShell } from "./admin-shell";
import type { AdminTab } from "./admin-shell";
import { BookingWizard } from "./booking-wizard";
import { CustomerOverview, MoveLists, splitMoves } from "./customer-overview";
import { SavedAddressPanel, useProgress } from "./customer-saved";
import { CustomerShell } from "./customer-shell";
import type { CustomerTab } from "./customer-shell";
import { BinLookup, HelpingList, JoinInvite, MoveBoard } from "./move-board";
import { MoveSetupWizard } from "./move-setup-wizard";
import { AdminToteLedger } from "./tote-ledger";
import { TurnstileWidget } from "./turnstile-widget";

const client = createApiClient(baseURL, { init: { credentials: "include" } });
const { api } = client;
type Catalog = InferResponseType<typeof api.catalog.$get, 200>;
type Profile = InferResponseType<typeof api.me.$get, 200>;
type Quote = InferResponseType<typeof api.quote.$post, 200>;
type QueueIssue = InferResponseType<typeof api.issues.$get, 200>[number];
const money = (value: number) => `$${(value / 100).toFixed(2)}`;
const message = (status: number) =>
  ({
    400: "Check your dates and details.",
    401: "Sign in again.",
    403: "You don’t have permission.",
    409: "Availability or status changed. Refresh and try again.",
    429: "Too many attempts. Try again later.",
  })[status] ?? "Request failed. Refresh to check before retrying.";
const locationError = () =>
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("error")
    ? "Sign-in failed. Try again."
    : "";
const errorFromBody = (body: unknown, fallback: string) => {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }
  return fallback;
};
const checkoutHeaders = (token: string) => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers["cf-turnstile-response"] = token;
  }
  return headers;
};

const isProtectedPath = (path: string) =>
  path.startsWith("/q/") ||
  path === JOIN_PATH ||
  path === "/my-move" ||
  path.startsWith("/bin/") ||
  path === "/dashboard" ||
  path.startsWith("/dashboard/") ||
  path === "/admin" ||
  path.startsWith("/admin/");

// Only same-site paths; never "//host", "/\\host", or the sign-in page itself.
const nextPathFrom = (search: string) => {
  const raw = new URLSearchParams(search).get("next") ?? "";
  const safe =
    raw.startsWith("/") &&
    !raw.startsWith("//") &&
    !raw.startsWith("/\\") &&
    !raw.startsWith("/sign-in");
  return safe ? raw : "/dashboard";
};

const Login = () => {
  const [register, setRegister] = useState(false);
  const [signInOptions, setSignInOptions] = useState({
    google: false,
    testAccountSignIn: false,
  });
  const [magicSent, setMagicSent] = useState("");
  const [error, setError] = useState(locationError);
  const [passwordError, setPasswordError] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const onTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);
  useEffect(() => {
    client.index
      .$get()
      .then((r) => r.json())
      .then((r) =>
        setSignInOptions({
          google: r.google,
          testAccountSignIn: r.testAccountSignIn === true,
        })
      )
      .catch(() => setError("Cannot reach sign-in."));
  }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = {
      email: String(data.get("email")),
      password: String(data.get("password")),
    };
    setBusy(true);
    try {
      const result = register
        ? await authClient.signUp.email({
            ...input,
            name: String(data.get("name")),
          })
        : await authClient.signIn.email(input);
      if (result.error) {
        setPasswordError(
          result.error.status === 429
            ? message(429)
            : "Check your email and password, then try again."
        );
        setBusy(false);
        return;
      }
      location.reload();
    } catch {
      setPasswordError("Connection failed. Try again.");
    }
    setBusy(false);
  };
  return (
    <>
      <h1>Sign in</h1>
      <p>Enter your email and we’ll send you a link to sign in.</p>
      {error && <p role="alert">{error}</p>}
      {signInOptions.google && (
        <button
          type="button"
          onClick={async () => {
            try {
              const result = await authClient.signIn.social({
                provider: "google",
                callbackURL: `${location.origin}${nextPathFrom(location.search)}`,
                errorCallbackURL: `${location.origin}/sign-in?error=google`,
              });
              if (result.error) {
                setError("Google sign-in failed.");
              }
            } catch {
              setError("Google sign-in failed.");
            }
          }}
        >
          Continue with Google
        </button>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const email = String(
            new FormData(event.currentTarget).get("magic-email")
          ).trim();
          setBusy(true);
          try {
            const response = await fetch(
              `${baseURL}/api/auth/sign-in/magic-link`,
              {
                method: "POST",
                credentials: "include",
                headers: checkoutHeaders(turnstileToken),
                body: JSON.stringify({
                  email,
                  callbackURL: `${location.origin}${nextPathFrom(location.search)}`,
                  ...(turnstileToken
                    ? { "cf-turnstile-response": turnstileToken }
                    : {}),
                }),
              }
            );
            if (response.ok) {
              setMagicSent(email);
              setError("");
            } else {
              setError("Could not send a sign-in link. Try again.");
              setTurnstileReset((value) => value + 1);
            }
          } catch {
            setError("Could not send a sign-in link. Try again.");
            setTurnstileReset((value) => value + 1);
          }
          setBusy(false);
        }}
      >
        <label>
          Email for a sign-in link
          <input
            required
            type="email"
            name="magic-email"
            autoComplete="email"
          />
        </label>
        <TurnstileWidget
          action="magic-link"
          serverUrl={baseURL}
          resetKey={turnstileReset}
          onToken={onTurnstileToken}
        />
        <button disabled={busy} type="submit">
          Email me a sign-in link
        </button>
      </form>
      {magicSent && (
        <p>
          If that inbox can receive mail, a sign-in link is on the way to{" "}
          {magicSent}.
        </p>
      )}
      {signInOptions.testAccountSignIn && (
        <details className="test-sign-in">
          <summary>Test account sign-in (password)</summary>
          <form onSubmit={submit}>
            {register && (
              <label>
                Name
                <input required name="name" maxLength={80} />
              </label>
            )}
            <label>
              Email
              <input
                required
                type="email"
                name="email"
                pattern=".+@example[.]invalid"
                placeholder="name@example.invalid"
                autoComplete="email"
              />
            </label>
            <label>
              Password · 12 or more characters
              <input
                required
                type="password"
                name="password"
                minLength={12}
                autoComplete={register ? "new-password" : "current-password"}
              />
            </label>
            <button disabled={busy} type="submit">
              {register ? "Create account" : "Sign in"}
            </button>
          </form>
          {passwordError && <p role="alert">{passwordError}</p>}
          <button
            className="btn-secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setPasswordError("");
            }}
          >
            {register ? "Back to sign in" : "Create an account"}
          </button>
        </details>
      )}
    </>
  );
};
const windowLabel = (value: string) =>
  ({
    "08-10": "8–10 AM",
    "10-12": "10 AM–12 PM",
    "12-14": "12–2 PM",
    "14-16": "2–4 PM",
    "16-18": "4–6 PM",
  })[value] ?? value;

export const CheckoutSuccess = ({ sessionId }: { sessionId?: string }) => {
  const [state, setState] = useState<
    "loading" | "paid" | "pending" | "cancelled" | "expired" | "not_found"
  >(sessionId ? "loading" : "not_found");
  const [simulated, setSimulated] = useState(false);
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    const load = async () => {
      try {
        const response = await fetch(
          `${baseURL}/api/checkout/status?session_id=${encodeURIComponent(sessionId)}`
        );
        const body = (await response.json()) as {
          status?: string;
          simulated?: boolean;
        };
        if (body.status === "paid") {
          setSimulated(body.simulated === true);
          setState("paid");
          return;
        }
        if (body.status === "pending") {
          setState("pending");
          return;
        }
        if (body.status === "cancelled" || body.status === "expired") {
          setState(body.status);
          return;
        }
        setState("not_found");
      } catch {
        setState("not_found");
      }
    };
    void load();
  }, [sessionId]);
  if (state === "loading") {
    return <p>Checking your payment…</p>;
  }
  if (state === "paid" && simulated) {
    return (
      <>
        <h1>Test booking confirmed</h1>
        <p className="test-card-notice" role="note">
          This was a test checkout. No real payment was taken, no email was
          sent, and nothing will be delivered.
        </p>
        <p>
          Sign in with the same email address to see this test order in your
          dashboard.
        </p>
        <p>
          <a href="/sign-in">Sign in</a> · <a href="/book">Book another test</a>
        </p>
      </>
    );
  }
  if (state === "paid") {
    return (
      <>
        <h1>Payment received</h1>
        <p>
          Your rental is confirmed. Check your email for a sign-in link to open
          your dashboard.
        </p>
        <p>
          <a href="/dashboard">Go to dashboard</a> ·{" "}
          <a href="/book">Book another rental</a>
        </p>
      </>
    );
  }
  if (state === "pending") {
    return (
      <>
        <h1>Payment is still processing</h1>
        <p>
          Stripe has not confirmed this checkout yet. Refresh this page in a
          moment, or return to booking if you cancelled payment.
        </p>
        <p>
          <a href="/book">Back to booking</a>
        </p>
      </>
    );
  }
  return (
    <>
      <h1>Checkout not found</h1>
      <p>
        We could not match this return link to a paid ArkBins rental. Start a
        new booking if you still need bins.
      </p>
      <p>
        <a href="/book">Back to booking</a>
      </p>
    </>
  );
};
export const CheckoutCancel = ({ orderId }: { orderId?: string }) => {
  useEffect(() => {
    if (!orderId) {
      return;
    }
    void fetch(`${baseURL}/api/checkout/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId }),
    });
  }, [orderId]);
  return (
    <>
      <h1>Checkout cancelled</h1>
      <p>No payment was taken. You can return to booking and try again.</p>
      <p>
        <a href="/book">Back to booking</a>
      </p>
    </>
  );
};
export const checkoutErrorText = (status: number, body: unknown) => {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }
  if (status === 503) {
    return "Online checkout is temporarily unavailable. Please check back shortly.";
  }
  return message(status);
};

const WINDOW_NOTE_ID = "book-window-note";

// Delivery date and window for the booking form, kept in step with the
// Arkansas clock: it ticks every minute so the date range and open windows
// move together, and any automatic move is explained to the customer.
const useDeliveryTiming = (windows: readonly string[]) => {
  const now = useNow();
  const minDate = getMinDeliveryDate(now);
  const maxDate = getMaxDeliveryDate(now);
  const [storedDate, setStoredDate] = useState(() =>
    getDefaultDeliveryDate(now)
  );
  const date = storedDate;
  const [chosenWindow, setChosenWindow] = useState("");
  const [timingNotice, setTimingNotice] = useState("");
  // Adjust during render, like the wizard: a date that fell out of range moves on.
  if (date && (date < minDate || date > maxDate)) {
    const next = getDefaultDeliveryDate(now);
    setStoredDate(next);
    setTimingNotice(
      `Your delivery date is no longer available, so we moved it to ${formatReadableDate(next)}.`
    );
  }
  const setDate = (value: string) => {
    setTimingNotice("");
    setStoredDate(value);
  };
  const openCodes = new Set<string>(getAvailableDeliveryWindowCodes(date, now));
  const openWindows = windows.filter((w) => openCodes.has(w));
  // Keep the customer's pick while it is open; otherwise use the first open
  // window and say so, so nobody books a window they did not choose.
  const windowValue =
    openWindows.find((w) => w === chosenWindow) ?? openWindows[0] ?? "";
  const windowMoved = Boolean(chosenWindow) && windowValue !== chosenWindow;
  const windowNote =
    openWindows.length === 0
      ? "No delivery windows are left on this date. Choose a later date."
      : [
          timingNotice,
          windowMoved
            ? `Your ${windowLabel(chosenWindow)} window has started, so we picked ${windowLabel(windowValue)}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
  // Only an empty date is an error; automatic moves look like hints. Both stay
  // alerts, since a region mounted with its text is announced only as an alert.
  const windowNoteClass =
    openWindows.length === 0 ? "field-error" : "field-hint";
  const windowNoteId = windowNote ? WINDOW_NOTE_ID : undefined;
  return {
    date,
    setDate,
    minDate,
    maxDate,
    openWindows,
    windowValue,
    setChosenWindow,
    windowNote,
    windowNoteClass,
    windowNoteId,
  };
};

export const Booking = () => {
  const [catalog, setCatalog] = useState<Catalog>();
  const [kit, setKit] = useState<Order["kit"]>(() =>
    kitFromBookingSearch(typeof window === "undefined" ? "" : location.search)
  );
  const bookingKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const [weeks, setWeeks] = useState<Order["weeks"]>(2);
  const [city, setCity] = useState<Order["city"]>("Searcy");
  const {
    date,
    setDate,
    minDate,
    maxDate,
    openWindows,
    windowValue,
    setChosenWindow,
    windowNote,
    windowNoteClass,
    windowNoteId,
  } = useDeliveryTiming(catalog?.windows ?? []);
  const [quotedDate, setQuotedDate] = useState("");
  const [quoted, setQuoted] = useState<Quote>();
  const price =
    quotedDate === date &&
    quoted?.city === city &&
    quoted.kit === kit &&
    quoted.weeks === weeks
      ? quoted
      : undefined;
  const [free, setFree] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const onTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);
  useEffect(() => {
    api.catalog
      .$get()
      .then((r) => r.json())
      .then((data) => setCatalog(data))
      .catch(() => setError("Cannot load kits."));
  }, []);
  useEffect(() => {
    let active = true;

    if (date) {
      Promise.all([
        api.quote.$post({ json: { kit, weeks, city } }),
        api.availability.$get({ query: { start: date, weeks: String(weeks) } }),
      ])
        .then(async ([q, a]) => {
          if (q.status !== 200 || a.status !== 200) {
            throw new Error("Request failed");
          }
          const quote = await q.json();
          const stock = await a.json();
          if (active) {
            setError("");
            setQuoted(quote);
            setQuotedDate(date);
            setFree(stock.availableTotes);
          }
          return null;
        })
        .catch(() => {
          if (active) {
            setError("Couldn’t check availability. Try another date.");
          }
        });
    }
    return () => {
      active = false;
    };
  }, [kit, weeks, city, date]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !price || price.totes > free || !windowValue) {
      return;
    }
    setBusy(true);
    const data = new FormData(e.currentTarget);
    const field = (key: string) => String(data.get(key)).trim();
    const json = {
      email: field("email"),
      kit,
      weeks,
      city,
      startDate: date,
      deliveryWindow: field("window") as Order["deliveryWindow"],
      contactPhone: field("phone"),
      deliveryAddress: field("address"),
      pickupAddress: field("pickup") || undefined,
      notes: field("notes") || undefined,
    };
    const fingerprint = JSON.stringify(json);
    const previous = bookingKey.current;
    const attempt =
      previous && previous.fingerprint === fingerprint
        ? previous
        : { fingerprint, key: crypto.randomUUID() };
    bookingKey.current = attempt;
    try {
      const response = await fetch(`${baseURL}/api/checkout`, {
        method: "POST",
        credentials: "include",
        headers: {
          ...checkoutHeaders(turnstileToken),
          "Content-Type": "application/json",
          "Idempotency-Key": attempt.key,
        },
        body: JSON.stringify(json),
      });
      const body: unknown = await response.json().catch(() => null);
      if (
        response.status === 201 &&
        typeof body === "object" &&
        body !== null &&
        "checkoutUrl" in body &&
        typeof body.checkoutUrl === "string"
      ) {
        location.assign(body.checkoutUrl);
        return;
      }
      setTurnstileReset((value) => value + 1);
      if (response.status === 409 || response.status === 503) {
        setError(checkoutErrorText(response.status, body));
        setBusy(false);
        return;
      }
      if (response.status === 400 || response.status === 403) {
        setError(errorFromBody(body, message(response.status)));
        setBusy(false);
        return;
      }
      setError(message(response.status));
    } catch {
      setError(message(500));
      setTurnstileReset((value) => value + 1);
    }
    setBusy(false);
  };
  return (
    <>
      <h2>Book a rental</h2>
      {catalog && (
        <form onSubmit={submit}>
          <label>
            Kit
            <select
              value={kit}
              onChange={(e) => setKit(e.target.value as Order["kit"])}
            >
              {Object.entries(catalog.kits).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.name} · {v.totes} totes
                </option>
              ))}
            </select>
          </label>
          <label>
            Weeks
            <select
              value={weeks}
              onChange={(e) =>
                setWeeks(Number(e.target.value) as Order["weeks"])
              }
            >
              {[1, 2, 3].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
          <label>
            City
            <select
              value={city}
              onChange={(e) => setCity(e.target.value as Order["city"])}
            >
              {catalog.cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Delivery date
            <input
              type="date"
              required
              min={minDate}
              max={maxDate}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Delivery window · Central time
            <select
              name="window"
              value={windowValue}
              aria-invalid={openWindows.length === 0}
              aria-describedby={windowNoteId}
              onChange={(e) => setChosenWindow(e.target.value)}
            >
              {openWindows.map((w) => (
                <option key={w} value={w}>
                  {windowLabel(w)}
                </option>
              ))}
            </select>
          </label>
          {windowNote && (
            <p id={WINDOW_NOTE_ID} className={windowNoteClass} role="alert">
              {windowNote}
            </p>
          )}
          {price && (
            <div className="book-price-breakdown">
              <p>{free} totes available</p>
              <p>Kit subtotal · {money(price.subtotalCents)}</p>
              <p>
                Tax ·{" "}
                {price.taxCents === null
                  ? "calculated at confirmation"
                  : money(price.taxCents)}
              </p>
              <p>
                Total ·{" "}
                {price.totalCents === null
                  ? `${money(price.subtotalCents)} + tax`
                  : money(price.totalCents)}
              </p>
              {price.totes > free && (
                <p>Choose a smaller kit or different dates.</p>
              )}
            </div>
          )}
          <label>
            Email
            <input
              name="email"
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <label>
            Delivery address
            <input name="address" required minLength={5} maxLength={200} />
          </label>
          <label>
            Pickup address if different
            <input name="pickup" minLength={5} maxLength={200} />
          </label>
          <label>
            Phone
            <input
              name="phone"
              required
              type="tel"
              pattern="\+?[0-9\s\(\)\.\-]{7,20}"
              placeholder="e.g. 501-555-0100"
            />
          </label>
          <label>
            Notes (optional)
            <input name="notes" maxLength={500} />
          </label>
          <TurnstileWidget
            action="checkout"
            serverUrl={baseURL}
            resetKey={turnstileReset}
            onToken={onTurnstileToken}
          />
          <button
            type="submit"
            disabled={busy || !price || price.totes > free || !windowValue}
          >
            Continue to payment
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
};

const ORDER_PAGE = 50;
const CARD_ISSUE_LIMIT = 100;
const QUEUE_PAGE = 50;
const ISSUE_CATEGORIES = [
  "delivery",
  "pickup",
  "missing_tote",
  "damaged_tote",
  "billing",
  "other",
] as const;
const ORDER_FILTERS = [
  ["", "All statuses"],
  ["booked", "Booked"],
  ["delivered", "Delivered"],
  ["picked_up", "Picked up"],
  ["cancelled", "Cancelled"],
] as const;

const humanize = (value: string) => value.replaceAll("_", " ");
const chicagoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(
    new Date()
  );
// Mark delivered stays locked until the order's start date (Chicago time).
const deliveryOpensOn = (order: Order) =>
  order.status === "booked" && order.startDate > chicagoToday()
    ? order.startDate
    : null;
// Delivered but not picked up after the return date (Chicago time).
const isOverdue = (order: Order) =>
  order.status === "delivered" && order.endDate < chicagoToday();
const nextStep = (order: Order) => {
  if (order.status === "booked") {
    return { expectedStatus: "booked", label: "Mark delivered" } as const;
  }
  if (order.status === "delivered") {
    return { expectedStatus: "delivered", label: "Mark picked up" } as const;
  }
  return null;
};
const orderQuery = (status: string, search: string) => ({
  limit: String(ORDER_PAGE),
  ...(status ? { status: status as Order["status"] } : {}),
  ...(search ? { q: search } : {}),
});
const issueQuery = ({
  status,
  category,
  before,
  limit,
}: {
  status: string;
  category: string;
  before?: string;
  limit: number;
}) => ({
  limit: String(limit),
  ...(status ? { status: status as Issue["status"] } : {}),
  ...(category ? { category: category as Issue["category"] } : {}),
  ...(before ? { before } : {}),
});
// A 409 from the server carries a user-facing reason (for example, the start-date lock).
const failureMessage = async (response: Response) => {
  if (response.status !== 409) {
    return message(response.status);
  }
  const body: unknown = await response.json().catch(() => null);
  const text =
    body && typeof body === "object" && "error" in body ? body.error : null;
  return typeof text === "string" ? text : message(409);
};

const lateDaysFor = (order: Order) =>
  Math.round(
    (Date.parse(chicagoToday()) - Date.parse(order.endDate)) / 86_400_000
  );
// Late pickup: the admin says who caused it. Only 'customer' adds the extra-week price
// per started week late; the server computes and records the fee.
const LatePickup = ({
  order,
  busy,
  change,
}: {
  order: Order;
  busy: boolean;
  change: (send: () => Promise<Response>) => Promise<void>;
}) => {
  // Charging is a second click: a misclick on the fee button bills the customer.
  const [confirming, setConfirming] = useState(false);
  const send = (lateReason: NonNullable<Order["lateReason"]>) =>
    change(() =>
      api.orders[":id"].$patch({
        param: { id: order.id },
        json: { action: "advance", expectedStatus: "delivered", lateReason },
      })
    );
  // The day count is a hint from this page's clock; the server sets the recorded fee.
  return (
    <fieldset>
      <legend>
        Mark picked up · about {lateDaysFor(order)} day(s) late. Who caused the
        delay?
      </legend>
      {confirming ? (
        <>
          <button
            disabled={busy}
            type="button"
            onClick={() => send("customer")}
          >
            Confirm late fee (one extra week per started week late)
          </button>
          <button
            disabled={busy}
            type="button"
            onClick={() => setConfirming(false)}
          >
            Back
          </button>
        </>
      ) : (
        <button
          disabled={busy}
          type="button"
          onClick={() => setConfirming(true)}
        >
          Customer wasn&rsquo;t ready · charge a late fee
        </button>
      )}
      <button disabled={busy} type="button" onClick={() => send("arkbins")}>
        We were late · no fee
      </button>
    </fieldset>
  );
};

const IssueQueue = () => {
  const [status, setStatus] = useState("open");
  const [category, setCategory] = useState("");
  const [rows, setRows] = useState<QueueIssue[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.issues
      .$get({ query: issueQuery({ status, category, limit: QUEUE_PAGE }) })
      .then(async (r) => {
        if (r.status !== 200) {
          throw new Error("Request failed");
        }
        const page = await r.json();
        if (active) {
          setRows(page);
          setHasMore(page.length === QUEUE_PAGE);
          setError("");
          setReady(true);
        }
        return null;
      })
      .catch(() => {
        if (active) {
          setError("Couldn’t load the issue queue. Refresh to try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [status, category]);
  const loadMore = async () => {
    const last = rows.at(-1);
    if (!last || busy) {
      return;
    }
    setBusy(true);
    try {
      const r = await api.issues.$get({
        query: issueQuery({
          status,
          category,
          before: last.createdAt,
          limit: QUEUE_PAGE,
        }),
      });
      if (r.status === 200) {
        const page = await r.json();
        setRows((prev) => [...prev, ...page]);
        setHasMore(page.length === QUEUE_PAGE);
      } else {
        setError(message(r.status));
      }
    } catch {
      setError(message(500));
    }
    setBusy(false);
  };
  return (
    <>
      <div>
        <label>
          Status
          <select
            name="status"
            value={status}
            onChange={(e) => {
              setReady(false);
              setStatus(e.target.value);
            }}
          >
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="">All</option>
          </select>
        </label>{" "}
        <label>
          Type
          <select
            name="category"
            value={category}
            onChange={(e) => {
              setReady(false);
              setCategory(e.target.value);
            }}
          >
            <option value="">All types</option>
            {ISSUE_CATEGORIES.map((k) => (
              <option key={k} value={k}>
                {humanize(k)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {!ready && !error && "Loading issues…"}
      {ready && !rows.length && <p>No issues match these filters.</p>}
      {ready &&
        rows.map((i) => (
          <article key={i.id}>
            <p>
              <strong>{humanize(i.category)}</strong> · {i.status}
              {i.binCode ? ` · ${i.binCode}` : ""} · opened{" "}
              {i.createdAt.slice(0, 10)}
            </p>
            <p>{i.description}</p>
            {i.resolution && <p>Resolution: {i.resolution}</p>}
            <p>
              Order {i.orderId} · {i.orderEmail} · starts {i.orderStartDate} ·{" "}
              {humanize(i.orderStatus)}
            </p>
            <a href={`/admin?q=${encodeURIComponent(i.orderId)}`}>Open order</a>
          </article>
        ))}
      {ready && hasMore && (
        <button disabled={busy} type="button" onClick={loadMore}>
          Load more issues
        </button>
      )}
    </>
  );
};

const OrderIssues = ({
  orderId,
  mine,
  admin,
  busy,
  change,
}: {
  orderId: string;
  mine: Issue[];
  admin: boolean;
  busy: boolean;
  change: (send: () => Promise<Response>) => Promise<void>;
}) => {
  const openCount = mine.filter((i) => i.status === "open").length;
  return (
    <details>
      <summary>
        {mine.length
          ? `Issues: ${openCount} open of ${mine.length}`
          : "Issues: none"}
      </summary>
      {mine.map((i) => (
        <div key={i.id}>
          <h3>
            {humanize(i.category)} · {i.status}
          </h3>
          <p>
            {i.binCode} {i.description}
          </p>
          <p>{i.resolution}</p>
          {admin && i.status === "open" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const resolution = String(
                  new FormData(e.currentTarget).get("resolution")
                );
                change(() =>
                  api.issues[":id"].$patch({
                    param: { id: i.id },
                    json: { action: "resolve", resolution },
                  })
                );
              }}
            >
              <label>
                Resolution
                <input required minLength={3} name="resolution" />
              </label>
              <button disabled={busy} type="submit">
                Resolve issue
              </button>
            </form>
          )}
          {admin && i.status === "resolved" && (
            <button
              disabled={busy}
              type="button"
              onClick={() =>
                change(() =>
                  api.issues[":id"].$patch({
                    param: { id: i.id },
                    json: { action: "reopen" },
                  })
                )
              }
            >
              Reopen issue
            </button>
          )}
        </div>
      ))}
      <details>
        <summary>Report an issue</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            change(() =>
              api.orders[":id"].issues.$post({
                param: { id: orderId },
                json: {
                  category: data.get("category") as Issue["category"],
                  description: String(data.get("description")),
                  binCode: String(data.get("binCode")) || undefined,
                },
              })
            );
          }}
        >
          <label>
            Category
            <select name="category">
              {ISSUE_CATEGORIES.map((k) => (
                <option key={k} value={k}>
                  {humanize(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sticker (optional)
            <input
              name="binCode"
              pattern="BIN-[0-9]{3}|DON-[0-9]{2}"
              placeholder="BIN-042"
            />
          </label>
          <label>
            What happened?
            <input required minLength={3} maxLength={1000} name="description" />
          </label>
          <button disabled={busy} type="submit">
            Submit issue
          </button>
        </form>
      </details>
    </details>
  );
};

const OverdueNote = ({
  admin,
  endDate,
}: {
  admin: boolean;
  endDate: string;
}) => (
  <p role="note">
    {admin
      ? `Overdue: return date ${endDate} has passed and the totes are not picked up yet.`
      : `Your return date, ${endDate}, has passed and pickup is still open. We’ll reach out to schedule it. A late fee applies only if the totes aren’t ready when we arrive.`}
  </p>
);

const paymentLabel = (payment: Order["payment"]) => {
  if (payment === "test") {
    return "Test order · no payment taken";
  }
  return payment === "paid" ? "Paid" : "Unpaid";
};

const OrderPrice = ({ order: o }: { order: Order }) => (
  <p>
    <strong>
      {o.totalCents === null
        ? `${money(o.subtotalCents)} + tax at confirmation`
        : money(o.totalCents)}
    </strong>{" "}
    · {paymentLabel(o.payment)}
  </p>
);

const OrderCard = ({
  order: o,
  admin,
  busy,
  cancel,
  setCancel,
  change,
  issues,
}: {
  order: Order;
  admin: boolean;
  busy: boolean;
  cancel: string;
  setCancel: (id: string) => void;
  change: (send: () => Promise<Response>) => Promise<void>;
  issues: Issue[];
}) => {
  const step = admin ? nextStep(o) : null;
  const opensOn = deliveryOpensOn(o);
  const overdue = isOverdue(o);
  const mine = issues.filter((i) => i.orderId === o.id);
  return (
    <article id={`order-${o.id}`}>
      <h2>
        {o.totes} totes · {humanize(o.status)}
        {overdue && <span> · Overdue</span>}
        {o.payment === "test" && (
          <span className="test-order-badge">Test order</span>
        )}
      </h2>
      {overdue && <OverdueNote admin={admin} endDate={o.endDate} />}
      <p>
        <small>Order {o.id}</small>
      </p>
      <p>
        {o.startDate} ({o.deliveryWindow}) → {o.endDate} · {o.city}
      </p>
      <p>
        {o.deliveryAddress} · {o.contactPhone} · Pickup at{" "}
        {o.pickupAddress || o.deliveryAddress}
      </p>
      {admin && (
        <p>
          {o.email}
          {o.notes ? ` · ${o.notes}` : ""}
        </p>
      )}
      <OrderPrice order={o} />
      {o.lateDays !== null && (
        <p role="note">
          Picked up {o.lateDays} day(s) late ·{" "}
          {o.lateReason === "customer" &&
            `customer wasn't ready · late fee ${money(o.lateFeeCents)} before tax (included above)`}
          {o.lateReason === "arkbins" && "ArkBins was late · no fee"}
        </p>
      )}
      {step && overdue && <LatePickup busy={busy} change={change} order={o} />}
      {step && !overdue && (
        <button
          disabled={busy || opensOn !== null}
          type="button"
          onClick={() =>
            change(() =>
              api.orders[":id"].$patch({
                param: { id: o.id },
                json: {
                  action: "advance",
                  expectedStatus: step.expectedStatus,
                },
              })
            )
          }
        >
          {step.label}
        </button>
      )}
      {step && opensOn && (
        <p role="note">
          {step.label} is locked until the start date, {opensOn} (Chicago time).
        </p>
      )}
      {o.status === "booked" && (
        <button
          disabled={busy}
          type="button"
          onClick={() => {
            if (cancel === o.id) {
              change(() =>
                api.orders[":id"].$patch({
                  param: { id: o.id },
                  json: { action: "cancel" },
                })
              );
            } else {
              setCancel(o.id);
            }
          }}
        >
          {cancel === o.id ? "Confirm cancellation" : "Cancel booking"}
        </button>
      )}
      <OrderIssues
        admin={admin}
        busy={busy}
        change={change}
        mine={mine}
        orderId={o.id}
      />
    </article>
  );
};

const MovePanel = ({ order, name }: { order: Order; name: string }) => {
  const [workspace, setWorkspace] = useState<OrderMoveWorkspace>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const url = `${baseURL}/api/orders/${encodeURIComponent(order.id)}/setup`;
  const display = {
    reference: order.id,
    binsRequested: order.totes,
    packageName: order.kit,
    includeDonationBin: order.donationTotes > 0,
  };
  const open = async () => {
    setSaving(true);
    setError("");
    try {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) {
        setError("Unable to access this move.");
        setSaving(false);
        return;
      }
      const { setup } = await r.json();
      setWorkspace(
        createFreshOrderWorkspace({
          ...display,
          orderRef: order.id,
          customerName: name,
          rooms: setup?.rooms,
          members: setup?.members,
          onboardingComplete: Boolean(setup),
        })
      );
      setEditing(!setup);
    } catch {
      setError("Could not load your rooms. Try again.");
    }
    setSaving(false);
  };
  const save = async (next: OrderMoveWorkspace) => {
    setSaving(true);
    setError("");
    try {
      const r = await fetch(url, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rooms: next.rooms, members: next.members }),
      });
      if (!r.ok) {
        setError("Unable to access this move.");
        setSaving(false);
        return;
      }
      setWorkspace(next);
      setEditing(false);
    } catch {
      setError("Could not save your move. Please try again.");
    }
    setSaving(false);
  };
  return (
    <section>
      {error && <p role="alert">{error}</p>}
      {!workspace && (
        <button
          className="btn btn-primary"
          type="button"
          disabled={saving}
          onClick={open}
        >
          Set up or view my move
        </button>
      )}
      {workspace && editing && (
        <dialog
          aria-label="Set up your move"
          className="move-dialog"
          ref={(el) => {
            if (el && !el.open) {
              el.showModal();
            }
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!saving) {
              setWorkspace(undefined);
              setError("");
            }
          }}
        >
          <fieldset className="move-setup-viewport" disabled={saving}>
            {error && <p role="alert">{error}</p>}
            <MoveSetupWizard
              order={display}
              workspace={workspace}
              onComplete={save}
              onSkip={() => {
                setWorkspace(undefined);
                setError("");
              }}
            />
          </fieldset>
        </dialog>
      )}
      {workspace && !editing && (
        <div>
          <h3>My move</h3>
          <p>{workspace.rooms.join(" · ")}</p>
          <p>{workspace.members.map((m) => m.name).join(", ")}</p>
          <button type="button" onClick={() => setEditing(true)}>
            Edit rooms and helpers
          </button>
          <MoveBoard orderId={order.id} />
        </div>
      )}
    </section>
  );
};
const OrderFilterBar = ({
  admin,
  feed,
}: {
  admin: boolean;
  feed: OrderFeed;
}) => (
  <div className="ops-filter-bar">
    <form
      className="rapid-scan-form"
      onSubmit={(e) => {
        e.preventDefault();
        feed.setSearch(feed.draft.trim());
      }}
    >
      <label htmlFor="order-search" className="visually-hidden">
        Search orders
      </label>
      <input
        id="order-search"
        className="rapid-scan-input"
        type="search"
        name="q"
        value={feed.draft}
        maxLength={100}
        placeholder={admin ? "Customer email or order ID" : "Order ID"}
        onChange={(e) => feed.setDraft(e.target.value)}
      />
      <button type="submit" className="btn btn-primary btn-sm">
        Search
      </button>
      {(feed.search || feed.draft) && (
        <button
          type="button"
          className="btn btn-outline-clean btn-sm"
          onClick={() => {
            feed.setDraft("");
            feed.setSearch("");
          }}
        >
          Clear
        </button>
      )}
    </form>
    <fieldset className="ledger-filters">
      <legend className="visually-hidden">Filter by status</legend>
      {ORDER_FILTERS.map(([value, text]) => (
        <button
          key={value}
          type="button"
          aria-pressed={feed.status === value}
          className={`member-chip sm${feed.status === value ? " active" : ""}`}
          onClick={() => feed.setStatus(value)}
        >
          {text}
        </button>
      ))}
    </fieldset>
  </div>
);

// One page of orders plus the open issues they carry, shared by both panels.
const useOrderFeed = (initialSearch: string) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState(initialSearch);
  const [draft, setDraft] = useState(initialSearch);
  const [hasMore, setHasMore] = useState(false);
  const [cancel, setCancel] = useState("");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      api.orders.$get(
        { query: orderQuery(status, search) },
        { init: { cache: version ? "reload" : "no-store" } }
      ),
      api.issues.$get({
        query: issueQuery({
          status: "",
          category: "",
          limit: CARD_ISSUE_LIMIT,
        }),
      }),
    ])
      .then(async ([a, b]) => {
        if (a.status !== 200 || b.status !== 200) {
          throw new Error("Request failed");
        }
        const rows = await a.json();
        const tickets = await b.json();
        if (active) {
          setOrders(rows);
          setIssues(tickets);
          setHasMore(rows.length === ORDER_PAGE);
          setReady(true);
        }
        return null;
      })
      .catch(() => {
        if (active) {
          setError("Couldn’t load orders. Refresh to try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [version, status, search]);
  const change = async (send: () => Promise<Response>) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await send();
      if (!response.ok) {
        setError(await failureMessage(response));
        setBusy(false);
        return;
      }
      setReady(false);
      setVersion((v) => v + 1);
    } catch {
      setError(message(500));
    }
    setBusy(false);
  };
  const loadMore = async () => {
    const last = orders.at(-1);
    if (!last || busy) {
      return;
    }
    setBusy(true);
    try {
      const r = await api.orders.$get({
        query: { ...orderQuery(status, search), before: last.createdAt },
      });
      if (r.status === 200) {
        const rows = await r.json();
        setOrders((prev) => [...prev, ...rows]);
        setHasMore(rows.length === ORDER_PAGE);
      } else {
        setError(message(r.status));
      }
    } catch {
      setError(message(500));
    }
    setBusy(false);
  };
  return {
    orders,
    issues,
    status,
    setStatus,
    search,
    setSearch,
    draft,
    setDraft,
    hasMore,
    cancel,
    setCancel,
    error,
    setError,
    busy,
    ready,
    change,
    handleLoadMore: loadMore,
  };
};
type OrderFeed = ReturnType<typeof useOrderFeed>;

const emptyText = (feed: OrderFeed) =>
  feed.search || feed.status
    ? "No orders match these filters."
    : "No orders yet.";

const OrderPager = ({ feed }: { feed: OrderFeed }) =>
  feed.ready && feed.hasMore ? (
    <button
      className="btn btn-outline-clean"
      disabled={feed.busy}
      type="button"
      onClick={feed.handleLoadMore}
    >
      Load more orders
    </button>
  ) : null;

// Admin orders tab: live order cards with dispatch actions.
const OrderList = ({ feed }: { feed: OrderFeed }) => (
  <div className="panel-live admin-orders-list">
    {!feed.ready && !feed.error && <p className="table-sub">Loading orders…</p>}
    {feed.ready && !feed.orders.length && (
      <p className="table-sub">{emptyText(feed)}</p>
    )}
    {feed.ready &&
      feed.orders.map((o) => (
        <div className="admin-panel order-dispatch-card" key={o.id}>
          <OrderCard
            admin
            busy={feed.busy}
            cancel={feed.cancel}
            change={feed.change}
            issues={feed.issues}
            order={o}
            setCancel={feed.setCancel}
          />
        </div>
      ))}
    <OrderPager feed={feed} />
  </div>
);

const signOut = async (onError: (text: string) => void) => {
  try {
    const result = await authClient.signOut();
    if (result.error) {
      onError("Sign out failed. Try again.");
      return;
    }
    location.replace("/");
  } catch {
    onError("Sign out failed. Try again.");
  }
};

const PanelError = ({ text }: { text: string }) =>
  text ? (
    <p className="panel-live-alert" role="alert">
      {text}
    </p>
  ) : null;

// ---------- Admin panel ----------

const ADMIN_TABS = new Set<string>([
  "overview",
  "orders",
  "issues",
  "inventory",
]);
const adminTabFrom = (path: string, tab: unknown): AdminTab => {
  if (path === "/admin/issues") {
    return "issues";
  }
  if (path.startsWith("/admin/orders/")) {
    return "orders";
  }
  return typeof tab === "string" && ADMIN_TABS.has(tab)
    ? (tab as AdminTab)
    : "overview";
};
// /admin/orders/:id (old demo links) opens the orders tab filtered to that order.
const orderIdFromPath = (path: string) => {
  const match = /^\/admin\/orders\/(?<id>[^/]+)/u.exec(path);
  try {
    return decodeURIComponent(match?.groups?.id ?? "");
  } catch {
    return "";
  }
};

type Health = InferResponseType<typeof api.admin.health.$get, 200>;
type Inventory = InferResponseType<typeof api.admin.inventory.$get, 200>;

const OVERVIEW_ERROR =
  "Couldn’t load today’s operations. Refresh to try again.";

// Overview data: the next stops plus capacity and health checks. Loaded on
// every admin tab so the sidebar badges stay accurate.
const useAdminOverview = () => {
  const [stops, setStops] = useState<Order[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [health, setHealth] = useState<Health>();
  const [inventory, setInventory] = useState<Inventory>();
  useEffect(() => {
    let active = true;
    const fail = () => active && setError(OVERVIEW_ERROR);
    const page = (status: Order["status"]) =>
      api.orders.$get({ query: { limit: "100", status } }).then((r) => {
        if (r.status !== 200) {
          throw new Error("Request failed");
        }
        return r.json();
      });
    Promise.all([page("booked"), page("delivered")])
      .then(([booked, delivered]) => {
        if (active) {
          setStops([...booked, ...delivered]);
          setReady(true);
        }
        return null;
      })
      .catch(fail);
    api.admin.health
      .$get()
      .then(async (r) => {
        if (r.status !== 200) {
          return fail();
        }
        const body = await r.json();
        return active && setHealth(body);
      })
      .catch(fail);
    api.admin.inventory
      .$get()
      .then(async (r) => {
        if (r.status !== 200) {
          return fail();
        }
        const body = await r.json();
        return active && setInventory(body);
      })
      .catch(fail);
    return () => {
      active = false;
    };
  }, []);
  const crew = useCrew();
  return { stops, ready, error, health, inventory, ...crew };
};

type FleetSummaryBody = InferResponseType<
  typeof api.admin.fleet.$get,
  200
>["summary"];
type StaffBody = InferResponseType<typeof api.admin.staff.$get, 200>["staff"];
type DispatchRow = InferResponseType<
  typeof api.admin.dispatch.$get,
  200
>["dispatch"][number];

// Fleet counts, the driver roster and each open order's dispatch row for the overview.
const useCrew = () => {
  const [fleet, setFleet] = useState<FleetSummaryBody>();
  const [staff, setStaff] = useState<StaffBody>([]);
  const [dispatch, setDispatch] = useState<Record<string, DispatchRow>>({});
  const [crewError, setCrewError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    // A reload after a staff change skips the browser cache.
    const init = { init: { cache: version ? "reload" : "no-store" } } as const;
    const fail = () =>
      active && setCrewError("Couldn’t load drivers and fleet counts.");
    api.admin.fleet
      .$get({ query: { view: "summary" } }, init)
      .then(async (r) => {
        if (r.status !== 200) {
          return fail();
        }
        const body = await r.json();
        return active && setFleet(body.summary);
      })
      .catch(fail);
    api.admin.staff
      .$get(undefined, init)
      .then(async (r) => {
        if (r.status !== 200) {
          return fail();
        }
        const body = await r.json();
        return active && setStaff(body.staff);
      })
      .catch(fail);
    api.admin.dispatch
      .$get(undefined, init)
      .then(async (r) => {
        if (r.status !== 200) {
          return fail();
        }
        const body = await r.json();
        return (
          active &&
          setDispatch(
            Object.fromEntries(body.dispatch.map((d) => [d.orderId, d]))
          )
        );
      })
      .catch(fail);
    return () => {
      active = false;
    };
  }, [version]);
  const reloadCrew = useCallback(() => {
    setCrewError("");
    setVersion((v) => v + 1);
  }, []);
  const assign = useCallback(
    async (orderId: string, driverId: string | null) => {
      try {
        const r = await api.admin.orders[":id"].driver.$put({
          json: { driverId },
          param: { id: orderId },
        });
        if (r.status !== 200) {
          const body = (await r.json()) as { error?: string };
          setCrewError(body.error ?? "Couldn’t assign the driver.");
          return;
        }
        const body = await r.json();
        setCrewError("");
        setDispatch((current) => ({ ...current, [orderId]: body.dispatch }));
      } catch {
        setCrewError("Couldn’t assign the driver.");
      }
    },
    []
  );
  return {
    crewError,
    dispatch,
    fleet,
    handleAssign: assign,
    handleStaffChanged: reloadCrew,
    staff,
  };
};

// Keyed by the URL search so a dispatch link (?q=) starts a fresh filtered feed.
const AdminOrders = ({ initialSearch }: { initialSearch: string }) => {
  const feed = useOrderFeed(initialSearch);
  return (
    <div className="admin-stack">
      <div className="admin-page-head">
        <h1>Orders &amp; Dispatch</h1>
        <div className="admin-head-actions">
          <Link to="/book" className="btn btn-primary btn-sm">
            + New Booking
          </Link>
        </div>
      </div>
      <PanelError text={feed.error} />
      <OrderFilterBar admin feed={feed} />
      <OrderList feed={feed} />
    </div>
  );
};

// Full-page admin screens under /admin: a tote's record and an order's field steps.
type AdminPage =
  | { kind: "bin"; id: string }
  | { kind: "scan" | "drop"; id: string }
  | null;
export const adminPageFrom = (path: string): AdminPage => {
  const match =
    /^\/admin\/(?:bins\/(?<bin>[^/]+)|orders\/(?<order>[^/]+)\/(?<step>scan|drop))\/?$/u.exec(
      path
    );
  try {
    if (match?.groups?.bin) {
      return { id: decodeURIComponent(match.groups.bin), kind: "bin" };
    }
    if (match?.groups?.order && match.groups.step) {
      return {
        id: decodeURIComponent(match.groups.order),
        kind: match.groups.step as "scan" | "drop",
      };
    }
  } catch {
    return null;
  }
  return null;
};

const PAGE_CRUMB = { bin: "Inventory", drop: "Drop-Off", scan: "Pick & Load" };

// oxlint-disable-next-line complexity -- one admin shell routes every panel (unchanged here).
const AdminWorkspace = ({ profile }: { profile: Profile }) => {
  const path = location.pathname;
  const search = useRouterState({ select: (s) => s.location.search });
  const navigate = useNavigate();
  const page = adminPageFrom(path);
  const tab =
    page?.kind === "bin" ? "inventory" : adminTabFrom(path, search.tab);
  const initialSearch =
    orderIdFromPath(path) ||
    (typeof search.q === "string" ? search.q.trim() : "");
  const overview = useAdminOverview();
  const [error, setError] = useState("");
  return (
    <AdminShell
      activeTab={tab}
      breadcrumb={page ? `${PAGE_CRUMB[page.kind]} / ${page.id}` : undefined}
      name={profile.name}
      email={profile.email}
      activeOrders={overview.ready ? overview.stops.length : undefined}
      openIssues={overview.health?.openIssues}
      onSignOut={() => signOut(setError)}
    >
      <PanelError text={error} />
      {page?.kind === "scan" && <PickLoadPage orderId={page.id} />}
      {page?.kind === "drop" && <DropOffPage orderId={page.id} />}
      {page?.kind === "bin" && <FleetUnitPage binId={page.id} />}
      {!page && tab === "overview" && (
        <PanelError text={overview.error || overview.crewError} />
      )}
      {!page && tab === "overview" && (
        <AdminOverview
          orders={overview.stops}
          capacity={overview.inventory?.today ?? undefined}
          flow={overview.inventory?.totes}
          health={overview.health}
          fleet={overview.fleet}
          staff={overview.staff}
          dispatch={overview.dispatch}
          today={chicagoToday()}
          ready={overview.ready}
          onLocate={(q) =>
            navigate({ to: "/admin", search: { tab: "orders", q } })
          }
          onAssign={overview.handleAssign}
          onStaffChanged={overview.handleStaffChanged}
        />
      )}
      {!page && tab === "orders" && (
        <AdminOrders key={initialSearch} initialSearch={initialSearch} />
      )}
      {!page && tab === "issues" && (
        <div className="admin-stack panel-live">
          <div className="admin-page-head">
            <h1>Issue queue</h1>
          </div>
          <div className="admin-panel">
            <IssueQueue />
          </div>
        </div>
      )}
      {!page && tab === "inventory" && (
        <div className="admin-stack panel-live">
          <div className="admin-page-head">
            <h1>Inventory Ledger</h1>
            <div className="admin-head-actions">
              <Link
                to="/stickers"
                search={STICKER_SHEET_DEFAULTS}
                className="btn btn-outline-clean btn-sm"
              >
                Print stickers
              </Link>
            </div>
          </div>
          <FleetPanel
            key={fleetFilterFrom(search.fleet)}
            filter={fleetFilterFrom(search.fleet)}
          />
          <div className="admin-panel">
            <AdminToteLedger admin />
          </div>
        </div>
      )}
    </AdminShell>
  );
};

// ---------- Customer panel ----------

const CUSTOMER_TABS = new Set<string>([
  "overview",
  "rentals",
  "scan",
  "new-rental",
  "account",
]);
const customerTabFrom = (tab: unknown): CustomerTab =>
  typeof tab === "string" && CUSTOMER_TABS.has(tab)
    ? (tab as CustomerTab)
    : "overview";

const openBillingPortal = async (onError: (text: string) => void) => {
  const unavailable =
    "Billing portal is unavailable until Stripe is connected.";
  try {
    const result = await authClient.subscription.billingPortal({
      returnUrl: `${location.origin}/dashboard?tab=account`,
      disableRedirect: true,
    });
    if (result.data?.url) {
      location.assign(result.data.url);
      return;
    }
    onError(unavailable);
  } catch {
    onError(unavailable);
  }
};

const RentalDetail = ({
  feed,
  orderId,
  profile,
}: {
  feed: OrderFeed;
  orderId: string;
  profile: Profile;
}) => {
  const listed = feed.orders.find((o) => o.id === orderId);
  const fetched = useOrder(listed || !feed.ready ? "" : orderId);
  const order = listed ?? fetched.order;
  return (
    <div className="admin-stack">
      <div className="rental-workspace-head">
        <div className="rental-workspace-head-left">
          <Link
            to="/dashboard"
            search={{ tab: "rentals" }}
            className="back-link"
          >
            ← All Rentals
          </Link>
          {order && (
            <div className="rental-workspace-title-row">
              <h1>{kitName(order.kit)}</h1>
              <span
                className={`status-chip ${customerStatus(order.status).chip}`}
              >
                {customerStatus(order.status).label}
              </span>
            </div>
          )}
        </div>
      </div>
      {feed.ready && !order && (
        <p className="table-sub">
          {fetched.done ? "Rental not found." : "Loading rental…"}
        </p>
      )}
      {order && (
        <div className="panel-live admin-orders-list">
          <div className="admin-panel order-dispatch-card">
            <OrderCard
              admin={false}
              busy={feed.busy}
              cancel={feed.cancel}
              change={feed.change}
              issues={feed.issues}
              order={order}
              setCancel={feed.setCancel}
            />
            {profile.id === order.userId && isActiveOrder(order.status) && (
              <MovePanel order={order} name={profile.name} />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const ScanTotes = ({
  feed,
  profile,
}: {
  feed: OrderFeed;
  profile: Profile;
}) => {
  const order = splitMoves(feed.orders).active.find(
    (o) => o.userId === profile.id
  );
  return (
    <div className="admin-stack">
      <div className="admin-page-head">
        <h1>Scan Totes</h1>
      </div>
      <div className="admin-panel panel-live">
        {!feed.ready && <p className="table-sub">Loading your move…</p>}
        {feed.ready && !order && (
          <p className="table-sub">
            Scan totes once a rental is booked. Each QR sticker opens the tote
            on your phone camera.
          </p>
        )}
        {order && (
          <>
            <p className="table-sub">
              Point your phone camera at any tote sticker, or open your move
              board to track rooms and contents.
            </p>
            <MovePanel order={order} name={profile.name} />
          </>
        )}
      </div>
    </div>
  );
};

const AccountTab = ({
  profile,
  onError,
  onSignOut,
}: {
  profile: Profile;
  onError: (text: string) => void;
  onSignOut: () => void;
}) => (
  <div className="admin-stack panel-live">
    <div className="admin-page-head">
      <h1>Account</h1>
    </div>
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2>Profile</h2>
      </div>
      <p>
        <strong>{profile.name}</strong>
        <br />
        <span className="table-sub">{profile.email}</span>
      </p>
      <div className="admin-head-actions">
        <button
          type="button"
          className="btn btn-outline-clean btn-sm"
          onClick={() => openBillingPortal(onError)}
        >
          Manage billing
        </button>
        <button
          type="button"
          className="btn btn-outline-clean btn-sm"
          onClick={onSignOut}
        >
          Sign out
        </button>
      </div>
    </div>
    <SavedAddressPanel />
    <div className="admin-panel">
      <div className="admin-panel-head">
        <h2>Moves I’m helping with</h2>
      </div>
      <HelpingList enabled />
    </div>
  </div>
);

// A rental opened by link that is not in the first page of the feed.
const useOrder = (id: string) => {
  const [order, setOrder] = useState<Order>();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!id) {
      return;
    }
    let active = true;
    api.orders[":id"]
      .$get({ param: { id } })
      .then(async (r) => {
        const body = r.status === 200 ? await r.json() : undefined;
        if (active) {
          setOrder(body);
          setDone(true);
        }
        return null;
      })
      .catch(() => active && setDone(true));
    return () => {
      active = false;
    };
  }, [id]);
  return { order, done };
};

// My Rentals has its own feed so its filters never change the other tabs.
const CustomerRentals = () => {
  const feed = useOrderFeed("");
  return (
    <>
      <div className="admin-page-head">
        <div>
          <h1>My Rentals</h1>
        </div>
        <div className="admin-head-actions">
          <Link
            to="/dashboard"
            search={{ tab: "new-rental" }}
            className="btn btn-primary btn-sm"
          >
            + Book a Rental
          </Link>
        </div>
      </div>
      <PanelError text={feed.error} />
      <OrderFilterBar admin={false} feed={feed} />
      {feed.ready && !feed.orders.length && (
        <p className="table-sub">{emptyText(feed)}</p>
      )}
      <MoveLists orders={feed.orders} />
      <OrderPager feed={feed} />
    </>
  );
};

const CustomerWorkspace = ({ profile }: { profile: Profile }) => {
  const search = useRouterState({ select: (s) => s.location.search });
  const tab = customerTabFrom(search.tab);
  const orderId = typeof search.order === "string" ? search.order : "";
  const feed = useOrderFeed("");
  const [error, setError] = useState("");
  const { active } = splitMoves(feed.orders);
  const progress = useProgress(tab === "overview" && active.length > 0);
  const onSignOut = () => signOut(setError);
  return (
    <CustomerShell
      activeTab={tab}
      name={profile.name}
      email={profile.email}
      rentalsCount={feed.ready ? feed.orders.length : undefined}
      hasActiveRental={active.length > 0}
      onSignOut={onSignOut}
    >
      <PanelError text={error || feed.error} />
      {tab === "overview" && (
        <CustomerOverview
          orders={feed.orders}
          name={profile.name}
          today={chicagoToday()}
          ready={feed.ready}
          progress={progress}
        />
      )}
      {tab === "rentals" && !orderId && <CustomerRentals />}
      {tab === "rentals" && orderId && (
        <RentalDetail feed={feed} orderId={orderId} profile={profile} />
      )}
      {tab === "scan" && <ScanTotes feed={feed} profile={profile} />}
      {tab === "new-rental" && (
        <div className="customer-embedded-wizard">
          <div className="admin-page-head">
            <div>
              <h1>Book a Rental</h1>
            </div>
          </div>
          <BookingWizard initialStep={1} />
        </div>
      )}
      {tab === "account" && (
        <AccountTab
          profile={profile}
          onError={setError}
          onSignOut={onSignOut}
        />
      )}
    </CustomerShell>
  );
};

const Workspace = ({ profile }: { profile: Profile }) => {
  const admin = profile.role === "admin";
  const path = location.pathname;
  const wrongPanel = admin
    ? path === "/dashboard" || path.startsWith("/dashboard/")
    : path.startsWith("/admin");
  // Each role has its own panel: customers never see /admin, admins land on operations.
  useEffect(() => {
    if (wrongPanel) {
      location.replace(admin ? "/admin" : "/dashboard");
    }
  }, [wrongPanel, admin]);
  if (wrongPanel) {
    return null;
  }
  return admin ? (
    <AdminWorkspace profile={profile} />
  ) : (
    <CustomerWorkspace profile={profile} />
  );
};
export const Rentals = () => {
  const [profile, setProfile] = useState<Profile | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    // Runs before the account check so the invite token survives a sign-in redirect.
    if (location.pathname === JOIN_PATH) {
      stashInviteToken(location.hash, safeStorage(browserStorage()));
    }
    api.me
      .$get()
      .then(async (r) => {
        if (r.status === 200) {
          setProfile(await r.json());
        } else if (Number(r.status) === 401) {
          setProfile(null);
        } else {
          setError(message(r.status));
        }
        return null;
      })
      .catch(() => setError("Cannot load your account. Refresh to retry."));
  }, []);
  useEffect(() => {
    if (profile === undefined) {
      return;
    }
    const here = location.pathname;
    if (profile === null && isProtectedPath(here)) {
      location.replace(
        `/sign-in?next=${encodeURIComponent(here + location.search)}`
      );
      return;
    }
    if (profile && here === "/sign-in") {
      location.replace(nextPathFrom(location.search));
    }
  }, [profile]);
  if (
    profile &&
    typeof window !== "undefined" &&
    isPanelPath(location.pathname)
  ) {
    return (
      <>
        {error && <p role="alert">{error}</p>}
        <Workspace profile={profile} />
      </>
    );
  }
  return (
    <section className="account-shell rentals">
      <header>
        <a href="/" className="brand-word">
          ARKBINS
        </a>
        {profile?.role === "admin" && <a href="/admin">Admin</a>}
        {profile && (
          <button type="button" onClick={() => signOut(setError)}>
            Sign out
          </button>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      <AccountGate error={error} profile={profile} />
    </section>
  );
};

// Signed-in panel URLs render the full-bleed admin or customer shell.
const isPanelPath = (path: string) =>
  path === "/my-move" ||
  path === "/dashboard" ||
  path.startsWith("/dashboard/") ||
  path === "/admin" ||
  path.startsWith("/admin/");

const guestPath = (path: string) =>
  path === "/book" || path === "/book/success" || path === "/book/cancel";

const AccountGate = ({
  error,
  profile,
}: {
  error: string;
  profile: Profile | null | undefined;
}) => {
  if (profile === undefined) {
    return error ? null : "Checking account…";
  }
  const path = typeof window === "undefined" ? "" : location.pathname;
  if (path === "/book/success") {
    return <CheckoutSuccess />;
  }
  if (path === "/book/cancel") {
    return <CheckoutCancel />;
  }
  if (profile === null) {
    return path === "/book" ? <Booking /> : <Login />;
  }
  if (guestPath(path) && path !== "/book") {
    return null;
  }
  return <MovePage path={path} profile={profile} />;
};

// Signed-in pages reached from a QR sticker or a helper invite link.
const MovePage = ({ path, profile }: { path: string; profile: Profile }) => {
  if (path === JOIN_PATH) {
    return <JoinInvite />;
  }
  const binCode = binCodeFromPath(path);
  return binCode ? (
    <BinLookup code={binCode} />
  ) : (
    <Workspace profile={profile} />
  );
};
