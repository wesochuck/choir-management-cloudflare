import { isPracticePlayerPath } from "@choir/domain/practiceLinks";

export function registerServiceWorker(): void {
  if (import.meta.env.DEV) return;
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const protocol = window.location.protocol;
  if (protocol !== "http:" && protocol !== "https:") return;

  const register = (): void => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
      console.debug("Service worker registration failed:", error);
    });
  };

  // Practice Player links rely on immediate offline shell readiness.
  if (isPracticePlayerPath(window.location.pathname)) {
    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
    return;
  }

  // Defer service worker registration until the browser is idle after load so
  // SW installation and precaching never contend with login or /admin startup.
  const scheduleRegister = (): void => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(register, { timeout: 2_500 });
    } else {
      window.setTimeout(register, 1_500);
    }
  };

  if (document.readyState === "complete") {
    scheduleRegister();
  } else {
    window.addEventListener("load", scheduleRegister, { once: true });
  }
}
