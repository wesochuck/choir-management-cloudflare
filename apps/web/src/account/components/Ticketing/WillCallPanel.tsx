import type { OrganizationEvent, OrganizationTicketOrder } from "@choir/contracts";
import type { PaymentFinancialSummary } from "@choir/domain";
import { DataTable, useConfirmation } from "@choir/ui";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  buyerLastName,
  canRefundTicketOrder,
  money,
  ticketOrderStatusDisplay,
  type OrderState,
  type TicketingTab,
  type WillCallSourceFilter,
  type WillCallSourceTicketCounts,
} from "./shared";
import { AppLink } from "../AuthenticatedShell/navigation";
import { FocusedRecordNotice } from "../../FocusedRecordNotice";
import { DoorAccessQrDialog } from "./DoorAccessQrDialog";

function compactSaleDate(value: string): string {
  const date = new Date(value);
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
  };
  if (date.getFullYear() !== new Date().getFullYear()) {
    options.year = "numeric";
  }
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function willCallEmptyMessage({
  discountCodeFilter,
  displayedOrderCount,
  performanceOrderCount,
  sourceFilter,
  sourceFilteredOrderCount,
  status,
  visibleOrderCount,
}: {
  readonly discountCodeFilter: string | null;
  readonly displayedOrderCount: number;
  readonly performanceOrderCount: number;
  readonly sourceFilter: WillCallSourceFilter;
  readonly sourceFilteredOrderCount: number;
  readonly status: OrderState["status"];
  readonly visibleOrderCount: number;
}): string | null {
  if (status !== "ready") return null;
  if (visibleOrderCount === 0) {
    if (performanceOrderCount === 0) return "No ticket orders yet.";
    if (sourceFilteredOrderCount === 0) {
      return sourceFilter === "bundle"
        ? "No bundle ticket orders for this selection."
        : "No single-concert ticket orders for this selection.";
    }
    if (discountCodeFilter !== null) {
      return `No ticket orders match discount code ${discountCodeFilter}.`;
    }
    return "No ticket buyers match this search.";
  }
  if (displayedOrderCount === 0) return "All matching ticket orders are refunded or expired.";
  return null;
}

function sourceScopeNote(
  sourceFilter: WillCallSourceFilter,
  selectedPerformance: OrganizationEvent | undefined,
): string {
  if (selectedPerformance) {
    if (sourceFilter === "single") {
      return `Excluding bundled ticket sales — showing only direct ${selectedPerformance.title} orders.`;
    }
    if (sourceFilter === "bundle") {
      return `Showing only bundle orders that include ${selectedPerformance.title}.`;
    }
    return `Showing single-concert and bundle sales for ${selectedPerformance.title}.`;
  }
  if (sourceFilter === "single") {
    return "Excluding bundled ticket sales — showing only single-concert orders.";
  }
  if (sourceFilter === "bundle") {
    return "Showing only bundle orders across all performances.";
  }
  return "Showing single-concert and bundle sales across all performances.";
}

function WillCallSourceFilterBar({
  paidOrderCount,
  selectedPerformance,
  setSourceFilter,
  sourceFilter,
  sourceTicketCounts,
}: {
  readonly selectedPerformance: OrganizationEvent | undefined;
  readonly paidOrderCount: number;
  readonly setSourceFilter: Dispatch<SetStateAction<WillCallSourceFilter>>;
  readonly sourceFilter: WillCallSourceFilter;
  readonly sourceTicketCounts: WillCallSourceTicketCounts;
}) {
  const options: readonly {
    readonly count: number;
    readonly label: string;
    readonly value: WillCallSourceFilter;
  }[] = [
    { count: sourceTicketCounts.all, label: "All sales", value: "all" },
    { count: sourceTicketCounts.single, label: "Single-concert", value: "single" },
    { count: sourceTicketCounts.bundle, label: "Bundles", value: "bundle" },
  ];

  return (
    <div className="ticket-dashboard__source-bar">
      <div className="ticket-dashboard__source-controls">
        <span className="ticket-dashboard__source-label" id="will-call-source-filter-label">
          Ticket source
        </span>
        <div
          aria-labelledby="will-call-source-filter-label"
          className="ticket-dashboard__source-group"
          role="group"
        >
          {options.map((option) => (
            <button
              aria-pressed={sourceFilter === option.value}
              className="ticket-dashboard__source-button"
              key={option.value}
              onClick={() => {
                setSourceFilter(option.value);
              }}
              type="button"
            >
              <span>{option.label}</span>
              <span className="ticket-dashboard__source-count">({option.count})</span>
            </button>
          ))}
        </div>
      </div>
      <p className="ticket-dashboard__order-count" aria-live="polite" aria-atomic="true">
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        >
          <path d="M4 22V2l4 2 4-2 4 2 4-2v20l-4-2-4 2-4-2zM8 9h8m-8 5h6" />
        </svg>
        <strong>{paidOrderCount}</strong> {paidOrderCount === 1 ? "paid order" : "paid orders"}
      </p>
      <p className="ticket-dashboard__source-note">
        {sourceScopeNote(sourceFilter, selectedPerformance)}
      </p>
    </div>
  );
}

function WillCallPerformanceMetrics({
  financialSummary,
  selectedPerformance,
  sourceFilter,
  sourceTicketCounts,
}: {
  readonly financialSummary: PaymentFinancialSummary;
  readonly selectedPerformance: OrganizationEvent | undefined;
  readonly sourceFilter: WillCallSourceFilter;
  readonly sourceTicketCounts: WillCallSourceTicketCounts;
}) {
  const preferenceKey = "will-call:financial-details";
  const [expanded, setExpanded] = useState(() => {
    try {
      return window.localStorage.getItem(preferenceKey) === "open";
    } catch {
      return false;
    }
  });

  function toggleDetails() {
    setExpanded(!expanded);
    try {
      window.localStorage.setItem(preferenceKey, expanded ? "closed" : "open");
    } catch {
      // The disclosure still works when browser storage is disabled.
    }
  }

  const processorFeeDisplay =
    financialSummary.unreconciledProcessorFeeCount > 0
      ? "Pending"
      : financialSummary.processorFeeCents > 0
        ? `-${money(financialSummary.processorFeeCents)}`
        : "$0.00";

  const netProceedsDisplay =
    financialSummary.netProceedsCents !== null
      ? financialSummary.netProceedsCents < 0
        ? `-${money(Math.abs(financialSummary.netProceedsCents))}`
        : money(financialSummary.netProceedsCents)
      : "Pending";

  const capacity = selectedPerformance?.ticketCapacity;
  const soldBreakdownLabel =
    sourceFilter === "all"
      ? `${String(sourceTicketCounts.single)} single · ${String(sourceTicketCounts.bundle)} bundle`
      : sourceFilter === "single"
        ? "Single-concert sales only"
        : "Bundle sales only";

  const grossSubtitle = {
    all: "Original charges",
    single: "Single-concert charges",
    bundle: "Full bundle order charges",
  }[sourceFilter];

  return (
    <div className="ticket-dashboard__metrics">
      <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--sold">
        <span className="summary-card__label">Tickets sold</span>
        <strong>
          {sourceTicketCounts[sourceFilter]}
          {capacity != null && <span className="ticket-dashboard__capacity">/{capacity}</span>}
        </strong>
        <small className="ticket-dashboard__metric-detail">
          <span>{selectedPerformance ? selectedPerformance.title : "All performances"}</span>
          <span className="ticket-dashboard__metric-breakdown">{soldBreakdownLabel}</span>
        </small>
      </article>
      <button
        type="button"
        className="button button--secondary ticket-dashboard__toggle"
        aria-expanded={expanded}
        aria-controls="will-call-financial-details"
        onClick={toggleDetails}
      >
        {expanded ? "Hide financial details" : "Show financial details"}
      </button>
      <div id="will-call-financial-details" className="ticket-dashboard__financial-details">
        <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--gross">
          <span className="summary-card__label">Gross charged</span>
          <strong>{money(financialSummary.grossChargedCents)}</strong>
          <small>{grossSubtitle}</small>
        </article>
        <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--refunds">
          <span className="summary-card__label">Refunds</span>
          <strong>
            {financialSummary.refundCents > 0 ? `-${money(financialSummary.refundCents)}` : "$0.00"}
          </strong>
          <small>Returned to buyers</small>
        </article>
        <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--fees">
          <span className="summary-card__label">Customer fees collected</span>
          <strong>{money(financialSummary.customerFeeCents)}</strong>
          <small>Checkout service fees</small>
        </article>
        <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--processor-fees">
          <span className="summary-card__label">Stripe fees</span>
          <strong>{processorFeeDisplay}</strong>
          <small>
            {financialSummary.unreconciledProcessorFeeCount > 0
              ? "Stripe fee reconciliation pending"
              : "Retained by Stripe"}
          </small>
        </article>
      </div>
      <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--net">
        <span className="summary-card__label">Net proceeds</span>
        <strong>{netProceedsDisplay}</strong>
        <small>
          {financialSummary.unreconciledProcessorFeeCount > 0
            ? "Pending Stripe fees"
            : "Gross minus refunds and Stripe fees"}
        </small>
      </article>
    </div>
  );
}

function formatPerformanceMeta(performance: OrganizationEvent, timezone?: string): string {
  let formattedDate: string;
  try {
    formattedDate = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(performance.startsAt));
  } catch {
    formattedDate = new Date(performance.startsAt).toLocaleString();
  }
  const location = performance.location.trim();
  return location ? `${formattedDate} · ${location}` : formattedDate;
}

function buildEditTicketSettingsHref(
  activeTab: TicketingTab,
  selectedPerformance: OrganizationEvent | undefined,
): string {
  if (!selectedPerformance) return "";
  const returnToPath =
    typeof window !== "undefined" && window.location.pathname.startsWith("/admin/ticketing")
      ? "/admin/ticketing"
      : "/admin/tickets";
  // Preserve the originating tab across the Events round trip so the admin
  // lands back where they started. Transient Will-Call search/filter text is
  // intentionally not serialized (it can contain buyer PII).
  const returnToParams = new URLSearchParams({ eventId: selectedPerformance.id });
  if (activeTab !== "willcall") returnToParams.set("tab", activeTab);
  const returnToUrl = `${returnToPath}?${returnToParams.toString()}`;
  return `/admin/events?${new URLSearchParams({
    eventId: selectedPerformance.id,
    section: "tickets",
    returnTo: returnToUrl,
  }).toString()}`;
}

function WillCallPerformanceSelector({
  activeTab,
  boxOfficeOnly,
  navigate,
  onOpenDoorAccess,
  selectedPerformance,
  selectedPerformanceId,
  setSelectedPerformanceId,
  ticketEvents,
  timezone,
}: {
  readonly activeTab: TicketingTab;
  readonly boxOfficeOnly: boolean;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onOpenDoorAccess: () => void;
  readonly selectedPerformance: OrganizationEvent | undefined;
  readonly selectedPerformanceId: string;
  readonly setSelectedPerformanceId: Dispatch<SetStateAction<string>>;
  readonly ticketEvents: readonly OrganizationEvent[];
  readonly timezone?: string | undefined;
}) {
  const editTicketSettingsHref = buildEditTicketSettingsHref(activeTab, selectedPerformance);

  return (
    <div className="ticket-dashboard__intro">
      <div className="ticket-dashboard__performance-picker">
        {selectedPerformance?.publicGraphicFileId ? (
          <img
            alt={`Event artwork for ${selectedPerformance.title}`}
            className="ticket-dashboard__event-image"
            src={`/api/organization/files/${encodeURIComponent(selectedPerformance.publicGraphicFileId)}`}
          />
        ) : null}
        <div className="ticket-dashboard__performance-select-group">
          <label className="sr-only" htmlFor="will-call-select-performance">
            Select performance
          </label>
          <select
            id="will-call-select-performance"
            onChange={(event) => {
              setSelectedPerformanceId(event.target.value);
            }}
            value={selectedPerformanceId}
          >
            <option value="all">All ticketed performances</option>
            {ticketEvents.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </select>
          {selectedPerformance ? (
            <p className="ticket-dashboard__performance-meta">
              {formatPerformanceMeta(selectedPerformance, timezone)}
            </p>
          ) : null}
        </div>
      </div>
      {selectedPerformance ? (
        <div className="ticket-dashboard__performance-actions">
          {!boxOfficeOnly ? (
            <button
              className="button button--secondary button--control-height ticket-dashboard__door-access-button"
              onClick={onOpenDoorAccess}
              type="button"
            >
              Door access QR
            </button>
          ) : null}
          <a
            className="button button--secondary button--control-height ticket-dashboard__will-call-export-button"
            href={`/api/organization/tickets/will-call?eventId=${encodeURIComponent(selectedPerformance.id)}`}
          >
            Download will-call CSV
          </a>
          {!boxOfficeOnly ? (
            <AppLink
              className="button button--secondary button--control-height ticket-dashboard__edit-settings-button"
              href={editTicketSettingsHref}
              onNavigate={
                navigate ??
                ((href) => {
                  window.location.assign(href);
                })
              }
            >
              Edit ticket settings →
            </AppLink>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function WillCallMobileLiveStrip({
  busy,
  displayedOrderCount,
  grossChargedCents,
  lastOrderRefreshAt,
  onRefresh,
  refreshingOrders,
  selectedPerformance,
  sourceTicketsAll,
  ticketSoldLabel,
  willCallSearch,
}: {
  readonly busy: boolean;
  readonly displayedOrderCount: number;
  readonly grossChargedCents: number;
  readonly lastOrderRefreshAt: Date | null;
  readonly onRefresh: () => void;
  readonly refreshingOrders: boolean;
  readonly selectedPerformance: OrganizationEvent | undefined;
  readonly sourceTicketsAll: number;
  readonly ticketSoldLabel: string;
  readonly willCallSearch: string;
}) {
  const isPaused = Boolean(willCallSearch.trim());
  const statusLabel = isPaused
    ? "Paused"
    : refreshingOrders
      ? "Refreshing…"
      : lastOrderRefreshAt
        ? "Live · 5s"
        : "Loading…";
  const ticketCapacity = selectedPerformance?.ticketCapacity ?? null;
  const capacityPercent =
    ticketCapacity && ticketCapacity > 0
      ? Math.min(100, Math.round((sourceTicketsAll / ticketCapacity) * 100))
      : null;

  return (
    <>
      <div className="ticket-mobile-live-header">
        <span
          className={
            isPaused
              ? "ticket-mobile-live-pill ticket-mobile-live-pill--paused"
              : "ticket-mobile-live-pill"
          }
          role="status"
        >
          <span aria-hidden="true" className="ticket-mobile-live-pill__dot" />
          <span>{statusLabel}</span>
          <span className="sr-only">
            {isPaused
              ? " — Automatic updates pause while searching."
              : lastOrderRefreshAt
                ? " — Updates automatically every 5 seconds."
                : " — Loading updates…"}
          </span>
        </span>
        <button
          aria-label="Refresh ticket status"
          className="button button--secondary button--small ticket-mobile-live-refresh"
          disabled={busy || refreshingOrders}
          onClick={onRefresh}
          type="button"
        >
          {refreshingOrders ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="ticket-mobile-kpis">
        <div className="ticket-mobile-kpis__grid">
          <div className="ticket-mobile-kpis__cell">
            <span className="ticket-mobile-kpis__label">Tickets sold</span>
            <strong className="ticket-mobile-kpis__value">{ticketSoldLabel}</strong>
          </div>
          <div className="ticket-mobile-kpis__cell">
            <span className="ticket-mobile-kpis__label">Revenue</span>
            <strong className="ticket-mobile-kpis__value ticket-mobile-kpis__value--success">
              {money(grossChargedCents)}
            </strong>
          </div>
          <div className="ticket-mobile-kpis__cell">
            <span className="ticket-mobile-kpis__label">Orders</span>
            <strong className="ticket-mobile-kpis__value">{displayedOrderCount}</strong>
          </div>
        </div>
        {capacityPercent !== null ? (
          <div aria-hidden="true" className="ticket-mobile-kpis__bar">
            <div
              className="ticket-mobile-kpis__bar-fill"
              style={{ width: `${String(capacityPercent)}%` }}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}

function WillCallMobileOrderCard({
  isExpanded,
  order,
}: {
  readonly isExpanded: boolean;
  readonly order: OrganizationTicketOrder;
}) {
  const statusDisplay = ticketOrderStatusDisplay(order);
  const recipientName = order.recipientName?.trim() ?? "";
  return (
    <div className="ticket-mobile-card">
      <div className="ticket-mobile-card__top">
        <div className="ticket-mobile-card__identity">
          <strong className="ticket-mobile-card__buyer">{order.buyerName}</strong>
          <span className="ticket-mobile-card__qty">{order.quantity}×</span>
          {order.bundleId !== null ? (
            <span className="status-pill ticket-sales-table__type-pill ticket-sales-table__type-pill--bundle">
              Bundle
            </span>
          ) : null}
          {order.giftMode ? <span className="badge">Gift</span> : null}
        </div>
        <div className="ticket-mobile-card__right">
          <span className="ticket-mobile-card__amount">{money(order.amountPaidCents)}</span>
          <span
            className={`${statusDisplay.badgeClass} ticket-sales-table__status ticket-mobile-card__status`}
          >
            {statusDisplay.label}
          </span>
          <span
            aria-hidden="true"
            className={
              isExpanded
                ? "ticket-mobile-card__chevron ticket-mobile-card__chevron--open"
                : "ticket-mobile-card__chevron"
            }
          >
            ⌄
          </span>
        </div>
      </div>
      <div className="ticket-mobile-card__bottom">
        <span className="ticket-mobile-card__subtext">{order.buyerEmail}</span>
        <time className="ticket-mobile-card__time" dateTime={order.createdAt}>
          {compactSaleDate(order.createdAt)}
        </time>
      </div>
      {order.giftMode && recipientName ? (
        <div className="ticket-sales-table__gift-recipient">Gift for {recipientName}</div>
      ) : null}
    </div>
  );
}

function WillCallChecklistHeader({
  boxOfficeOnly,
  busy,
  lastOrderRefreshAt,
  onRefresh,
  refreshingOrders,
  willCallSearch,
}: {
  readonly boxOfficeOnly: boolean;
  readonly busy: boolean;
  readonly lastOrderRefreshAt: Date | null;
  readonly onRefresh: () => void;
  readonly refreshingOrders: boolean;
  readonly willCallSearch: string;
}) {
  const liveStatusText = willCallSearch.trim()
    ? "Automatic updates pause while searching."
    : lastOrderRefreshAt
      ? "Updates automatically every 5 seconds."
      : "Loading updates…";
  return (
    <div className="ticketing-section-card__header">
      <div>
        <h3>Will call checklist</h3>
        <p>
          {boxOfficeOnly
            ? "Search ticket buyers, confirm payment status, and resend confirmations."
            : "Search ticket buyers, confirm payment status, and process refunds."}
        </p>
      </div>
      <div className="ticketing-section-card__actions">
        <span className="field-help" role="status">
          {liveStatusText}
        </span>
        <button
          className="button button--secondary button--sm"
          disabled={busy || refreshingOrders}
          onClick={onRefresh}
          type="button"
        >
          {refreshingOrders ? "Refreshing…" : "Refresh status"}
        </button>
      </div>
    </div>
  );
}

function WillCallExpandedOrderActions({
  boxOfficeOnly,
  busy,
  onRefund,
  onResend,
  order,
}: {
  readonly boxOfficeOnly: boolean;
  readonly busy: boolean;
  readonly onRefund: (order: OrganizationTicketOrder) => void;
  readonly onResend: (purchaseId: string) => void;
  readonly order: OrganizationTicketOrder;
}) {
  const allowRefund = !boxOfficeOnly && canRefundTicketOrder(order);
  const allowResend = order.status === "paid";
  if (!allowResend && !allowRefund) return null;
  return (
    <div className="ticket-sales-details__actions">
      {allowResend ? (
        <button
          className="text-button ticket-sales-details__mobile-resend"
          disabled={busy}
          onClick={() => {
            onResend(order.id);
          }}
          type="button"
        >
          Resend
        </button>
      ) : null}
      {allowRefund ? (
        <button
          className="text-button text-button--danger"
          disabled={busy}
          onClick={() => {
            onRefund(order);
          }}
          type="button"
        >
          Refund order
        </button>
      ) : null}
    </div>
  );
}

function filterDisplayedWillCallOrders(
  visibleOrders: readonly OrganizationTicketOrder[],
  focusedOrderId: string | null,
  showRefunded: boolean,
): readonly OrganizationTicketOrder[] {
  if (focusedOrderId || showRefunded) return visibleOrders;
  return visibleOrders.filter((order) => order.status !== "refunded" && order.status !== "expired");
}

function focusedWillCallFound(status: OrderState["status"], displayedOrderCount: number): boolean {
  return status !== "ready" || displayedOrderCount > 0;
}

export function WillCallPanel({
  activeTab,
  boxOfficeOnly = false,
  busy,
  clearDiscountCodeFilter,
  discountCodeFilter,
  financialSummary,
  focusedOrderId = null,
  lastOrderRefreshAt,
  navigate,
  onClearFocusedOrder,
  paidOrderCount,
  performanceOrders,
  refreshOrders,
  refreshingOrders,
  refund,
  resendConfirmation,
  selectedPerformance,
  selectedPerformanceId,
  setSelectedPerformanceId,
  setShowRefunded,
  setSourceFilter,
  setWillCallSearch,
  showRefunded,
  sourceFilter,
  sourceFilteredOrderCount,
  sourceTicketCounts,
  state,
  ticketEvents,
  ticketSoldLabel,
  timezone,
  visibleOrders,
  willCallSearch,
}: {
  readonly activeTab: TicketingTab;
  readonly boxOfficeOnly?: boolean;
  readonly busy: boolean;
  readonly clearDiscountCodeFilter: () => void;
  readonly discountCodeFilter: string | null;
  readonly financialSummary: PaymentFinancialSummary;
  readonly focusedOrderId?: string | null | undefined;
  readonly lastOrderRefreshAt: Date | null;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onClearFocusedOrder?: (() => void) | undefined;
  readonly performanceOrders: readonly OrganizationTicketOrder[];
  readonly refreshOrders: () => Promise<void>;
  readonly refreshingOrders: boolean;
  readonly refund: (purchaseId: string) => Promise<void>;
  readonly resendConfirmation: (purchaseId: string) => Promise<void>;
  readonly selectedPerformance: OrganizationEvent | undefined;
  readonly selectedPerformanceId: string;
  readonly setSelectedPerformanceId: Dispatch<SetStateAction<string>>;
  readonly setShowRefunded: Dispatch<SetStateAction<boolean>>;
  readonly paidOrderCount: number;
  readonly setSourceFilter: Dispatch<SetStateAction<WillCallSourceFilter>>;
  readonly setWillCallSearch: Dispatch<SetStateAction<string>>;
  readonly sourceFilter: WillCallSourceFilter;
  readonly sourceFilteredOrderCount: number;
  readonly sourceTicketCounts: WillCallSourceTicketCounts;
  readonly state: OrderState;
  readonly ticketEvents: readonly OrganizationEvent[];
  readonly ticketSoldLabel: string;
  readonly timezone?: string | undefined;
  readonly visibleOrders: readonly OrganizationTicketOrder[];
  readonly willCallSearch: string;
  readonly showRefunded: boolean;
}) {
  const checklist = useRef<HTMLFieldSetElement>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(focusedOrderId);
  const [doorAccessDialogOpen, setDoorAccessDialogOpen] = useState(false);

  async function handleRefundClick(order: OrganizationTicketOrder) {
    const formattedAmount = money(order.amountPaidCents);
    const itemTitle = order.eventTitle || order.bundleTitle || "this ticket order";
    const donationAmountCents = order.donationAmountCents ?? 0;
    const donationNote =
      donationAmountCents > 0
        ? ` This includes their ${money(donationAmountCents)} add-on donation.`
        : "";
    const confirmed = await confirm({
      confirmLabel: "Refund order",
      description: `Refund ${formattedAmount} to ${order.buyerName} for ${itemTitle}?${donationNote} This financial refund cannot be undone.`,
      destructive: true,
      title: "Refund ticket order?",
    });
    if (!confirmed) return;
    await refund(order.id);
  }

  const displayedOrders = filterDisplayedWillCallOrders(
    visibleOrders,
    focusedOrderId,
    showRefunded,
  );
  const emptyMessage = focusedOrderId
    ? null
    : willCallEmptyMessage({
        discountCodeFilter,
        displayedOrderCount: displayedOrders.length,
        performanceOrderCount: performanceOrders.length,
        sourceFilter,
        sourceFilteredOrderCount,
        status: state.status,
        visibleOrderCount: visibleOrders.length,
      });

  return (
    <>
      {confirmationDialog}
      <DoorAccessQrDialog
        onClose={() => {
          setDoorAccessDialogOpen(false);
        }}
        open={doorAccessDialogOpen}
        performance={boxOfficeOnly ? undefined : selectedPerformance}
        timezone={timezone}
      />
      <div
        aria-labelledby={boxOfficeOnly ? undefined : "ticketing-willcall-tab"}
        className="ticket-dashboard__tabpanel"
        id="ticketing-willcall-panel"
        role={boxOfficeOnly ? undefined : "tabpanel"}
      >
        <button
          type="button"
          className="button button--secondary ticket-dashboard__jump"
          onClick={() => {
            checklist.current?.focus({ preventScroll: true });
            checklist.current?.scrollIntoView({ block: "start" });
          }}
        >
          Jump to checklist
        </button>
        <fieldset className="ticket-dashboard ticketing-section-card">
          <legend className="sr-only">Performance summary</legend>
          <header className="ticketing-section-card__header">
            <h3>Performance summary</h3>
          </header>
          <WillCallPerformanceSelector
            activeTab={activeTab}
            boxOfficeOnly={boxOfficeOnly}
            navigate={navigate}
            onOpenDoorAccess={() => {
              setDoorAccessDialogOpen(true);
            }}
            selectedPerformance={selectedPerformance}
            selectedPerformanceId={selectedPerformanceId}
            setSelectedPerformanceId={setSelectedPerformanceId}
            ticketEvents={ticketEvents}
            timezone={timezone}
          />
          <WillCallSourceFilterBar
            paidOrderCount={paidOrderCount}
            selectedPerformance={selectedPerformance}
            setSourceFilter={setSourceFilter}
            sourceFilter={sourceFilter}
            sourceTicketCounts={sourceTicketCounts}
          />
          <WillCallPerformanceMetrics
            financialSummary={financialSummary}
            selectedPerformance={selectedPerformance}
            sourceFilter={sourceFilter}
            sourceTicketCounts={sourceTicketCounts}
          />
          <p className="ticket-dashboard__helper-text">
            Gross charged includes customer fees. Stripe retains its processing fees on refunded
            orders.
          </p>
        </fieldset>
      </div>
      <fieldset
        ref={checklist}
        tabIndex={-1}
        className="ticket-dashboard__will-call ticketing-section-card"
      >
        <legend className="sr-only">Will call checklist</legend>
        <WillCallMobileLiveStrip
          busy={busy}
          displayedOrderCount={displayedOrders.length}
          grossChargedCents={financialSummary.grossChargedCents}
          lastOrderRefreshAt={lastOrderRefreshAt}
          onRefresh={() => {
            void refreshOrders();
          }}
          refreshingOrders={refreshingOrders}
          selectedPerformance={selectedPerformance}
          sourceTicketsAll={sourceTicketCounts.all}
          ticketSoldLabel={ticketSoldLabel}
          willCallSearch={willCallSearch}
        />
        <WillCallChecklistHeader
          boxOfficeOnly={boxOfficeOnly}
          busy={busy}
          lastOrderRefreshAt={lastOrderRefreshAt}
          onRefresh={() => {
            void refreshOrders();
          }}
          refreshingOrders={refreshingOrders}
          willCallSearch={willCallSearch}
        />
        <div className="ticket-dashboard__filters ticket-dashboard__filters--search">
          <div className="field">
            <label htmlFor="will-call-search">Search</label>
            <input
              id="will-call-search"
              onChange={(event) => {
                setWillCallSearch(event.target.value);
              }}
              placeholder="Search buyer or gift recipient…"
              type="search"
              value={willCallSearch}
            />
          </div>
          <label className="checkbox-row ticket-dashboard__desktop-refunded">
            <input
              checked={showRefunded}
              onChange={(event) => {
                setShowRefunded(event.target.checked);
              }}
              type="checkbox"
            />
            Show refunded and expired
          </label>
          <button
            aria-pressed={showRefunded}
            className="button button--secondary button--control-height ticket-dashboard__mobile-refunded"
            onClick={() => {
              setShowRefunded((current) => !current);
            }}
            type="button"
          >
            Refunded
          </button>
        </div>
        {sourceFilter !== "all" ? (
          <div aria-live="polite" className="ticket-dashboard__active-filter">
            <span>
              Filtering by ticket source:{" "}
              <strong>
                {sourceFilter === "single" ? "Single-concert only" : "Bundle sales only"}
              </strong>
            </span>
            <button
              className="text-button"
              onClick={() => {
                setSourceFilter("all");
              }}
              type="button"
            >
              Show all
            </button>
          </div>
        ) : null}
        {discountCodeFilter !== null ? (
          <div aria-live="polite" className="ticket-dashboard__active-filter">
            <span>
              Filtering by discount code: <strong>{discountCodeFilter}</strong>
            </span>
            <button className="text-button" onClick={clearDiscountCodeFilter} type="button">
              Clear filter
            </button>
          </div>
        ) : null}
        {focusedOrderId ? (
          <FocusedRecordNotice
            clearLabel="Show all orders"
            found={focusedWillCallFound(state.status, displayedOrders.length)}
            missingMessage="The linked ticket order could not be found."
            onClear={onClearFocusedOrder}
            showingMessage="Showing linked ticket order."
          />
        ) : null}
        {state.status === "loading" ? <p>Loading ticket orders…</p> : null}
        {state.status === "error" ? (
          <p className="notice notice--error">Ticket orders could not be loaded.</p>
        ) : null}
        {emptyMessage ? (
          <div className="empty-state">
            <p>{emptyMessage}</p>
          </div>
        ) : null}
        {displayedOrders.length > 0 ? (
          <div className="ticketing-sales-table">
            <DataTable
              columns={[
                {
                  className: "ticket-sales-table__disclosure",
                  header: "",
                  headerContent: <span className="sr-only">Order details</span>,
                  id: "disclosure",
                  mobileLabel: "Details",
                  render: (order, { presentation }) => {
                    const isExpanded = expandedOrderId === order.id;
                    const detailsId = `ticket-order-details-${order.id}-${presentation}`;
                    return (
                      <button
                        aria-controls={isExpanded ? detailsId : undefined}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Hide" : "Show"} details for ${order.buyerName}`}
                        className="ticket-sales-table__disclosure-button"
                        onClick={() => {
                          setExpandedOrderId((current) => (current === order.id ? null : order.id));
                        }}
                        type="button"
                      >
                        <span aria-hidden="true" className="ticket-sales-table__chevron" />
                      </button>
                    );
                  },
                },
                {
                  className: "ticket-sales-table__buyer",
                  header: "Buyer name",
                  id: "buyerName",
                  render: (order) => {
                    const recipientName = order.recipientName?.trim() ?? "";
                    return (
                      <>
                        <strong>{order.buyerName}</strong>
                        {order.giftMode ? (
                          <>
                            {" "}
                            <span className="badge">Gift</span>
                            {recipientName ? (
                              <div
                                className="ticket-sales-table__gift-recipient"
                                title={`Gift for ${recipientName}`}
                              >
                                Gift for {recipientName}
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </>
                    );
                  },
                  sortValue: (order) => buyerLastName(order.buyerName),
                },
                {
                  className: "ticket-sales-table__email",
                  header: "Email",
                  id: "email",
                  render: (order) => (
                    <span className="ticket-sales-table__email-value" title={order.buyerEmail}>
                      {order.buyerEmail}
                    </span>
                  ),
                  sortValue: (order) => order.buyerEmail,
                },
                {
                  className: "ticket-sales-table__type",
                  header: "Type",
                  id: "type",
                  render: (order) =>
                    order.bundleId !== null ? (
                      <span
                        className="status-pill ticket-sales-table__type-pill ticket-sales-table__type-pill--bundle"
                        title={order.bundleTitle || "Bundle"}
                      >
                        Bundle
                      </span>
                    ) : (
                      <span className="status-pill status-pill--neutral ticket-sales-table__type-pill ticket-sales-table__type-pill--single">
                        Single
                      </span>
                    ),
                  sortValue: (order) =>
                    order.bundleId !== null ? `Bundle ${order.bundleTitle}` : "Single",
                },
                {
                  className: "ticket-sales-table__sale-date",
                  header: "Sale date",
                  id: "saleDate",
                  render: (order, { presentation }) => (
                    <time dateTime={order.createdAt}>
                      {presentation === "table"
                        ? compactSaleDate(order.createdAt)
                        : new Date(order.createdAt).toLocaleString()}
                    </time>
                  ),
                  sortValue: (order) => order.createdAt,
                },
                {
                  align: "center",
                  className: "ticket-sales-table__quantity",
                  header: "Qty",
                  id: "quantity",
                  render: (order) => order.quantity,
                  sortValue: (order) => order.quantity,
                },
                {
                  align: "right",
                  className: "ticket-sales-table__amount",
                  header: "Amount paid",
                  id: "amountPaid",
                  render: (order) => money(order.amountPaidCents),
                  sortValue: (order) => order.amountPaidCents,
                },
                {
                  className: "ticket-sales-table__status",
                  header: "Status",
                  id: "status",
                  render: (order) => {
                    const statusDisplay = ticketOrderStatusDisplay(order);
                    return <span className={statusDisplay.badgeClass}>{statusDisplay.label}</span>;
                  },
                  sortValue: (order) =>
                    order.status === "paid" && order.refundRequested
                      ? "refund_requested"
                      : order.status,
                },
                {
                  className: "ticket-sales-table__actions",
                  header: "Actions",
                  id: "actions",
                  render: (order) =>
                    order.status === "paid" ? (
                      <div className="form-actions form-actions--inline">
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void resendConfirmation(order.id)}
                          type="button"
                        >
                          Resend
                        </button>
                      </div>
                    ) : null,
                },
              ]}
              expandedRowId={expandedOrderId}
              isRowInteractive={() => true}
              initialSort={{ columnId: "saleDate", direction: "desc" }}
              keySelector={(order) => order.id}
              onRowClick={(order) => {
                setExpandedOrderId((current) => (current === order.id ? null : order.id));
              }}
              renderMobileCard={(order) => (
                <WillCallMobileOrderCard isExpanded={expandedOrderId === order.id} order={order} />
              )}
              renderExpandedRow={(order, presentation) => {
                const detailsId = `ticket-order-details-${order.id}-${presentation}`;
                const status = ticketOrderStatusDisplay(order);
                const recipientName = order.recipientName?.trim();
                const recipientEmail = order.recipientEmail?.trim();
                return (
                  <div className="ticket-sales-details" id={detailsId}>
                    <dl className="ticket-sales-details__item">
                      <dt>Buyer email</dt>
                      <dd className="ticket-sales-details__email">{order.buyerEmail}</dd>
                    </dl>
                    {order.giftMode && (recipientName || recipientEmail) ? (
                      <dl className="ticket-sales-details__item">
                        <dt>Gift recipient</dt>
                        {recipientName ? <dd>{recipientName}</dd> : null}
                        {recipientEmail ? (
                          <dd className="ticket-sales-details__email">{recipientEmail}</dd>
                        ) : null}
                      </dl>
                    ) : null}
                    <dl className="ticket-sales-details__item">
                      <dt>{order.bundleId !== null ? "Bundle" : "Performance"}</dt>
                      <dd>{order.bundleTitle || order.eventTitle}</dd>
                    </dl>
                    {order.discountCode !== null ? (
                      <dl className="ticket-sales-details__item">
                        <dt>Discount code</dt>
                        <dd>
                          {order.discountCode}
                          {order.discountAmountCents > 0
                            ? ` · ${money(order.discountAmountCents)} off`
                            : ""}
                        </dd>
                      </dl>
                    ) : null}
                    <dl className="ticket-sales-details__item">
                      <dt>Status</dt>
                      <dd>{status.label}</dd>
                    </dl>
                    <dl className="ticket-sales-details__item">
                      <dt>Sold</dt>
                      <dd>
                        <time dateTime={order.createdAt}>
                          {new Date(order.createdAt).toLocaleString()}
                        </time>
                      </dd>
                    </dl>
                    <WillCallExpandedOrderActions
                      boxOfficeOnly={boxOfficeOnly}
                      busy={busy}
                      onRefund={(target) => {
                        void handleRefundClick(target);
                      }}
                      onResend={(purchaseId) => {
                        void resendConfirmation(purchaseId);
                      }}
                      order={order}
                    />
                  </div>
                );
              }}
              rowLabel={(order) =>
                `${expandedOrderId === order.id ? "Hide" : "Show"} details for ${order.buyerName}`
              }
              rows={displayedOrders}
            />
          </div>
        ) : null}
      </fieldset>
    </>
  );
}
