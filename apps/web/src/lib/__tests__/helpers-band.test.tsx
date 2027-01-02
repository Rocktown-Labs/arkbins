// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HelpersBand } from "../../components/helpers-band";
import { cityState, isOutOfStateCity } from "../address-format";
import { FAQ_ITEMS } from "../faq";
import {
  HELPER_RECOMMENDATIONS,
  gearFor,
  helperCrewMinimumNote,
  helperHigherMinimumCrewRange,
  helperCountLabel,
  helperLaborTotal,
  helperLine,
  helperMinHours,
  packageShortName,
  shortWindowLabel,
} from "../packing-help";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a href={`${to}?${new URLSearchParams(search).toString()}`} {...rest}>
      {children}
    </a>
  ),
}));

const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf-8");

const answer = (start: string) =>
  FAQ_ITEMS.find((item) => item.q.startsWith(start))?.a ?? "";

afterEach(cleanup);

describe("Packing & Loading Help pricing helpers", () => {
  it("prices at a flat $55/helper-hr with 2..6 hours and 1..4 helpers", () => {
    expect(helperLaborTotal(false, 2, 3)).toBe(0);
    expect(helperLaborTotal(true, 1, 2)).toBe(110);
    expect(helperLaborTotal(true, 2, 2)).toBe(220);
    expect(helperLaborTotal(true, 3, 4)).toBe(660);
    expect(helperLaborTotal(true, 4, 2)).toBe(880);
    expect(helperMinHours(1)).toBe(2);
    expect(helperMinHours(2)).toBe(2);
    expect(helperMinHours(3)).toBe(3);
    expect(helperMinHours(4)).toBe(4);
    expect(HELPER_RECOMMENDATIONS).toEqual({
      mini: { crew: 1, hours: 2 },
      apartment: { crew: 2, hours: 2 },
      "small-home": { crew: 2, hours: 3 },
      "large-home": { crew: 3, hours: 4 },
    });
  });

  it("formats helper lines, short package names and City, ST", () => {
    expect(helperCountLabel(1)).toBe("1 helper");
    expect(helperCountLabel(3)).toBe("3 helpers");
    expect(helperLine(2, 3)).toBe("2 helpers × 3 hrs @ $55/hr");
    expect(packageShortName("mini")).toBe("Mini");
    expect(packageShortName("large-home")).toBe("Large Home");
    expect(cityState("Little Rock")).toBe("Little Rock, AR");
    expect(cityState("Memphis, TN")).toBe("Memphis, TN");
    expect(cityState("Little Rock, AR")).toBe("Little Rock, AR");
    expect(cityState("")).toBe("");
    expect(isOutOfStateCity("Little Rock")).toBe(false);
    expect(isOutOfStateCity("Memphis, TN")).toBe(true);
    expect(isOutOfStateCity("Little Rock, AR")).toBe(false);
    expect(isOutOfStateCity("")).toBe(false);
    expect(shortWindowLabel("6:00 AM – 8:00 AM")).toBe("6–8 AM");
    expect(shortWindowLabel("10:00 AM – 12:00 PM")).toBe("10 AM–12 PM");
    expect(shortWindowLabel("12:00 PM – 2:00 PM")).toBe("12–2 PM");
    expect(shortWindowLabel("8:00 AM – 10:00 AM")).toBe("8–10 AM");
    expect(shortWindowLabel("6:00 PM – 8:00 PM")).toBe("6–8 PM");
    expect(helperCrewMinimumNote).toBe(
      "3 helpers require at least 3 hours and 4 helpers require at least 4 hours"
    );
    expect(helperHigherMinimumCrewRange).toBe("3–4");
    expect(
      gearFor({
        pkg: "small-home",
        extraTenBins: 1,
        extraDollies: 1,
        donationBins: 2,
        blanketPacks: 0,
      })
    ).toEqual({
      bins: 50,
      dollies: 5,
      donationBins: 2,
      hasBlankets: true,
    });
    expect(
      gearFor({
        pkg: "mini",
        extraTenBins: 0,
        extraDollies: 0,
        donationBins: 1,
        blanketPacks: 0,
      })
    ).toEqual({ bins: 10, dollies: 1, donationBins: 1, hasBlankets: false });
  });
});

describe("homepage #helpers band", () => {
  it("renders clean nationwide copy, suggested crews, and the pre-enable CTA", () => {
    render(<HelpersBand />);
    const band = screen.getByRole("region", {
      name: "Need hands to pack and load?",
    });
    expect(band.id).toBe("helpers");
    expect(
      within(band).getByText(/Optional add-on · Labor only · Nationwide/u)
    ).toBeTruthy();
    expect(
      within(band).getByText(
        /Add ArkBins helpers nationwide in checkout when you book your bins\./u
      )
    ).toBeTruthy();
    expect(within(band).getByText("$55 per helper, per hour")).toBeTruthy();
    expect(within(band).getByText("Suggested crew by package")).toBeTruthy();
    expect(
      within(band).getByText(
        /Flat \$55\/helper-hr · Crew and hours are adjustable in checkout\. 2-hour minimum, higher for 3–4 helper crews\./u
      )
    ).toBeTruthy();

    for (const [name, crew, hours, total] of [
      ["Mini", 1, 2, "+$110"],
      ["Apartment", 2, 2, "+$220"],
      ["Small Home", 2, 3, "+$330"],
      ["Large Home", 3, 4, "+$660"],
    ] as const) {
      const row = within(band).getByText(name).closest(".rate-row");
      expect(row?.textContent).toContain(
        `${crew} helper${crew === 1 ? "" : "s"} × ${hours} hrs`
      );
      expect(row?.textContent).toContain(total);
    }

    expect(within(band).getByText("YOUR VEHICLE")).toBeTruthy();
    expect(band.querySelectorAll("use[href='#helpers-tote']").length).toBe(3);
    expect(band.querySelector("#helpers-tote")).toBeTruthy();
    expect(band.querySelector("[stroke-dasharray]")).toBeTruthy();
    expect(
      within(band).getByText(
        /Available nationwide as an optional add-on in the Extras step\. Nothing is charged until you sign and pay\./u
      )
    ).toBeTruthy();

    const cta = within(band).getByRole("link", {
      name: "Book bins & add helpers →",
    });
    expect(cta.getAttribute("href")).toBe("/book?helpers=1");

    const text = band.textContent ?? "";
    expect(text).not.toMatch(/draft|\[|\]|30-minute|\$27\.50|Confirm w/u);
  });

  it("places #helpers directly below PackagesAndSizing and above HowItWorksBand, leaving the hero estimator alone", () => {
    const home = readSource("../../routes/index.tsx");
    const packagesAt = home.indexOf("<PackagesAndSizing />");
    const helpersAt = home.indexOf("<HelpersBand />");
    const howAt = home.indexOf("<HowItWorksBand />");
    expect(packagesAt).toBeGreaterThan(-1);
    expect(helpersAt).toBeGreaterThan(packagesAt);
    expect(howAt).toBeGreaterThan(helpersAt);
    expect(home).toContain("<MoveEstimator />");
    expect(home.indexOf("<MoveEstimator />")).toBeLessThan(packagesAt);
  });
});

describe("production helper copy", () => {
  it("updates FAQ items 2 and 10 and appends clean helper FAQs", () => {
    expect(answer("What is included with every rental?")).toContain(
      "yellow snap-on lids"
    );
    expect(answer("What is included with every rental?")).toContain(
      "nationwide Packing & Loading Help in Extras"
    );
    expect(
      answer("Can I use ArkBins with movers or a rental truck?")
    ).toContain("Packing & Loading Help right in the Extras step");
    expect(answer("How much does Packing & Loading Help cost?")).toBe(
      "Packing & Loading Help is a flat $55/helper-hr with a 2-hour minimum (1 helper for 2 hours is $110; 2 helpers for 2 hours is $220). In the Extras step you can book 1 to 4 helpers for 2 to 6 hours; 3 helpers require at least 3 hours and 4 helpers require at least 4 hours. Labor is billed as its own line at checkout, separate from bin rental, and tax is calculated at checkout."
    );
    const helperQuestions = [
      "Do ArkBins helpers bring a moving truck?",
      "Will helpers load furniture as well as ArkBins bins?",
      "How much does Packing & Loading Help cost?",
      "Can helpers come on a different day than my bin drop-off?",
      "What items are off-limits, and who secures the load for the road?",
    ];
    for (const question of helperQuestions) {
      expect(FAQ_ITEMS.some((item) => item.q === question)).toBe(true);
    }
    expect(FAQ_ITEMS.length).toBe(15);
    const allFaq = FAQ_ITEMS.map((item) => `${item.q} ${item.a}`).join(" ");
    expect(allFaq).not.toMatch(
      /draft|\[|\]|confirm with|30-minute|\$27\.50|200–300|weight cap|pending legal/iu
    );
    expect(allFaq).toContain("black bins with yellow snap-on lids");
    expect(allFaq).toContain(
      "red-lid donation bin (black bin, red snap-on lid)"
    );
    expect(allFaq).not.toMatch(/green|orange|hinged|totes/iu);
    expect(allFaq).toContain(
      "Pianos, safes, and other very heavy items are excluded."
    );
  });

  it("replaces hinged lids in BinsShowcase with snap-on lids", () => {
    const showcase = readSource("../../components/bins-showcase.tsx");
    expect(showcase).not.toContain("hinged lids");
    expect(showcase).toContain("Snap the lids shut tight");
    expect(showcase).toContain('loading="lazy"');
  });

  it("stacks contact fields at <=560px and keeps the unit hidden until verified", () => {
    const css = readSource("../../styles/app.css");
    expect(css).toContain(".extras-list .extra-help");
    expect(css).toContain(
      ".field-grid-2.contact-fields {\n    grid-template-columns: 1fr;"
    );
    expect(css).toContain(
      ".route-fields {\n  display: grid;\n  grid-template-columns: 1fr;"
    );
    expect(css).not.toMatch(/\.proto-stamp|\.cpa|\.draft\b/u);
  });
});
