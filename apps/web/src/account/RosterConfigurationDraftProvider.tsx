import type { OrganizationProfile, OrganizationRosterConfiguration } from "@choir/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { AuthApiError } from "../api/client";
import { updateOrganizationRosterConfiguration } from "../api/organization";
import { queryKeys } from "../api/queryKeys";
import { usePersistedDraft } from "../persistence";
import {
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "./hooks/organizationQueries";
import { useOrganizationTerminology } from "./organizationTerminologyContext";
import {
  rosterConfigurationDraftContext,
  type RosterConfigurationDraftContextValue,
} from "./rosterConfigurationDraftContext";

export function RosterConfigurationDraftProvider({
  children,
  enabled,
  onConfigurationSaved,
}: {
  readonly children: ReactNode;
  readonly enabled: boolean;
  readonly onConfigurationSaved?: (configuration: OrganizationRosterConfiguration) => void;
}) {
  const queryClient = useQueryClient();
  const { setPerformerLabel, setRosterStructure } = useOrganizationTerminology();

  const configQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });

  const profilesQuery = useQuery({
    ...organizationProfilesQueryOptions(),
    enabled,
  });

  const initialConfig = configQuery.data ?? null;
  const profiles = useMemo(() => profilesQuery.data ?? [], [profilesQuery.data]);
  const loading = enabled && (configQuery.isLoading || profilesQuery.isLoading);
  const queryError = configQuery.error ?? profilesQuery.error;
  const error = queryError
    ? queryError instanceof AuthApiError
      ? queryError.message
      : "Failed to load roster configuration settings."
    : null;

  useEffect(() => {
    if (!configQuery.data) return;
    setPerformerLabel(configQuery.data.performerLabel);
    setRosterStructure?.(configQuery.data.rosterStructure ?? "sections_with_parts");
  }, [configQuery.data, setPerformerLabel, setRosterStructure]);

  const refreshProfiles = useCallback(async () => {
    try {
      await queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles });
    } catch {
      // Ignored: profile list refresh is best effort
    }
  }, [queryClient]);

  const setProfiles: RosterConfigurationDraftContextValue["setProfiles"] = useCallback(
    (action) => {
      queryClient.setQueryData<OrganizationProfile[]>(
        queryKeys.organization.profiles,
        (current) => {
          const existing = current ?? [];
          const next = typeof action === "function" ? action(existing) : action;
          return [...next];
        },
      );
    },
    [queryClient],
  );

  const draftReturn = usePersistedDraft<OrganizationRosterConfiguration>({
    initialValue: initialConfig,
    onSaveSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.organization.rosterConfiguration, saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.rosterConfiguration });
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.seatingConfiguration });
      setPerformerLabel(saved.performerLabel);
      setRosterStructure?.(saved.rosterStructure ?? "sections_with_parts");
      onConfigurationSaved?.(saved);
    },
    resourceKey: "organization-roster-configuration",
    save: updateOrganizationRosterConfiguration,
  });

  const value: RosterConfigurationDraftContextValue = useMemo(
    () => ({
      draft: draftReturn.draft,
      draftReturn,
      error,
      loading,
      profiles,
      refreshProfiles,
      setProfiles,
    }),
    [draftReturn, error, loading, profiles, refreshProfiles, setProfiles],
  );

  return (
    <rosterConfigurationDraftContext.Provider value={value}>
      {children}
    </rosterConfigurationDraftContext.Provider>
  );
}
