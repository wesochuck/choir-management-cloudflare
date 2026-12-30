import "../styles/components/ticket-credentials.css";
import "../styles/components/public-ticket-receipts.css";
import { useOrganizationTimezone } from "./useOrganizationTimezone";
import { OrganizationTimezoneBoundary } from "./components/OrganizationTimezoneStatus";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DiscountCode,
  DiscountCodeRequest,
  OrganizationTicketOrder,
  TicketBundle,
  TicketConfirmationSettings,
} from "@choir/contracts";
import { calculatePaymentFinancialSummary } from "@choir/domain";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SetStateAction,
  type SyntheticEvent,
} from "react";

import { deletePrivateOrganizationFile, uploadPrivateOrganizationFile } from "../api/files";
import { queryKeys } from "../api/queryKeys";
import {
  deleteTicketBundle,
  deactivateOrganizationDiscountCode,
  reactivateOrganizationDiscountCode,
  getOrganizationTicketConfirmationSettings,
  listOrganizationTicketOrders,
  listOrganizationDiscountCodes,
  listTicketBundles,
  refundOrganizationTicketOrder,
  resendTicketConfirmation,
  saveTicketBundle,
  saveOrganizationDiscountCode,
  updateOrganizationTicketConfirmationSettings,
} from "../api/ticketing";
import { organizationEventsQueryOptions } from "./hooks/organizationQueries";
import { BundleOrdersPanel } from "./components/Ticketing/BundleOrdersPanel";
import { BundlePanel } from "./components/Ticketing/BundlePanel";
import { ConfirmationPanel } from "./components/Ticketing/ConfirmationPanel";
import { DiscountCodesPanel } from "./components/Ticketing/DiscountCodesPanel";
import { SharePanel } from "./components/Ticketing/SharePanel";
import { TicketingSetupGuide } from "./components/Ticketing/TicketingSetupGuide";
import { WillCallPanel } from "./components/Ticketing/WillCallPanel";
import {
  getVisibleTicketingNotice,
  useTicketingNotice,
} from "./components/Ticketing/ticketingNotice";
import {
  countPaidTicketsBySource,
  DEFAULT_TICKET_CONFIRMATION_SETTINGS,
  EMPTY_DISCOUNT_DRAFT,
  filterOrdersBySource,
  findClosestEvent,
  WILL_CALL_REFRESH_INTERVAL_MS,
  type DiscountDraft,
  type OrderState,
  type TicketingTab,
  type WillCallSourceFilter,
} from "./components/Ticketing/shared";
import { TicketScanner } from "./TicketScanner";
import { clearQueryParams, readQueryParam } from "./deepLinkQuery";

function normalizeDiscountCode(code: string | null): string {
  return code?.trim().toLocaleLowerCase() ?? "";
}

function deriveTicketingOrderState(
  scanOnly: boolean,
  data: readonly OrganizationTicketOrder[] | undefined,
  isError: boolean,
): OrderState {
  if (scanOnly) return { orders: [], status: "ready" };
  if (data !== undefined) return { orders: data, status: "ready" };
  return isError ? { status: "error" } : { status: "loading" };
}

function resolveInitialPerformanceSelection(
  ticketEvents: readonly { readonly id: string; readonly startsAt: string }[],
  initialEventId: string | null | undefined,
  timezone: string | undefined,
  timezoneFailed: boolean,
  referenceDate: Date,
): { readonly missingRequested: boolean; readonly selectedId: string } | null {
  const queryEventId =
    initialEventId ??
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("eventId")
      : null);
  if (queryEventId) {
    const matchingQueryEvent = ticketEvents.find((event) => event.id === queryEventId);
    return matchingQueryEvent
      ? { missingRequested: false, selectedId: matchingQueryEvent.id }
      : { missingRequested: true, selectedId: "all" };
  }
  if (!timezone && !timezoneFailed) return null;
  const closestTicketedEvent = timezone
    ? findClosestEvent(ticketEvents, referenceDate, timezone)
    : undefined;
  return { missingRequested: false, selectedId: closestTicketedEvent?.id ?? "all" };
}

function useTicketingResourceQueries(
  enabled: boolean,
  scanOnly: boolean,
  boxOfficeOnly: boolean,
  searching: boolean,
) {
  const queryClient = useQueryClient();
  const timezoneQuery = useOrganizationTimezone(enabled);
  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const ordersQuery = useQuery({
    enabled: enabled && !scanOnly,
    queryFn: ({ signal }) => listOrganizationTicketOrders(signal),
    queryKey: queryKeys.organization.ticketOrders,
    refetchInterval: searching ? false : WILL_CALL_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: !searching,
    refetchIntervalInBackground: false,
  });
  const bundlesQuery = useQuery({
    enabled: enabled && !scanOnly && !boxOfficeOnly,
    queryFn: ({ signal }) => listTicketBundles(signal),
    queryKey: queryKeys.organization.ticketBundles,
  });
  const confirmationQuery = useQuery({
    enabled: enabled && !scanOnly && !boxOfficeOnly,
    queryFn: ({ signal }) => getOrganizationTicketConfirmationSettings(signal),
    queryKey: queryKeys.organization.ticketConfirmationSettings,
  });

  const state = useMemo(
    () => deriveTicketingOrderState(scanOnly, ordersQuery.data, ordersQuery.isError),
    [ordersQuery.data, ordersQuery.isError, scanOnly],
  );

  const setState = useCallback(
    (action: SetStateAction<OrderState>) => {
      const currentState: OrderState =
        ordersQuery.data !== undefined
          ? { orders: ordersQuery.data, status: "ready" }
          : { status: "loading" };
      const next = typeof action === "function" ? action(currentState) : action;
      if (next.status === "ready") {
        queryClient.setQueryData<OrganizationTicketOrder[]>(queryKeys.organization.ticketOrders, [
          ...next.orders,
        ]);
      }
    },
    [ordersQuery.data, queryClient],
  );

  const ticketEvents = useMemo(
    () =>
      (eventsQuery.data ?? [])
        .filter((event) => event.type === "Performance" && event.isTicketingEnabled)
        .toSorted((a, b) => {
          const diff = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
          return diff !== 0 ? diff : a.title.localeCompare(b.title);
        }),
    [eventsQuery.data],
  );

  const bundles = useMemo(() => bundlesQuery.data ?? [], [bundlesQuery.data]);
  const setBundles = useCallback(
    (action: SetStateAction<readonly TicketBundle[]>) => {
      queryClient.setQueryData<TicketBundle[]>(queryKeys.organization.ticketBundles, (current) => {
        const existing = current ?? [];
        const next = typeof action === "function" ? action(existing) : action;
        return [...next];
      });
    },
    [queryClient],
  );

  const lastOrderRefreshAt = useMemo(
    () => (ordersQuery.dataUpdatedAt > 0 ? new Date(ordersQuery.dataUpdatedAt) : null),
    [ordersQuery.dataUpdatedAt],
  );

  const confirmationLoaded = scanOnly || boxOfficeOnly || confirmationQuery.isSuccess;
  const confirmationLoadError =
    !scanOnly && !boxOfficeOnly && confirmationQuery.isError
      ? "Ticket confirmation wording could not be loaded. Try again before editing or saving it."
      : null;

  const [confirmationDraft, setConfirmationDraft] = useState<TicketConfirmationSettings>(
    DEFAULT_TICKET_CONFIRMATION_SETTINGS,
  );
  const [confirmationInitialized, setConfirmationInitialized] = useState(false);

  if (confirmationQuery.data && !confirmationInitialized) {
    setConfirmationInitialized(true);
    setConfirmationDraft(confirmationQuery.data);
  }

  return {
    bundles,
    confirmationDraft,
    confirmationLoadError,
    confirmationLoaded,
    eventsReady: eventsQuery.data !== undefined,
    lastOrderRefreshAt,
    ordersQuery,
    setBundles,
    setConfirmationDraft,
    setState,
    state,
    ticketEvents,
    timezone: timezoneQuery.timezone,
    timezoneQuery,
  };
}

function useTicketingPerformanceSelection(params: {
  readonly enabled: boolean;
  readonly eventsReady: boolean;
  readonly initialEventId: string | null | undefined;
  readonly showNotice: (message: string, kind: "error" | "info" | "success") => void;
  readonly ticketEvents: readonly { readonly id: string; readonly startsAt: string }[];
  readonly timezone: string | undefined;
  readonly timezoneFailed: boolean;
}) {
  const {
    enabled,
    eventsReady,
    initialEventId,
    showNotice,
    ticketEvents,
    timezone,
    timezoneFailed,
  } = params;
  const [selectedPerformanceId, setSelectedPerformanceId] = useState("all");
  const [userSelectedPerformance, setUserSelectedPerformance] = useState(false);
  const [initialDefaultApplied, setInitialDefaultApplied] = useState(false);
  const [missingRequestedEvent, setMissingRequestedEvent] = useState(false);
  const [referenceDate] = useState(() => new Date());

  if (enabled && eventsReady && !userSelectedPerformance && !initialDefaultApplied) {
    const resolved = resolveInitialPerformanceSelection(
      ticketEvents,
      initialEventId,
      timezone,
      timezoneFailed,
      referenceDate,
    );
    if (resolved) {
      setInitialDefaultApplied(true);
      setSelectedPerformanceId(resolved.selectedId);
      if (resolved.missingRequested) {
        setMissingRequestedEvent(true);
      }
    }
  }

  useEffect(() => {
    if (missingRequestedEvent) {
      showNotice("The selected performance does not have ticketing enabled.", "info");
    }
  }, [missingRequestedEvent, showNotice]);

  return {
    selectedPerformanceId,
    setSelectedPerformanceId,
    setUserSelectedPerformance,
  };
}

function useDiscountCodesQuery(
  enabled: boolean,
  scanOnly: boolean,
  boxOfficeOnly: boolean,
  activeTab: TicketingTab,
) {
  const queryClient = useQueryClient();
  const discountCodesQuery = useQuery({
    enabled: enabled && !scanOnly && !boxOfficeOnly && activeTab === "discounts",
    queryFn: ({ signal }) => listOrganizationDiscountCodes(signal),
    queryKey: queryKeys.organization.discountCodes,
  });
  const discountCodes = useMemo(() => discountCodesQuery.data ?? [], [discountCodesQuery.data]);
  const discountCodesLoading = discountCodesQuery.isLoading;
  const discountCodesLoadError = discountCodesQuery.isError
    ? "Discount codes could not be loaded."
    : null;
  const setDiscountCodes = useCallback(
    (action: SetStateAction<readonly DiscountCode[]>) => {
      queryClient.setQueryData<DiscountCode[]>(queryKeys.organization.discountCodes, (current) => {
        const existing = current ?? [];
        const next = typeof action === "function" ? action(existing) : action;
        return [...next];
      });
    },
    [queryClient],
  );
  return { discountCodes, discountCodesLoadError, discountCodesLoading, setDiscountCodes };
}

function formatTicketSoldLabel(ticketsSold: number, ticketCapacity: number | null): string {
  return ticketCapacity === null
    ? String(ticketsSold)
    : `${String(ticketsSold)}/${String(ticketCapacity)}`;
}

function filterVisibleWillCallOrders(
  sourceFilteredOrders: readonly OrganizationTicketOrder[],
  willCallDiscountCode: string | null,
  willCallSearch: string,
): readonly OrganizationTicketOrder[] {
  const normalizedSearch = willCallSearch.trim().toLocaleLowerCase();
  const normalizedDiscountFilter =
    willCallDiscountCode === null ? null : normalizeDiscountCode(willCallDiscountCode);
  return sourceFilteredOrders.filter((order) => {
    const matchesDiscount =
      normalizedDiscountFilter === null ||
      (normalizedDiscountFilter.length > 0 &&
        normalizeDiscountCode(order.discountCode) === normalizedDiscountFilter);
    const matchesConfirmedRedemption =
      normalizedDiscountFilter === null || order.status === "paid" || order.status === "refunded";
    const matchesSearch =
      !normalizedSearch ||
      [order.buyerName, order.buyerEmail, order.recipientName, order.recipientEmail].some((value) =>
        value?.toLocaleLowerCase().includes(normalizedSearch),
      );
    return matchesDiscount && matchesConfirmedRedemption && matchesSearch;
  });
}

function BoxOfficeWillCallView({
  notice,
  onRetryTimezone,
  timezone,
  timezoneFailed,
  willCallProps,
}: {
  readonly notice: ReturnType<typeof getVisibleTicketingNotice>;
  readonly onRetryTimezone: () => void;
  readonly timezone: string | undefined;
  readonly timezoneFailed: boolean;
  readonly willCallProps: Parameters<typeof WillCallPanel>[0];
}) {
  return (
    <OrganizationTimezoneBoundary
      timezone={timezone}
      failed={timezoneFailed}
      onRetry={onRetryTimezone}
    >
      <section className="panel" aria-label="Box office ticket check-in">
        {notice ? (
          <p
            className={`notice notice--${notice.kind}`}
            role={notice.kind === "error" ? "alert" : "status"}
          >
            {notice.message}
          </p>
        ) : null}
        <WillCallPanel {...willCallProps} boxOfficeOnly />
      </section>
    </OrganizationTimezoneBoundary>
  );
}

function resolveInitialTicketingTab(initialTab: TicketingTab): TicketingTab {
  return readQueryParam("tab") === "orders" ? "orders" : initialTab;
}

function resolveVisibleWillCallOrders(params: {
  readonly focusedOrderId: string | null;
  readonly sourceFilteredOrders: readonly OrganizationTicketOrder[];
  readonly state: OrderState;
  readonly willCallDiscountCode: string | null;
  readonly willCallSearch: string;
}): readonly OrganizationTicketOrder[] {
  if (params.focusedOrderId) {
    return params.state.status === "ready"
      ? params.state.orders.filter((order) => order.id === params.focusedOrderId)
      : [];
  }
  return filterVisibleWillCallOrders(
    params.sourceFilteredOrders,
    params.willCallDiscountCode,
    params.willCallSearch,
  );
}

// This component coordinates three intentionally co-located manager tools and their shared state.
export function TicketingManager({
  boxOfficeOnly = false,
  enabled,
  initialEventId,
  initialTab = "willcall",
  navigate,
  scanOnly = false,
}: {
  readonly boxOfficeOnly?: boolean;
  readonly enabled: boolean;
  readonly initialEventId?: string | null | undefined;
  readonly initialTab?: TicketingTab | undefined;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly scanOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const { clearScopedNoticeWhenLeavingTab, clearSuccessNotice, notice, showNotice } =
    useTicketingNotice();
  const [willCallSearch, setWillCallSearch] = useState("");
  const [willCallDiscountCode, setWillCallDiscountCode] = useState<string | null>(null);
  const [willCallSourceFilter, setWillCallSourceFilter] = useState<WillCallSourceFilter>("all");
  const [willCallShowRefunded, setWillCallShowRefunded] = useState(false);
  const {
    bundles,
    confirmationDraft,
    confirmationLoadError,
    confirmationLoaded,
    eventsReady,
    lastOrderRefreshAt,
    ordersQuery,
    setBundles,
    setConfirmationDraft,
    setState,
    state,
    ticketEvents,
    timezone,
    timezoneQuery,
  } = useTicketingResourceQueries(enabled, scanOnly, boxOfficeOnly, Boolean(willCallSearch.trim()));

  const { selectedPerformanceId, setSelectedPerformanceId, setUserSelectedPerformance } =
    useTicketingPerformanceSelection({
      enabled,
      eventsReady,
      initialEventId,
      showNotice,
      ticketEvents,
      timezone,
      timezoneFailed: timezoneQuery.isError,
    });

  const [bundleDialogOpen, setBundleDialogOpen] = useState(false);
  const [editingBundleId, setEditingBundleId] = useState<string | null>(null);
  const [bundleTitle, setBundleTitle] = useState("");
  const [bundlePrice, setBundlePrice] = useState("");
  const [bundleCapacity, setBundleCapacity] = useState("");
  const [bundleSaleEnd, setBundleSaleEnd] = useState("");
  const [bundleEventIds, setBundleEventIds] = useState<readonly string[]>([]);
  const [bundleIsActive, setBundleIsActive] = useState(true);
  const [bundleGraphicFile, setBundleGraphicFile] = useState<File | null>(null);
  const [bundleGraphicFileId, setBundleGraphicFileId] = useState<string | null>(null);
  const [confirmationSaving, setConfirmationSaving] = useState(false);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(() =>
    readQueryParam("orderId"),
  );
  const [activeTab, setActiveTab] = useState<TicketingTab>(() =>
    resolveInitialTicketingTab(initialTab),
  );
  const { discountCodes, discountCodesLoadError, discountCodesLoading, setDiscountCodes } =
    useDiscountCodesQuery(enabled, scanOnly, boxOfficeOnly, activeTab);
  const [discountDialogOpen, setDiscountDialogOpen] = useState(false);
  const [editingDiscountCodeId, setEditingDiscountCodeId] = useState<string | null>(null);
  const [discountDraft, setDiscountDraft] = useState<DiscountDraft>(EMPTY_DISCOUNT_DRAFT);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [deactivateDiscountCodeId, setDeactivateDiscountCodeId] = useState<string | null>(null);
  const [refreshingOrders, setRefreshingOrders] = useState(false);

  function selectTicketingTab(value: TicketingTab): void {
    clearScopedNoticeWhenLeavingTab(value);
    setActiveTab(value);
  }

  const refreshOrders = useCallback(async () => {
    setRefreshingOrders(true);
    try {
      const result = await ordersQuery.refetch();
      if (result.isError) {
        showNotice("Status could not be refreshed. The last known status is still shown.", "error");
      }
    } finally {
      setRefreshingOrders(false);
    }
  }, [ordersQuery, showNotice]);

  function clearBundleForm() {
    setEditingBundleId(null);
    setBundleTitle("");
    setBundlePrice("");
    setBundleCapacity("");
    setBundleSaleEnd("");
    setBundleEventIds([]);
    setBundleIsActive(true);
    setBundleGraphicFile(null);
    setBundleGraphicFileId(null);
  }

  function closeBundleDialog(): void {
    if (busy) return;
    setBundleDialogOpen(false);
    setBundleError(null);
    clearBundleForm();
  }

  function openNewBundle(): void {
    clearBundleForm();
    clearSuccessNotice();
    setBundleError(null);
    setBundleDialogOpen(true);
  }

  async function saveBundle(formEvent: SyntheticEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setBusy(true);
    clearSuccessNotice();
    setBundleError(null);
    let uploadedGraphicId: string | null = null;
    const previousGraphicId = editingBundleId
      ? (bundles.find((candidate) => candidate.id === editingBundleId)?.publicGraphicFileId ?? null)
      : null;
    try {
      if (bundleGraphicFile) {
        uploadedGraphicId = (await uploadPrivateOrganizationFile(bundleGraphicFile)).id;
      }
      const saved = await saveTicketBundle(
        {
          capacity: bundleCapacity ? Number(bundleCapacity) : null,
          eventIds: [...bundleEventIds],
          isActive: bundleIsActive,
          priceCents: Math.round(Number(bundlePrice) * 100),
          publicGraphicFileId: uploadedGraphicId ?? bundleGraphicFileId,
          saleEndAt: new Date(bundleSaleEnd).toISOString(),
          title: bundleTitle,
        },
        editingBundleId ?? undefined,
      );
      if (previousGraphicId && previousGraphicId !== saved.publicGraphicFileId) {
        await deletePrivateOrganizationFile(previousGraphicId).catch(() => undefined);
      }
      setBundles((current) => [saved, ...current.filter(({ id }) => id !== saved.id)]);
      clearBundleForm();
      setBundleDialogOpen(false);
      showNotice("Ticket bundle saved. Publish the public website to make it visible.", "info");
    } catch (failure: unknown) {
      setBundleError(
        failure instanceof Error ? failure.message : "The ticket bundle could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  function editBundle(bundle: TicketBundle) {
    setEditingBundleId(bundle.id);
    setBundleTitle(bundle.title);
    setBundlePrice((bundle.priceCents / 100).toFixed(2));
    setBundleCapacity(bundle.capacity === null ? "" : String(bundle.capacity));
    const date = new Date(bundle.saleEndAt);
    setBundleSaleEnd(
      new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16),
    );
    setBundleEventIds(bundle.eventIds);
    setBundleIsActive(bundle.isActive);
    setBundleGraphicFile(null);
    setBundleGraphicFileId(bundle.publicGraphicFileId ?? null);
    setBundleError(null);
    setBundleDialogOpen(true);
  }

  async function removeBundle(bundleId: string) {
    setBusy(true);
    clearSuccessNotice();
    const bundleToDelete = bundles.find((b) => b.id === bundleId);
    try {
      await deleteTicketBundle(bundleId);
      setBundles((current) => current.filter(({ id }) => id !== bundleId));
      if (bundleToDelete?.publicGraphicFileId) {
        await deletePrivateOrganizationFile(bundleToDelete.publicGraphicFileId).catch(
          () => undefined,
        );
      }
      if (editingBundleId === bundleId) {
        setBundleDialogOpen(false);
        clearBundleForm();
      }
      showNotice("Ticket bundle deleted.", "success");
    } catch {
      showNotice("Bundles with orders cannot be deleted; edit or deactivate them instead.", "info");
    } finally {
      setBusy(false);
    }
  }

  async function refund(purchaseId: string) {
    setBusy(true);
    clearSuccessNotice();
    try {
      const refunded = await refundOrganizationTicketOrder(purchaseId);
      setState((current) =>
        current.status === "ready"
          ? {
              orders: current.orders.map((order) => (order.id === refunded.id ? refunded : order)),
              status: "ready",
            }
          : current,
      );
      if (refunded.status === "refunded") {
        showNotice("Ticket order refunded.", "success");
      } else if (refunded.refundRequested) {
        showNotice(
          "Refund requested. Refresh the order status to confirm when Stripe finishes processing it.",
          "info",
        );
      } else {
        showNotice("The ticket order refund request was recorded.", "info");
      }
    } catch {
      showNotice("The ticket order could not be refunded.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation(purchaseId: string) {
    setBusy(true);
    clearSuccessNotice();
    try {
      await resendTicketConfirmation(purchaseId);
      showNotice("Ticket confirmation queued.", "success");
    } catch {
      showNotice("The ticket confirmation could not be queued.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveConfirmationSettings(formEvent: SyntheticEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setConfirmationSaving(true);
    clearSuccessNotice();
    try {
      const saved = await updateOrganizationTicketConfirmationSettings(confirmationDraft);
      setConfirmationDraft(saved);
      showNotice("Ticket confirmation wording saved.", "success");
    } catch {
      showNotice("Ticket confirmation wording could not be saved.", "error");
    } finally {
      setConfirmationSaving(false);
    }
  }

  function openNewDiscountCode(): void {
    setEditingDiscountCodeId(null);
    setDiscountDraft({
      ...EMPTY_DISCOUNT_DRAFT,
      eventId: ticketEvents[0]?.id ?? null,
    });
    setDiscountError(null);
    setDiscountDialogOpen(true);
    clearSuccessNotice();
  }

  function editDiscountCode(code: DiscountCode): void {
    if (!code.editable) return;
    setEditingDiscountCodeId(code.id);
    setDiscountDraft({
      active: code.active,
      bundleId: code.bundleId,
      code: code.code,
      discountType: code.discountType,
      discountValue: String(code.discountValue),
      eventId: code.eventId,
      redemptionLimit: code.redemptionLimit === null ? "" : String(code.redemptionLimit),
    });
    setDiscountError(null);
    setDiscountDialogOpen(true);
    clearSuccessNotice();
  }

  function closeDiscountDialog(): void {
    if (busy) return;
    setDiscountDialogOpen(false);
    setDiscountError(null);
    setEditingDiscountCodeId(null);
    setDiscountDraft(EMPTY_DISCOUNT_DRAFT);
  }

  async function saveDiscountCode(formEvent: SyntheticEvent<HTMLFormElement>): Promise<void> {
    formEvent.preventDefault();
    const discountValue = Number(discountDraft.discountValue);
    const redemptionLimit = discountDraft.redemptionLimit
      ? Number(discountDraft.redemptionLimit)
      : null;
    const request: DiscountCodeRequest = {
      active: discountDraft.active,
      bundleId: discountDraft.bundleId,
      code: discountDraft.code,
      discountType: discountDraft.discountType,
      discountValue,
      eventId: discountDraft.eventId,
      redemptionLimit,
    };
    setBusy(true);
    clearSuccessNotice();
    setDiscountError(null);
    try {
      const saved = await saveOrganizationDiscountCode(request, editingDiscountCodeId ?? undefined);
      setDiscountCodes((current) => [saved, ...current.filter(({ id }) => id !== saved.id)]);
      closeDiscountDialog();
      showNotice("Discount code saved.", "success", "discounts");
    } catch (failure: unknown) {
      setDiscountError(
        failure instanceof Error ? failure.message : "The discount code could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deactivateDiscountCode(codeId: string): Promise<void> {
    setBusy(true);
    clearSuccessNotice();
    try {
      const saved = await deactivateOrganizationDiscountCode(codeId);
      setDiscountCodes((current) => current.map((code) => (code.id === saved.id ? saved : code)));
      setDeactivateDiscountCodeId(null);
      showNotice("Discount code deactivated.", "success");
    } catch (failure: unknown) {
      showNotice(
        failure instanceof Error ? failure.message : "The discount code could not be deactivated.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reactivateDiscountCode(codeId: string): Promise<void> {
    setBusy(true);
    clearSuccessNotice();
    try {
      const saved = await reactivateOrganizationDiscountCode(codeId);
      setDiscountCodes((current) => current.map((code) => (code.id === saved.id ? saved : code)));
      showNotice("Discount code reactivated.", "success");
    } catch (failure: unknown) {
      showNotice(
        failure instanceof Error ? failure.message : "The discount code could not be reactivated.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  const handleSelectPerformanceId = useCallback(
    (action: SetStateAction<string>) => {
      setUserSelectedPerformance(true);
      setSelectedPerformanceId(action);
    },
    [setSelectedPerformanceId, setUserSelectedPerformance],
  );

  function viewDiscountCodeRedemptions(code: DiscountCode): void {
    setUserSelectedPerformance(true);
    setWillCallDiscountCode(code.code);
    setWillCallSourceFilter("all");
    setWillCallShowRefunded(true);
    setWillCallSearch("");
    setSelectedPerformanceId("all");
    selectTicketingTab("willcall");
  }

  function clearWillCallDiscountCode(): void {
    setWillCallDiscountCode(null);
    setWillCallShowRefunded(false);
  }

  const clearFocusedOrder = useCallback(() => {
    setFocusedOrderId(null);
    clearQueryParams(["orderId", "tab"]);
  }, []);

  const selectedPerformance = ticketEvents.find(({ id }) => id === selectedPerformanceId);
  const performanceOrders =
    state.status === "ready"
      ? state.orders.filter(
          (order) =>
            selectedPerformanceId === "all" ||
            order.eventId === selectedPerformanceId ||
            order.includedEvents.some(({ id }) => id === selectedPerformanceId),
        )
      : [];
  const sourceTicketCounts = countPaidTicketsBySource(performanceOrders);
  const sourceFilteredOrders = filterOrdersBySource(performanceOrders, willCallSourceFilter);
  const visibleOrders = resolveVisibleWillCallOrders({
    focusedOrderId,
    sourceFilteredOrders,
    state,
    willCallDiscountCode,
    willCallSearch,
  });
  const paidOrders = sourceFilteredOrders.filter((order) => order.status === "paid");
  const ticketsSold = sourceTicketCounts[willCallSourceFilter];
  const financialSummary = calculatePaymentFinancialSummary(sourceFilteredOrders);
  const ticketCapacity = selectedPerformance?.ticketCapacity ?? null;
  const ticketSoldLabel = formatTicketSoldLabel(ticketsSold, ticketCapacity);
  const bundleOrders =
    state.status === "ready" ? state.orders.filter((order) => order.bundleId !== null) : [];
  const visibleNotice = getVisibleTicketingNotice(notice, activeTab);

  if (!enabled) return null;
  if (scanOnly) {
    return (
      <OrganizationTimezoneBoundary
        timezone={timezone}
        failed={timezoneQuery.isError}
        onRetry={() => {
          void timezoneQuery.refetch();
        }}
      >
        <section className="panel" aria-label="Ticket scanner">
          <TicketScanner events={ticketEvents} timezone={timezone} />
        </section>
      </OrganizationTimezoneBoundary>
    );
  }
  if (boxOfficeOnly) {
    return (
      <BoxOfficeWillCallView
        notice={visibleNotice}
        onRetryTimezone={() => {
          void timezoneQuery.refetch();
        }}
        timezone={timezone}
        timezoneFailed={timezoneQuery.isError}
        willCallProps={{
          activeTab: "willcall",
          busy,
          clearDiscountCodeFilter: clearWillCallDiscountCode,
          discountCodeFilter: willCallDiscountCode,
          financialSummary,
          lastOrderRefreshAt,
          navigate,
          performanceOrders,
          refreshOrders,
          refreshingOrders,
          refund,
          resendConfirmation,
          selectedPerformance,
          selectedPerformanceId,
          setSelectedPerformanceId: handleSelectPerformanceId,
          setShowRefunded: setWillCallShowRefunded,
          setSourceFilter: setWillCallSourceFilter,
          setWillCallSearch,
          showRefunded: willCallShowRefunded,
          sourceFilter: willCallSourceFilter,
          paidOrderCount: paidOrders.length,
          sourceFilteredOrderCount: sourceFilteredOrders.length,
          sourceTicketCounts,
          state,
          ticketEvents,
          ticketSoldLabel,
          visibleOrders,
          willCallSearch,
        }}
      />
    );
  }
  return (
    <OrganizationTimezoneBoundary
      timezone={timezone}
      failed={timezoneQuery.isError}
      onRetry={() => {
        void timezoneQuery.refetch();
      }}
    >
      <section className="panel" aria-label="Ticket sales and check-in management">
        <TicketingSetupGuide
          configured={ticketEvents.length > 0}
          activeTab={activeTab}
          navigate={navigate}
        />
        <Tabs onValueChange={selectTicketingTab} value={activeTab}>
          <TabsList aria-label="Ticketing sections" as="nav" className="ticketing-tabs">
            {(
              [
                ["willcall", "Concert Will Call"],
                ["bundles", "Season Bundles"],
                ["orders", "Bundle Orders"],
                ["discounts", "Discount Codes"],
                ["share", "Share & QR Codes"],
                ["confirmation", "Confirmations"],
              ] as const
            ).map(([value, label]) => (
              <TabsTrigger
                aria-controls={"ticketing-" + value + "-panel"}
                id={"ticketing-" + value + "-tab"}
                key={value}
                value={value}
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          {visibleNotice && !bundleDialogOpen && !discountDialogOpen ? (
            <p
              className={`notice notice--${visibleNotice.kind}`}
              role={visibleNotice.kind === "error" ? "alert" : "status"}
            >
              {visibleNotice.message}
            </p>
          ) : null}
          <TabsContent
            aria-labelledby="ticketing-share-tab"
            id="ticketing-share-panel"
            value="share"
          >
            <SharePanel bundles={bundles} ticketEvents={ticketEvents} />
          </TabsContent>
          <TabsContent
            aria-labelledby="ticketing-confirmation-tab"
            id="ticketing-confirmation-panel"
            value="confirmation"
          >
            <ConfirmationPanel
              confirmationDraft={confirmationDraft}
              confirmationLoadError={confirmationLoadError}
              confirmationLoaded={confirmationLoaded}
              confirmationSaving={confirmationSaving}
              onSubmit={(event) => {
                void saveConfirmationSettings(event);
              }}
              setConfirmationDraft={setConfirmationDraft}
            />
          </TabsContent>
          <TabsContent
            aria-labelledby="ticketing-discounts-tab"
            id="ticketing-discounts-panel"
            value="discounts"
          >
            <DiscountCodesPanel
              bundles={bundles}
              busy={busy}
              closeDiscountDialog={closeDiscountDialog}
              deactivateDiscountCode={deactivateDiscountCode}
              deactivateDiscountCodeId={deactivateDiscountCodeId}
              discountCodes={discountCodes}
              discountCodesLoadError={discountCodesLoadError}
              discountCodesLoading={discountCodesLoading}
              discountDialogOpen={discountDialogOpen}
              discountDraft={discountDraft}
              discountError={discountError}
              editDiscountCode={editDiscountCode}
              editingDiscountCodeId={editingDiscountCodeId}
              openNewDiscountCode={openNewDiscountCode}
              reactivateDiscountCode={reactivateDiscountCode}
              saveDiscountCode={saveDiscountCode}
              setDeactivateDiscountCodeId={setDeactivateDiscountCodeId}
              setDiscountDraft={setDiscountDraft}
              ticketEvents={ticketEvents}
              onViewRedemptions={viewDiscountCodeRedemptions}
            />
          </TabsContent>
          <TabsContent
            aria-labelledby="ticketing-willcall-tab"
            id="ticketing-willcall-panel"
            value="willcall"
          >
            <WillCallPanel
              activeTab={activeTab}
              busy={busy}
              clearDiscountCodeFilter={clearWillCallDiscountCode}
              discountCodeFilter={willCallDiscountCode}
              financialSummary={financialSummary}
              focusedOrderId={focusedOrderId}
              lastOrderRefreshAt={lastOrderRefreshAt}
              navigate={navigate}
              onClearFocusedOrder={clearFocusedOrder}
              performanceOrders={performanceOrders}
              refreshOrders={refreshOrders}
              refreshingOrders={refreshingOrders}
              refund={refund}
              resendConfirmation={resendConfirmation}
              selectedPerformance={selectedPerformance}
              selectedPerformanceId={selectedPerformanceId}
              setSelectedPerformanceId={handleSelectPerformanceId}
              setShowRefunded={setWillCallShowRefunded}
              setSourceFilter={setWillCallSourceFilter}
              setWillCallSearch={setWillCallSearch}
              showRefunded={willCallShowRefunded}
              sourceFilter={willCallSourceFilter}
              paidOrderCount={paidOrders.length}
              sourceFilteredOrderCount={sourceFilteredOrders.length}
              sourceTicketCounts={sourceTicketCounts}
              state={state}
              ticketEvents={ticketEvents}
              ticketSoldLabel={ticketSoldLabel}
              timezone={timezone}
              visibleOrders={visibleOrders}
              willCallSearch={willCallSearch}
            />
          </TabsContent>
          <TabsContent
            aria-labelledby="ticketing-bundles-tab"
            id="ticketing-bundles-panel"
            value="bundles"
          >
            <BundlePanel
              bundleCapacity={bundleCapacity}
              bundleDialogOpen={bundleDialogOpen}
              bundleError={bundleError}
              bundleEventIds={bundleEventIds}
              bundleGraphicFile={bundleGraphicFile}
              bundleGraphicFileId={bundleGraphicFileId}
              bundleIsActive={bundleIsActive}
              bundlePrice={bundlePrice}
              bundleSaleEnd={bundleSaleEnd}
              bundleTitle={bundleTitle}
              bundles={bundles}
              busy={busy}
              closeBundleDialog={closeBundleDialog}
              editBundle={editBundle}
              editingBundleId={editingBundleId}
              openNewBundle={openNewBundle}
              removeBundle={removeBundle}
              saveBundle={saveBundle}
              setBundleCapacity={setBundleCapacity}
              setBundleEventIds={setBundleEventIds}
              setBundleGraphicFile={setBundleGraphicFile}
              setBundleGraphicFileId={setBundleGraphicFileId}
              setBundleIsActive={setBundleIsActive}
              setBundlePrice={setBundlePrice}
              setBundleSaleEnd={setBundleSaleEnd}
              setBundleTitle={setBundleTitle}
              ticketEvents={ticketEvents}
            />
          </TabsContent>
          <TabsContent
            aria-labelledby="ticketing-orders-tab"
            id="ticketing-orders-panel"
            value="orders"
          >
            <BundleOrdersPanel
              bundleOrders={bundleOrders}
              bundles={bundles}
              busy={busy}
              focusedOrderId={focusedOrderId}
              onClearFocusedOrder={clearFocusedOrder}
              refreshOrders={refreshOrders}
              refreshingOrders={refreshingOrders}
              refund={refund}
              resendConfirmation={resendConfirmation}
              state={state}
            />
          </TabsContent>
        </Tabs>
      </section>
    </OrganizationTimezoneBoundary>
  );
}
