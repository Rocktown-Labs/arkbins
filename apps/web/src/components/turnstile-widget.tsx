import { useEffect, useRef, useState } from "react";

const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance?: "always" | "execute" | "interaction-only";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// React never runs a <script> it renders inside the tree, so the Turnstile
// script has to be added to the document by hand. One shared promise means
// every widget on the page waits for the same load, and a failed load clears
// it so a later mount can try again.
let scriptLoad: Promise<void> | undefined;
export const loadTurnstileScript = () => {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile needs a browser"));
  }
  if (window.turnstile) {
    return Promise.resolve();
  }
  if (scriptLoad) {
    return scriptLoad;
  }
  // A script tag only reports through events, so wrapping them is the one
  // place a hand-made promise is needed.
  // oxlint-disable-next-line promise/avoid-new
  scriptLoad = new Promise((resolve, reject) => {
    // A tag this loader did not track (an old copy of the page, hot reload)
    // may never fire load again, so start from a fresh one.
    document.querySelector(`#${SCRIPT_ID}`)?.remove();
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    const fail = (message: string) => {
      script.remove();
      scriptLoad = undefined;
      reject(new Error(message));
    };
    script.addEventListener("load", () => {
      if (window.turnstile) {
        resolve();
      } else {
        fail("Turnstile API missing after script load");
      }
    });
    script.addEventListener("error", () =>
      fail("Turnstile script failed to load")
    );
    document.head.append(script);
  });
  return scriptLoad;
};

const viteSiteKey = () => {
  const value = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  return typeof value === "string" ? value.trim() : "";
};

export const fetchTurnstileSiteKey = async (serverUrl: string) => {
  const fromVite = viteSiteKey();
  if (fromVite) {
    return fromVite;
  }
  try {
    const response = await fetch(`${serverUrl}/`, { credentials: "include" });
    if (!response.ok) {
      return "";
    }
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "turnstileSiteKey" in body &&
      typeof body.turnstileSiteKey === "string"
    ) {
      return body.turnstileSiteKey.trim();
    }
  } catch {
    return "";
  }
  return "";
};

export const TurnstileWidget = ({
  action,
  serverUrl,
  resetKey,
  onToken,
}: {
  action: string;
  serverUrl: string;
  resetKey?: number;
  onToken: (token: string) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string>("");
  const [siteKey, setSiteKey] = useState(viteSiteKey);
  const [scriptReady, setScriptReady] = useState(
    () => typeof window !== "undefined" && Boolean(window.turnstile)
  );
  // Read the latest onToken without re-running the effects, so a parent that
  // passes a new callback each render cannot reload or re-render the widget.
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const key = await fetchTurnstileSiteKey(serverUrl);
        if (!cancelled) {
          setSiteKey(key);
        }
      } catch {
        if (!cancelled) {
          setSiteKey("");
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [serverUrl]);

  useEffect(() => {
    if (!siteKey || scriptReady) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        await loadTurnstileScript();
        if (!cancelled) {
          setScriptReady(true);
        }
      } catch (error) {
        console.warn("Turnstile could not load", error);
        if (!cancelled) {
          onTokenRef.current("");
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [scriptReady, siteKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!siteKey || !container || typeof window === "undefined") {
      onTokenRef.current("");
      return;
    }
    if (!scriptReady || !window.turnstile) {
      return;
    }
    if (widgetIdRef.current) {
      window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = "";
    }
    widgetIdRef.current = window.turnstile.render(container, {
      sitekey: siteKey,
      action,
      appearance: "interaction-only",
      callback: (token) => onTokenRef.current(token),
      "expired-callback": () => onTokenRef.current(""),
      "error-callback": () => onTokenRef.current(""),
    });
    return () => {
      onTokenRef.current("");
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = "";
      }
    };
  }, [action, scriptReady, siteKey]);

  useEffect(() => {
    if (resetKey && widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      onTokenRef.current("");
    }
  }, [resetKey]);

  if (!siteKey) {
    return null;
  }
  return <div ref={containerRef} data-turnstile-action={action} />;
};
