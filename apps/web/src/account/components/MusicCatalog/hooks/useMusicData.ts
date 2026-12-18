import type { OrganizationEvent, OrganizationMusicPiece } from "@choir/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, type Dispatch, type SetStateAction } from "react";
import { getOrganizationMusicLibrarySettings } from "../../../../api/music";
import { queryKeys } from "../../../../api/queryKeys";
import {
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationMusicQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "../../../hooks/organizationQueries";

export function useMusicData({
  enabled,
  setError,
}: {
  readonly enabled: boolean;
  readonly setError: (value: string | null) => void;
}) {
  const queryClient = useQueryClient();

  const musicQuery = useQuery({ ...organizationMusicQueryOptions(), enabled });
  const rosterQuery = useQuery({ ...organizationRosterConfigurationQueryOptions(), enabled });
  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const venuesQuery = useQuery({ ...organizationVenuesQueryOptions(), enabled });
  const calendarQuery = useQuery({ ...organizationCalendarSettingsQueryOptions(), enabled });
  const settingsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationMusicLibrarySettings(signal),
    queryKey: queryKeys.organization.musicLibrarySettings,
  });

  const hasError =
    musicQuery.isError ||
    rosterQuery.isError ||
    eventsQuery.isError ||
    venuesQuery.isError ||
    calendarQuery.isError ||
    settingsQuery.isError;

  useEffect(() => {
    if (hasError) {
      setError("The music catalog could not be loaded.");
    }
  }, [hasError, setError]);

  const pieces = useMemo(() => musicQuery.data ?? [], [musicQuery.data]);
  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);
  const venues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]);
  const roster = rosterQuery.data ?? null;
  const timezone = calendarQuery.data?.timezone ?? "UTC";
  const publisherSearchTemplate = settingsQuery.data?.publisherSearchTemplate ?? "";
  const defaultPageSize = settingsQuery.data?.defaultPageSize ?? 100;
  const configuredGenres = useMemo(
    () => settingsQuery.data?.genres ?? [],
    [settingsQuery.data?.genres],
  );

  const setPieces: Dispatch<SetStateAction<readonly OrganizationMusicPiece[]>> = useCallback(
    (action) => {
      queryClient.setQueryData<OrganizationMusicPiece[]>(
        queryKeys.organization.music,
        (current) => {
          const existing = current ?? [];
          const next = typeof action === "function" ? action(existing) : action;
          return [...next];
        },
      );
    },
    [queryClient],
  );

  const setEvents: Dispatch<SetStateAction<readonly OrganizationEvent[]>> = useCallback(
    (action) => {
      queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) => {
        const existing = current ?? [];
        const next = typeof action === "function" ? action(existing) : action;
        return [...next];
      });
    },
    [queryClient],
  );

  return {
    configuredGenres,
    defaultPageSize,
    events,
    pieces,
    publisherSearchTemplate,
    roster,
    setEvents,
    setPieces,
    timezone,
    exportTimezone: calendarQuery.data?.timezone,
    venues,
  };
}
