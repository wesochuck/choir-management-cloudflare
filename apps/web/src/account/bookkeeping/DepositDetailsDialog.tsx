import { SOURCE_TYPE_LABELS, type BookkeepingLedgerEntry } from "@choir/contracts";
import { formatCents } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import {
  getBookkeepingDepositDetail,
  undoBookkeepingDeposit,
  updateBookkeepingEntry,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";
import { bookkeepingSourceLink } from "./sourceLinks";

export interface DepositDetailsDialogProps {
  readonly entry: BookkeepingLedgerEntry;
  readonly onClose: () => void;
  readonly onEditReceipt: (
    receipt: BookkeepingLedgerEntry,
    depositEntry: BookkeepingLedgerEntry,
  ) => void;
  readonly onViewInUndeposited: (depositEntry: BookkeepingLedgerEntry) => void;
  readonly open: boolean;
}

function formatAuditActor(name: string | null | undefined, actorId: string): string {
  const trimmedName = name?.trim();
  if (trimmedName) return trimmedName;
  const trimmedId = actorId.trim();
  if (!trimmedId || trimmedId === "system" || trimmedId.startsWith("system:")) {
    return "System";
  }
  return "Team member";
}

function formatAuditTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

function DepositAuditMetadata({ entry }: { readonly entry: BookkeepingLedgerEntry }) {
  const showUpdated = entry.updatedAt !== entry.createdAt || entry.updatedBy !== entry.createdBy;
  const trimmedVoidReason = entry.voidReason?.trim() ?? "";
  return (
    <dl
      aria-label="Deposit details"
      className="rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3 text-xs text-[var(--color-text-muted)]"
      style={{ display: "grid", gap: "var(--spacing-3xs)", margin: 0 }}
    >
      <div className="flex flex-wrap justify-between gap-2">
        <dt className="font-medium">Created</dt>
        <dd style={{ margin: 0 }}>
          {formatAuditActor(entry.createdByName, entry.createdBy)} ·{" "}
          {formatAuditTimestamp(entry.createdAt)}
        </dd>
      </div>
      {showUpdated ? (
        <div className="flex flex-wrap justify-between gap-2">
          <dt className="font-medium">Last updated</dt>
          <dd style={{ margin: 0 }}>
            {formatAuditActor(entry.updatedByName, entry.updatedBy)} ·{" "}
            {formatAuditTimestamp(entry.updatedAt)}
          </dd>
        </div>
      ) : null}
      {entry.status === "voided" && trimmedVoidReason ? (
        <div className="flex flex-wrap justify-between gap-2">
          <dt className="font-medium">Void reason</dt>
          <dd style={{ margin: 0 }}>{trimmedVoidReason}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function DepositSummaryStrip(props: {
  readonly amountCents: number;
  readonly entryDate: string;
  readonly isPriorPeriod: boolean;
  readonly isReconciled: boolean;
  readonly isVoided: boolean;
}) {
  return (
    <>
      <div className="deposit-summary-grid">
        <div className="deposit-summary-card">
          <span className="deposit-summary-card__label">Deposit date</span>
          <strong className="deposit-summary-card__value tabular-nums">{props.entryDate}</strong>
        </div>
        <div className="deposit-summary-card">
          <span className="deposit-summary-card__label">Deposit amount</span>
          <strong className="deposit-summary-card__value tabular-nums">
            +{formatCents(props.amountCents)}
          </strong>
        </div>
        <div className="deposit-summary-card">
          <span className="deposit-summary-card__label">Transfer route</span>
          <strong className="deposit-summary-card__value deposit-summary-card__value--route">
            Checks &amp; cash → Bank
          </strong>
        </div>
      </div>

      {props.isReconciled || props.isPriorPeriod || props.isVoided ? (
        <div className="flex flex-wrap items-center gap-2">
          {props.isPriorPeriod ? <span className="badge">Prior period</span> : null}
          {props.isReconciled ? <span className="badge">Reconciled</span> : null}
          {props.isVoided ? <span className="badge">Voided</span> : null}
        </div>
      ) : null}
    </>
  );
}

function DepositUndoConfirmBox(props: {
  readonly amountCents: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly receiptCount: number;
  readonly undoPending: boolean;
}) {
  const receiptNoun = props.receiptCount === 1 ? "receipt" : "receipts";
  return (
    <div className="notice notice--error" role="alert">
      <div className="form-stack">
        <span>
          Undo this {formatCents(props.amountCents)} deposit? It will be removed from Bank
          {props.receiptCount > 0
            ? ` and its ${String(props.receiptCount)} ${receiptNoun} will return to Open receipts waiting for deposit.`
            : "."}
        </span>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            className="button button--secondary button--control-height"
            disabled={props.undoPending}
            onClick={props.onCancel}
            type="button"
          >
            Keep deposit
          </button>
          <button
            className="button button--danger button--control-height"
            disabled={props.undoPending}
            onClick={props.onConfirm}
            type="button"
          >
            {props.undoPending ? "Undoing..." : "Confirm undo"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DepositDetailsFooter(props: {
  readonly canUndo: boolean;
  readonly confirmUndo: boolean;
  readonly isVoided: boolean;
  readonly onRequestUndo: () => void;
  readonly pending: boolean;
  readonly saveDisabled: boolean;
  readonly savePending: boolean;
}) {
  return (
    <>
      {props.canUndo && !props.confirmUndo ? (
        <button
          className="button button--danger"
          disabled={props.pending}
          onClick={props.onRequestUndo}
          type="button"
        >
          Undo deposit
        </button>
      ) : null}
      <DialogClose asChild>
        <button className="button button--secondary" type="button">
          Cancel
        </button>
      </DialogClose>
      {!props.isVoided ? (
        <button
          className="button button--primary"
          disabled={props.saveDisabled}
          form="bookkeeping-deposit-details-form"
          type="submit"
        >
          {props.savePending ? "Saving..." : "Save changes"}
        </button>
      ) : null}
    </>
  );
}

function DepositMetadataFields(props: {
  readonly isVoided: boolean;
  readonly memo: string;
  readonly onMemoChange: (value: string) => void;
  readonly onPayeeChange: (value: string) => void;
  readonly onReferenceChange: (value: string) => void;
  readonly payee: string;
  readonly referenceNumber: string;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="field">
          <span className="field__label field__label--required">Description</span>
          <input
            disabled={props.isVoided}
            maxLength={200}
            onChange={(event) => {
              props.onPayeeChange(event.target.value);
            }}
            required
            type="text"
            value={props.payee}
          />
        </label>
        <label className="field">
          <span className="field__label">Deposit slip / Ref # (optional)</span>
          <input
            disabled={props.isVoided}
            maxLength={64}
            onChange={(event) => {
              props.onReferenceChange(event.target.value);
            }}
            placeholder="e.g. SLIP-015"
            type="text"
            value={props.referenceNumber}
          />
        </label>
      </div>

      <label className="field">
        <span className="field__label">Memo (optional)</span>
        <textarea
          disabled={props.isVoided}
          maxLength={500}
          onChange={(event) => {
            props.onMemoChange(event.target.value);
          }}
          rows={2}
          value={props.memo}
        />
      </label>
    </>
  );
}

function DepositReceiptsSection(props: {
  readonly activeEntry: BookkeepingLedgerEntry;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly isPriorPeriod: boolean;
  readonly isVoided: boolean;
  readonly onEditReceipt: (
    receipt: BookkeepingLedgerEntry,
    depositEntry: BookkeepingLedgerEntry,
  ) => void;
  readonly onRetry: () => void;
  readonly onViewInUndeposited: (depositEntry: BookkeepingLedgerEntry) => void;
  readonly receipts: readonly BookkeepingLedgerEntry[];
  readonly receiptsTotalCents: number;
}) {
  if (props.isPriorPeriod) {
    return (
      <div className="notice notice--info" role="status">
        <strong>Prior-period deposit:</strong> This deposit covers checks or cash received before
        your Books Start Date, drawing down your opening Checks &amp; cash to deposit balance
        without linked individual receipt lines.
      </div>
    );
  }

  return (
    <div className="deposit-receipts-card">
      <div className="deposit-receipts-card__header">
        <span className="text-sm font-semibold">
          Included receipts
          {!props.isPending && !props.isError ? ` (${String(props.receipts.length)})` : ""}
        </span>
        {!props.isPending && !props.isError && props.receipts.length > 0 && !props.isVoided ? (
          <button
            className="inline-link-button text-sm"
            onClick={() => {
              props.onViewInUndeposited(props.activeEntry);
            }}
            type="button"
          >
            View in Checks &amp; cash →
          </button>
        ) : null}
      </div>

      {props.isPending ? (
        <p className="field-help deposit-receipts-card__status" role="status">
          Loading included receipts…
        </p>
      ) : props.isError ? (
        <div
          className="notice notice--error deposit-receipts-card__status flex flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <span>Unable to load included receipts for this deposit.</span>
          <button
            className="button button--secondary button--control-height"
            onClick={props.onRetry}
            type="button"
          >
            Retry
          </button>
        </div>
      ) : props.receipts.length === 0 ? (
        <p className="field-help deposit-receipts-card__status">
          {props.isVoided
            ? "This deposit has been undone, so its receipts were returned to Open receipts waiting for deposit."
            : "No individual receipt lines are linked to this deposit."}
        </p>
      ) : (
        <>
          <div className="data-table-container" style={{ minWidth: 0 }}>
            <table className="data-table deposit-receipts-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Received from</th>
                  <th scope="col">Category</th>
                  <th scope="col">Source</th>
                  <th className="text-right" scope="col">
                    Amount
                  </th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.receipts.map((receipt) => {
                  const link = bookkeepingSourceLink(receipt);
                  return (
                    <tr key={receipt.id}>
                      <td className="tabular-nums whitespace-nowrap">{receipt.entryDate}</td>
                      <td>
                        <div>{receipt.payee || receipt.memo || "—"}</div>
                        {receipt.memo && receipt.payee ? (
                          <div className="text-xs text-[var(--color-text-muted)]">
                            {receipt.memo}
                          </div>
                        ) : null}
                      </td>
                      <td>{receipt.categoryName ?? "Uncategorized"}</td>
                      <td className="whitespace-nowrap">
                        {link ? (
                          <a className="badge underline" href={link.href}>
                            {SOURCE_TYPE_LABELS[receipt.sourceType]}
                          </a>
                        ) : (
                          <span className="badge">{SOURCE_TYPE_LABELS[receipt.sourceType]}</span>
                        )}
                      </td>
                      <td className="text-right tabular-nums whitespace-nowrap">
                        {formatCents(receipt.amountCents)}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          className="button button--secondary button--control-height"
                          onClick={() => {
                            props.onEditReceipt(receipt, props.activeEntry);
                          }}
                          type="button"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="deposit-receipts-card__footer">
            <span>
              {String(props.receipts.length)} {props.receipts.length === 1 ? "receipt" : "receipts"}
            </span>
            <strong className="tabular-nums">Total {formatCents(props.receiptsTotalCents)}</strong>
          </div>
        </>
      )}
    </div>
  );
}

function resolveDepositFlags(
  entry: BookkeepingLedgerEntry,
  bankEntry: BookkeepingLedgerEntry | null | undefined,
  sourceEntry: BookkeepingLedgerEntry | null | undefined,
) {
  const isReconciled =
    entry.reconciliationId !== null ||
    (bankEntry?.reconciliationId ?? null) !== null ||
    (sourceEntry?.reconciliationId ?? null) !== null;
  const isVoided =
    entry.status === "voided" || bankEntry?.status === "voided" || sourceEntry?.status === "voided";
  return {
    canUndo: !isVoided && !isReconciled && entry.transferGroupId !== null,
    isReconciled,
    isVoided,
  };
}

function resolveActionError(error: unknown, fallback: string): string {
  return error instanceof AuthApiError || error instanceof Error ? error.message : fallback;
}

function useInvalidateDepositQueries() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "deposits"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "reports"] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingBackfill }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingOpenReceipts }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingReconciliations,
      }),
    ]);
  };
}

function resolveActiveDepositEntry(
  entry: BookkeepingLedgerEntry,
  bankEntry: BookkeepingLedgerEntry | null | undefined,
  sourceEntry: BookkeepingLedgerEntry | null | undefined,
): BookkeepingLedgerEntry {
  return entry.account === "bank"
    ? (bankEntry ?? sourceEntry ?? entry)
    : (sourceEntry ?? bankEntry ?? entry);
}

function isDepositDraftDirty(
  entry: BookkeepingLedgerEntry,
  payee: string,
  referenceNumber: string,
  memo: string,
): boolean {
  return (
    payee !== entry.payee ||
    referenceNumber !== (entry.referenceNumber ?? "") ||
    memo !== entry.memo
  );
}

function resolveConfirmReceiptCount(
  isLoadingOrError: boolean,
  loadedCount: number,
  fallbackCount: number | undefined,
): number {
  return isLoadingOrError ? (fallbackCount ?? 0) : loadedCount;
}

function DepositDetailsForm({
  entry,
  onClose,
  onEditReceipt,
  onViewInUndeposited,
}: Omit<DepositDetailsDialogProps, "open">) {
  const invalidateBookkeeping = useInvalidateDepositQueries();
  const transferGroupId = entry.transferGroupId;

  const [payee, setPayee] = useState(entry.payee);
  const [referenceNumber, setReferenceNumber] = useState(entry.referenceNumber ?? "");
  const [memo, setMemo] = useState(entry.memo);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const detailQuery = useQuery({
    enabled: transferGroupId !== null && !entry.priorPeriodTransfer,
    queryFn: () => {
      if (!transferGroupId) throw new Error("Deposit ID is missing.");
      return getBookkeepingDepositDetail(transferGroupId);
    },
    queryKey: queryKeys.organization.bookkeepingDepositDetail(transferGroupId ?? entry.id),
  });

  const bankEntry = detailQuery.data?.bankEntry;
  const sourceEntry = detailQuery.data?.sourceEntry;
  const activeEntry = useMemo(
    () => (detailQuery.data ? resolveActiveDepositEntry(entry, bankEntry, sourceEntry) : entry),
    [bankEntry, detailQuery.data, entry, sourceEntry],
  );

  const receipts = useMemo(() => detailQuery.data?.receipts ?? [], [detailQuery.data?.receipts]);
  const receiptsTotalCents = useMemo(
    () => receipts.reduce((sum, receipt) => sum + receipt.amountCents, 0),
    [receipts],
  );
  const flags = resolveDepositFlags(entry, bankEntry, sourceEntry);
  const depositAmountCents = Math.abs(activeEntry.amountCents);
  const receiptCountForConfirm = resolveConfirmReceiptCount(
    detailQuery.isPending || detailQuery.isError,
    receipts.length,
    entry.depositReceiptCount,
  );
  const dirty = isDepositDraftDirty(entry, payee, referenceNumber, memo);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateBookkeepingEntry(entry.id, {
        memo: memo.trim(),
        payee: payee.trim(),
        referenceNumber: referenceNumber.trim(),
      }),
    onError: (error: unknown) => {
      setErrorMessage(resolveActionError(error, "Unable to update deposit details."));
    },
    onSuccess: async () => {
      await invalidateBookkeeping();
      onClose();
    },
  });

  const undoMutation = useMutation({
    mutationFn: () => {
      if (!transferGroupId) throw new Error("Deposit ID is missing.");
      return undoBookkeepingDeposit(transferGroupId);
    },
    onError: (error: unknown) => {
      setErrorMessage(resolveActionError(error, "Unable to undo deposit."));
    },
    onSuccess: async () => {
      await invalidateBookkeeping();
      onClose();
    },
  });

  const anyPending = saveMutation.isPending || undoMutation.isPending;

  return (
    <Dialog
      dirty={dirty}
      footer={
        <DepositDetailsFooter
          canUndo={flags.canUndo}
          confirmUndo={confirmUndo}
          isVoided={flags.isVoided}
          onRequestUndo={() => {
            setErrorMessage(null);
            setConfirmUndo(true);
          }}
          pending={anyPending}
          saveDisabled={anyPending || !dirty || !payee.trim()}
          savePending={saveMutation.isPending}
        />
      }
      onClose={() => {
        if (!anyPending) onClose();
      }}
      open
      title={activeEntry.payee || "Bank deposit"}
    >
      <form
        className="form-stack"
        id="bookkeeping-deposit-details-form"
        onSubmit={(event) => {
          event.preventDefault();
          setErrorMessage(null);
          saveMutation.mutate();
        }}
      >
        <p className="field-help">
          Transfer from Checks &amp; cash to deposit into Bank. Deposits never count as income
          again.
        </p>

        <DepositSummaryStrip
          amountCents={depositAmountCents}
          entryDate={activeEntry.entryDate}
          isPriorPeriod={activeEntry.priorPeriodTransfer}
          isReconciled={flags.isReconciled}
          isVoided={flags.isVoided}
        />

        {errorMessage ? (
          <div className="notice notice--error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {confirmUndo && flags.canUndo ? (
          <DepositUndoConfirmBox
            amountCents={depositAmountCents}
            onCancel={() => {
              setConfirmUndo(false);
            }}
            onConfirm={() => {
              setErrorMessage(null);
              undoMutation.mutate();
            }}
            receiptCount={receiptCountForConfirm}
            undoPending={undoMutation.isPending}
          />
        ) : null}

        <DepositReceiptsSection
          activeEntry={activeEntry}
          isError={detailQuery.isError}
          isPending={detailQuery.isPending}
          isPriorPeriod={activeEntry.priorPeriodTransfer}
          isVoided={flags.isVoided}
          onEditReceipt={onEditReceipt}
          onRetry={() => {
            void detailQuery.refetch();
          }}
          onViewInUndeposited={onViewInUndeposited}
          receipts={receipts}
          receiptsTotalCents={receiptsTotalCents}
        />

        <DepositMetadataFields
          isVoided={flags.isVoided}
          memo={memo}
          onMemoChange={setMemo}
          onPayeeChange={setPayee}
          onReferenceChange={setReferenceNumber}
          payee={payee}
          referenceNumber={referenceNumber}
        />

        <DepositAuditMetadata entry={activeEntry} />
      </form>
    </Dialog>
  );
}

export function DepositDetailsDialog(props: DepositDetailsDialogProps) {
  if (!props.open) return null;
  return (
    <DepositDetailsForm
      entry={props.entry}
      key={props.entry.id}
      onClose={props.onClose}
      onEditReceipt={props.onEditReceipt}
      onViewInUndeposited={props.onViewInUndeposited}
    />
  );
}
