import { describe, expect, test } from "bun:test";

import {
  arkansasAt,
  isDailySweepHour,
  planTimeline,
  REVIEW_DELAY_DAYS,
} from "../src/rental-timeline";
import type { TimelineOrder } from "../src/rental-timeline";

const order = (patch: Partial<TimelineOrder>): TimelineOrder => ({
  id: "ord-1",
  email: "renter@example.test",
  name: "Jordan Avery",
  status: "booked",
  simulated: 0,
  startDate: "2027-03-10",
  endDate: "2027-03-24",
  deliveryWindow: "9 AM to 12 PM",
  deliveryAddress: "1 Main St",
  pickupAddress: null,
  totes: 20,
  dollies: 2,
  donationTotes: 1,
  returnedTotes: null,
  returnedDollies: null,
  lateDays: null,
  lateFeeCents: 0,
  totalCents: 25_000,
  deliveredAt: null,
  pickedUpAt: null,
  hasSetup: 0,
  openCharges: 0,
  chargesSettledAt: null,
  ...patch,
});

describe("rental timeline", () => {
  test("arkansasAt follows Central time across daylight saving", () => {
    // CST is UTC-6, CDT is UTC-5.
    expect(new Date(arkansasAt("2027-01-15", 9)).toISOString()).toBe(
      "2027-01-15T15:00:00.000Z"
    );
    expect(new Date(arkansasAt("2027-07-15", 9)).toISOString()).toBe(
      "2027-07-15T14:00:00.000Z"
    );
  });

  test("simulated and cancelled orders plan nothing", () => {
    expect(planTimeline(order({ simulated: 1 }))).toEqual([]);
    expect(planTimeline(order({ status: "cancelled" }))).toEqual([]);
  });

  test("booked orders get a reminder at 9 AM the day before delivery", () => {
    const [reminder] = planTimeline(order({}));
    expect(reminder?.action).toBe("email.delivery_reminder");
    expect(reminder?.dueAt).toBe(arkansasAt("2027-03-09", 9));
    // Never on delivery day itself: the email says "tomorrow".
    expect(reminder?.expiresAt).toBe(arkansasAt("2027-03-10", 0));
  });

  test("delivered orders get a welcome now and a pickup notice at 7 AM on pickup day", () => {
    const deliveredAt = "2027-03-10T16:30:00.000Z";
    const plan = planTimeline(order({ status: "delivered", deliveredAt }));
    expect(plan.map((p) => p.action)).toEqual([
      "email.totes_delivered",
      "email.pickup_notice",
    ]);
    expect(plan[0]?.dueAt).toBe(Date.parse(deliveredAt));
    expect(plan[1]?.dueAt).toBe(arkansasAt("2027-03-24", 7));
    expect(plan[1]?.expiresAt).toBe(arkansasAt("2027-04-07", 7));
  });

  test("06-08 window orders get their pickup notice at 5 AM on pickup day", () => {
    const deliveredAt = "2027-03-10T16:30:00.000Z";
    const plan = planTimeline(
      order({ status: "delivered", deliveredAt, deliveryWindow: "06-08" })
    );
    expect(plan[1]?.action).toBe("email.pickup_notice");
    expect(plan[1]?.dueAt).toBe(arkansasAt("2027-03-24", 5));
    expect(plan[1]?.expiresAt).toBe(arkansasAt("2027-04-07", 5));
  });

  test("picked-up orders confirm the return now and ask for a review days later", () => {
    const pickedUpAt = "2027-03-24T20:00:00.000Z";
    const plan = planTimeline(order({ status: "picked_up", pickedUpAt }));
    expect(plan.map((p) => p.action)).toEqual([
      "email.return_processed",
      "email.review_request",
    ]);
    expect(plan[0]?.dueAt).toBe(Date.parse(pickedUpAt));
    expect(plan[1]?.dueAt).toBe(
      arkansasAt(`2027-03-${24 + REVIEW_DELAY_DAYS}`, 10)
    );
  });

  test("an open damage charge holds back the review ask", () => {
    const plan = planTimeline(
      order({
        status: "picked_up",
        pickedUpAt: "2027-03-24T18:00:00.000Z",
        openCharges: 1,
      })
    );
    expect(plan.map((step) => step.action)).toEqual(["email.return_processed"]);
  });

  test("a charge settled weeks later still gets the review ask, the next morning", () => {
    const plan = planTimeline(
      order({
        status: "picked_up",
        pickedUpAt: "2027-03-24T18:00:00.000Z",
        chargesSettledAt: "2027-04-20T15:00:00.000Z",
      })
    );
    const review = plan.find((step) => step.action === "email.review_request");
    expect(review?.dueAt).toBe(arkansasAt("2027-04-21", 10));
  });

  test("the safety sweep runs only in the 6 AM Arkansas hour", () => {
    expect(isDailySweepHour(Date.parse("2027-01-15T12:00:00Z"))).toBe(true);
    expect(isDailySweepHour(Date.parse("2027-07-15T11:00:00Z"))).toBe(true);
    expect(isDailySweepHour(Date.parse("2027-07-15T12:00:00Z"))).toBe(false);
  });
});
