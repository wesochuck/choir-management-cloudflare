import { useCallback, useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed" }>;
}

function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return "prompt" in event && typeof event.prompt === "function" && "userChoice" in event;
}

interface NavigatorWithStandalone extends Navigator {
  readonly standalone?: boolean;
}

interface CaptureState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
}

const captureState: CaptureState = {
  deferredPrompt: null,
  installed: false,
};

const listeners = new Set<() => void>();
let captureInitialized = false;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function handleWindowBeforeInstallPrompt(event: Event): void {
  if (!isBeforeInstallPromptEvent(event)) return;
  event.preventDefault();
  captureState.deferredPrompt = event;
  notifyListeners();
}

function handleWindowAppInstalled(): void {
  captureState.deferredPrompt = null;
  captureState.installed = true;
  notifyListeners();
}

/**
 * Registers global `beforeinstallprompt` and `appinstalled` listeners once at app startup so
 * Chromium's one-shot install prompt event is never lost before Member Dashboard mounts.
 */
export function initInstallPromptCapture(): void {
  if (typeof window === "undefined" || captureInitialized) return;
  captureInitialized = true;
  window.addEventListener("beforeinstallprompt", handleWindowBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleWindowAppInstalled);
}

/** Resets captured prompt state for isolated unit tests. */
export function resetInstallPromptStateForTests(): void {
  captureState.deferredPrompt = null;
  captureState.installed = false;
  if (typeof window !== "undefined" && captureInitialized) {
    window.removeEventListener("beforeinstallprompt", handleWindowBeforeInstallPrompt);
    window.removeEventListener("appinstalled", handleWindowAppInstalled);
    captureInitialized = false;
  }
}

function dismissStorageKey(): string {
  const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
  return `choir-pwa-install-dismissed:${host}`;
}

function readDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(dismissStorageKey()) === "1";
  } catch {
    return false;
  }
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  }
  return (window.navigator as NavigatorWithStandalone).standalone === true;
}

function detectIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;
  // Non-Safari browsers and in-app search wrappers on iOS cannot install PWAs via Safari Share.
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo|Focus|YaBrowser/i.test(ua);
  return !isOtherBrowser && /Safari/i.test(ua);
}

export interface InstallPromptState {
  readonly canInstall: boolean;
  readonly dismissed: boolean;
  readonly installed: boolean;
  readonly isIosSafari: boolean;
  readonly isStandalone: boolean;
  readonly dismiss: () => void;
  readonly promptInstall: () => Promise<boolean>;
}

export function useInstallPrompt(): InstallPromptState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => captureState.deferredPrompt,
  );
  const [installed, setInstalled] = useState<boolean>(() => captureState.installed);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [dismissed, setDismissed] = useState<boolean>(readDismissed);
  const [isIosSafari] = useState<boolean>(detectIosSafari);

  useEffect(() => {
    if (typeof window === "undefined") return;
    initInstallPromptCapture();

    const syncFromStore = (): void => {
      setDeferredPrompt(captureState.deferredPrompt);
      setInstalled(captureState.installed);
    };

    listeners.add(syncFromStore);
    syncFromStore();

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    const handleDisplayModeChange = (event: MediaQueryListEvent): void => {
      if (event.matches) {
        setIsStandalone(true);
        captureState.deferredPrompt = null;
        notifyListeners();
      }
    };
    if (mediaQuery && typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleDisplayModeChange);
    }

    return () => {
      listeners.delete(syncFromStore);
      if (mediaQuery && typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handleDisplayModeChange);
      }
    };
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(dismissStorageKey(), "1");
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    const promptEvent = captureState.deferredPrompt ?? deferredPrompt;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      captureState.deferredPrompt = null;
      if (choice.outcome === "accepted") {
        captureState.installed = true;
        notifyListeners();
        return true;
      }
      notifyListeners();
      return false;
    } catch {
      captureState.deferredPrompt = null;
      notifyListeners();
      return false;
    }
  }, [deferredPrompt]);

  return {
    canInstall: deferredPrompt !== null,
    dismiss,
    dismissed,
    installed,
    isIosSafari,
    isStandalone,
    promptInstall,
  };
}
