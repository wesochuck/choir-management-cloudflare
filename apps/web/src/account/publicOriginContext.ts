import { createContext, useContext } from "react";

export const organizationPublicOriginContext = createContext<string | null>(null);

export function useOrganizationPublicOrigin(): string | null {
  return useContext(organizationPublicOriginContext);
}

export function resolveShareBaseOrigin(
  explicitOrigin: string | null | undefined,
  configuredOrigin: string | null,
): string {
  const fallback = typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const candidate = explicitOrigin ?? configuredOrigin;
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to the current origin if the candidate is malformed.
  }
  return fallback;
}
