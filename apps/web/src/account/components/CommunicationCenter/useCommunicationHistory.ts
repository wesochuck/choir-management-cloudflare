import type {
  CommunicationDeliverySummary,
  CommunicationHistoryItem,
  CommunicationMessage,
  CommunicationResolveDeliveryEmailRequest,
  CommunicationResolveDeliveryEmailResponse,
} from "@choir/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  cancelOrganizationCommunication,
  cancelTicketNotification,
  getOrganizationCommunicationDeliverySummary,
  getOrganizationCommunicationHistory,
  listOrganizationCommunications,
  resolveOrganizationCommunicationDeliveryEmail,
  retryOrganizationCommunicationDeliveries,
  reviewOrganizationCommunicationIssues,
} from "../../../api/communications";
import { queryKeys } from "../../../api/queryKeys";
import type { MessageOriginFilter, MessageStatusFilter, UnifiedCommunicationItem } from "./types";
import { failureMessage, unifiedItemSortTimestamp } from "./utils";

function historyQuery(
  status: MessageStatusFilter,
  origin: MessageOriginFilter,
  cursor: string | null,
  search: string,
) {
  return {
    cursor,
    includePreviews: status === "scheduled",
    limit: 50,
    ...(search ? { search } : {}),
    ...(origin !== "all" ? { origin } : {}),
    ...(status !== "all" ? { status } : {}),
  };
}
function firstPageDraftCount(
  page: Awaited<ReturnType<typeof getOrganizationCommunicationHistory>>,
  status: MessageStatusFilter,
  cursor: string | null,
  search: string,
) {
  if (search || cursor !== null) return null;
  if (status === "draft") return page.items.length;
  if (status === "all" && !page.nextCursor)
    return page.items.filter((item) => item.kind === "manual" && item.message.status === "Draft")
      .length;
  return null;
}

export function useCommunicationHistory({
  confirm,
  enabled,
  initialSearchQuery = "",
  initialOriginFilter,
  initialStatusFilter,
  setBusy,
  setError,
  refreshOverview,
  setSuccessNotice,
}: {
  readonly confirm: (options: {
    readonly confirmLabel: string;
    readonly description: string;
    readonly destructive?: boolean;
    readonly title: string;
  }) => Promise<boolean>;
  readonly enabled: boolean;
  readonly initialSearchQuery?: string;
  readonly initialOriginFilter: MessageOriginFilter;
  readonly initialStatusFilter: MessageStatusFilter;
  readonly setBusy: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly refreshOverview: () => Promise<void>;
  readonly setSuccessNotice: Dispatch<SetStateAction<string | null>>;
}) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [statusFilter, setStatusFilter] = useState<MessageStatusFilter>(initialStatusFilter);
  const [originFilter, setOriginFilter] = useState<MessageOriginFilter>(initialOriginFilter);
  const [historyRequested, setHistoryRequested] = useState(false);

  const [messages, setMessages] = useState<readonly CommunicationMessage[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [historyCursorStack, setHistoryCursorStack] = useState<(string | null)[]>([]);

  const [deliverySummary, setDeliverySummary] = useState<CommunicationDeliverySummary | null>(null);
  const [deliveryDetailsMessage, setDeliveryDetailsMessage] = useState<CommunicationMessage | null>(
    null,
  );
  const [loadingDeliveryId, setLoadingDeliveryId] = useState<string | null>(null);

  const activeHistoryKey = useMemo(
    () =>
      queryKeys.organization.communicationHistory({
        cursor: currentCursor,
        origin: originFilter,
        search: searchQuery,
        status: statusFilter,
      }),
    [currentCursor, originFilter, searchQuery, statusFilter],
  );

  const historyEnabled = enabled || historyRequested;

  const historyPageQuery = useQuery({
    enabled: historyEnabled,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      getOrganizationCommunicationHistory(
        historyQuery(statusFilter, originFilter, currentCursor, searchQuery),
        signal,
      ),
    queryKey: activeHistoryKey,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const draftCountQuery = useQuery({
    enabled,
    queryFn: async ({ signal }) => {
      const page = await getOrganizationCommunicationHistory(
        { limit: 50, status: "draft" },
        signal,
      );
      return page.items.length;
    },
    queryKey: queryKeys.organization.communicationHistoryDraftCount,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const historyItems: readonly CommunicationHistoryItem[] = useMemo(
    () => (historyPageQuery.isError ? [] : (historyPageQuery.data?.items ?? [])),
    [historyPageQuery.data, historyPageQuery.isError],
  );
  const nextCursor = historyPageQuery.isError ? null : (historyPageQuery.data?.nextCursor ?? null);
  const historyError = historyPageQuery.error ? failureMessage(historyPageQuery.error) : null;
  const loadingHistory = historyEnabled && historyPageQuery.isFetching;

  const derivedDraftCount = historyPageQuery.data
    ? firstPageDraftCount(historyPageQuery.data, statusFilter, currentCursor, searchQuery)
    : null;
  const draftCount = derivedDraftCount ?? draftCountQuery.data ?? 0;

  const setHistoryItems: Dispatch<SetStateAction<readonly CommunicationHistoryItem[]>> =
    useCallback(
      (action) => {
        queryClient.setQueryData<Awaited<ReturnType<typeof getOrganizationCommunicationHistory>>>(
          activeHistoryKey,
          (current) => {
            const existing = current?.items ?? [];
            const nextItems = typeof action === "function" ? action(existing) : action;
            return {
              items: [...nextItems],
              nextCursor: current?.nextCursor ?? null,
              requestId: current?.requestId ?? "",
            };
          },
        );
      },
      [activeHistoryKey, queryClient],
    );

  const setDraftCount: Dispatch<SetStateAction<number>> = useCallback(
    (action) => {
      queryClient.setQueryData<number>(
        queryKeys.organization.communicationHistoryDraftCount,
        (current) => {
          const base = current ?? 0;
          return typeof action === "function" ? action(base) : action;
        },
      );
    },
    [queryClient],
  );

  const loadHistoryPage = useCallback(
    async (
      targetStatus = statusFilter,
      targetOrigin = originFilter,
      cursor = currentCursor,
    ): Promise<void> => {
      setHistoryRequested(true);
      const targetKey = queryKeys.organization.communicationHistory({
        cursor,
        origin: targetOrigin,
        search: searchQuery,
        status: targetStatus,
      });
      try {
        await queryClient.query({
          queryFn: ({ signal }) =>
            getOrganizationCommunicationHistory(
              historyQuery(targetStatus, targetOrigin, cursor, searchQuery),
              signal,
            ),
          queryKey: targetKey,
          staleTime: 0,
        });
      } catch {
        // Error state is surfaced via historyPageQuery.error
      }
    },
    [currentCursor, originFilter, queryClient, searchQuery, statusFilter],
  );

  const refreshDraftCount = useCallback(async (): Promise<void> => {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.organization.communicationHistoryDraftCount,
    });
  }, [queryClient]);

  const unifiedMessages: readonly UnifiedCommunicationItem[] = useMemo(() => {
    if (historyItems.length > 0 || searchQuery) {
      return historyItems.map((item): UnifiedCommunicationItem => {
        if (item.kind === "manual") {
          return {
            automated: item.automatic ?? false,
            channel: item.message.channel,
            id: item.message.id,
            kind: "manual",
            message: item.message,
            recipientCount: item.message.reach.total,
            status: item.message.status,
            timestamp: item.sortTimestamp,
            title:
              item.message.subject.length > 0
                ? item.message.subject
                : `${item.message.channel} message`,
          };
        }
        return {
          automated: true,
          channel: "Email",
          id: item.scheduledMessage.id,
          kind: "scheduled",
          recipientCount: null,
          scheduledMessage: item.scheduledMessage,
          status: item.scheduledMessage.status,
          timestamp: item.sortTimestamp,
          title:
            item.scheduledMessage.subject || item.scheduledMessage.eventTitle || "Automated send",
        };
      });
    }

    const manualItems: UnifiedCommunicationItem[] = messages.map((message) => ({
      automated: false,
      channel: message.channel,
      id: message.id,
      kind: "manual",
      message,
      recipientCount: message.reach.total,
      status: message.status,
      timestamp: message.sentAt ?? message.createdAt,
      title: message.subject.length > 0 ? message.subject : `${message.channel} message`,
    }));

    let all = [...manualItems].sort(
      (a, b) => unifiedItemSortTimestamp(b) - unifiedItemSortTimestamp(a),
    );

    if (originFilter === "manual") {
      all = all.filter((item) => !item.automated);
    } else if (originFilter === "automated") {
      all = all.filter((item) => item.automated);
    }

    switch (statusFilter) {
      case "draft":
        return all.filter((item) => item.status === "Draft");
      case "scheduled":
        return all
          .filter((item) => item.status === "Scheduled")
          .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      case "queued":
        return all.filter((item) => item.status === "Queued");
      case "sent":
        return all.filter((item) => item.status === "Sent");
      case "failed":
        return all.filter((item) => item.status === "Failed");
      case "all":
      default:
        return all;
    }
  }, [historyItems, messages, searchQuery, originFilter, statusFilter]);

  const applyFilters = useCallback(
    (status: MessageStatusFilter, origin: MessageOriginFilter, search = searchQuery) => {
      void queryClient.cancelQueries({
        queryKey: queryKeys.organization.communicationHistoryAll,
      });
      setHistoryRequested(true);
      setSearchQuery(search);
      setStatusFilter(status);
      setOriginFilter(origin);
      setPageNumber(1);
      setCurrentCursor(null);
      setHistoryCursorStack([]);
      setDeliveryDetailsMessage(null);
      setDeliverySummary(null);
    },
    [queryClient, searchQuery],
  );
  const changeStatusFilter = useCallback(
    (status: MessageStatusFilter) => {
      applyFilters(status, originFilter);
    },
    [applyFilters, originFilter],
  );
  const changeOriginFilter = useCallback(
    (origin: MessageOriginFilter) => {
      applyFilters(statusFilter, origin);
    },
    [applyFilters, statusFilter],
  );

  const nextPage = useCallback((): Promise<void> => {
    if (!nextCursor) return Promise.resolve();
    setHistoryCursorStack((prev) => [...prev, currentCursor]);
    setCurrentCursor(nextCursor);
    setPageNumber((prev) => prev + 1);
    return Promise.resolve();
  }, [currentCursor, nextCursor]);

  const previousPage = useCallback((): Promise<void> => {
    if (historyCursorStack.length === 0) return Promise.resolve();
    const prevCursor = historyCursorStack[historyCursorStack.length - 1] ?? null;
    setHistoryCursorStack((prev) => prev.slice(0, -1));
    setCurrentCursor(prevCursor);
    setPageNumber((prev) => Math.max(1, prev - 1));
    return Promise.resolve();
  }, [historyCursorStack]);

  const cancelQueuedAction = useCallback(
    async (messageId: string, reason?: string) => {
      const ticketId = messageId.startsWith("ticket:") ? messageId.slice(7) : null;
      const ok =
        ticketId !== null ||
        (await confirm({
          confirmLabel: "Cancel communication",
          description:
            "Cancel this queued communication? Pending recipients will not be delivered.",
          destructive: true,
          title: "Cancel queued communication",
        }));
      if (!ok) return;
      setBusy(true);
      setError(null);
      try {
        if (ticketId) {
          await cancelTicketNotification(
            ticketId,
            reason ?? "Canceled by Organization administrator.",
          );
        } else {
          const canceled = await cancelOrganizationCommunication(messageId);
          setMessages((current) =>
            current.map((m) => (m.id === messageId ? { ...m, ...canceled } : m)),
          );
        }
        await loadHistoryPage(statusFilter, originFilter, currentCursor);
        void refreshOverview();
        setSuccessNotice(
          ticketId ? "Ticket notification canceled." : "Queued communication canceled.",
        );
      } catch (err: unknown) {
        setError(failureMessage(err));
        if (ticketId) throw err;
      } finally {
        setBusy(false);
      }
    },
    [
      confirm,
      currentCursor,
      loadHistoryPage,
      originFilter,
      setBusy,
      setError,
      refreshOverview,
      setSuccessNotice,
      statusFilter,
    ],
  );

  const openDeliveryDetails = useCallback(
    async (message: CommunicationMessage) => {
      setLoadingDeliveryId(message.id);
      setError(null);
      try {
        const summary = await getOrganizationCommunicationDeliverySummary(message.id);
        setDeliverySummary(summary);
        setDeliveryDetailsMessage(message);
      } catch (err: unknown) {
        setError(failureMessage(err));
      } finally {
        setLoadingDeliveryId(null);
      }
    },
    [setError],
  );

  const retryDeliveriesAction = useCallback(
    async (messageId: string) => {
      setBusy(true);
      setError(null);
      try {
        const retried = await retryOrganizationCommunicationDeliveries(messageId);
        void refreshOverview();
        const summary = await getOrganizationCommunicationDeliverySummary(messageId);
        setDeliverySummary(summary);
        setMessages(await listOrganizationCommunications());
        void loadHistoryPage(statusFilter, originFilter, currentCursor);
        setSuccessNotice(`Retried delivery for ${String(retried)} recipients.`);
      } catch (err: unknown) {
        setError(failureMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [
      currentCursor,
      loadHistoryPage,
      originFilter,
      setBusy,
      setError,
      refreshOverview,
      setSuccessNotice,
      statusFilter,
    ],
  );

  const reviewIssuesAction = useCallback(
    async (messageId: string) => {
      setBusy(true);
      setError(null);
      try {
        await reviewOrganizationCommunicationIssues(messageId);
        void refreshOverview();
        const summary = await getOrganizationCommunicationDeliverySummary(messageId);
        setDeliverySummary(summary);
        void loadHistoryPage(statusFilter, originFilter, currentCursor);
        setSuccessNotice("Delivery issues marked as reviewed.");
      } catch (err: unknown) {
        setError(failureMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [
      currentCursor,
      loadHistoryPage,
      originFilter,
      setBusy,
      setError,
      refreshOverview,
      setSuccessNotice,
      statusFilter,
    ],
  );

  const resolveDeliveryEmailAction = useCallback(
    async (
      messageId: string,
      deliveryId: string,
      input: CommunicationResolveDeliveryEmailRequest,
    ): Promise<CommunicationResolveDeliveryEmailResponse> => {
      setBusy(true);
      setError(null);
      try {
        const result = await resolveOrganizationCommunicationDeliveryEmail(
          messageId,
          deliveryId,
          input,
        );
        void refreshOverview();
        const summary = await getOrganizationCommunicationDeliverySummary(messageId);
        setDeliverySummary(summary);
        setMessages(await listOrganizationCommunications());
        void loadHistoryPage(statusFilter, originFilter, currentCursor);
        if (result.action === "delete_contact") {
          setSuccessNotice("Contact removed.");
        } else if (result.action === "archive_profile") {
          setSuccessNotice("Organization Profile archived.");
        } else if (result.action === "clear_email") {
          setSuccessNotice(
            result.clearedBounceSuppression
              ? "Removed email address and cleared bounce suppression."
              : "Removed email address.",
          );
        } else {
          const parts = [result.email ? `Updated email to ${result.email}` : "Updated email"];
          if (result.clearedBounceSuppression) parts.push("cleared bounce suppression");
          if (result.resent) parts.push("queued resend");
          setSuccessNotice(`${parts.join(", ")}.`);
        }
        return result;
      } finally {
        setBusy(false);
      }
    },
    [
      currentCursor,
      loadHistoryPage,
      originFilter,
      setBusy,
      setError,
      refreshOverview,
      setSuccessNotice,
      statusFilter,
    ],
  );

  const clearDeliveryDetails = useCallback(() => {
    setDeliverySummary(null);
    setDeliveryDetailsMessage(null);
    setLoadingDeliveryId(null);
  }, []);

  return {
    applyFilters,
    cancelQueuedAction,
    changeOriginFilter,
    changeStatusFilter,
    clearDeliveryDetails,
    currentCursor,
    deliveryDetailsMessage,
    deliverySummary,
    draftCount,
    hasNextPage: Boolean(nextCursor),
    hasPreviousPage: pageNumber > 1,
    historyCursorStack,
    historyError,
    searchQuery,
    retryHistory: () => {
      void historyPageQuery.refetch();
    },
    loadHistoryPage,
    loadingDeliveryId,
    loadingHistory,
    nextPage,
    openDeliveryDetails,
    originFilter,
    pageNumber,
    previousPage,
    refreshDraftCount,
    resolveDeliveryEmailAction,
    retryDeliveriesAction,
    reviewIssuesAction,
    setDraftCount,
    setHistoryItems,
    setMessages,
    statusFilter,
    unifiedMessages,
  };
}
