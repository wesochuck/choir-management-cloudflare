import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { getCommunicationOverview } from "../../../api/communications";
import { queryKeys } from "../../../api/queryKeys";
import { failureMessage } from "./utils";

const OVERVIEW_FRESHNESS_MS = 60_000;

export function useCommunicationOverview(section: "overview" | "automations" | null) {
  const query = useQuery({
    enabled: section !== null,
    queryFn: ({ signal }) => getCommunicationOverview(signal),
    queryKey: queryKeys.organization.communicationOverview,
    refetchOnWindowFocus: true,
    staleTime: OVERVIEW_FRESHNESS_MS,
  });

  const refresh = useCallback(async () => {
    await query.refetch();
  }, [query]);

  return {
    data: query.data ?? null,
    error: query.error ? failureMessage(query.error) : null,
    loading: query.isFetching && !query.data,
    refresh,
  };
}
