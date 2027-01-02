// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckoutSuccess } from "../../components/checkout-success";

const paidBody = {
  status: "paid",
  orderId: "0b7c2f1e-9d7a-4a51-8a3e-3d6c1c9f1a20",
  email: "renter@example.invalid",
  simulated: true,
  testInbox: false,
  signInEmailSent: false,
  summary: {
    kitName: "2 Bedroom",
    rentalLength: "2 weeks",
    totes: 40,
    dollies: 2,
    donationTotes: 0,
    startDate: "2027-07-05",
    endDate: "2027-07-19",
    deliveryWindow: "morning",
    deliveryAddress: "500 Woodlane St, Little Rock, AR",
    pickupAddress: "500 Woodlane St, Little Rock, AR",
    helpers: null,
    subtotalCents: 34_900,
    taxCents: 3010,
    totalCents: 37_910,
  },
};

type Reply = Response | Error;

const pendingReply = () => Response.json({ status: "pending", orderId: "p1" });

// Answers checkout status requests in order; other API calls get a 401.
const stubApi = (replies: Reply[]) => {
  const statusCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes("/api/checkout/status")) {
        return Promise.resolve(Response.json({}, { status: 401 }));
      }
      statusCalls.push(url);
      const reply = replies.shift() ?? Response.json(paidBody);
      return reply instanceof Error
        ? Promise.reject(reply)
        : Promise.resolve(reply);
    })
  );
  return statusCalls;
};

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("checkout confirmation page", () => {
  it("shows the order and how to get into the dashboard once paid", async () => {
    stubApi([Response.json(paidBody)]);
    render(<CheckoutSuccess sessionId="cs_test_1" />);
    await flush();
    expect(
      screen.getByRole("heading", { name: "You’re booked." })
    ).toBeTruthy();
    expect(
      screen.getByText("Test payment received ($379.10).", { exact: false })
    ).toBeTruthy();
    expect(screen.getByText("$379.10")).toBeTruthy();
    expect(screen.getByText("#0b7c2f1e")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Get into your dashboard" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Email me a sign-in link" })
    ).toBeTruthy();
    expect(
      screen.getAllByText("renter@example.invalid").length
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("link", { name: "Download on the App Store" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Test checkout. No money moved, no emails go out, and nothing will be delivered."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Get it on Google Play" })
    ).toBeTruthy();
  });

  it("notes that test-copy emails go to the test inbox when testInbox is true", async () => {
    stubApi([Response.json({ ...paidBody, simulated: true, testInbox: true })]);
    render(<CheckoutSuccess sessionId="cs_test_inbox" />);
    await flush();
    expect(
      screen.getByText(
        "Test checkout. No money moved and nothing will be delivered. Emails are saved to the test inbox."
      )
    ).toBeTruthy();
    expect(screen.queryByText("no emails go out", { exact: false })).toBeNull();
  });

  it("hides the test checkout notice on real paid orders", async () => {
    stubApi([
      Response.json({ ...paidBody, simulated: false, testInbox: false }),
    ]);
    render(<CheckoutSuccess sessionId="cs_live_1" />);
    await flush();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("keeps checking while Stripe is still confirming", async () => {
    const calls = stubApi([
      Response.json({ status: "pending", orderId: "p1" }),
      Response.json(paidBody),
    ]);
    render(<CheckoutSuccess sessionId="cs_test_2" />);
    await flush();
    expect(
      screen.getByRole("heading", { name: "Confirming your payment" })
    ).toBeTruthy();
    await flush(2000);
    expect(calls).toHaveLength(2);
    expect(
      screen.getByRole("heading", { name: "You’re booked." })
    ).toBeTruthy();
  });

  it("retries a failed request instead of saying the checkout is missing", async () => {
    const calls = stubApi([
      new TypeError("network down"),
      Response.json({ error: "bad gateway" }, { status: 502 }),
      Response.json(paidBody),
    ]);
    render(<CheckoutSuccess sessionId="cs_test_3" />);
    await flush();
    expect(screen.queryByText("We couldn’t find this checkout")).toBeNull();
    await flush(2000);
    await flush(2000);
    expect(calls).toHaveLength(3);
    expect(
      screen.getByRole("heading", { name: "You’re booked." })
    ).toBeTruthy();
  });

  it("asks for a refresh when Stripe takes longer than the polling budget", async () => {
    const calls = stubApi(Array.from({ length: 20 }, pendingReply));
    render(<CheckoutSuccess sessionId="cs_test_5" />);
    await flush();
    await flush(32_000);
    expect(calls).toHaveLength(15);
    expect(
      screen.getByRole("heading", { name: "Still confirming your payment" })
    ).toBeTruthy();
  });

  it("says when a checkout really doesn't exist", async () => {
    stubApi([Response.json({ status: "not_found" })]);
    render(<CheckoutSuccess sessionId="cs_test_4" />);
    await flush();
    expect(
      screen.getByRole("heading", { name: "We couldn’t find this checkout" })
    ).toBeTruthy();
  });
});
