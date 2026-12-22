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
      vi.fn(async () => Response.json({ turnstileSiteKey: "0xTESTSITEKEY" }))
    );
    const renderWidget = vi.fn(() => "widget-1");
    render(
      <TurnstileWidget
        action="checkout"
        onToken={() => undefined}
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
});
