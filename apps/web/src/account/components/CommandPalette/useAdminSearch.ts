import type { HelpViewerContext } from "../../help/types";
import type { SearchCategory, SearchResultItem } from "@choir/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { queryKeys } from "../../../api/queryKeys";
import { searchOrganization } from "../../../api/search";

import { paletteEligibility } from "./eligibility";
import type { OrganizationFeatureContext } from "../../organizationFeatures/types";
import { clearRecentSearches, getRecentSearches } from "./recents";
import type { CommandPaletteWorkspace, PrefixKeyword } from "./types";

export interface ParsedSearchQuery {
  readonly cleanTerm: string;
  readonly prefix: PrefixKeyword | null;
  readonly scopedCategory: SearchCategory | null;
}

export function parseQuery(rawQuery: string): ParsedSearchQuery {
  const trimmed = rawQuery.trim();
  const colonIndex = trimmed.indexOf(":");
  if (colonIndex > 0) {
    const potentialPrefix = trimmed.slice(0, colonIndex).toLowerCase();
    const cleanTerm = trimmed.slice(colonIndex + 1).trim();
    switch (potentialPrefix) {
      case "roster":
        return { cleanTerm, prefix: "roster", scopedCategory: "roster" };
      case "event":
      case "events":
        return { cleanTerm, prefix: "events", scopedCategory: "events" };
      case "music":
        return { cleanTerm, prefix: "music", scopedCategory: "music" };
      case "settings":
      case "setting":
        return { cleanTerm, prefix: "settings", scopedCategory: "settings" };
      case "poll":
      case "polls":
        return { cleanTerm, prefix: "polls", scopedCategory: "polls" };
      case "action":
      case "actions":
        return { cleanTerm, prefix: "actions", scopedCategory: "actions" };
      default:
        break;
    }
  }
  return { cleanTerm: trimmed, prefix: null, scopedCategory: null };
}

function isServerSearchEligible({
  open,
  organizationContext,
  parsed,
  workspace,
}: {
  readonly open: boolean;
  readonly organizationContext?: OrganizationFeatureContext | undefined;
  readonly parsed: ParsedSearchQuery;
  readonly workspace: CommandPaletteWorkspace;
}): boolean {
  if (!open || !parsed.cleanTerm || workspace !== "organization") return false;
  if (organizationContext?.scopedReadOnly) return false;
  if ((organizationContext?.status ?? "ready") !== "ready") return false;
  return parsed.scopedCategory !== "settings" && parsed.scopedCategory !== "actions";
}

interface DebouncedSearchParams {
  readonly category: SearchCategory | undefined;
  readonly includeHidden: boolean;
  readonly key: string;
  readonly modulesKey: string;
  readonly query: string;
  readonly workspace: CommandPaletteWorkspace;
}

function useDebouncedSearchParams({
  includeHidden,
  liveSearchKey,
  modulesKey,
  open,
  parsed,
  workspace,
}: {
  readonly includeHidden: boolean;
  readonly liveSearchKey: string | null;
  readonly modulesKey: string;
  readonly open: boolean;
  readonly parsed: ParsedSearchQuery;
  readonly workspace: CommandPaletteWorkspace;
}): DebouncedSearchParams | null {
  const queryClient = useQueryClient();
  const [wasOpen, setWasOpen] = useState(open);
  const [debouncedSearch, setDebouncedSearch] = useState<DebouncedSearchParams | null>(null);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setDebouncedSearch(null);
    }
  }

  useEffect(() => {
    if (!liveSearchKey) return;
    const category = parsed.scopedCategory ?? undefined;
    const cleanTerm = parsed.cleanTerm;
    const timeout = setTimeout(() => {
      setDebouncedSearch({
        category,
        includeHidden,
        key: liveSearchKey,
        modulesKey,
        query: cleanTerm,
        workspace,
      });
    }, 120);
    return () => {
      clearTimeout(timeout);
      void queryClient.cancelQueries({ queryKey: ["organization", "admin-search"] });
    };
  }, [
    includeHidden,
    liveSearchKey,
    modulesKey,
    parsed.cleanTerm,
    parsed.scopedCategory,
    queryClient,
    workspace,
  ]);

  return debouncedSearch;
}

function useDebouncedServerSearch({
  includeHidden,
  open,
  organizationContext,
  parsed,
  workspace,
}: {
  readonly includeHidden: boolean;
  readonly open: boolean;
  readonly organizationContext?: OrganizationFeatureContext | undefined;
  readonly parsed: ParsedSearchQuery;
  readonly workspace: CommandPaletteWorkspace;
}) {
  const canSearchServer = isServerSearchEligible({ open, organizationContext, parsed, workspace });
  const modulesKey = useMemo(
    () => JSON.stringify(organizationContext?.modules ?? null),
    [organizationContext?.modules],
  );
  const liveSearchKey = canSearchServer
    ? `${parsed.cleanTerm}\0${parsed.scopedCategory ?? ""}\0${String(includeHidden)}\0${workspace}\0${modulesKey}`
    : null;
  const active = useDebouncedSearchParams({
    includeHidden,
    liveSearchKey,
    modulesKey,
    open,
    parsed,
    workspace,
  });

  const isDebouncing = Boolean(liveSearchKey && active?.key !== liveSearchKey);
  const queryParams = active ?? {
    category: parsed.scopedCategory ?? undefined,
    includeHidden,
    modulesKey,
    query: parsed.cleanTerm,
    workspace,
  };
  const searchQuery = useQuery({
    enabled: Boolean(liveSearchKey && !isDebouncing && active),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      searchOrganization(
        {
          category: queryParams.category,
          includeHidden: queryParams.includeHidden,
          limit: 15,
          query: queryParams.query,
        },
        signal,
      ),
    queryKey: queryKeys.organization.adminSearch({
      category: queryParams.category,
      includeHidden: queryParams.includeHidden,
      modulesKey: queryParams.modulesKey,
      query: queryParams.query,
      workspace: queryParams.workspace,
    }),
    staleTime: 15_000,
  });

  const isSearching = canSearchServer && (isDebouncing || searchQuery.isFetching);
  const serverResults = useMemo(
    (): readonly SearchResultItem[] =>
      canSearchServer && !searchQuery.isError && searchQuery.data ? searchQuery.data : [],
    [canSearchServer, searchQuery.data, searchQuery.isError],
  );

  return { isSearching, serverResults };
}

export function useAdminSearch({
  helpViewer,
  hostname,
  open = true,
  organizationContext,
  isOwner,
  modules,
  workspace = "organization",
}: {
  readonly helpViewer?: HelpViewerContext | undefined;
  readonly hostname: string;
  readonly open?: boolean;
  readonly organizationContext?: OrganizationFeatureContext | undefined;
  readonly isOwner: boolean;
  readonly modules: readonly string[];
  readonly workspace?: CommandPaletteWorkspace | undefined;
}) {
  const [query, setQuery] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const recentScope = `${hostname}:${workspace}`;
  const [recentState, setRecentState] = useState(() => ({
    scope: recentScope,
    items: getRecentSearches(hostname, workspace),
  }));
  const recents = useMemo(
    () => (recentState.scope === recentScope ? recentState.items : []),
    [recentState, recentScope],
  );

  const eligibility = useMemo(
    () => paletteEligibility(workspace, modules, isOwner, organizationContext, helpViewer),
    [workspace, modules, isOwner, organizationContext, helpViewer],
  );
  const visibleRecents = useMemo(
    () => recents.filter(eligibility.allowed).map(eligibility.resolveRecent),
    [recents, eligibility],
  );
  const parsed = useMemo(() => parseQuery(query), [query]);

  // Refresh recents on mount or when hostname/workspace changes
  const refreshRecents = () => {
    setRecentState({ scope: recentScope, items: getRecentSearches(hostname, workspace) });
  };

  const handleClearRecents = () => {
    clearRecentSearches(hostname, workspace);
    setRecentState({ scope: recentScope, items: [] });
  };

  // Client-side static navigation filtering
  const clientResults = useMemo(() => {
    if (!parsed.cleanTerm && !parsed.scopedCategory) return [];

    const searchTerms = parsed.cleanTerm.toLowerCase().split(/\s+/).filter(Boolean);
    const activeWorkspace = workspace;

    return eligibility.entries
      .filter((item) => {
        const itemWorkspaces =
          item.workspaces ??
          (item.href?.startsWith("/admin") ? ["organization"] : ["organization"]);
        if (!itemWorkspaces.includes(activeWorkspace)) return false;
        if (!eligibility.allowed(item)) return false;
        if (item.ownerOnly && !isOwner) return false;
        if (parsed.scopedCategory && item.category !== parsed.scopedCategory) return false;
        if (searchTerms.length === 0) return true;

        const targetText =
          `${item.title} ${item.subtitle ?? ""} ${item.category} ${item.keywords?.join(" ") ?? ""}`.toLowerCase();
        return searchTerms.every((term) => targetText.includes(term));
      })
      .map((item): SearchResultItem => ({
        actionId: item.id.startsWith("act-") ? item.id : undefined,
        badge: item.badge,
        category: item.category,
        href: item.href,
        id: item.id,
        subtitle: item.subtitle,
        title: item.title,
      }));
  }, [parsed.cleanTerm, parsed.scopedCategory, eligibility, isOwner, workspace]);

  // Server-side debounced entity search
  const { isSearching, serverResults } = useDebouncedServerSearch({
    includeHidden,
    open,
    organizationContext,
    parsed,
    workspace,
  });

  const combinedResults = useMemo((): readonly SearchResultItem[] => {
    if (!parsed.cleanTerm && !parsed.scopedCategory) return [];
    return [...clientResults, ...serverResults.filter(eligibility.allowed)];
  }, [clientResults, serverResults, parsed.cleanTerm, parsed.scopedCategory, eligibility]);

  return {
    clearRecents: handleClearRecents,
    includeHidden,
    isSearching,
    parsedQuery: parsed,
    query,
    recents: visibleRecents,
    isEligible: eligibility.allowed,
    refreshRecents,
    results: combinedResults,
    setIncludeHidden,
    setQuery,
  };
}
