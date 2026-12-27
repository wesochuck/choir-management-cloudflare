import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  initInstallPromptCapture,
  resetInstallPromptStateForTests,
} from "../../../offline/useInstallPrompt";
import { InstallAppCard } from "./InstallAppCard";

function mockMatchMedia(standalone: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: query === "(display-mode: standalone)" ? standalone : false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    })),
    writable: true,
  });
}

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
    getItem(key: string) {
      return entries.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(entries.keys())[index] ?? null;
    },
    removeItem(key: string) {
      entries.delete(key);
    },
    setItem(key: string, value: string) {
      entries.set(key, value);
    },
  };
}

describe("InstallAppCard", () => {
  const originalUserAgent = window.navigator.userAgent;
  const originalLocalStorage = Object.getOwnPropertyDescriptor(window, "localStorage");

  beforeEach(() => {
    resetInstallPromptStateForTests();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    mockMatchMedia(false);
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: false,
    });
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile",
    });
  });

  afterEach(() => {
    resetInstallPromptStateForTests();
    if (originalLocalStorage) {
      Object.defineProperty(window, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(window, "localStorage");
    }
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: originalUserAgent,
    });
  });

  it("stays hidden until a browser supports install or user is on iOS Safari", () => {
    const { container } = render(<InstallAppCard />);
    expect(container.firstChild).toBeNull();
  });

  it("captures beforeinstallprompt fired before InstallAppCard mounts", async () => {
    initInstallPromptCapture();
    const prompt = vi.fn(() => Promise.resolve());
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve<{ readonly outcome: "accepted" | "dismissed" }>({
        outcome: "accepted",
      }),
    });

    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    render(<InstallAppCard />);
    const installButton = await screen.findByRole("button", { name: "Install app" });
    fireEvent.click(installButton);

    await waitFor(() => {
      expect(prompt).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Install app" })).toBeNull();
    });
  });

  it("prompts install on beforeinstallprompt and hides once accepted", async () => {
    const prompt = vi.fn(() => Promise.resolve());
    render(<InstallAppCard />);

    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve<{ readonly outcome: "accepted" | "dismissed" }>({
        outcome: "accepted",
      }),
    });

    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    const installButton = await screen.findByRole("button", { name: "Install app" });
    fireEvent.click(installButton);

    await waitFor(() => {
      expect(prompt).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Install app" })).toBeNull();
    });
  });

  it("does not show iOS Safari instructions inside non-Safari iOS browsers", () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/320.0.0 Mobile/15E148 Safari/604.1",
    });

    const { container } = render(<InstallAppCard />);
    expect(container.firstChild).toBeNull();
  });

  it("shows Safari instructions on iOS and remembers dismissal", () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    });

    const { unmount } = render(<InstallAppCard />);
    expect(screen.getByRole("region", { name: "Install app" })).toBeVisible();
    expect(screen.getByText(/tap Share and choose Add to Home Screen/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Install app" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss install app prompt" }));
    expect(screen.queryByRole("region", { name: "Install app" })).toBeNull();

    unmount();
    const { container } = render(<InstallAppCard />);
    expect(container.firstChild).toBeNull();
  });

  it("stays hidden when already launched in standalone mode", () => {
    mockMatchMedia(true);
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    });

    const { container } = render(<InstallAppCard />);
    expect(container.firstChild).toBeNull();
  });

  it("renders practice-specific copy when used in the Practice Player context", () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    });

    render(<InstallAppCard context="practice" />);
    expect(
      screen.getByText(/Add to Home Screen for one-tap access and offline rehearsal playback/i),
    ).toBeVisible();
  });
});
