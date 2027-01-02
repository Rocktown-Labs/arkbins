// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BookingWizard } from "../../components/booking-wizard";
import {
  DEFAULT_DELIVERY_WINDOW,
  DEFAULT_PICKUP_WINDOW,
  addDaysToIsoDate,
  createInitialBookingValues,
  formatReadableDate,
} from "../booking-validation";
import { shortWindowLabel } from "../packing-help";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("../../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: null }) },
}));

vi.mock("../../components/turnstile-widget", () => ({
  TurnstileWidget: () => null,
}));

const testNow = new Date("2027-01-11T18:00:00Z");
let initial: ReturnType<typeof createInitialBookingValues>;
let nextDay: string;
let dayAfter: string;

const jsonResponse = (body: unknown) => ({
  ok: true,
  json: () => Promise.resolve(body),
});

const stubFetch = (options: {
  suggestions?: unknown[];
  route?: { travel: boolean; miles: number; city: string };
}) => {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/address-search")) {
      return Promise.resolve(jsonResponse(options.suggestions ?? []));
    }
    if (url.endsWith("/api/move-route")) {
      return Promise.resolve(
        jsonResponse(
          options.route ?? { travel: false, miles: 0, city: "Little Rock" }
        )
      );
    }
    return Promise.resolve(jsonResponse({}));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const toggleMobileSummary = () => {
  const toggle = document.querySelector<HTMLElement>(".mobile-summary-toggle");
  if (!toggle) {
    throw new Error("Expected mobile summary toggle");
  }
  return toggle;
};

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(testNow);
  initial = createInitialBookingValues("small-home");
  nextDay = addDaysToIsoDate(initial.deliveryDate, 1);
  dayAfter = addDaysToIsoDate(initial.deliveryDate, 2);
  Element.prototype.scrollIntoView = vi.fn();
  // oxlint-disable-next-line promise/prefer-await-to-callbacks -- browser API callback
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- browser API callback
    callback(0);
    return 0;
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("BookingWizard Step 1: guided progression and Clear form", () => {
  it("steps through Length, Bins, and Date without pre-filling before advancing, and Clear form resets", () => {
    stubFetch({});
    render(<BookingWizard />);

    expect(screen.getByText("Choose length")).toBeTruthy();
    expect(screen.getByText("Choose bins")).toBeTruthy();
    expect(screen.getByText("Choose date")).toBeTruthy();
    expect(screen.getByText("Choose times")).toBeTruthy();
    expect(
      screen.getAllByText(
        "Choose your rental length and bin package to see your price."
      ).length
    ).toBeGreaterThan(0);

    const detailsStepper = screen.getByRole("button", { name: /Details/u });
    expect(detailsStepper.hasAttribute("disabled")).toBe(true);

    // Clicking Continue before picking anything stays on Step 1 and prompts for Length.
    fireEvent.click(screen.getByRole("button", { name: "Continue →" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    expect(
      screen.getByText("Choose a rental length to continue.")
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /2 weeks/u }));
    fireEvent.click(screen.getByRole("button", { name: "Continue →" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    expect(
      screen.getByText("Choose a bin package to continue.")
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Apartment Move/u }));
    expect(screen.getByText("Tap a delivery date below")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue →" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    expect(
      screen.getByText("Tap a delivery date on the calendar.")
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(formatReadableDate(initial.deliveryDate), "u"),
      })
    );
    expect(detailsStepper.hasAttribute("disabled")).toBe(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to Details →" })
    );
    expect(screen.getByText("2. Where should we deliver?")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear form" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    expect(screen.getByText("Choose length")).toBeTruthy();
    expect(screen.getByText("Choose bins")).toBeTruthy();
    expect(screen.getByText("Choose date")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear form" })).toBeNull();
  });

  it("opens Date when arriving with a homepage package link and still requires picking a date", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="apartment" initialStep={2} />);

    expect(screen.getByText("Tap a delivery date below")).toBeTruthy();
    expect(screen.getByText("Choose date")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Details/u }).hasAttribute("disabled")
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Continue →" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    expect(
      screen.getByText("Tap a delivery date on the calendar.")
    ).toBeTruthy();
  });
});

describe("BookingWizard Step 2: Details address autocomplete", () => {
  it("verifies an out-of-state address with its returned unit, hides the unit until verified, and switches tax copy to Tax", async () => {
    stubFetch({
      suggestions: [
        {
          street: "125 N Main St",
          city: "Memphis, TN",
          zip: "38103",
          unit: "4B",
        },
      ],
      route: { travel: true, miles: 137.4, city: "Memphis, TN" },
    });
    render(<BookingWizard initialPackage="small-home" initialStep={3} />);

    // Pickup address and checkbox stay hidden until drop-off is selected and validated.
    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();
    expect(
      screen.queryByRole("checkbox", { name: /Pick up empty bins/u })
    ).toBeNull();
    const street = screen.getByLabelText(/Drop-off address/u);
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();

    fireEvent.change(street, { target: { value: "125 N Main" } });
    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();
    await advance(220);

    fireEvent.click(
      screen.getByRole("button", { name: /125 N Main St.*Memphis, TN 38103/u })
    );
    expect(document.querySelector(".route-verified")).toBeTruthy();
    const unit = screen.getByLabelText(/Apt \/ unit/u) as HTMLInputElement;
    expect(unit.value).toBe("4B");
    // Still hidden while /api/move-route is validating the drop-off address.
    expect(
      screen.queryByRole("checkbox", { name: /Pick up empty bins/u })
    ).toBeNull();
    expect(screen.getByText("Checking address…")).toBeTruthy();
    await advance(270);

    const sameCheckbox = screen.getByRole("checkbox", {
      name: /Pick up empty bins/u,
    }) as HTMLInputElement;
    expect(sameCheckbox.checked).toBe(true);
    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();
    expect(
      screen.getByText(
        "137.4 mi from Searcy for the farthest stop · +$45 distance fee (over 65 mi)"
      )
    ).toBeTruthy();
    const aside = screen.getByRole("complementary", {
      name: "Order Summary",
    });
    expect(within(aside).getByText("Tax")).toBeTruthy();
    expect(within(aside).queryByText("Arkansas tax")).toBeNull();
    expect(
      within(aside).getByText("125 N Main St, 4B · Memphis, TN 38103")
    ).toBeTruthy();
    expect(aside.textContent).not.toContain("AR 38103");
    expect(aside.textContent).not.toContain("Arkansas tax");
    expect(within(aside).getByText("Subtotal")).toBeTruthy();
    expect(screen.getAllByText("$394.00 + tax ▴").length).toBeGreaterThan(0);

    fireEvent.click(toggleMobileSummary());
    const sheet = document.querySelector(".mobile-book-summary-sheet");
    expect(sheet?.textContent).toContain("Distance fee");
    expect(sheet?.textContent).not.toContain("Arkansas tax");
  });

  it("keeps the unit hidden until verified and clears verification when the street is edited", async () => {
    const fetchMock = stubFetch({
      suggestions: [
        { street: "1200 Main St", city: "Little Rock", zip: "72201" },
      ],
      route: { travel: false, miles: 54, city: "Little Rock" },
    });
    render(<BookingWizard initialPackage="small-home" initialStep={3} />);

    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();
    expect(
      screen.queryByRole("checkbox", { name: /Pick up empty bins/u })
    ).toBeNull();
    const street = screen.getByLabelText(/Drop-off address/u);
    fireEvent.change(street, { target: { value: "1200 Main" } });
    await advance(220);
    fireEvent.click(
      screen.getByRole("button", {
        name: /1200 Main St.*Little Rock, AR 72201/u,
      })
    );
    expect(document.querySelector(".route-verified")).toBeTruthy();
    const unit = screen.getByLabelText(/Apt \/ unit/u) as HTMLInputElement;
    expect(unit.value).toBe("");
    await advance(270);

    // After validation, checkbox appears checked by default; unchecking reveals Pickup below it.
    const sameCheckbox = screen.getByRole("checkbox", {
      name: /Pick up empty bins/u,
    }) as HTMLInputElement;
    expect(sameCheckbox.checked).toBe(true);
    fireEvent.click(sameCheckbox);
    expect(screen.getByLabelText(/Pickup address/u)).toBeTruthy();
    fireEvent.click(sameCheckbox);
    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();

    // Inside the free range the distance line stays hidden.
    expect(screen.queryByText(/mi from Searcy/u)).toBeNull();
    expect(document.querySelector("#routeStatus")?.hasAttribute("hidden")).toBe(
      true
    );
    await advance(270);
    const routeCallsBeforeUnit = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/move-route")
    ).length;
    fireEvent.change(unit, { target: { value: "4A" } });
    await advance(320);
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith("/api/move-route")
      )
    ).toHaveLength(routeCallsBeforeUnit);
    const aside = screen.getByRole("complementary", {
      name: "Order Summary",
    });
    expect(within(aside).getByText("Tax")).toBeTruthy();
    expect(
      within(aside).queryByText(/Stripe Tax calculates destination tax/u)
    ).toBeNull();
    expect(screen.getAllByText("$349.00 + tax ▴").length).toBeGreaterThan(0);

    fireEvent.change(street, { target: { value: "1200 Main Street" } });
    expect(document.querySelector(".route-verified")).toBeNull();
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();
    expect(
      screen.queryByRole("checkbox", { name: /Pick up empty bins/u })
    ).toBeNull();
    expect(screen.queryByLabelText(/Pickup address/u)).toBeNull();
  });

  it("shows a clean single error when continuing before picking a drop-off address", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialStep={3} />);

    fireEvent.change(screen.getByLabelText(/Drop-off address/u), {
      target: { value: "9 Lawrence dr" },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: /Continue to Extras/u })[0]
    );
    expect(
      screen.getByText("Pick your drop-off address from the list.")
    ).toBeTruthy();
    expect(screen.queryByText(/Select matching addresses/u)).toBeNull();
  });
});

describe("BookingWizard Step 3: Extras Packing & Loading Help", () => {
  it("shows the breathable help card first, toggles it, and adds a separate summary line", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialStep={4} />);

    const list = document.querySelector(".extras-list");
    expect(list?.firstElementChild?.className).toContain("extra-help");
    const toggle = screen.getByRole("switch", {
      name: "Add Packing and Loading Help",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getByText(
        /Labor only · Available nationwide: pack your home and load bins & furniture into your vehicle\. No truck\./u
      )
    ).toBeTruthy();
    expect(
      screen.getByText("+$330 for Small Home · 2 helpers × 3 hrs")
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Draft|Out of state/u);

    const aside = screen.getByRole("complementary", {
      name: "Order Summary",
    });
    expect(within(aside).queryByText("Packing & Loading Help")).toBeNull();
    expect(within(aside).getAllByText("$349.00").length).toBeGreaterThanOrEqual(
      1
    );

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(list?.firstElementChild?.className).toContain("on");
    expect(
      screen.getByText(/2 helpers × 3 hrs @ \$55\/hr = \$330\.00/u)
    ).toBeTruthy();
    expect(
      screen.getByText(
        /You bring and drive the SUV, truck, or container\. Helpers bring hands only\./u
      )
    ).toBeTruthy();
    expect(within(aside).getByText("Packing & Loading Help")).toBeTruthy();
    expect(
      within(aside).getByText(
        /2 helpers × 3 hrs @ \$55\/hr · Labor only, no truck/u
      )
    ).toBeTruthy();
    expect(within(aside).getByText("$330.00")).toBeTruthy();
    expect(within(aside).getAllByText("$679.00").length).toBeGreaterThanOrEqual(
      1
    );
    expect(screen.getAllByText("$679.00 + tax ▴").length).toBeGreaterThan(0);

    fireEvent.click(toggleMobileSummary());
    const sheet = document.querySelector(".mobile-book-summary-sheet");
    expect(sheet?.textContent).toContain("Packing & Loading Help");
    expect(sheet?.textContent).toContain("$330.00");
    expect(sheet?.textContent).toContain("Tax");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(within(aside).queryByText("Packing & Loading Help")).toBeNull();
    expect(within(aside).getAllByText("$349.00").length).toBeGreaterThanOrEqual(
      1
    );
  });

  it("enforces crew minimum hours and restores the recommendation with Reset", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialStep={4} />);
    fireEvent.click(
      screen.getByRole("switch", { name: "Add Packing and Loading Help" })
    );

    const more = screen.getByRole("button", { name: "More helpers" });
    let fewerHours = screen.getByRole("button", { name: "Fewer hours" });

    fireEvent.click(more);
    expect(
      screen.getByText(/3 helpers × 3 hrs @ \$55\/hr = \$495\.00/u)
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset" })).toBeTruthy();

    fireEvent.click(more);
    expect(
      screen.getByText(/4 helpers × 4 hrs @ \$55\/hr = \$880\.00/u)
    ).toBeTruthy();
    expect(more.hasAttribute("disabled")).toBe(true);
    expect(fewerHours.hasAttribute("disabled")).toBe(true);

    // Turning help off previews the customised selection that turning it back
    // on restores rather than resetting the card price to the recommendation.
    const toggle = screen.getByRole("switch", {
      name: "Add Packing and Loading Help",
    });
    fireEvent.click(toggle);
    expect(
      screen.getByText("+$880 for Small Home · 4 helpers × 4 hrs")
    ).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByText(/4 helpers × 4 hrs @ \$55\/hr = \$880\.00/u)
    ).toBeTruthy();
    fewerHours = screen.getByRole("button", { name: "Fewer hours" });

    fireEvent.click(screen.getByRole("button", { name: "Fewer helpers" }));
    expect(
      screen.getByText(/3 helpers × 4 hrs @ \$55\/hr = \$660\.00/u)
    ).toBeTruthy();
    expect(fewerHours.hasAttribute("disabled")).toBe(false);

    fireEvent.click(fewerHours);
    expect(
      screen.getByText(/3 helpers × 3 hrs @ \$55\/hr = \$495\.00/u)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(
      screen.getByText(/2 helpers × 3 hrs @ \$55\/hr = \$330\.00/u)
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });

  it("reveals an alternate helper day with date and arrival window and validates it before continuing", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialStep={4} />);
    fireEvent.click(
      screen.getByRole("switch", { name: "Add Packing and Loading Help" })
    );
    expect(screen.queryByLabelText("Day")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Pick another day/u }));
    expect(
      screen
        .getByRole("button", { name: /Pick another day/u })
        .getAttribute("aria-pressed")
    ).toBe("true");
    const day = screen.getByLabelText("Day") as HTMLInputElement;
    const win = screen.getByLabelText("Arrival window") as HTMLSelectElement;
    expect(day.value).toBe(nextDay);
    expect(day.min).toBe(initial.deliveryDate);
    expect(win.value).toBe(DEFAULT_DELIVERY_WINDOW);

    fireEvent.change(day, { target: { value: dayAfter } });
    fireEvent.change(win, { target: { value: DEFAULT_PICKUP_WINDOW } });
    expect(day.value).toBe(dayAfter);
    expect(win.value).toBe(DEFAULT_PICKUP_WINDOW);

    fireEvent.change(day, {
      target: { value: addDaysToIsoDate(initial.deliveryDate, -1) },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "Continue to Sign & Pay →" })[0]
    );
    expect(
      screen.getByText("Helper day must be on or after your drop-off date.")
    ).toBeTruthy();
    expect(screen.getByText("3. Optional add-ons")).toBeTruthy();
    // Mobile dock: Back on the left, one-word next step on the right.
    expect(screen.getByRole("button", { name: "Sign →" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "← Back" })).toHaveLength(2);

    fireEvent.change(day, { target: { value: dayAfter } });
    fireEvent.change(win, { target: { value: DEFAULT_PICKUP_WINDOW } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    const collapsed = screen.getByRole("button", {
      name: "Edit helper details",
    });
    expect(collapsed.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "Continue to Sign & Pay →" })[0]
    );
    expect(screen.getByText("4. Review & sign agreement")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pay" })).toBeTruthy();
    expect(
      screen.getByText(
        `Labor only · ${formatReadableDate(dayAfter)} · ${shortWindowLabel(DEFAULT_PICKUP_WINDOW)}`
      )
    ).toBeTruthy();
  });

  it("pre-enables help from the homepage CTA with a queued hint on the planner step", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialHelpers />);
    expect(
      screen.getByText(
        "Packing & Loading Help is queued. Review or change it in the Extras step."
      )
    ).toBeTruthy();
    const aside = screen.getByRole("complementary", {
      name: "Order Summary",
    });
    expect(within(aside).getByText("Packing & Loading Help")).toBeTruthy();
    expect(within(aside).getAllByText("$679.00").length).toBeGreaterThanOrEqual(
      1
    );
  });
});

describe("BookingWizard Step 4: Review move pass and edit pills", () => {
  it("renders the move pass, labor strip, Clause 4, and extended consent when helpers are on", () => {
    stubFetch({});
    render(
      <BookingWizard
        initialPackage="small-home"
        initialStep={5}
        initialHelpers
      />
    );
    const pass = document.querySelector(".yb");
    expect(pass?.textContent).toContain("Your booking");
    expect(pass?.textContent).toContain("Small Home Move");
    expect(pass?.textContent).toContain("Packing & Loading Help");
    expect(pass?.textContent).toContain("Labor only · drop-off day (");
    expect(pass?.textContent).toContain("2 helpers × 3 hrs");
    expect(pass?.textContent).not.toMatch(/\[|\]|Draft|Confirm w/u);
    expect(document.body.textContent).toContain(
      "Packing and loading help (labor only, no truck)"
    );
    expect(document.body.textContent).toContain(
      "I also understand ArkBins provides labor-only help"
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Edit packing and loading help" })
    );
    expect(screen.getByText("3. Optional add-ons")).toBeTruthy();
    expect(
      screen
        .getByRole("switch", { name: "Add Packing and Loading Help" })
        .getAttribute("aria-checked")
    ).toBe("true");
  });

  it("sends order, schedule, and details Edit pills back to their own steps", () => {
    stubFetch({});
    const { unmount } = render(
      <BookingWizard initialPackage="small-home" initialStep={5} />
    );
    expect(document.body.textContent).not.toContain(
      "Packing and loading help (labor only, no truck)"
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit order" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
    unmount();

    render(<BookingWizard initialPackage="small-home" initialStep={5} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit schedule" }));
    expect(screen.getByText("1. Choose bins & dates")).toBeTruthy();
  });

  it("sends the Delivery & contact Edit pill to Details", () => {
    stubFetch({});
    render(<BookingWizard initialPackage="small-home" initialStep={5} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Edit delivery and contact" })
    );
    expect(screen.getByText("2. Where should we deliver?")).toBeTruthy();
  });
});
