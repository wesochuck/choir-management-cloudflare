import type {
  OrganizationRosterAutomationPreviewResponse,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { previewOrganizationRosterAutomation } from "../api/organization";
import { queryKeys } from "../api/queryKeys";

export type RosterPreviewState =
  | { readonly status: "idle" }
  | {
      readonly isSlow: boolean;
      readonly preview: OrganizationRosterAutomationPreviewResponse | null;
      readonly status: "loading";
    }
  | {
      readonly preview: OrganizationRosterAutomationPreviewResponse;
      readonly status: "ready";
    }
  | {
      readonly error: string;
      readonly preview: OrganizationRosterAutomationPreviewResponse | null;
      readonly status: "error";
    };

export function formatPreviewCounts(preview: OrganizationRosterAutomationPreviewResponse): string {
  if (preview.affectedProfileCount === 0)
    return "No existing Profiles would change under these settings.";
  return `${String(preview.affectedProfileCount)} Profile${preview.affectedProfileCount === 1 ? "" : "s"} affected · ${String(preview.statusChangeCount)} status change${preview.statusChangeCount === 1 ? "" : "s"} · ${String(preview.rsvpExpiryCount)} RSVP expiry${preview.rsvpExpiryCount === 1 ? "" : "ies"}`;
}

export function previewSummary(state: RosterPreviewState): string {
  if (state.status === "error") {
    if (state.preview) {
      return `${formatPreviewCounts(state.preview)} (Preview out of date)`;
    }
    return "Preview unavailable.";
  }

  if (state.status === "loading") {
    if (state.preview) {
      return `${formatPreviewCounts(state.preview)}${state.isSlow ? " · Still updating…" : " · Refreshing…"}`;
    }
    return state.isSlow ? "Still previewing the current roster…" : "Previewing the current roster…";
  }

  if (state.status === "ready") {
    return formatPreviewCounts(state.preview);
  }

  return "Previewing the current roster…";
}

export function useRosterAutomationPreview(
  configuration: OrganizationRosterConfiguration | null,
  effectiveProfileId: string | null,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const configKey = useMemo(
    () => (configuration ? JSON.stringify(configuration) : null),
    [configuration],
  );
  const liveKey =
    configuration && enabled && configKey ? `${configKey}:${effectiveProfileId ?? ""}` : null;
  const [debouncedKey, setDebouncedKey] = useState<string | null>(null);
  const [slowFetchKey, setSlowFetchKey] = useState<string | null>(null);
  const [lastPreview, setLastPreview] =
    useState<OrganizationRosterAutomationPreviewResponse | null>(null);

  useEffect(() => {
    if (!liveKey) return;
    const timer = window.setTimeout(() => {
      setDebouncedKey(liveKey);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      void queryClient.cancelQueries({
        queryKey: ["organization", "roster-automation-preview"],
      });
    };
  }, [liveKey, queryClient]);

  const queryReady = Boolean(configuration && enabled && configKey && debouncedKey === liveKey);
  const previewQuery = useQuery({
    enabled: queryReady,
    queryFn: ({ signal }) => {
      if (!configuration) {
        return Promise.reject(new Error("Roster configuration is unavailable."));
      }
      return previewOrganizationRosterAutomation(configuration, effectiveProfileId, signal);
    },
    queryKey: queryKeys.organization.rosterAutomationPreview(configKey ?? "", effectiveProfileId),
  });

  if (previewQuery.data && previewQuery.data !== lastPreview) {
    setLastPreview(previewQuery.data);
  }

  useEffect(() => {
    if (!liveKey || !previewQuery.isFetching) return;
    const timer = window.setTimeout(() => {
      setSlowFetchKey(liveKey);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [liveKey, previewQuery.isFetching]);

  const handleRetry = useCallback(() => {
    if (!liveKey) return;
    setSlowFetchKey(null);
    if (debouncedKey !== liveKey) {
      setDebouncedKey(liveKey);
      return;
    }
    void previewQuery.refetch();
  }, [debouncedKey, liveKey, previewQuery]);

  const activeState: RosterPreviewState = useMemo(() => {
    if (!configuration || !enabled || !liveKey) {
      return { status: "idle" };
    }
    if (previewQuery.isFetching) {
      return {
        isSlow: slowFetchKey === liveKey,
        preview: previewQuery.data ?? lastPreview,
        status: "loading",
      };
    }
    if (previewQuery.isError) {
      const err = previewQuery.error;
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to load roster automation preview.";
      return {
        error: message,
        preview: lastPreview,
        status: "error",
      };
    }
    if (previewQuery.data) {
      return {
        preview: previewQuery.data,
        status: "ready",
      };
    }
    return lastPreview ? { preview: lastPreview, status: "ready" } : { status: "idle" };
  }, [
    configuration,
    enabled,
    lastPreview,
    liveKey,
    previewQuery.data,
    previewQuery.error,
    previewQuery.isError,
    previewQuery.isFetching,
    slowFetchKey,
  ]);

  return { handleRetry, previewState: activeState };
}
