import { focusManager, QueryClient } from "@tanstack/react-query";

if (typeof window !== "undefined") {
  focusManager.setEventListener((onFocus) => {
    const listener = () => {
      if (document.visibilityState === "visible") {
        onFocus();
      }
    };
    window.addEventListener("visibilitychange", listener, false);
    window.addEventListener("focus", listener, false);
    return () => {
      window.removeEventListener("visibilitychange", listener);
      window.removeEventListener("focus", listener);
    };
  });
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: false,
        // Match ORGANIZATION_CORE_STALE_TIME_MS so remounts reuse cached data
        // while freshness-sensitive queries opt into shorter overrides explicitly.
        staleTime: 30_000,
      },
    },
  });
}

export const appQueryClient = createAppQueryClient();
