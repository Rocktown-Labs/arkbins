// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TurnstileWidget } from "../../components/turnstile-widget";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const script of document.querySelectorAll("script")) {
    script.remove();
  }
  Reflect.deleteProperty(window, "turnstile");
});

describe("Turnstile widget", () => {
  it("loads the Turnstile script into the page and renders the challenge", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(Response.json({ turnstileSiteKey: "0xTESTSITEKEY" }))
      )
    );
    const renderWidget = vi.fn(() => "widget-1");
    render(
      <TurnstileWidget
        action="checkout"
        onToken={vi.fn()}
        serverUrl="https://api.example.invalid"
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    // The script must be a real element in <head>, not React markup that
    // the browser never runs.
    const script = document.head.querySelector<HTMLScriptElement>(
      "#cf-turnstile-script"
    );
    expect(script?.src).toContain("challenges.cloudflare.com/turnstile");

    await act(async () => {
      Object.assign(window, {
        turnstile: { remove: vi.fn(), render: renderWidget, reset: vi.fn() },
      });
      script?.dispatchEvent(new Event("load"));
      await Promise.resolve();
    });
    expect(renderWidget).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ action: "checkout", sitekey: "0xTESTSITEKEY" })
    );
  });

  it("treats a script that loads without the Turnstile API as a failure and can retry", async () => {
    // A fresh copy of the module, so the first test's finished load is gone.
    vi.resetModules();
    const { loadTurnstileScript } =
      await import("../../components/turnstile-widget");
    const first = loadTurnstileScript();
    const script = document.head.querySelector("#cf-turnstile-script");
    script?.dispatchEvent(new Event("load"));
    await expect(first).rejects.toThrow("Turnstile API missing");
    expect(document.head.querySelector("#cf-turnstile-script")).toBeNull();

    const retry = loadTurnstileScript();
    Object.assign(window, {
      turnstile: { remove: vi.fn(), render: vi.fn(), reset: vi.fn() },
    });
    document.head
      .querySelector("#cf-turnstile-script")
      ?.dispatchEvent(new Event("load"));
    await expect(retry).resolves.toBeUndefined();
  });
});
