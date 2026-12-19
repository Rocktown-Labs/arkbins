import { describe, expect, it } from "vitest";

import { kitFromBookingSearch } from "../booking-kit";
import { MOVE_PACKAGES } from "../bundles";

describe("Ozark package booking pre-selection", () => {
  it("maps homepage package CTAs onto booking kits", () => {
    expect(kitFromBookingSearch("?package=mini&step=dates")).toBe("1br");
    expect(kitFromBookingSearch("package=apartment")).toBe("2br");
    expect(kitFromBookingSearch("?package=small-home&step=dates")).toBe("3br");
    expect(kitFromBookingSearch("?package=large-home")).toBe("4br");
  });

  it("still accepts kit query params and defaults to Mini Move", () => {
    expect(kitFromBookingSearch("?kit=3br")).toBe("3br");
    expect(kitFromBookingSearch("")).toBe("1br");
    expect(kitFromBookingSearch("?package=unknown")).toBe("1br");
  });

  it("keeps the advertised two-week Ozark prices", () => {
    expect(MOVE_PACKAGES.mini.basePrice).toBe(129.99);
    expect(MOVE_PACKAGES.apartment.basePrice).toBe(199);
    expect(MOVE_PACKAGES["small-home"].basePrice).toBe(349);
    expect(MOVE_PACKAGES["large-home"].basePrice).toBe(499);
  });
});
