// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddressAutocompleteInput } from "../../components/address-autocomplete-input";

const baseProps = {
  prefix: "delivery" as const,
  streetLabel: "Delivery address",
  streetPlaceholder: "Street and city or ZIP",
  street: "",
  unit: "",
  city: "",
  zip: "",
  verified: false,
  onChange: vi.fn(),
};

const flushSearch = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(220);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  baseProps.onChange = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AddressAutocompleteInput", () => {
  it("stacks suggestions below the street input and hides Apt / unit until verified", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            street: "125 N Main St",
            city: "Memphis, TN",
            zip: "38103",
            unit: "4B",
          },
        ]),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <AddressAutocompleteInput {...baseProps} street="125 N Main" />
    );
    await flushSearch();

    const street = container.querySelector("#delivery-street");
    const options = container.querySelector(".route-options");
    if (!street || !options) {
      throw new Error("Expected street input and suggestions container");
    }
    expect(street.compareDocumentPosition(options)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();

    const suggestion = screen.getByRole("button", {
      name: /125 N Main St.*Memphis, TN 38103/u,
    });
    expect(suggestion.querySelector("strong")?.textContent).toBe(
      "125 N Main St"
    );
    expect(suggestion.querySelector("span")?.textContent).toBe(
      "Memphis, TN 38103"
    );
    fireEvent.click(suggestion);
    expect(baseProps.onChange).toHaveBeenCalledWith({
      street: "125 N Main St",
      unit: "4B",
      city: "Memphis, TN",
      zip: "38103",
      verified: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/address-search"),
      expect.objectContaining({ method: "POST" })
    );
  });

  it("clears an old unit when a different suggestion has none", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            { street: "1200 Main St", city: "Little Rock", zip: "72201" },
          ]),
      })
    );
    render(
      <AddressAutocompleteInput {...baseProps} street="1200 Main" unit="4B" />
    );
    await flushSearch();
    fireEvent.click(
      screen.getByRole("button", {
        name: /1200 Main St.*Little Rock, AR 72201/u,
      })
    );
    expect(baseProps.onChange).toHaveBeenLastCalledWith({
      street: "1200 Main St",
      unit: "",
      city: "Little Rock",
      zip: "72201",
      verified: true,
    });
  });

  it("keeps a saved unit when re-verifying the exact same address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            { street: "1200 Main St", city: "Little Rock", zip: "72201" },
          ]),
      })
    );
    render(
      <AddressAutocompleteInput
        {...baseProps}
        street="1200 Main St"
        unit="4B"
        city="Little Rock, AR"
        zip="72201"
      />
    );
    await flushSearch();
    fireEvent.click(
      screen.getByRole("button", {
        name: /1200 Main St.*Little Rock, AR 72201/u,
      })
    );
    expect(baseProps.onChange).toHaveBeenLastCalledWith({
      street: "1200 Main St",
      unit: "4B",
      city: "Little Rock",
      zip: "72201",
      verified: true,
    });
  });

  it("shows a verified out-of-state pill and an editable unit only once verified", () => {
    const { rerender } = render(
      <AddressAutocompleteInput
        {...baseProps}
        street="125 N Main St"
        city="Memphis, TN"
        zip="38103"
        unit="4B"
        verified
      />
    );
    const pill = document.querySelector<HTMLElement>(".route-verified");
    expect(pill?.className).toContain("route-verified");
    expect(pill?.className).toContain("is-oos");
    expect(pill?.textContent).toContain("Memphis, TN 38103");
    expect(pill?.textContent).toContain("Verified · Out of state");

    const unit = screen.getByLabelText(/Apt \/ unit/u) as HTMLInputElement;
    expect(unit.value).toBe("4B");
    expect(unit.placeholder).toBe("Optional, e.g. Apt 4B");
    fireEvent.change(unit, { target: { value: "Apt 9" } });
    expect(baseProps.onChange).toHaveBeenCalledWith({ unit: "Apt 9" });

    rerender(
      <AddressAutocompleteInput
        {...baseProps}
        street="1200 Main St"
        city="Little Rock"
        zip="72201"
        verified
      />
    );
    const inState = document.querySelector<HTMLElement>(".route-verified");
    expect(inState?.className).not.toContain("is-oos");
    expect(inState?.textContent).toContain("Little Rock, AR 72201");
    expect(inState?.textContent).toContain("Verified");
    expect(inState?.textContent).not.toContain("Out of state");
  });

  it("clears the verified state when the street is edited", () => {
    const { rerender } = render(
      <AddressAutocompleteInput
        {...baseProps}
        street="1200 Main St"
        city="Little Rock"
        zip="72201"
        verified
      />
    );
    fireEvent.change(screen.getByLabelText(/Delivery address/u), {
      target: { value: "1200 Main Stree" },
    });
    expect(baseProps.onChange).toHaveBeenCalledWith({
      street: "1200 Main Stree",
      unit: "",
      city: "",
      zip: "",
      verified: false,
    });

    rerender(
      <AddressAutocompleteInput {...baseProps} street="1200 Main Stree" />
    );
    expect(document.querySelector(".route-verified")).toBeNull();
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();
    expect(document.querySelector(".route-verified")).toBeNull();
  });

  it("keeps a prefilled unit hidden until the address is verified", () => {
    render(
      <AddressAutocompleteInput
        {...baseProps}
        street="12 Demo Lane"
        unit="B"
        city="Searcy"
        zip="72143"
      />
    );
    expect(screen.queryByLabelText(/Apt \/ unit/u)).toBeNull();
    expect(document.querySelector(".route-verified")).toBeNull();
  });

  it("starts searching at 3 characters", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          { street: "9 Lawrence Dr", city: "Little Rock", zip: "72205" },
        ]),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<AddressAutocompleteInput {...baseProps} street="9 L" />);
    await flushSearch();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: /9 Lawrence Dr.*Little Rock, AR 72205/u })
    ).toBeTruthy();
  });

  it("shows an empty-result hint and never concatenates it with field errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve([]) })
    );
    const { rerender } = render(
      <AddressAutocompleteInput {...baseProps} street="1200 Main" />
    );
    await flushSearch();
    expect(
      screen.getByText(
        "No matching address found. Try adding your city or ZIP."
      )
    ).toBeTruthy();

    rerender(
      <AddressAutocompleteInput
        {...baseProps}
        street="1200 Main"
        streetError="Pick your drop-off address from the list."
      />
    );
    const output = document.querySelector("output.route-err");
    expect(output?.textContent).toBe(
      "Pick your drop-off address from the list."
    );
    expect(
      screen.queryByText(
        "No matching address found. Try adding your city or ZIP."
      )
    ).toBeNull();
  });

  it("renders field errors above suggestion cards when both are present", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            { street: "9 Lawrence Dr", city: "Little Rock", zip: "72205" },
          ]),
      })
    );
    render(
      <AddressAutocompleteInput
        {...baseProps}
        street="9 Lawrence dr"
        streetError="Pick your drop-off address from the list."
      />
    );
    await flushSearch();
    const err = document.querySelector("output.route-err");
    const option = document.querySelector("button.route-option");
    if (!(err && option)) {
      throw new Error("Expected both error output and suggestion option");
    }
    expect(err.compareDocumentPosition(option)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("shows a clean error banner with a compact Try again button when address search fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<AddressAutocompleteInput {...baseProps} street="1200 Main" />);
    await flushSearch();
    expect(document.querySelector(".route-err-banner")).toBeTruthy();
    expect(
      screen.getByText("Couldn’t load address suggestions.")
    ).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(retry.className).toContain("route-retry");
  });
});
