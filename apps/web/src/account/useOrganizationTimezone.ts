import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { organizationCalendarSettingsQueryOptions } from "./hooks/organizationQueries";

const timezoneOptions = organizationCalendarSettingsQueryOptions();

export function useOrganizationTimezone(enabled: boolean) {
  const client = useQueryClient();
  const query = useQuery({ ...timezoneOptions, enabled });
  const loadTimezone = useCallback(
    () => client.query({ ...timezoneOptions, staleTime: "static" }),
    [client],
  );
  return { ...query, timezone: query.data?.timezone, loadTimezone };
}
