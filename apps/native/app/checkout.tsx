// Payment: opens Stripe's hosted checkout in the in-app browser, then asks the server
// whether the order is paid (the same /api/checkout/status the website's return page uses).
import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";

import {
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  Hint,
  Loading,
  Notice,
  Screen,
  Title,
} from "@/components/ui";
import { Icon } from "@/components/vibrant/kit";
import { api } from "@/lib/api";
import { isStripeCheckoutUrl } from "@/lib/booking";
import { failure, send } from "@/lib/http";
import { shortRef } from "@/lib/shared";
import { C } from "@/theme/tokens";

type Status = "paid" | "pending" | "cancelled" | "expired" | "not_found";
const POLLS = 5;
const pause = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- setTimeout has no promise form in React Native.
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
const POLL_MS = 2000;

const CheckoutScreen = () => {
  const router = useRouter();
  // A deep link can leave any of these out, so each use checks first.
  const { url, sessionId, orderId } = useLocalSearchParams<{
    url?: string;
    sessionId?: string;
    orderId?: string;
  }>();
  const [status, setStatus] = useState<Status>();
  const [simulated, setSimulated] = useState(false);
  // The paid reply carries the real rental order id; the route param is the pending one.
  const [paidOrderId, setPaidOrderId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (!sessionId) {
      setError("This checkout link is incomplete. Start again from Book.");
      return;
    }
    for (let i = 0; i < POLLS; i += 1) {
      const statusUrl = new URL(api.checkout.status.$url());
      statusUrl.searchParams.set("session_id", sessionId);
      // oxlint-disable-next-line no-await-in-loop -- each poll waits for the one before it.
      const reply = await send<{
        status: Status;
        simulated?: boolean;
        orderId?: string | null;
      } | null>(statusUrl, { method: "GET" });
      if (!(reply.ok && reply.body)) {
        setError(failure(reply, "Could not check the payment. Try again."));
        return;
      }
      setError("");
      setStatus(reply.body.status);
      setSimulated(Boolean(reply.body.simulated));
      if (reply.body.status === "paid") {
        setPaidOrderId(reply.body.orderId ?? null);
      }
      if (reply.body.status !== "pending" || i === POLLS - 1) {
        return;
      }
      // oxlint-disable-next-line no-await-in-loop -- spacing between polls is the point.
      await pause(POLL_MS);
    }
  }, [sessionId]);

  const openStripe = useCallback(async () => {
    if (!(url && isStripeCheckoutUrl(url))) {
      setError("This checkout link isn’t from Stripe.");
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(url, { dismissButtonStyle: "close" });
    } catch {
      setError("Could not open the payment page. Try again.");
    }
    await check();
  }, [check, url]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- open Stripe once when the screen mounts.
    void openStripe();
  }, [openStripe]);

  const cancel = async () => {
    if (!orderId) {
      setError("This checkout link is incomplete. Start again from Book.");
      return;
    }
    setBusy(true);
    const reply = await send(api.checkout.cancel.$url(), {
      method: "POST",
      json: { orderId },
    });
    setBusy(false);
    if (!reply.ok) {
      setError(failure(reply, "Could not cancel this checkout."));
      return;
    }
    setStatus("cancelled");
  };

  if (!status && !error) {
    return <Loading label="Opening secure checkout…" />;
  }
  return (
    <Screen>
      {status === "paid" ? (
        <Card>
          <Icon name="checkmark.seal.fill" size={44} color={C.coralText} />
          <Title>You’re booked</Title>
          <Body>
            {paidOrderId
              ? `Order ${shortRef(paidOrderId)} is paid.`
              : "Your order is paid."}{" "}
            We sent the confirmation to your email.
          </Body>
          {simulated ? (
            <Notice>
              TEST ORDER. No real payment was taken and nothing will be
              delivered.
            </Notice>
          ) : null}
          <Button
            label="See my orders"
            onPress={() => router.replace("/orders")}
          />
        </Card>
      ) : null}
      {status === "pending" ? (
        <Card>
          <Icon name="clock.fill" size={34} color={C.coralText} />
          <Heading>Payment not finished</Heading>
          <Hint>Stripe hasn’t confirmed this payment yet.</Hint>
          <Button
            label="Return to payment"
            onPress={() => {
              void openStripe();
            }}
          />
          <Button
            label="Check again"
            tone="secondary"
            onPress={() => {
              void check();
            }}
          />
          <Button
            label="Cancel this booking"
            tone="danger"
            busy={busy}
            onPress={() => {
              void cancel();
            }}
          />
        </Card>
      ) : null}
      {status === "cancelled" ||
      status === "expired" ||
      status === "not_found" ? (
        <Card>
          <Icon name="xmark.circle.fill" size={34} color={C.sage} />
          <Heading>
            Checkout {status === "expired" ? "expired" : "cancelled"}
          </Heading>
          <Body>
            No payment was taken. Your details are still on the Book tab.
          </Body>
          <Button label="Back to booking" onPress={() => router.back()} />
        </Card>
      ) : null}
      <ErrorText>{error}</ErrorText>
      {error && !status ? (
        <Button
          label="Try again"
          onPress={() => {
            void check();
          }}
        />
      ) : null}
    </Screen>
  );
};

export default CheckoutScreen;
