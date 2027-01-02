import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { selectDefaultPerformance } from "@choir/domain";
import { getOrganizationSeatingConfiguration } from "../../../../api/organization";
import { queryKeys } from "../../../../api/queryKeys";
import {
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "../../../hooks/organizationQueries";
import type { SeatingResources } from "../types";

function deriveSeatingError(manualError: string | null, errors: readonly unknown[]): string | null {
  if (manualError) return manualError;
  const queryError = errors.find((candidate) => candidate !== null && candidate !== undefined);
  if (!queryError) return null;
  return queryError instanceof Error
    ? queryError.message
    : "Seating resources could not be loaded.";
}

export function useSeatingResources({ enabled }: { readonly enabled: boolean }) {
  const queryClient = useQueryClient();
  const resourcesRef = useRef<SeatingResources | null>(null);
  const eventIdRef = useRef("");
  const hasInitializedSelectionRef = useRef(false);
  const [eventId, setEventId] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualLoading, setManualLoading] = useState(false);

  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const rosterQuery = useQuery({ ...organizationRosterConfigurationQueryOptions(), enabled });
  const calendarQuery = useQuery({ ...organizationCalendarSettingsQueryOptions(), enabled });
  const seatingQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationSeatingConfiguration(signal),
    queryKey: queryKeys.organization.seatingConfiguration,
  });

  const resources: SeatingResources | null = useMemo(() => {
    if (
      eventsQuery.data === undefined ||
      profilesQuery.data === undefined ||
      rosterQuery.data === undefined ||
      seatingQuery.data === undefined ||
      calendarQuery.data === undefined
    ) {
      return null;
    }
    return {
      calendarSettings: calendarQuery.data,
      events: eventsQuery.data.filter(({ type }) => type === "Performance"),
      profiles: profilesQuery.data,
      roster: rosterQuery.data,
      seating: seatingQuery.data,
    };
  }, [
    calendarQuery.data,
    eventsQuery.data,
    profilesQuery.data,
    rosterQuery.data,
    seatingQuery.data,
  ]);

  const queryErrors = [
    eventsQuery.error,
    profilesQuery.error,
    rosterQuery.error,
    seatingQuery.error,
    calendarQuery.error,
  ];
  const error = deriveSeatingError(manualError, queryErrors);
  const isAnyLoading = [eventsQuery, profilesQuery, rosterQuery, seatingQuery, calendarQuery].some(
    (query) => query.isLoading,
  );
  const loading =
    manualLoading || (enabled && resources === null && error === null && isAnyLoading);

  const selectEventId: React.Dispatch<React.SetStateAction<string>> = useCallback((action) => {
    setEventId((prev) => {
      const next = typeof action === "function" ? action(prev) : action;
      eventIdRef.current = next;
      return next;
    });
  }, []);

  const updateUrl = useCallback((nextEventId: string, nextChartId: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (nextEventId) params.set("eventId", nextEventId);
    else params.delete("eventId");
    if (nextChartId) params.set("chartId", nextChartId);
    else params.delete("chartId");
    const queryString = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${queryString ? `?${queryString}` : ""}`,
    );
  }, []);

  useEffect(() => {
    eventIdRef.current = eventId;
  }, [eventId]);

  useEffect(() => {
    resourcesRef.current = resources;
  }, [resources]);

  useEffect(() => {
    if (!enabled || !resources || !eventsQuery.data || !calendarQuery.data) return;
    const performances = resources.events;
    const requested = new URLSearchParams(window.location.search).get("eventId");
    const currentEventId = eventIdRef.current;
    const isCurrentStillValid = performances.some(({ id }) => id === currentEventId);

    let selected: string;
    if (hasInitializedSelectionRef.current && isCurrentStillValid) {
      selected = currentEventId;
    } else if (requested && performances.some(({ id }) => id === requested)) {
      selected = requested;
      hasInitializedSelectionRef.current = true;
    } else {
      const defaultPerformance = selectDefaultPerformance(
        eventsQuery.data,
        new Date(),
        calendarQuery.data.timezone,
      );
      selected = defaultPerformance?.id ?? "";
      hasInitializedSelectionRef.current = true;
    }

    if (selected !== eventIdRef.current) {
      eventIdRef.current = selected;
      setEventId(selected);
    }
  }, [calendarQuery.data, enabled, eventsQuery.data, resources]);

  const setResources: React.Dispatch<React.SetStateAction<SeatingResources | null>> = useCallback(
    (action) => {
      const next = typeof action === "function" ? action(resourcesRef.current) : action;
      resourcesRef.current = next;
      if (next) {
        queryClient.setQueryData(queryKeys.organization.seatingConfiguration, next.seating);
        queryClient.setQueryData(queryKeys.organization.rosterConfiguration, next.roster);
        queryClient.setQueryData(queryKeys.organization.calendarSettings, next.calendarSettings);
        queryClient.setQueryData(queryKeys.organization.profiles, next.profiles);
      }
    },
    [queryClient],
  );

  const retryResources = useCallback(() => {
    setManualError(null);
    void Promise.all([
      eventsQuery.refetch(),
      profilesQuery.refetch(),
      rosterQuery.refetch(),
      seatingQuery.refetch(),
      calendarQuery.refetch(),
    ]);
  }, [calendarQuery, eventsQuery, profilesQuery, rosterQuery, seatingQuery]);

  return {
    error,
    eventId,
    eventIdRef,
    loading,
    resources,
    resourcesRef,
    retryResources,
    setError: setManualError,
    setEventId: selectEventId,
    setLoading: setManualLoading,
    setResources,
    updateUrl,
  };
}
