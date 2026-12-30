import {
  canSendDonationThankYouEmail,
  canSetDonationThankYouStatus,
  datePartInTimeZone,
  hasDonationThankYouEmailProblem,
  withCsvExportTimestamp,
  timestampedExportFilename,
} from "@choir/domain";
import type { DonationRecord } from "@choir/contracts";
import { DataTable, type DataTableColumn } from "@choir/ui";
import { useCallback, useMemo, useState, type ReactNode } from "react";

import { BulkThankYouEmailDialog } from "./BulkThankYouEmailDialog";
import { SendThankYouEmailDialog } from "./SendThankYouEmailDialog";
import { FocusedRecordNotice } from "../../FocusedRecordNotice";
import {
  EMPTY_DONATIONS,
  canRefundDonation,
  donationStatusDisplay,
  donationsCsv,
  money,
  tributeLabel,
  type DonationState,
} from "./types";
import { SponsorArtworkDialog } from "./SponsorArtworkDialog";

function paymentMethodLabel(method?: string): string {
  switch (method) {
    case "check":
      return "Check";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank transfer";
    case "card_offline":
      return "Card (Offline)";
    case "other":
      return "Other";
    default:
      return "Online (Stripe)";
  }
}

function matchesDonationSearch(donation: (typeof EMPTY_DONATIONS)[number], query: string): boolean {
  if (!query) return true;
  return (
    donation.buyerName.toLocaleLowerCase().includes(query) ||
    donation.buyerEmail.toLocaleLowerCase().includes(query) ||
    donation.paymentReference.toLocaleLowerCase().includes(query) ||
    donation.tributeName.toLocaleLowerCase().includes(query)
  );
}

type ThankYouFilter = "all" | "pending" | "sent" | "emailed" | "manual";

function canMarkThankYouSent(donation: Pick<DonationRecord, "status">): boolean {
  return canSetDonationThankYouStatus(donation.status, true);
}

function matchesThankYouFilter(
  donation: Pick<DonationRecord, "status" | "thankYouMethod" | "thankYouSentAt">,
  filter: ThankYouFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "sent") return Boolean(donation.thankYouSentAt);
  if (filter === "emailed") {
    return Boolean(donation.thankYouSentAt) && donation.thankYouMethod === "email";
  }
  if (filter === "manual") {
    return Boolean(donation.thankYouSentAt) && donation.thankYouMethod !== "email";
  }
  return canMarkThankYouSent(donation) && !donation.thankYouSentAt;
}

function thankYouState(
  donation: Pick<DonationRecord, "status" | "thankYouSentAt">,
): "not-applicable" | "pending" | "sent" {
  if (donation.thankYouSentAt) return "sent";
  return canMarkThankYouSent(donation) ? "pending" : "not-applicable";
}

function thankYouEmailBadge(donation: DonationRecord): {
  readonly className: string;
  readonly label: string;
  readonly title?: string | undefined;
} {
  const dateLabel = donation.thankYouSentAt
    ? new Date(donation.thankYouSentAt).toLocaleDateString()
    : "";
  if (hasDonationThankYouEmailProblem(donation)) {
    const provider = donation.thankYouEmailProviderStatus;
    const statusLabel =
      provider === "bounced"
        ? "Email bounced"
        : provider === "complained"
          ? "Spam complaint"
          : donation.thankYouEmailStatus === "suppressed"
            ? "Email suppressed"
            : "Email failed";
    return {
      className: "badge badge--danger",
      label: statusLabel,
      title: donation.thankYouEmailFailureDetail ?? undefined,
    };
  }
  if (donation.thankYouEmailProviderStatus === "delivered") {
    return {
      className: "badge badge--success",
      label: `Delivered ${dateLabel}`,
    };
  }
  if (donation.thankYouEmailStatus === "queued" || donation.thankYouEmailStatus === "processing") {
    return {
      className: "badge badge--muted",
      label: "Email queued",
    };
  }
  return {
    className: "badge badge--success",
    label: `Emailed ${dateLabel}`,
  };
}

function matchesPaymentSourceFilter(
  paymentMethod: string | undefined,
  filter: "all" | "online" | "manual",
): boolean {
  if (filter === "all") return true;
  const isManual =
    paymentMethod === "check" ||
    paymentMethod === "cash" ||
    paymentMethod === "bank_transfer" ||
    paymentMethod === "card_offline" ||
    paymentMethod === "other";
  return filter === "manual" ? isManual : !isManual;
}

function matchesArtworkFilter(
  donation: DonationRecord,
  filter: "all" | "missing" | "received",
): boolean {
  if (filter === "all") return true;
  if (!donation.includesProgramAd) return false;
  if (filter === "missing") return donation.artworkStatus === "not_received";
  return donation.artworkStatus === "received";
}

function EmailedThankYouStatusCell({
  busy,
  canEmail,
  donation,
  onSelectEmail,
  onToggleThankYou,
  toggling,
}: {
  readonly busy: boolean;
  readonly canEmail: boolean;
  readonly donation: DonationRecord;
  readonly onSelectEmail: (donation: DonationRecord) => void;
  readonly onToggleThankYou: (donationId: string, sent: boolean) => Promise<void>;
  readonly toggling: boolean;
}) {
  const badge = thankYouEmailBadge(donation);
  const hasProblem = hasDonationThankYouEmailProblem(donation);
  const canResend =
    canEmail &&
    donation.thankYouEmailStatus !== "queued" &&
    donation.thankYouEmailStatus !== "processing";
  return (
    <div className="thank-you-status-cell">
      <span className={badge.className} title={badge.title}>
        {badge.label}
      </span>
      {canEmail && hasProblem ? (
        <>
          <button
            className="text-button"
            disabled={busy}
            onClick={() => {
              onSelectEmail(donation);
            }}
            type="button"
          >
            Retry email
          </button>
          <button
            className="text-button"
            disabled={busy || toggling}
            onClick={() => void onToggleThankYou(donation.id, true)}
            type="button"
          >
            Mark manual
          </button>
        </>
      ) : (
        <>
          {canResend ? (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => {
                onSelectEmail(donation);
              }}
              type="button"
            >
              Resend
            </button>
          ) : null}
          <button
            className="text-button"
            disabled={busy || toggling}
            onClick={() => void onToggleThankYou(donation.id, false)}
            type="button"
          >
            Undo
          </button>
        </>
      )}
    </div>
  );
}

function ThankYouStatusCell({
  busy,
  canEmail,
  donation,
  onSelectEmail,
  onToggleThankYou,
  toggling,
}: {
  readonly busy: boolean;
  readonly canEmail: boolean;
  readonly donation: DonationRecord;
  readonly onSelectEmail: (donation: DonationRecord) => void;
  readonly onToggleThankYou: (donationId: string, sent: boolean) => Promise<void>;
  readonly toggling: boolean;
}) {
  const status = thankYouState(donation);
  if (status === "not-applicable") {
    return (
      <div className="thank-you-status-cell">
        <span className="badge badge--muted">Not applicable</span>
      </div>
    );
  }
  if (status === "pending") {
    const missingEmail = donation.status === "paid" && donation.buyerEmail.trim().length === 0;
    return (
      <div className="thank-you-status-cell">
        <span className="badge badge--muted">Pending</span>
        {canEmail ? (
          <button
            className="text-button"
            disabled={busy}
            onClick={() => {
              onSelectEmail(donation);
            }}
            type="button"
          >
            Send email
          </button>
        ) : missingEmail ? (
          <span className="field-help">No email</span>
        ) : null}
        <button
          className="text-button"
          disabled={busy || toggling}
          onClick={() => void onToggleThankYou(donation.id, true)}
          type="button"
        >
          Mark sent
        </button>
      </div>
    );
  }
  if (donation.thankYouMethod === "email") {
    return (
      <EmailedThankYouStatusCell
        busy={busy}
        canEmail={canEmail}
        donation={donation}
        onSelectEmail={onSelectEmail}
        onToggleThankYou={onToggleThankYou}
        toggling={toggling}
      />
    );
  }
  const sentAt = donation.thankYouSentAt;
  return (
    <div className="thank-you-status-cell">
      <span className="badge badge--success">
        Sent {sentAt ? new Date(sentAt).toLocaleDateString() : ""}
      </span>
      {canEmail ? (
        <button
          className="text-button"
          disabled={busy}
          onClick={() => {
            onSelectEmail(donation);
          }}
          type="button"
        >
          Send email
        </button>
      ) : null}
      <button
        className="text-button"
        disabled={busy || toggling}
        onClick={() => void onToggleThankYou(donation.id, false)}
        type="button"
      >
        Undo
      </button>
    </div>
  );
}

function thankYouFilterFromValue(value: string): ThankYouFilter | null {
  if (
    value === "all" ||
    value === "pending" ||
    value === "sent" ||
    value === "emailed" ||
    value === "manual"
  ) {
    return value;
  }
  return null;
}

function emptyDonationsMessage(
  totalCount: number,
  matchingDonations: readonly DonationRecord[],
  filteredCount: number,
): string {
  if (totalCount === 0) return "No donations recorded yet.";
  if (matchingDonations.length === 0 || filteredCount > 0)
    return "No donations match these filters.";
  if (matchingDonations.every(({ status }) => status === "refunded")) {
    return "All donations matching these filters are refunded.";
  }
  if (matchingDonations.every(({ status }) => status === "expired")) {
    return "All matching checkouts expired. Select Show expired to see them.";
  }
  return "Matching donations are hidden. Select Show refunded or Show expired to see them.";
}

function filterMatchingDonations(params: {
  readonly artworkFilter: "all" | "missing" | "received";
  readonly donations: readonly DonationRecord[];
  readonly focusedDonationId: string | null;
  readonly fromDate: string;
  readonly paymentSourceFilter: "all" | "online" | "manual";
  readonly query: string;
  readonly thankYouFilter: ThankYouFilter;
  readonly timezone: string;
  readonly toDate: string;
}): readonly DonationRecord[] {
  if (params.focusedDonationId) {
    return params.donations.filter((donation) => donation.id === params.focusedDonationId);
  }
  const normalizedQuery = params.query.trim().toLocaleLowerCase();
  return params.donations.filter((donation) => {
    const donationDate = datePartInTimeZone(new Date(donation.createdAt), params.timezone);
    return (
      matchesDonationSearch(donation, normalizedQuery) &&
      (!params.fromDate || donationDate >= params.fromDate) &&
      (!params.toDate || donationDate <= params.toDate) &&
      matchesThankYouFilter(donation, params.thankYouFilter) &&
      matchesPaymentSourceFilter(donation.paymentMethod, params.paymentSourceFilter) &&
      matchesArtworkFilter(donation, params.artworkFilter)
    );
  });
}

function filterVisibleDonations(
  matchingDonations: readonly DonationRecord[],
  focusedDonationId: string | null,
  showRefunded: boolean,
  showExpired: boolean,
): readonly DonationRecord[] {
  if (focusedDonationId) return matchingDonations;
  return matchingDonations.filter(
    ({ status }) =>
      (showRefunded || status !== "refunded") && (showExpired || status !== "expired"),
  );
}

function DonationFocusedBanner({
  focusedDonationId,
  found,
  onClear,
}: {
  readonly focusedDonationId: string | null;
  readonly found: boolean;
  readonly onClear?: (() => void) | undefined;
}) {
  if (!focusedDonationId) return null;
  return (
    <FocusedRecordNotice
      clearLabel="Show all donations"
      found={found}
      missingMessage="The linked donation could not be found."
      onClear={onClear}
      showingMessage="Showing linked donation."
    />
  );
}

function donationTableEmptyMessage(
  focusedDonationId: string | null,
  totalCount: number,
  matchingDonations: readonly DonationRecord[],
  filteredCount: number,
): string {
  if (focusedDonationId) return "The linked donation could not be found.";
  return emptyDonationsMessage(totalCount, matchingDonations, filteredCount);
}

export function DonationHistoryTab({
  afterSummary,
  busy,
  donationState,
  focusedDonationId = null,
  onClearFocusedDonation,
  onOpenManualModal,
  onOpenPageSettings,
  onRefresh,
  onSendBulkThankYouEmails,
  onSendThankYouEmail,
  refreshing,
  refund,
  refundId,
  setRefundId,
  taxAcknowledgmentEnabled = false,
  timezone,
  exportTimezone,
  updateThankYou,
}: {
  readonly afterSummary?: ReactNode;
  readonly busy: boolean;
  readonly donationState: DonationState;
  readonly focusedDonationId?: string | null | undefined;
  readonly onClearFocusedDonation?: (() => void) | undefined;
  readonly onOpenManualModal: () => void;
  readonly onOpenPageSettings?: (() => void) | undefined;
  readonly onRefresh: () => Promise<void>;
  readonly onSendBulkThankYouEmails?:
    ((donationIds: readonly string[]) => Promise<void>) | undefined;
  readonly onSendThankYouEmail?:
    | ((payload: {
        readonly contentMarkdown?: string | undefined;
        readonly donationId: string;
        readonly personalNote: string;
        readonly subject?: string | undefined;
      }) => Promise<void>)
    | undefined;
  readonly refreshing: boolean;
  readonly refund: (id: string) => Promise<void>;
  readonly refundId: string | null;
  readonly setRefundId: (id: string | null) => void;
  readonly taxAcknowledgmentEnabled?: boolean | undefined;
  readonly timezone: string;
  readonly exportTimezone: string | undefined;
  readonly updateThankYou: (donationId: string, sent: boolean) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showRefunded, setShowRefunded] = useState(false);
  const [showExpired, setShowExpired] = useState(false);
  const [thankYouFilter, setThankYouFilter] = useState<ThankYouFilter>("all");
  const [paymentSourceFilter, setPaymentSourceFilter] = useState<"all" | "online" | "manual">(
    "all",
  );
  const [artworkFilter, setArtworkFilter] = useState<"all" | "missing" | "received">("all");
  const [selectedArtworkDonationId, setSelectedArtworkDonationId] = useState<string | null>(null);
  const [selectedEmailDonation, setSelectedEmailDonation] = useState<DonationRecord | null>(null);
  const [bulkEmailOpen, setBulkEmailOpen] = useState(false);
  const [togglingThankYouId, setTogglingThankYouId] = useState<string | null>(null);

  const donations = donationState.status === "ready" ? donationState.donations : EMPTY_DONATIONS;
  const selectedArtworkDonation = useMemo(
    () =>
      selectedArtworkDonationId
        ? (donations.find((donation) => donation.id === selectedArtworkDonationId) ?? null)
        : null,
    [donations, selectedArtworkDonationId],
  );
  const paidDonations = donations.filter((donation) => donation.status === "paid");
  const totalRaisedCents = paidDonations.reduce(
    (total, donation) => total + donation.amountCents,
    0,
  );
  const averageGiftCents = paidDonations.length
    ? Math.round(totalRaisedCents / paidDonations.length)
    : 0;

  const matchingDonations = useMemo(
    () =>
      filterMatchingDonations({
        artworkFilter,
        donations,
        focusedDonationId,
        fromDate,
        paymentSourceFilter,
        query,
        thankYouFilter,
        timezone,
        toDate,
      }),
    [
      artworkFilter,
      donations,
      focusedDonationId,
      fromDate,
      paymentSourceFilter,
      query,
      thankYouFilter,
      timezone,
      toDate,
    ],
  );
  const filteredDonations = useMemo(
    () => filterVisibleDonations(matchingDonations, focusedDonationId, showRefunded, showExpired),
    [focusedDonationId, matchingDonations, showExpired, showRefunded],
  );
  const eligiblePendingEmailDonations = useMemo(
    () =>
      filteredDonations.filter(
        (donation) => !donation.thankYouSentAt && canSendDonationThankYouEmail(donation),
      ),
    [filteredDonations],
  );
  const missingEmailPendingCount = useMemo(
    () =>
      filteredDonations.filter(
        (donation) =>
          donation.status === "paid" &&
          !donation.thankYouSentAt &&
          donation.buyerEmail.trim().length === 0,
      ).length,
    [filteredDonations],
  );

  const handleToggleThankYou = useCallback(
    async (donationId: string, sent: boolean) => {
      setTogglingThankYouId(donationId);
      try {
        await updateThankYou(donationId, sent);
      } finally {
        setTogglingThankYouId(null);
      }
    },
    [updateThankYou],
  );

  const donationColumns = useMemo<readonly DataTableColumn<DonationRecord>[]>(
    () => [
      {
        header: "Donor",
        id: "donor",
        render: (donation) => (
          <div className="donation-register__donor">
            <strong>{donation.anonymous ? "Anonymous" : donation.buyerName}</strong>
            {donation.sponsorName ? (
              <span className="field-help">Sponsor: {donation.sponsorName}</span>
            ) : null}
            {!donation.anonymous && donation.buyerEmail ? (
              <span className="field-help">{donation.buyerEmail}</span>
            ) : null}
            {donation.paymentReference ? (
              <span className="field-help">{donation.paymentReference}</span>
            ) : null}
          </div>
        ),
        sortValue: (donation) => (donation.anonymous ? "Anonymous" : donation.buyerName),
      },
      {
        header: "Amount",
        id: "amount",
        render: (donation) => money(donation.amountCents),
        sortValue: (donation) => donation.amountCents,
      },
      {
        header: "Payment method",
        id: "paymentMethod",
        mobileLabel: "Payment",
        render: (donation) => paymentMethodLabel(donation.paymentMethod),
        sortValue: (donation) => paymentMethodLabel(donation.paymentMethod),
      },
      {
        header: "Tribute",
        id: "tribute",
        render: (donation) =>
          `${tributeLabel(donation.tributeType)}${donation.tributeName ? `: ${donation.tributeName}` : ""}`,
        sortValue: (donation) =>
          `${tributeLabel(donation.tributeType)}${donation.tributeName ? `: ${donation.tributeName}` : ""}`,
      },
      {
        header: "Status",
        id: "status",
        render: (donation) => {
          const statusDisplay = donationStatusDisplay(donation);
          return (
            <div>
              <span className={statusDisplay.badgeClass}>{statusDisplay.label}</span>
              {donation.includesProgramAd ? (
                <div style={{ marginTop: "4px" }}>
                  {donation.artworkStatus === "received" ? (
                    <span className="badge badge--success">Ad art: Received</span>
                  ) : (
                    <span className="badge badge--warning">Ad art: Missing</span>
                  )}
                </div>
              ) : null}
            </div>
          );
        },
        sortValue: (donation) => donationStatusDisplay(donation).label,
      },
      {
        header: "Thank-you",
        id: "thankYou",
        mobileLabel: "Thank-you",
        render: (donation) => (
          <ThankYouStatusCell
            busy={busy}
            canEmail={Boolean(onSendThankYouEmail) && canSendDonationThankYouEmail(donation)}
            donation={donation}
            onSelectEmail={setSelectedEmailDonation}
            onToggleThankYou={handleToggleThankYou}
            toggling={togglingThankYouId === donation.id}
          />
        ),
        sortValue: (donation) => {
          const status = thankYouState(donation);
          return status === "sent" ? `sent:${donation.thankYouSentAt ?? ""}` : status;
        },
      },
      {
        header: "Date",
        id: "date",
        render: (donation) => new Date(donation.createdAt).toLocaleDateString(),
        sortValue: (donation) => donation.createdAt,
      },
      {
        header: "Actions",
        id: "actions",
        render: (donation) => (
          <div className="table-actions">
            {donation.includesProgramAd ? (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setSelectedArtworkDonationId(donation.id);
                }}
                type="button"
              >
                Program ad
              </button>
            ) : null}
            {refundId === donation.id ? (
              <div className="danger-confirmation">
                <p>Refund this donation?</p>
                <div className="form-actions">
                  <button
                    className="button button--secondary"
                    disabled={busy}
                    onClick={() => {
                      setRefundId(null);
                    }}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button
                    className="button button--danger"
                    disabled={busy}
                    onClick={() => void refund(donation.id)}
                    type="button"
                  >
                    {busy ? "Refunding…" : "Confirm refund"}
                  </button>
                </div>
              </div>
            ) : donation.status === "paid" && donation.ticketPurchaseId ? (
              <span
                className="badge badge--muted"
                title="This gift was added to a ticket order. Refund from Ticket Orders to refund the full payment."
              >
                Ticket order
              </span>
            ) : donation.status === "paid" && canRefundDonation(donation) ? (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setRefundId(donation.id);
                }}
                type="button"
              >
                Refund
              </button>
            ) : null}
          </div>
        ),
      },
    ],
    [
      busy,
      handleToggleThankYou,
      onSendThankYouEmail,
      refund,
      refundId,
      setRefundId,
      togglingThankYouId,
    ],
  );

  return (
    <div className="donation-history">
      {donationState.status === "ready" ? (
        <fieldset className="ticket-dashboard donation-dashboard donation-section-card">
          <legend className="sr-only">Donation summary</legend>
          <header className="donation-section-card__header">
            <div>
              <h3>Donation summary</h3>
              <p>Review incoming gifts and donor activity.</p>
            </div>
          </header>
          <div className="ticket-dashboard__metrics donation-dashboard__metrics">
            <article className="summary-card ticket-dashboard__metric">
              <span className="summary-card__label">Donations count</span>
              <strong>{paidDonations.length}</strong>
            </article>
            <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--sales">
              <span className="summary-card__label">Total raised</span>
              <strong>{money(totalRaisedCents)}</strong>
            </article>
            <article className="summary-card ticket-dashboard__metric ticket-dashboard__metric--revenue">
              <span className="summary-card__label">Average gift</span>
              <strong>{money(averageGiftCents)}</strong>
            </article>
          </div>
        </fieldset>
      ) : null}
      {afterSummary}
      {donationState.status === "loading" ? (
        <p>Loading donations…</p>
      ) : donationState.status === "error" ? (
        <p className="notice notice--error">Donations could not be loaded.</p>
      ) : (
        <>
          <fieldset className="ticket-dashboard__will-call donation-register donation-section-card">
            <legend className="sr-only">Donations register</legend>
            <header className="donation-section-card__header">
              <div>
                <h3>Donations register</h3>
                <p>Search donation history, send thank-you emails, and record offline gifts.</p>
              </div>
              <div className="donation-section-card__actions">
                {onSendBulkThankYouEmails ? (
                  <button
                    className="button button--secondary button--sm"
                    disabled={busy || eligiblePendingEmailDonations.length === 0}
                    onClick={() => {
                      setBulkEmailOpen(true);
                    }}
                    type="button"
                  >
                    {eligiblePendingEmailDonations.length > 0
                      ? `Email pending (${String(eligiblePendingEmailDonations.length)})`
                      : "Email pending"}
                  </button>
                ) : null}
                <button
                  className="button button--secondary button--sm"
                  disabled={busy || refreshing}
                  onClick={() => void onRefresh()}
                  type="button"
                >
                  {refreshing ? "Refreshing…" : "Refresh status"}
                </button>
                <a
                  className="button button--secondary button--sm"
                  download="donations.csv"
                  onClick={(event) => {
                    if (!exportTimezone) return;
                    const createdAt = new Date();
                    const csv = withCsvExportTimestamp(
                      donationsCsv(donationState.donations),
                      createdAt,
                      exportTimezone,
                    );
                    event.currentTarget.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
                    event.currentTarget.download = timestampedExportFilename(
                      "donations.csv",
                      createdAt,
                      exportTimezone,
                    );
                  }}
                  href="/api/organization/donations/export.csv"
                >
                  Export CSV
                </a>
                <button
                  className="button button--primary button--sm"
                  disabled={busy}
                  onClick={onOpenManualModal}
                  type="button"
                >
                  Record donation
                </button>
                <span className="field-help">{filteredDonations.length} shown</span>
              </div>
            </header>
            <div className="ticket-dashboard__filters donation-dashboard__filters">
              <label className="field">
                Search
                <input
                  onChange={(event) => {
                    setQuery(event.target.value);
                  }}
                  placeholder="Donor, email, memo…"
                  type="search"
                  value={query}
                />
              </label>
              <label className="field">
                From date
                <input
                  onChange={(event) => {
                    setFromDate(event.target.value);
                  }}
                  type="date"
                  value={fromDate}
                />
              </label>
              <label className="field">
                To date
                <input
                  onChange={(event) => {
                    setToDate(event.target.value);
                  }}
                  type="date"
                  value={toDate}
                />
              </label>
              <label className="field">
                Thank-you status
                <select
                  onChange={(event) => {
                    const next = thankYouFilterFromValue(event.target.value);
                    if (next) setThankYouFilter(next);
                  }}
                  value={thankYouFilter}
                >
                  <option value="all">All</option>
                  <option value="pending">Thank you pending</option>
                  <option value="sent">Thank you sent (any)</option>
                  <option value="emailed">Thank you emailed</option>
                  <option value="manual">Thank you marked manual</option>
                </select>
              </label>
              <label className="field">
                Payment source
                <select
                  onChange={(event) => {
                    const val = event.target.value;
                    if (val === "all" || val === "online" || val === "manual") {
                      setPaymentSourceFilter(val);
                    }
                  }}
                  value={paymentSourceFilter}
                >
                  <option value="all">All payment sources</option>
                  <option value="online">Online (Stripe)</option>
                  <option value="manual">Manual / Offline</option>
                </select>
              </label>
              <label className="field">
                Program ad artwork
                <select
                  onChange={(event) => {
                    const val = event.target.value;
                    if (val === "all" || val === "missing" || val === "received") {
                      setArtworkFilter(val);
                    }
                  }}
                  value={artworkFilter}
                >
                  <option value="all">All donations</option>
                  <option value="missing">Needs artwork</option>
                  <option value="received">Artwork received</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-x-md gap-y-xs">
              <label className="checkbox-row">
                <input
                  checked={showRefunded}
                  onChange={(event) => {
                    setShowRefunded(event.target.checked);
                  }}
                  type="checkbox"
                />
                Show refunded
              </label>
              <label className="checkbox-row">
                <input
                  checked={showExpired}
                  onChange={(event) => {
                    setShowExpired(event.target.checked);
                  }}
                  type="checkbox"
                />
                Show expired
              </label>
            </div>
            <DonationFocusedBanner
              focusedDonationId={focusedDonationId}
              found={filteredDonations.length > 0}
              onClear={onClearFocusedDonation}
            />
            <DataTable
              columns={donationColumns}
              emptyMessage={donationTableEmptyMessage(
                focusedDonationId,
                donations.length,
                matchingDonations,
                filteredDonations.length,
              )}
              initialSort={{ columnId: "date", direction: "desc" }}
              keySelector={(donation) => donation.id}
              rows={filteredDonations}
            />
          </fieldset>

          <SponsorArtworkDialog
            donation={selectedArtworkDonation}
            onArtworkUpdated={onRefresh}
            onClose={() => {
              setSelectedArtworkDonationId(null);
            }}
            open={Boolean(selectedArtworkDonation)}
          />

          {onSendThankYouEmail ? (
            <SendThankYouEmailDialog
              busy={busy}
              donation={selectedEmailDonation}
              onClose={() => {
                setSelectedEmailDonation(null);
              }}
              onOpenPageSettings={onOpenPageSettings}
              onSend={onSendThankYouEmail}
              open={Boolean(selectedEmailDonation)}
            />
          ) : null}

          {onSendBulkThankYouEmails ? (
            <BulkThankYouEmailDialog
              busy={busy}
              eligibleDonations={eligiblePendingEmailDonations}
              missingEmailCount={missingEmailPendingCount}
              onClose={() => {
                setBulkEmailOpen(false);
              }}
              onOpenPageSettings={onOpenPageSettings}
              onSendBulk={onSendBulkThankYouEmails}
              open={bulkEmailOpen}
              taxAcknowledgmentEnabled={taxAcknowledgmentEnabled}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
