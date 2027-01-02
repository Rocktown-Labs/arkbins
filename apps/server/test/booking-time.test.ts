// Pure boundary checks for same-day delivery, in Arkansas (America/Chicago) time.
import { describe, expect, test } from "bun:test";

import { bookingTimeError, today } from "../src/order-policy";

const started =
  "That delivery window has already started. Choose a later window or day.";
const past = "Start date must be today or later";

describe("bookingTimeError", () => {
  test("a window is bookable until the minute it starts", () => {
    // 5:59 and 6:00 AM CST on Dec 20, 2026.
    const at559 = new Date("2026-12-20T11:59:00Z");
    const at600 = new Date("2026-12-20T12:00:00Z");
    expect(bookingTimeError("2026-12-20", "06-08", at559)).toBeNull();
    expect(bookingTimeError("2026-12-20", "06-08", at600)).toBe(started);
    expect(bookingTimeError("2026-12-20", "08-10", at600)).toBeNull();

    // 7:59 and 8:00 AM CST on Dec 20, 2026.
    const at759 = new Date("2026-12-20T13:59:00Z");
    const at800 = new Date("2026-12-20T14:00:00Z");
    expect(bookingTimeError("2026-12-20", "08-10", at759)).toBeNull();
    expect(bookingTimeError("2026-12-20", "08-10", at800)).toBe(started);
    expect(bookingTimeError("2026-12-20", "10-12", at800)).toBeNull();
  });

  test("the noon window is 12-14 and closes at 12:00, not 1:00", () => {
    const at1159 = new Date("2026-12-20T17:59:00Z");
    const at1200 = new Date("2026-12-20T18:00:00Z");
    expect(bookingTimeError("2026-12-20", "12-14", at1159)).toBeNull();
    expect(bookingTimeError("2026-12-20", "12-14", at1200)).toBe(started);
    expect(bookingTimeError("2026-12-20", "14-16", at1200)).toBeNull();
  });

  test("after the last window starts, today is closed and tomorrow is open", () => {
    const at1600 = new Date("2026-12-20T22:00:00Z");
    expect(bookingTimeError("2026-12-20", "16-18", at1600)).toBe(started);
    expect(bookingTimeError("2026-12-20", "18-20", at1600)).toBeNull();
    const at1759 = new Date("2026-12-20T23:59:00Z");
    expect(bookingTimeError("2026-12-20", "18-20", at1759)).toBeNull();
    const at1800 = new Date("2026-12-21T00:00:00Z");
    expect(bookingTimeError("2026-12-20", "18-20", at1800)).toBe(started);
    expect(bookingTimeError("2026-12-21", "06-08", at1800)).toBeNull();
  });

  test("past dates are refused and the day rolls over at Arkansas midnight", () => {
    // 11:59 PM Dec 20 CST is already Dec 21 in UTC.
    const lateNight = new Date("2026-12-21T05:59:00Z");
    expect(today(lateNight)).toBe("2026-12-20");
    expect(bookingTimeError("2026-12-19", "16-18", lateNight)).toBe(past);
    expect(bookingTimeError("2026-12-21", "08-10", lateNight)).toBeNull();
    const midnight = new Date("2026-12-21T06:00:00Z");
    expect(bookingTimeError("2026-12-20", "16-18", midnight)).toBe(past);
    expect(bookingTimeError("2026-12-21", "08-10", midnight)).toBeNull();
  });

  test("daylight saving time shifts the UTC boundary by an hour", () => {
    // 5:59 and 6:00 AM CDT (UTC-5) on Jul 1, 2026.
    expect(
      bookingTimeError("2026-07-01", "06-08", new Date("2026-07-01T10:59:00Z"))
    ).toBeNull();
    expect(
      bookingTimeError("2026-07-01", "06-08", new Date("2026-07-01T11:00:00Z"))
    ).toBe(started);
    // 7:59 and 8:00 AM CDT (UTC-5) on Jul 1, 2026.
    expect(
      bookingTimeError("2026-07-01", "08-10", new Date("2026-07-01T12:59:00Z"))
    ).toBeNull();
    expect(
      bookingTimeError("2026-07-01", "08-10", new Date("2026-07-01T13:00:00Z"))
    ).toBe(started);
  });
});
