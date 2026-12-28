import { createApiClient } from "@arkbins/api-client";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { baseURL } from "../lib/auth-client";

const { api } = createApiClient(baseURL, {
  init: { credentials: "omit" },
});

const STARS = [1, 2, 3, 4, 5] as const;

type Load =
  | { state: "loading" }
  | { state: "invalid" }
  | { state: "offline" }
  | { state: "early"; ref: string }
  | { state: "ready"; ref: string; rating: number; comment: string };

const thanksText = (rating: number) =>
  rating >= 4
    ? "Thanks for the stars. It helps a small local crew more than you know."
    : "Thanks for telling us. A person on our team reads every review under 4 stars and will reach out.";

const useReview = (order: string, token: string, initial: number) => {
  const [load, setLoad] = useState<Load>(
    order && token ? { state: "loading" } : { state: "invalid" }
  );
  useEffect(() => {
    if (!(order && token)) {
      return;
    }
    let live = true;
    const read = async () => {
      const response = await api.reviews
        .$get({ query: { order, t: token } })
        .catch(() => null);
      if (!live) {
        return;
      }
      if (!response) {
        setLoad({ state: "offline" });
        return;
      }
      if (!response.ok) {
        setLoad({ state: "invalid" });
        return;
      }
      const body = await response.json();
      setLoad(
        body.open
          ? {
              state: "ready",
              ref: body.ref,
              rating: body.review?.rating ?? initial,
              comment: body.review?.comment ?? "",
            }
          : { state: "early", ref: body.ref }
      );
    };
    void read();
    return () => {
      live = false;
    };
  }, [order, token, initial]);
  return load;
};

const Stars = ({
  value,
  onPick,
}: {
  value: number;
  onPick: (rating: number) => void;
}) => (
  <fieldset className="review-stars">
    <legend>Your rating</legend>
    {STARS.map((star) => (
      <button
        aria-label={`${star} of 5 stars`}
        aria-pressed={star <= value}
        className={star <= value ? "review-star on" : "review-star"}
        key={star}
        type="button"
        onClick={() => onPick(star)}
      >
        ★
      </button>
    ))}
  </fieldset>
);

const ReviewEditor = ({
  order,
  token,
  start,
}: {
  order: string;
  token: string;
  start: { ref: string; rating: number; comment: string };
}) => {
  const [rating, setRating] = useState(start.rating);
  const [comment, setComment] = useState(start.comment);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rating) {
      setError("Pick from 1 to 5 stars first.");
      return;
    }
    setBusy(true);
    setError("");
    const response = await api.reviews
      .$post({ json: { orderId: order, token, rating, comment } })
      .catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      setError("We could not save that. Please try again in a minute.");
      return;
    }
    setSaved(rating);
  };
  if (saved) {
    return (
      <output className="review-done">
        <h1>Review saved</h1>
        <p>{thanksText(saved)}</p>
        <button
          className="btn btn-outline-clean btn-sm"
          type="button"
          onClick={() => setSaved(0)}
        >
          Change my review
        </button>
      </output>
    );
  }
  return (
    <form
      className="review-form"
      onSubmit={(e) => {
        void submit(e);
      }}
    >
      <h1>How did your move go?</h1>
      <p>Order #{start.ref}</p>
      <Stars value={rating} onPick={setRating} />
      <label>
        Anything we should know? (optional)
        <textarea
          maxLength={2000}
          rows={5}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <button className="btn btn-primary" disabled={busy} type="submit">
        {busy ? "Saving…" : "Send review"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
};

// The page behind the stars in the review email. The signed link in the
// email stands in for sign-in, so nobody has to log in to leave stars.
export const ReviewPage = ({
  order,
  token,
  rating,
}: {
  order: string;
  token: string;
  rating: number;
}) => {
  const load = useReview(order, token, rating);
  if (load.state === "loading") {
    return <p className="table-sub">Loading…</p>;
  }
  if (load.state === "offline") {
    return (
      <div role="alert">
        <h1>We could not reach ArkBins</h1>
        <p>Check your connection, then reload this page.</p>
      </div>
    );
  }
  if (load.state === "invalid") {
    return (
      <div role="alert">
        <h1>This review link does not work</h1>
        <p>
          It may be cut off. Open the link from the email again, or write to
          hello@arkbins.com.
        </p>
      </div>
    );
  }
  if (load.state === "early") {
    return (
      <div>
        <h1>Reviews open after pickup</h1>
        <p>
          Order #{load.ref} is still out. We will email you once the totes are
          back.
        </p>
      </div>
    );
  }
  return <ReviewEditor order={order} start={load} token={token} />;
};
