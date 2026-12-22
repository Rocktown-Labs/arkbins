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
// every widget on the page waits for the same load.
let scriptLoad: Promise<void> | undefined;
export const loadTurnstileScript = () => {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile needs a browser"));
  }
  if (window.turnstile) {
    return Promise.resolve();
  }
  scriptLoad ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      script.remove();
      scriptLoad = undefined;
      reject(new Error("Turnstile script failed to load"));
    });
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
    loadTurnstileScript().then(
      () => {
        if (!cancelled) {
          setScriptReady(true);
        }
      },
      () => {
        if (!cancelled) {
          onToken("");
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [onToken, scriptReady, siteKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!siteKey || !container || typeof window === "undefined") {
      onToken("");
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
      callback: (token) => onToken(token),
      "expired-callback": () => onToken(""),
      "error-callback": () => onToken(""),
    });
    return () => {
      onToken("");
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = "";
      }
    };
  }, [action, onToken, scriptReady, siteKey]);

  useEffect(() => {
    if (resetKey && widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      onToken("");
    }
  }, [onToken, resetKey]);

  if (!siteKey) {
    return null;
  }
  return <div ref={containerRef} data-turnstile-action={action} />;
};
