import "../styles/components/door-access.css";
import type {
  DoorAccessOrder,
  DoorAccessPerformance,
  DoorAccessSnapshotResponse,
  TicketScanRequest,
} from "@choir/contracts";
import { doorAccessCodePattern, doorAccessPathSlug, formatClockTime12Hour } from "@choir/domain";
import { DataTable } from "@choir/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { TicketScanner } from "../account/TicketScanner";
import {
  buyerLastName,
  WILL_CALL_REFRESH_INTERVAL_MS,
  type WillCallSourceFilter,
} from "../account/components/Ticketing/shared";
import { AuthApiError } from "../api/client";
import { queryKeys } from "../api/queryKeys";
import {
  downloadDoorAccessWillCallCsv,
  exchangeDoorAccessShare,
  getDoorAccessSnapshot,
  validateDoorAccessTicketScan,
} from "../api/ticketing";

type ExchangeState =
  | { readonly status: "missing" }
  | { readonly status: "loading" }
  | { readonly status: "invalid"; readonly message: string }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly expiresAt: string; readonly token: string };

function formatPerformanceDate(startsAt: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(startsAt));
  } catch {
    return new Date(startsAt).toLocaleString();
  }
}

function formatSaleDate(createdAt: string, timezone: string): string {
  try {
    const date = new Date(createdAt);
    const options: Intl.DateTimeFormatOptions = {
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "short",
      timeZone: timezone,
    };
    if (date.getFullYear() !== new Date().getFullYear()) {
      options.year = "numeric";
    }
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    return new Date(createdAt).toLocaleString();
  }
}

function orderStatusDisplay(order: DoorAccessOrder): {
  readonly badgeClass: string;
  readonly label: string;
} {
  if (order.status === "paid" && order.refundRequested) {
    return { badgeClass: "status-pill status-pill--warning", label: "Refund pending" };
  }
  switch (order.status) {
    case "paid":
      return { badgeClass: "status-pill status-pill--success", label: "Paid" };
    case "pending":
      return { badgeClass: "status-pill status-pill--warning", label: "Pending" };
    case "refunded":
      return { badgeClass: "status-pill status-pill--neutral", label: "Refunded" };
    case "expired":
      return { badgeClass: "status-pill status-pill--neutral", label: "Expired" };
  }
}

function countDoorTickets(orders: readonly DoorAccessOrder[]) {
  let single = 0;
  let bundle = 0;
  for (const order of orders) {
    if (order.status !== "paid") continue;
    if (order.bundleId !== null) bundle += order.quantity;
    else single += order.quantity;
  }
  return { all: single + bundle, bundle, single };
}

function isInvalidDoorLinkError(error: unknown): boolean {
  return (
    error instanceof AuthApiError &&
    (error.status === 404 || error.status === 401 || error.code === "invalid_link")
  );
}

function filterDoorOrders(
  orders: readonly DoorAccessOrder[],
  search: string,
  showRefunded: boolean,
): readonly DoorAccessOrder[] {
  const query = search.trim().toLocaleLowerCase();
  return orders.filter((order) => {
    if (!showRefunded && (order.status === "refunded" || order.status === "expired")) {
      return false;
    }
    if (!query) return true;
    return (
      order.buyerName.toLocaleLowerCase().includes(query) ||
      (order.recipientName?.toLocaleLowerCase().includes(query) ?? false) ||
      order.bundleTitle.toLocaleLowerCase().includes(query)
    );
  });
}

function DoorAccessHeader({ performance }: { readonly performance: DoorAccessPerformance }) {
  const doorsOpenDisplay = performance.doorsOpenTime
    ? formatClockTime12Hour(performance.doorsOpenTime)
    : null;
  const venueSummary = performance.venueName || performance.location;
  return (
    <header className="door-access-page__header">
      <span className="door-access-page__org">{performance.organizationName} · Door Check-In</span>
      <h1 className="door-access-page__title">{performance.title}</h1>
      <div className="door-access-page__meta">
        <span>{formatPerformanceDate(performance.startsAt, performance.timezone)}</span>
        {doorsOpenDisplay ? <span>Doors open {doorsOpenDisplay}</span> : null}
        {venueSummary ? <span>{venueSummary}</span> : null}
      </div>
      <p className="door-access-page__guide">
        Use <strong>Start camera</strong> to scan ticket QR codes, or choose{" "}
        <strong>Manual entry</strong> to verify a guest&apos;s 12-character ticket number. The
        ticket sales list below refreshes automatically every 5 seconds. For refunds or resending
        confirmation emails, contact an Organization Administrator.
      </p>
    </header>
  );
}

function DoorMobileOrderCard({
  order,
  timezone,
}: {
  readonly order: DoorAccessOrder;
  readonly timezone: string;
}) {
  const status = orderStatusDisplay(order);
  const recipientName = order.recipientName?.trim() ?? "";
  const subtitle =
    order.giftMode && recipientName
      ? `Gift for ${recipientName}`
      : order.bundleId !== null
        ? order.bundleTitle || "Bundle"
        : "Single concert";
  return (
    <div className="door-access-page__mobile-card">
      <div className="door-access-page__mobile-top">
        <div className="door-access-page__mobile-identity">
          <strong>{order.buyerName}</strong>
          <span>{order.quantity}×</span>
          {order.bundleId !== null ? (
            <span className="status-pill ticket-sales-table__type-pill ticket-sales-table__type-pill--bundle">
              Bundle
            </span>
          ) : null}
          {order.giftMode ? <span className="badge">Gift</span> : null}
        </div>
        <span className={status.badgeClass}>{status.label}</span>
      </div>
      <div className="door-access-page__mobile-bottom">
        <span>{subtitle}</span>
        <time dateTime={order.createdAt}>{formatSaleDate(order.createdAt, timezone)}</time>
      </div>
    </div>
  );
}

function DoorOrdersTable({
  allOrderCount,
  displayedOrders,
  searching,
  timezone,
}: {
  readonly allOrderCount: number;
  readonly displayedOrders: readonly DoorAccessOrder[];
  readonly searching: boolean;
  readonly timezone: string;
}) {
  if (displayedOrders.length === 0) {
    const emptyText =
      allOrderCount === 0
        ? "No ticket orders yet."
        : searching
          ? "No ticket buyers match this search."
          : "No matching paid ticket orders.";
    return (
      <div className="empty-state">
        <p>{emptyText}</p>
      </div>
    );
  }
  return (
    <DataTable
      columns={[
        {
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
                      <div className="ticket-sales-table__gift-recipient">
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
          header: "Sale date",
          id: "saleDate",
          render: (order) => (
            <time dateTime={order.createdAt}>{formatSaleDate(order.createdAt, timezone)}</time>
          ),
          sortValue: (order) => order.createdAt,
        },
        {
          align: "center",
          header: "Qty",
          id: "quantity",
          render: (order) => order.quantity,
          sortValue: (order) => order.quantity,
        },
        {
          header: "Status",
          id: "status",
          render: (order) => {
            const status = orderStatusDisplay(order);
            return <span className={status.badgeClass}>{status.label}</span>;
          },
          sortValue: (order) =>
            order.status === "paid" && order.refundRequested ? "refund_requested" : order.status,
        },
      ]}
      initialSort={{ columnId: "saleDate", direction: "desc" }}
      keySelector={(order) => order.id}
      renderMobileCard={(order) => <DoorMobileOrderCard order={order} timezone={timezone} />}
      rows={displayedOrders}
    />
  );
}

function DoorSalesMonitor({
  csvError,
  downloadingCsv,
  isFetching,
  onDownloadCsv,
  onRefresh,
  onSearchChange,
  onShowRefundedChange,
  onSourceFilterChange,
  orders,
  performance,
  search,
  showRefunded,
  sourceFilter,
}: {
  readonly csvError: string | null;
  readonly downloadingCsv: boolean;
  readonly isFetching: boolean;
  readonly onDownloadCsv: () => void;
  readonly onRefresh: () => void;
  readonly onSearchChange: (value: string) => void;
  readonly onShowRefundedChange: (value: boolean) => void;
  readonly onSourceFilterChange: (value: WillCallSourceFilter) => void;
  readonly orders: readonly DoorAccessOrder[];
  readonly performance: DoorAccessPerformance;
  readonly search: string;
  readonly showRefunded: boolean;
  readonly sourceFilter: WillCallSourceFilter;
}) {
  const searching = Boolean(search.trim());
  const ticketCounts = useMemo(() => countDoorTickets(orders), [orders]);
  const sourceOrders = useMemo(() => {
    if (sourceFilter === "single") return orders.filter((o) => o.bundleId === null);
    if (sourceFilter === "bundle") return orders.filter((o) => o.bundleId !== null);
    return orders;
  }, [orders, sourceFilter]);
  const paidOrderCount = useMemo(
    () => sourceOrders.filter((o) => o.status === "paid").length,
    [sourceOrders],
  );
  const displayedOrders = useMemo(
    () => filterDoorOrders(sourceOrders, search, showRefunded),
    [search, showRefunded, sourceOrders],
  );

  const ticketsSold = ticketCounts[sourceFilter];
  const liveStatusText = searching
    ? "Automatic updates pause while searching."
    : isFetching
      ? "Refreshing…"
      : "Updates automatically every 5 seconds.";
  const sourceSubtitle =
    sourceFilter === "all"
      ? `${String(ticketCounts.single)} single · ${String(ticketCounts.bundle)} bundle`
      : sourceFilter === "single"
        ? "Single-concert sales only"
        : "Bundle sales only";

  return (
    <section className="door-access-page__panel" aria-labelledby="door-sales-heading">
      <div className="door-access-page__sales-header">
        <div>
          <h2 id="door-sales-heading">Ticket sales &amp; will call</h2>
          <p className="field-help" role="status">
            {liveStatusText}
          </p>
        </div>
        <div className="door-access-page__sales-actions">
          <button
            className="button button--secondary button--control-height"
            disabled={isFetching}
            onClick={onRefresh}
            type="button"
          >
            {isFetching ? "Refreshing…" : "Refresh"}
          </button>
          <button
            className="button button--secondary button--control-height"
            disabled={downloadingCsv}
            onClick={onDownloadCsv}
            type="button"
          >
            {downloadingCsv ? "Preparing CSV…" : "Download will-call CSV"}
          </button>
        </div>
      </div>

      {csvError ? (
        <p className="notice notice--error" role="alert">
          {csvError}
        </p>
      ) : null}

      <div className="door-access-page__metrics">
        <article className="summary-card">
          <span className="summary-card__label">Tickets sold</span>
          <strong>
            {ticketsSold}
            {performance.ticketCapacity != null ? `/${String(performance.ticketCapacity)}` : ""}
          </strong>
          <small>{sourceSubtitle}</small>
        </article>
        <article className="summary-card">
          <span className="summary-card__label">Paid orders</span>
          <strong>{paidOrderCount}</strong>
          <small>{performance.title}</small>
        </article>
      </div>

      <div className="ticket-dashboard__source-controls">
        <span className="ticket-dashboard__source-label" id="door-source-filter-label">
          Ticket source
        </span>
        <div
          aria-labelledby="door-source-filter-label"
          className="ticket-dashboard__source-group"
          role="group"
        >
          {(
            [
              { count: ticketCounts.all, label: "All sales", value: "all" },
              { count: ticketCounts.single, label: "Single-concert", value: "single" },
              { count: ticketCounts.bundle, label: "Bundles", value: "bundle" },
            ] as const
          ).map((option) => (
            <button
              aria-pressed={sourceFilter === option.value}
              className="ticket-dashboard__source-button"
              key={option.value}
              onClick={() => {
                onSourceFilterChange(option.value);
              }}
              type="button"
            >
              <span>{option.label}</span>
              <span className="ticket-dashboard__source-count">({option.count})</span>
            </button>
          ))}
        </div>
      </div>

      <div className="door-access-page__filters">
        <div className="field door-access-page__search">
          <label htmlFor="door-will-call-search">Search</label>
          <input
            id="door-will-call-search"
            onChange={(event) => {
              onSearchChange(event.target.value);
            }}
            placeholder="Search buyer or gift recipient…"
            type="search"
            value={search}
          />
        </div>
        <label className="checkbox-row door-access-page__refunded-toggle">
          <input
            checked={showRefunded}
            onChange={(event) => {
              onShowRefundedChange(event.target.checked);
            }}
            type="checkbox"
          />
          Show refunded and expired
        </label>
      </div>

      <DoorOrdersTable
        allOrderCount={orders.length}
        displayedOrders={displayedOrders}
        searching={searching}
        timezone={performance.timezone}
      />
    </section>
  );
}

export function PublicDoorAccessView() {
  const slug = doorAccessPathSlug(typeof window === "undefined" ? "" : window.location.pathname);
  const [code, setCode] = useState(() =>
    typeof window === "undefined" ? "" : window.location.hash.slice(1),
  );

  useEffect(() => {
    const updateCode = () => {
      setCode(window.location.hash.slice(1));
    };
    updateCode();
    window.addEventListener("hashchange", updateCode);
    return () => {
      window.removeEventListener("hashchange", updateCode);
    };
  }, []);

  const validCode = slug && doorAccessCodePattern.test(code) ? code : null;

  return <DoorAccessPage key={`${slug ?? ""}#${code}`} code={validCode} slug={slug} />;
}

function DoorAccessPage({
  code,
  slug,
}: {
  readonly code: string | null;
  readonly slug: string | null;
}) {
  const [exchange, setExchange] = useState<ExchangeState>(() =>
    slug && code ? { status: "loading" } : { status: "missing" },
  );
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!slug || !code) return;
    const controller = new AbortController();
    exchangeDoorAccessShare(slug, code, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setExchange({
            expiresAt: result.expiresAt,
            status: "ready",
            token: result.token,
          });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isInvalidDoorLinkError(error)) {
          setExchange({
            message:
              error instanceof AuthApiError
                ? error.message
                : "This door access link is invalid, expired, or has been revoked.",
            status: "invalid",
          });
          return;
        }
        setExchange({
          message:
            error instanceof AuthApiError
              ? error.message
              : "Door access is temporarily unavailable. Check your connection and try again.",
          status: "error",
        });
      });
    return () => {
      controller.abort();
    };
  }, [code, retryCount, slug]);

  if (exchange.status === "missing") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-access-title" className="auth-card">
          <h1 id="door-access-title">Door Access QR Required</h1>
          <p className="notice notice--info" role="status">
            Scan the staff Door Access QR code provided by an Organization Administrator to open the
            ticket scanner and will-call list.
          </p>
        </section>
      </main>
    );
  }

  if (exchange.status === "loading") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-access-loading" className="auth-card">
          <h1 id="door-access-loading">Opening Door Check-In…</h1>
          <p className="notice notice--info" role="status">
            Verifying your performance door access link…
          </p>
        </section>
      </main>
    );
  }

  if (exchange.status === "invalid") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-access-revoked" className="auth-card">
          <h1 id="door-access-revoked">Door Access Unavailable</h1>
          <p className="notice notice--error" role="alert">
            {exchange.message}
          </p>
          <p className="field-help">
            Ask an Organization Administrator for the current Door Access QR code for this
            performance.
          </p>
        </section>
      </main>
    );
  }

  if (exchange.status === "error") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-access-error" className="auth-card">
          <h1 id="door-access-error">Connection Issue</h1>
          <p className="notice notice--error" role="alert">
            {exchange.message}
          </p>
          <button
            className="button button--primary"
            onClick={() => {
              setExchange({ status: "loading" });
              setRetryCount((count) => count + 1);
            }}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <ActiveDoorAccessWorkspace
      doorToken={exchange.token}
      onRevoked={(message) => {
        setExchange({ message, status: "invalid" });
      }}
    />
  );
}

function ActiveDoorAccessWorkspace({
  doorToken,
  onRevoked,
}: {
  readonly doorToken: string;
  readonly onRevoked: (message: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<WillCallSourceFilter>("all");
  const [showRefunded, setShowRefunded] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  const searching = Boolean(search.trim());

  const snapshotQuery = useQuery<DoorAccessSnapshotResponse>({
    queryFn: ({ signal }) => getDoorAccessSnapshot(doorToken, signal),
    queryKey: queryKeys.doorAccess.snapshot(doorToken),
    refetchInterval: searching ? false : WILL_CALL_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: !searching,
    retry: (failureCount, error) => !isInvalidDoorLinkError(error) && failureCount < 1,
  });

  useEffect(() => {
    if (snapshotQuery.isError && isInvalidDoorLinkError(snapshotQuery.error)) {
      onRevoked(
        snapshotQuery.error instanceof AuthApiError
          ? snapshotQuery.error.message
          : "This door access link has expired or been revoked.",
      );
    }
  }, [onRevoked, snapshotQuery.error, snapshotQuery.isError]);

  const data = snapshotQuery.data;
  const performance = data?.performance;

  useEffect(() => {
    if (!performance || typeof document === "undefined") return;
    const previousTitle = document.title;
    document.title = `Door Check-In · ${performance.title} · ${performance.organizationName}`;
    return () => {
      document.title = previousTitle;
    };
  }, [performance]);

  const handleValidateScan = useCallback(
    (scan: TicketScanRequest) => {
      if ("ticketNumber" in scan) {
        return validateDoorAccessTicketScan({
          doorToken,
          ticketNumber: scan.ticketNumber,
        });
      }
      return validateDoorAccessTicketScan({
        doorToken,
        token: scan.token,
      });
    },
    [doorToken],
  );

  const handleDownloadCsv = useCallback(async () => {
    setDownloadingCsv(true);
    setCsvError(null);
    try {
      const { blob, filename } = await downloadDoorAccessWillCallCsv(doorToken);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1_000);
    } catch (error: unknown) {
      if (isInvalidDoorLinkError(error)) {
        onRevoked(
          error instanceof AuthApiError
            ? error.message
            : "This door access link has expired or been revoked.",
        );
        return;
      }
      setCsvError(
        error instanceof AuthApiError
          ? error.message
          : "The will-call CSV could not be downloaded. Try again.",
      );
    } finally {
      setDownloadingCsv(false);
    }
  }, [doorToken, onRevoked]);

  if (snapshotQuery.isPending && !data) {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-loading" className="auth-card">
          <h1 id="door-loading">Loading Ticket List…</h1>
          <p className="notice notice--info" role="status">
            Loading ticket sales and scanner for this performance…
          </p>
        </section>
      </main>
    );
  }

  if (!data || !performance) {
    return (
      <main className="auth-layout">
        <section aria-labelledby="door-load-error" className="auth-card">
          <h1 id="door-load-error">Ticket List Unavailable</h1>
          <p className="notice notice--error" role="alert">
            Ticket sales could not be loaded. Check your connection and try again.
          </p>
          <button
            className="button button--primary"
            onClick={() => void snapshotQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="door-access-page">
      <DoorAccessHeader performance={performance} />

      <section className="door-access-page__panel" aria-label="Ticket scanner">
        <TicketScanner
          lockedEvent={{
            id: performance.id,
            startsAt: performance.startsAt,
            title: performance.title,
          }}
          onAccessError={(error) => {
            onRevoked(error.message);
          }}
          timezone={performance.timezone}
          validateScan={handleValidateScan}
        />
      </section>

      <DoorSalesMonitor
        csvError={csvError}
        downloadingCsv={downloadingCsv}
        isFetching={snapshotQuery.isFetching}
        onDownloadCsv={() => void handleDownloadCsv()}
        onRefresh={() => void snapshotQuery.refetch()}
        onSearchChange={setSearch}
        onShowRefundedChange={setShowRefunded}
        onSourceFilterChange={setSourceFilter}
        orders={data.orders}
        performance={performance}
        search={search}
        showRefunded={showRefunded}
        sourceFilter={sourceFilter}
      />
    </main>
  );
}
