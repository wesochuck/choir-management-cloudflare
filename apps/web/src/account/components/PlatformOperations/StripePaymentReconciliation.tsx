import type {
  PlatformStripeReconciliationCursor,
  PlatformStripeReconciliationPreviewResponse,
  PlatformStripeReconciliationRow,
} from "@choir/contracts";
import { DataTable, Dialog, DialogClose, type DataTableColumn } from "@choir/ui";
import { useState } from "react";

import {
  applyPlatformStripeReconciliation,
  previewPlatformStripeReconciliation,
} from "../../../api/platform";
import { AuthApiError } from "../../../api/client";
import { displayDate, formatApplySuccessMessage } from "./shared";

function formatMoney(cents: number | null | undefined, currency: string | null = "usd"): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat(undefined, {
    currency: currency ?? "usd",
    style: "currency",
  }).format(cents / 100);
}

function statusPillClass(status: string): string {
  switch (status) {
    case "paid":
    case "succeeded":
      return "status-pill--success";
    case "refunded":
    case "fully_refunded":
      return "status-pill--warning";
    case "partially_refunded":
      return "status-pill--error";
    default:
      return "status-pill--neutral";
  }
}

function classificationBadge(classification: PlatformStripeReconciliationRow["classification"]) {
  switch (classification) {
    case "matched":
      return <span className="status-pill status-pill--success">Matched</span>;
    case "refund_and_fee_mismatch":
      return <span className="status-pill status-pill--warning">Repair refund & fee</span>;
    case "refund_status_mismatch":
      return <span className="status-pill status-pill--warning">Repair refund</span>;
    case "ticket_payment_status_mismatch":
      return <span className="status-pill status-pill--warning">Restore paid ticket</span>;
    case "ticket_payment_not_captured_manual_review":
      return <span className="status-pill status-pill--error">Payment not captured</span>;
    case "ticket_fulfillment_manual_review":
      return <span className="status-pill status-pill--error">Ticket needs review</span>;
    case "processor_fee_missing":
    case "balance_transaction_missing":
      return <span className="status-pill status-pill--neutral">Backfill fee</span>;
    case "partial_refund_manual_review":
      return <span className="status-pill status-pill--error">Partial refund - manual review</span>;
    case "amount_mismatch_manual_review":
      return <span className="status-pill status-pill--error">Amount mismatch</span>;
    case "provider_payment_missing":
      return <span className="status-pill status-pill--error">Missing in Stripe</span>;
    case "provider_lookup_failed":
      return <span className="status-pill status-pill--error">Lookup failed</span>;
    case "local_inconsistency":
      return <span className="status-pill status-pill--error">Inconsistent</span>;
  }
}

const reconciliationColumns: readonly DataTableColumn<PlatformStripeReconciliationRow>[] = [
  {
    header: "Date",
    id: "date",
    mobileLabel: "Date",
    render: (row) => displayDate(row.createdAt),
  },
  {
    header: "Type",
    id: "type",
    mobileLabel: "Type",
    render: (row) => (row.paymentType === "ticket" ? "Ticket purchase" : "Bundle purchase"),
  },
  {
    header: "Stripe Payment",
    id: "payment",
    mobileLabel: "Stripe payment",
    render: (row) => <code>{row.providerPaymentId}</code>,
  },
  {
    header: "Choir Status",
    id: "choir-status",
    mobileLabel: "Choir status",
    render: (row) => (
      <span className={`status-pill ${statusPillClass(row.localPaymentAttemptStatus)}`}>
        {row.localPaymentAttemptStatus}
      </span>
    ),
  },
  {
    header: "Stripe Status",
    id: "stripe-status",
    mobileLabel: "Stripe status",
    render: (row) => (
      <span className={`status-pill ${statusPillClass(row.stripeStatus ?? "unknown")}`}>
        {row.stripeStatus ?? "not found"}
      </span>
    ),
  },
  {
    header: "Charged",
    id: "charged",
    mobileLabel: "Charged",
    render: (row) => formatMoney(row.localAmountCents, row.currency),
  },
  {
    header: "Refunded",
    id: "refunded",
    mobileLabel: "Refunded",
    render: (row) => formatMoney(row.stripeAmountRefundedCents, row.currency),
  },
  {
    header: "Processor Fee",
    id: "fee",
    mobileLabel: "Processor fee",
    render: (row) =>
      row.localProcessorFeeCents !== null ? (
        formatMoney(row.localProcessorFeeCents, row.currency)
      ) : row.stripeProcessorFeeCents !== null ? (
        <em>{formatMoney(row.stripeProcessorFeeCents, row.currency)} (new)</em>
      ) : (
        "—"
      ),
  },
  {
    header: "Classification",
    id: "classification",
    mobileLabel: "Classification",
    render: (row) => (
      <div>
        {classificationBadge(row.classification)}
        {row.manualReviewReason ? <div className="field-help">{row.manualReviewReason}</div> : null}
      </div>
    ),
  },
];

function ReconciliationResults({
  canEdit,
  data,
  onOpenApply,
  onNextPage,
  onPreviousPage,
  hasPreviousPage,
  loading,
}: {
  readonly canEdit: boolean;
  readonly data: PlatformStripeReconciliationPreviewResponse;
  readonly hasPreviousPage: boolean;
  readonly loading: boolean;
  readonly onOpenApply: () => void;
  readonly onNextPage: () => void;
  readonly onPreviousPage: () => void;
}) {
  return (
    <div className="platform-reconciliation-results">
      <div className="platform-reconciliation-metrics">
        <div className="platform-reconciliation-metric">
          <span>Checked</span>
          <strong>{data.scannedCount}</strong>
        </div>
        <div className="platform-reconciliation-metric">
          <span>Already matched</span>
          <strong>{data.matchedCount}</strong>
        </div>
        <div className="platform-reconciliation-metric">
          <span>Repairable</span>
          <strong>{data.repairableCount}</strong>
        </div>
        <div className="platform-reconciliation-metric">
          <span>Needs review</span>
          <strong>{data.manualReviewCount}</strong>
        </div>
      </div>

      {data.hasMore ? (
        <p className="notice notice--warning" role="status">
          More payment history is available on the next page. Only the displayed page has been
          checked against Stripe.
        </p>
      ) : null}

      {hasPreviousPage || data.nextCursor ? (
        <nav aria-label="Stripe reconciliation pages" className="platform-reconciliation-pages">
          <button
            className="button button--secondary"
            disabled={!hasPreviousPage || loading}
            onClick={onPreviousPage}
            type="button"
          >
            Previous page
          </button>
          <button
            className="button button--secondary"
            disabled={!data.nextCursor || loading}
            onClick={onNextPage}
            type="button"
          >
            Next page
          </button>
        </nav>
      ) : null}

      <div className="platform-reconciliation-actions">
        {data.repairableCount > 0 ? (
          canEdit ? (
            <button className="button button--primary" onClick={onOpenApply} type="button">
              Apply reconciliation repairs ({data.repairableCount})
            </button>
          ) : (
            <div className="notice notice--warning" role="alert">
              <strong>Platform elevation required:</strong> Enable Platform edits above to apply
              historical reconciliation repairs.
            </div>
          )
        ) : null}
      </div>

      {data.rows.length === 0 ? (
        <p className="empty-state">No payment records found matching the filter.</p>
      ) : (
        <DataTable
          columns={reconciliationColumns}
          keySelector={(row) => `${row.providerPaymentId}:${row.resourceId}`}
          rows={data.rows}
        />
      )}
    </div>
  );
}

export function StripePaymentReconciliation({
  canEdit,
  organizationId,
}: {
  readonly canEdit: boolean;
  readonly organizationId: string;
}) {
  const [sinceDate, setSinceDate] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] =
    useState<PlatformStripeReconciliationPreviewResponse | null>(null);
  const [previewSinceIso, setPreviewSinceIso] = useState<string | null>(null);
  const [previewCursor, setPreviewCursor] = useState<PlatformStripeReconciliationCursor | null>(
    null,
  );
  const [cursorHistory, setCursorHistory] = useState<(PlatformStripeReconciliationCursor | null)[]>(
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  const [applyReason, setApplyReason] = useState("");
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  async function runPreviewPage(args: {
    readonly clearSuccess: boolean;
    readonly cursor: PlatformStripeReconciliationCursor | null;
    readonly since: string | null;
    readonly snapshotAt: string | null;
  }): Promise<boolean> {
    setLoadingPreview(true);
    setError(null);
    if (args.clearSuccess) {
      setSuccessMessage(null);
    }
    try {
      const data = await previewPlatformStripeReconciliation(organizationId, {
        ...(args.cursor ? { cursor: args.cursor } : {}),
        since: args.since ?? undefined,
        ...(args.snapshotAt ? { snapshotAt: args.snapshotAt } : {}),
      });
      setPreviewData(data);
      setPreviewSinceIso(args.since);
      setPreviewCursor(args.cursor);
      return true;
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "Stripe payment reconciliation preview could not be loaded. Please try again.",
      );
      return false;
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleRunPreview(clearSuccess = true) {
    const since = sinceDate ? new Date(`${sinceDate}T00:00:00Z`).toISOString() : null;
    const ok = await runPreviewPage({ clearSuccess, cursor: null, since, snapshotAt: null });
    if (ok) {
      setCursorHistory([]);
    }
  }

  async function handleNextPage() {
    const cursor = previewData?.nextCursor;
    if (!previewData || !cursor) return;
    const prevCursor = previewCursor;
    const ok = await runPreviewPage({
      clearSuccess: false,
      cursor,
      since: previewSinceIso,
      snapshotAt: previewData.snapshotAt,
    });
    if (ok) {
      setCursorHistory((history) => [...history, prevCursor]);
    }
  }

  async function handlePreviousPage() {
    const previousCursor = cursorHistory.at(-1);
    if (!previewData || previousCursor === undefined) return;
    const ok = await runPreviewPage({
      clearSuccess: false,
      cursor: previousCursor,
      since: previewSinceIso,
      snapshotAt: previewData.snapshotAt,
    });
    if (ok) {
      setCursorHistory((history) => history.slice(0, -1));
    }
  }

  async function handleApplySubmit() {
    const trimmedReason = applyReason.trim();
    if (trimmedReason.length < 3 || trimmedReason.length > 500) {
      setApplyError("Reason must be between 3 and 500 characters.");
      return;
    }
    const paymentAttemptIds =
      previewData?.rows
        .filter((row) => row.safeToApply && row.proposedActions.length > 0)
        .map((row) => row.paymentAttemptId) ?? [];
    if (paymentAttemptIds.length === 0 || !previewData) {
      setApplyError("Run a new preview before applying reconciliation repairs.");
      return;
    }

    setApplyBusy(true);
    setApplyError(null);
    try {
      const result = await applyPlatformStripeReconciliation(organizationId, {
        confirm: true,
        paymentAttemptIds,
        reason: trimmedReason,
        since: previewSinceIso,
        snapshotAt: previewData.snapshotAt,
      });
      setApplyDialogOpen(false);
      setApplyReason("");
      if (result.failedCount > 0) {
        const failedIds = result.results
          .filter((item) => item.status === "failed")
          .map((item) => item.providerPaymentId)
          .slice(0, 5)
          .join(", ");
        setError(
          `Reconciliation repairs finished with ${String(result.failedCount)} failure${result.failedCount === 1 ? "" : "s"} (${String(result.appliedCount)} updated, ${String(result.skippedCount)} skipped)${failedIds ? `: ${failedIds}` : "."}`,
        );
      }
      if (result.appliedCount > 0) {
        setSuccessMessage(formatApplySuccessMessage(result));
      } else if (result.failedCount === 0) {
        setSuccessMessage(formatApplySuccessMessage(result));
      }
      // Automatically refresh the preview to reflect the repairs
      await handleRunPreview(false);
    } catch (err: unknown) {
      setApplyError(
        err instanceof AuthApiError
          ? err.message
          : "Failed to apply reconciliation repairs. Refresh and try again.",
      );
    } finally {
      setApplyBusy(false);
    }
  }

  return (
    <div
      className="platform-action platform-stripe-reconciliation"
      aria-labelledby="stripe-reconciliation-title"
    >
      <div className="section-heading section-heading--nested platform-operation__heading">
        <h4 id="stripe-reconciliation-title">Stripe payment reconciliation</h4>
        <p>
          Audit and repair historical payments against Stripe truth. Restores confirmed successful
          ticket payments, fixes missing refund records, and backfills processor fees without
          notifying customers or issuing new Stripe charges.
        </p>
      </div>

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}

      {successMessage ? (
        <p className="notice notice--success" role="status">
          {successMessage}
        </p>
      ) : null}

      <form
        className="form-row platform-reconciliation-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void handleRunPreview();
        }}
      >
        <div className="field">
          <label htmlFor="platform-reconciliation-since">Only check payments since</label>
          <div className="platform-reconciliation-controls__input-row">
            <input
              aria-describedby="platform-reconciliation-since-help"
              id="platform-reconciliation-since"
              onChange={(e) => {
                setSinceDate(e.target.value);
              }}
              type="date"
              value={sinceDate}
            />
            <button
              className="button button--secondary button--control-height"
              disabled={loadingPreview}
              type="submit"
            >
              {loadingPreview ? "Scanning Stripe payments…" : "Run reconciliation preview"}
            </button>
          </div>
          <p className="field-help" id="platform-reconciliation-since-help">
            Optional. Leave blank to include older payments. This filters by payment date, not
            refund date.
          </p>
        </div>
      </form>

      {previewData ? (
        <ReconciliationResults
          canEdit={canEdit}
          data={previewData}
          hasPreviousPage={cursorHistory.length > 0}
          loading={loadingPreview}
          onNextPage={() => void handleNextPage()}
          onOpenApply={() => {
            setApplyError(null);
            setApplyReason("");
            setApplyDialogOpen(true);
          }}
          onPreviousPage={() => void handlePreviousPage()}
        />
      ) : null}

      <Dialog
        description="Safely repairs historical payment records against Stripe source of truth."
        onClose={() => {
          if (!applyBusy) setApplyDialogOpen(false);
        }}
        open={applyDialogOpen}
        title="Apply Stripe payment reconciliation repairs?"
      >
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void handleApplySubmit();
          }}
        >
          {applyError ? (
            <p className="notice notice--error" role="alert">
              {applyError}
            </p>
          ) : null}

          <div className="notice notice--info" role="status">
            <ul className="bullet-list">
              <li>
                <strong>No Stripe API charges or refunds:</strong> This will <em>not</em> trigger
                new refunds or chargebacks in Stripe.
              </li>
              <li>
                <strong>No customer emails:</strong> Customers will <em>not</em> receive receipt or
                refund emails for historical repairs.
              </li>
              <li>
                <strong>Accurate ticketing and financial records:</strong> Restores paid ticket
                status when Stripe confirms a successful captured payment, reflects full refunds,
                and backfills processor fees. Historical ticket emails are not sent.
              </li>
              <li>
                <strong>Audit logging:</strong> A permanent{" "}
                <code>payment.stripe_history.reconciled</code> audit event will be recorded with
                your operator identity.
              </li>
            </ul>
          </div>

          <p>
            <strong>{previewData?.repairableCount ?? 0}</strong> record
            {(previewData?.repairableCount ?? 0) === 1 ? "" : "s"} will be updated.
          </p>

          <label className="field" htmlFor="platform-reconciliation-reason">
            <span>Reason for applying reconciliation repairs</span>
            <textarea
              id="platform-reconciliation-reason"
              maxLength={500}
              minLength={3}
              onChange={(e) => {
                setApplyReason(e.target.value);
              }}
              placeholder="e.g. Repair historical refunded tickets and backfill processor fees for 2026 season"
              required
              rows={3}
              value={applyReason}
            />
          </label>

          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={applyBusy} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--primary"
              disabled={applyBusy || applyReason.trim().length < 3}
              type="submit"
            >
              {applyBusy ? "Applying repairs…" : "Apply reconciliation repairs"}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
