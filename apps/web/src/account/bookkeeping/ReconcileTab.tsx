import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SOURCE_TYPE_LABELS,
  type BookkeepingActiveReconciliation,
  type BookkeepingReconciliationOverviewResponse,
  type BookkeepingReconciliationSummary,
} from "@choir/contracts";
import { formatCents, formatCentsForInput, parseSignedMoneyToCents } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";

import {
  completeBookkeepingReconciliation,
  discardBookkeepingReconciliation,
  getBookkeepingReconciliationOverview,
  startBookkeepingReconciliation,
  undoLatestBookkeepingReconciliation,
  updateBookkeepingReconciliation,
} from "../../api/bookkeeping";
import { queryKeys } from "../../api/queryKeys";

export interface ReconcileTabProps {
  readonly canUndo?: boolean;
  readonly onGoToImport?: (() => void) | undefined;
  readonly onGoToRegister?: (() => void) | undefined;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function StartReconciliationPanel(props: {
  readonly isPending: boolean;
  readonly onError: (message: string) => void;
  readonly onGoToImport?: (() => void) | undefined;
  readonly onGoToRegister?: (() => void) | undefined;
  readonly onStart: (input: {
    readonly statementEndDate: string;
    readonly statementEndingBalanceCents: number;
  }) => void;
  readonly overview: BookkeepingReconciliationOverviewResponse;
}) {
  const { isPending, onError, onGoToImport, onGoToRegister, onStart, overview } = props;
  const [startDate, setStartDate] = useState("");
  const [startEndingBalance, setStartEndingBalance] = useState("");

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedDate = startDate.trim();
    if (!trimmedDate) {
      onError("Enter your bank statement ending date.");
      return;
    }
    const endingCents = parseSignedMoneyToCents(startEndingBalance);
    if (endingCents === null) {
      onError("Enter a valid statement ending balance (for example, 1250.00).");
      return;
    }
    onStart({ statementEndDate: trimmedDate, statementEndingBalanceCents: endingCents });
    setStartDate("");
    setStartEndingBalance("");
  };

  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Reconcile Bank account</h2>
        <p className="field-help">
          Do this once a month after your bank statement arrives. Enter the statement&apos;s ending
          date and balance, then check off matching entries until the difference is $0.00.
        </p>
        {onGoToImport || onGoToRegister ? (
          <p className="field-help">
            Haven&apos;t added this month&apos;s bank activity yet?{" "}
            {onGoToImport ? (
              <button className="inline-link-button" onClick={onGoToImport} type="button">
                Import a bank CSV
              </button>
            ) : null}
            {onGoToImport && onGoToRegister ? " or " : null}
            {onGoToRegister ? (
              <button className="inline-link-button" onClick={onGoToRegister} type="button">
                add entries in Transactions
              </button>
            ) : null}{" "}
            first.
          </p>
        ) : null}
      </div>

      <div className="bookkeeping-stats" aria-label="Reconciliation starting summary">
        <article
          className={
            overview.reconciledThroughDate
              ? "summary-card bookkeeping-kpi bookkeeping-kpi--balance"
              : "summary-card bookkeeping-kpi bookkeeping-kpi--warning"
          }
        >
          <span className="summary-card__label">Reconciled through</span>
          {overview.reconciledThroughDate ? (
            <strong>{overview.reconciledThroughDate}</strong>
          ) : (
            <strong className="bookkeeping-kpi__status">Not yet reconciled</strong>
          )}
        </article>
        <article className="summary-card bookkeeping-kpi">
          <span className="summary-card__label">Period starts</span>
          <strong>{overview.nextPeriodStartDate}</strong>
        </article>
        <article className="summary-card bookkeeping-kpi bookkeeping-kpi--balance">
          <span className="summary-card__label">Beginning balance</span>
          <strong>{formatCents(overview.nextOpeningBalanceCents)}</strong>
        </article>
      </div>

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="field">
          <span>Statement ending date</span>
          <input
            onChange={(event) => {
              setStartDate(event.target.value);
            }}
            required
            type="date"
            value={startDate}
          />
        </label>
        <label className="field">
          <span>Statement ending balance ($)</span>
          <input
            inputMode="decimal"
            onChange={(event) => {
              setStartEndingBalance(event.target.value);
            }}
            placeholder="0.00"
            required
            type="text"
            value={startEndingBalance}
          />
        </label>
        <div className="flex items-end">
          <button
            className="button button--primary button--control-height"
            disabled={isPending}
            type="submit"
          >
            {isPending ? "Starting…" : "Start reconciliation"}
          </button>
        </div>
      </form>
    </section>
  );
}

function ActiveReconciliationPanel(props: {
  readonly active: BookkeepingActiveReconciliation;
  readonly isCompleting: boolean;
  readonly isUpdating: boolean;
  readonly onComplete: () => void;
  readonly onDiscardClick: () => void;
  readonly onError: (message: string) => void;
  readonly onUpdate: (params: {
    readonly clearedEntryIds?: string[];
    readonly statementEndDate?: string;
    readonly statementEndingBalanceCents?: number;
  }) => void;
}) {
  const { active, isCompleting, isUpdating, onComplete, onDiscardClick, onError, onUpdate } = props;
  const [isEditingStatement, setIsEditingStatement] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editEndingBalance, setEditEndingBalance] = useState("");

  const handleUpdateStatement = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedDate = editDate.trim();
    if (!trimmedDate) {
      onError("Enter your bank statement ending date.");
      return;
    }
    const endingCents = parseSignedMoneyToCents(editEndingBalance);
    if (endingCents === null) {
      onError("Enter a valid statement ending balance.");
      return;
    }
    setIsEditingStatement(false);
    onUpdate({ statementEndDate: trimmedDate, statementEndingBalanceCents: endingCents });
  };

  const handleToggleEntry = (entryId: string) => {
    const currentSet = new Set(active.clearedEntryIds);
    if (currentSet.has(entryId)) {
      currentSet.delete(entryId);
    } else {
      currentSet.add(entryId);
    }
    onUpdate({ clearedEntryIds: [...currentSet] });
  };

  const handleSelectAll = (checked: boolean) => {
    onUpdate({ clearedEntryIds: checked ? active.candidates.map((c) => c.id) : [] });
  };

  const statusTone = active.isBalanced
    ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30"
    : "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30";

  return (
    <section className="panel">
      <div className="section-heading--actions">
        <div>
          <h2>In-progress reconciliation</h2>
          <p className="field-help">
            Period: {active.periodStartDate} through {active.statementEndDate}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="button button--secondary button--control-height"
            onClick={() => {
              setEditDate(active.statementEndDate);
              setEditEndingBalance(formatCentsForInput(active.statementEndingBalanceCents));
              setIsEditingStatement((prev) => !prev);
            }}
            type="button"
          >
            {isEditingStatement ? "Close edit" : "Edit statement"}
          </button>
          <button
            className="button button--danger button--control-height"
            onClick={onDiscardClick}
            type="button"
          >
            Discard draft
          </button>
          <button
            className="button button--primary button--control-height"
            disabled={!active.isBalanced || isCompleting || isUpdating}
            onClick={onComplete}
            type="button"
          >
            {isCompleting ? "Completing…" : "Complete reconciliation"}
          </button>
        </div>
      </div>

      {isEditingStatement ? (
        <form className="form-grid my-4" onSubmit={handleUpdateStatement}>
          <label className="field">
            <span>Statement ending date</span>
            <input
              onChange={(event) => {
                setEditDate(event.target.value);
              }}
              required
              type="date"
              value={editDate}
            />
          </label>
          <label className="field">
            <span>Statement ending balance ($)</span>
            <input
              inputMode="decimal"
              onChange={(event) => {
                setEditEndingBalance(event.target.value);
              }}
              required
              type="text"
              value={editEndingBalance}
            />
          </label>
          <div className="flex items-end">
            <button
              className="button button--secondary button--control-height"
              disabled={isUpdating}
              type="submit"
            >
              Save statement details
            </button>
          </div>
        </form>
      ) : null}

      <div className={`rounded-md border p-4 my-4 ${statusTone}`} role="status">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <span className="field-help block">Beginning balance</span>
            <strong>{formatCents(active.openingBalanceCents)}</strong>
          </div>
          <div>
            <span className="field-help block">Cleared net ({active.clearedCount})</span>
            <strong>{formatCents(active.clearedNetCents)}</strong>
          </div>
          <div>
            <span className="field-help block">Statement ending</span>
            <strong>{formatCents(active.statementEndingBalanceCents)}</strong>
          </div>
          <div>
            <span className="field-help block">Difference</span>
            <strong data-testid="reconciliation-difference">
              {formatCents(active.differenceCents)}
            </strong>
          </div>
        </div>

        {active.isBalanced ? (
          <p className="field-help mt-2">
            Balanced to the penny. Click Complete reconciliation to lock these entries and save a
            report snapshot.
          </p>
        ) : (
          <div className="mt-3">
            <p className="text-sm font-medium">
              Complete reconciliation is unlocked when the difference is exactly $0.00.
            </p>
            {active.discrepancyHints.length > 0 ? (
              <ul className="list-disc pl-5 mt-1 space-y-1 text-sm">
                {active.discrepancyHints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="field-help">
          Check each entry that appears on your bank statement. Imported lines are pre-checked.
        </p>
        <div className="flex gap-2">
          <button
            className="button button--secondary button--control-height"
            disabled={active.candidates.length === 0 || isUpdating}
            onClick={() => {
              handleSelectAll(true);
            }}
            type="button"
          >
            Check all
          </button>
          <button
            className="button button--secondary button--control-height"
            disabled={active.clearedCount === 0 || isUpdating}
            onClick={() => {
              handleSelectAll(false);
            }}
            type="button"
          >
            Clear all
          </button>
        </div>
      </div>

      {active.candidates.length === 0 ? (
        <p className="field-help">
          No unreconciled Bank entries are dated on or before {active.statementEndDate}.
        </p>
      ) : (
        <div className="data-table-container min-w-0">
          <table className="data-table min-w-0">
            <thead>
              <tr>
                <th scope="col">Cleared</th>
                <th scope="col">Date</th>
                <th scope="col">Payee</th>
                <th scope="col">Category / Source</th>
                <th scope="col" className="text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {active.candidates.map((candidate) => (
                <tr key={candidate.id}>
                  <td>
                    <label className="checkbox-row">
                      <input
                        aria-label={`Mark ${candidate.payee || "entry"} on ${candidate.entryDate} for ${formatCents(candidate.amountCents)} as cleared`}
                        checked={candidate.isCleared}
                        disabled={isUpdating}
                        onChange={() => {
                          handleToggleEntry(candidate.id);
                        }}
                        type="checkbox"
                      />
                      <span>{candidate.isImported ? "Imported" : ""}</span>
                    </label>
                  </td>
                  <td className="whitespace-nowrap">{candidate.entryDate}</td>
                  <td>
                    <div>{candidate.payee || "—"}</div>
                    {candidate.memo ? <div className="field-help">{candidate.memo}</div> : null}
                  </td>
                  <td>
                    {candidate.isSplit
                      ? "Split"
                      : (candidate.categoryName ?? SOURCE_TYPE_LABELS[candidate.sourceType])}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    {formatCents(candidate.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReconciliationHistoryPanel(props: {
  readonly canUndo: boolean;
  readonly history: readonly BookkeepingReconciliationSummary[];
  readonly onUndoClick: (item: BookkeepingReconciliationSummary) => void;
  readonly onViewSnapshot: (item: BookkeepingReconciliationSummary) => void;
}) {
  const { canUndo, history, onUndoClick, onViewSnapshot } = props;
  const latestCompletedId = history.find((item) => item.status === "completed")?.id ?? null;

  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Reconciliation history</h2>
        <p className="field-help">
          Completed periods lock date, amount, and account. Categories, payee, and memo stay
          editable.
        </p>
      </div>

      {history.length === 0 ? (
        <p className="field-help">No completed reconciliations yet.</p>
      ) : (
        <div className="data-table-container min-w-0">
          <table className="data-table min-w-0">
            <thead>
              <tr>
                <th scope="col">Statement end</th>
                <th scope="col">Status</th>
                <th scope="col">Entries</th>
                <th scope="col" className="text-right">
                  Ending balance
                </th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => {
                const isLatestCompleted =
                  item.status === "completed" && item.id === latestCompletedId;
                return (
                  <tr key={item.id}>
                    <td className="whitespace-nowrap">{item.statementEndDate}</td>
                    <td>{item.status === "completed" ? "Completed" : "Undone"}</td>
                    <td>{item.clearedCount}</td>
                    <td className="text-right whitespace-nowrap">
                      {formatCents(item.statementEndingBalanceCents)}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {item.snapshot ? (
                          <button
                            className="button button--secondary button--control-height"
                            onClick={() => {
                              onViewSnapshot(item);
                            }}
                            type="button"
                          >
                            View snapshot
                          </button>
                        ) : null}
                        {canUndo && isLatestCompleted ? (
                          <button
                            className="button button--danger button--control-height"
                            onClick={() => {
                              onUndoClick(item);
                            }}
                            type="button"
                          >
                            Undo latest
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReconciliationSnapshotDialog(props: {
  readonly item: BookkeepingReconciliationSummary | null;
  readonly onClose: () => void;
}) {
  const { item, onClose } = props;
  const snapshot = item?.snapshot ?? null;

  return (
    <Dialog
      className="dialog--reconciliation-snapshot"
      footer={
        <>
          <button
            className="button button--secondary"
            onClick={() => {
              window.print();
            }}
            type="button"
          >
            Print
          </button>
          <DialogClose asChild>
            <button className="button button--primary" type="button">
              Close
            </button>
          </DialogClose>
        </>
      }
      onClose={onClose}
      open={item !== null}
      title={item ? `Reconciliation report — ${item.statementEndDate}` : "Reconciliation report"}
    >
      {snapshot ? (
        <div className="form-stack">
          <div className="reconciliation-snapshot__summary grid grid-cols-2 sm:grid-cols-[minmax(0,1.45fr)_repeat(3,minmax(0,1fr))] gap-3 text-sm">
            <div>
              <span className="field-help block">Period</span>
              <strong className="whitespace-nowrap">
                {snapshot.periodStartDate} – {snapshot.statementEndDate}
              </strong>
            </div>
            <div>
              <span className="field-help block">Beginning balance</span>
              <strong className="tabular-nums">{formatCents(snapshot.openingBalanceCents)}</strong>
            </div>
            <div>
              <span className="field-help block">Cleared net</span>
              <strong className="tabular-nums">{formatCents(snapshot.clearedNetCents)}</strong>
            </div>
            <div>
              <span className="field-help block">Ending balance</span>
              <strong className="tabular-nums">
                {formatCents(snapshot.statementEndingBalanceCents)}
              </strong>
            </div>
          </div>
          <div className="data-table-container min-w-0">
            <table className="data-table min-w-0">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Payee</th>
                  <th scope="col">Category / Source</th>
                  <th scope="col" className="text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {snapshot.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap tabular-nums">{entry.entryDate}</td>
                    <td>{entry.payee || "—"}</td>
                    <td>{entry.categoryName ?? SOURCE_TYPE_LABELS[entry.sourceType]}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">
                      {formatCents(entry.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

export function ReconcileTab({ canUndo = false, onGoToImport, onGoToRegister }: ReconcileTabProps) {
  const queryClient = useQueryClient();
  const [localError, setLocalError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [confirmUndoTarget, setConfirmUndoTarget] =
    useState<BookkeepingReconciliationSummary | null>(null);
  const [viewingSnapshot, setViewingSnapshot] = useState<BookkeepingReconciliationSummary | null>(
    null,
  );

  const overviewQuery = useQuery({
    queryFn: getBookkeepingReconciliationOverview,
    queryKey: queryKeys.organization.bookkeepingReconciliations,
  });

  const invalidateBookkeeping = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingReconciliations,
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingSettings,
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.organization.bookkeepingStatus,
      }),
      queryClient.invalidateQueries({
        queryKey: ["organization", "bookkeeping", "register"],
      }),
    ]);
  };

  const startMutation = useMutation({
    mutationFn: (input: {
      readonly statementEndDate: string;
      readonly statementEndingBalanceCents: number;
    }) => startBookkeepingReconciliation(input),
    onSuccess: (overview) => {
      setLocalError(null);
      setStatusMessage(
        "Reconciliation started. Imported bank statement lines are pre-checked as cleared.",
      );
      queryClient.setQueryData(queryKeys.organization.bookkeepingReconciliations, overview);
    },
    onError: (err) => {
      setLocalError(errorMessage(err, "Unable to start reconciliation."));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (params: {
      readonly clearedEntryIds?: string[];
      readonly id: string;
      readonly statementEndDate?: string;
      readonly statementEndingBalanceCents?: number;
    }) =>
      updateBookkeepingReconciliation(params.id, {
        ...(params.clearedEntryIds !== undefined
          ? { clearedEntryIds: params.clearedEntryIds }
          : {}),
        ...(params.statementEndDate !== undefined
          ? { statementEndDate: params.statementEndDate }
          : {}),
        ...(params.statementEndingBalanceCents !== undefined
          ? { statementEndingBalanceCents: params.statementEndingBalanceCents }
          : {}),
      }),
    onSuccess: (overview) => {
      setLocalError(null);
      queryClient.setQueryData(queryKeys.organization.bookkeepingReconciliations, overview);
    },
    onError: (err) => {
      setLocalError(errorMessage(err, "Unable to update reconciliation."));
    },
  });

  const completeMutation = useMutation({
    mutationFn: (id: string) => completeBookkeepingReconciliation(id),
    onSuccess: async (result) => {
      setLocalError(null);
      setStatusMessage(
        result.completedReminderTaskId
          ? "Reconciliation complete. Entries are locked and your Bookkeeping review reminder has been marked complete."
          : "Reconciliation complete. Cleared entries are now locked.",
      );
      await invalidateBookkeeping();
    },
    onError: (err) => {
      setLocalError(errorMessage(err, "Unable to complete reconciliation."));
    },
  });

  const discardMutation = useMutation({
    mutationFn: (id: string) => discardBookkeepingReconciliation(id),
    onSuccess: async () => {
      setLocalError(null);
      setConfirmDiscardOpen(false);
      setStatusMessage("In-progress reconciliation discarded. No entries were locked.");
      await invalidateBookkeeping();
    },
    onError: (err) => {
      setConfirmDiscardOpen(false);
      setLocalError(errorMessage(err, "Unable to discard reconciliation."));
    },
  });

  const undoMutation = useMutation({
    mutationFn: (id: string) => undoLatestBookkeepingReconciliation(id),
    onSuccess: async (result) => {
      setLocalError(null);
      setConfirmUndoTarget(null);
      setStatusMessage(
        `Reconciliation undone. ${String(result.unlockedEntryCount)} ${result.unlockedEntryCount === 1 ? "entry is" : "entries are"} now unlocked.`,
      );
      await invalidateBookkeeping();
    },
    onError: (err) => {
      setConfirmUndoTarget(null);
      setLocalError(errorMessage(err, "Unable to undo reconciliation."));
    },
  });

  if (overviewQuery.isPending) {
    return (
      <section className="panel" aria-busy="true">
        <p className="field-help">Loading bank reconciliation…</p>
      </section>
    );
  }

  if (overviewQuery.isError) {
    return (
      <section className="panel" role="alert">
        <p className="field-error">
          {errorMessage(overviewQuery.error, "Unable to load bank reconciliation.")}
        </p>
      </section>
    );
  }

  const overview = overviewQuery.data;
  const active = overview.active;

  return (
    <div className="form-stack">
      {statusMessage ? (
        <section className="panel" role="status">
          <p className="field-help">{statusMessage}</p>
        </section>
      ) : null}

      {localError ? (
        <section className="panel" role="alert">
          <p className="field-error">{localError}</p>
        </section>
      ) : null}

      {active ? (
        <ActiveReconciliationPanel
          active={active}
          isCompleting={completeMutation.isPending}
          isUpdating={updateMutation.isPending}
          onComplete={() => {
            completeMutation.mutate(active.id);
          }}
          onDiscardClick={() => {
            setConfirmDiscardOpen(true);
          }}
          onError={setLocalError}
          onUpdate={(params) => {
            updateMutation.mutate({ ...params, id: active.id });
          }}
        />
      ) : (
        <StartReconciliationPanel
          isPending={startMutation.isPending}
          onError={setLocalError}
          onGoToImport={onGoToImport}
          onGoToRegister={onGoToRegister}
          onStart={(input) => {
            setLocalError(null);
            setStatusMessage(null);
            startMutation.mutate(input);
          }}
          overview={overview}
        />
      )}

      <ReconciliationHistoryPanel
        canUndo={canUndo}
        history={overview.history}
        onUndoClick={setConfirmUndoTarget}
        onViewSnapshot={setViewingSnapshot}
      />

      <Dialog
        footer={
          <>
            <DialogClose asChild>
              <button className="button button--secondary" type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--danger"
              disabled={discardMutation.isPending}
              onClick={() => {
                if (active) discardMutation.mutate(active.id);
              }}
              type="button"
            >
              {discardMutation.isPending ? "Discarding…" : "Discard reconciliation"}
            </button>
          </>
        }
        onClose={() => {
          setConfirmDiscardOpen(false);
        }}
        open={confirmDiscardOpen}
        title="Discard in-progress reconciliation?"
      >
        <p className="field-help">
          Your checked items for this draft will be cleared. No ledger entries will be changed or
          locked.
        </p>
      </Dialog>

      <Dialog
        footer={
          <>
            <DialogClose asChild>
              <button className="button button--secondary" type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--danger"
              disabled={undoMutation.isPending}
              onClick={() => {
                if (confirmUndoTarget) undoMutation.mutate(confirmUndoTarget.id);
              }}
              type="button"
            >
              {undoMutation.isPending ? "Undoing…" : "Undo reconciliation"}
            </button>
          </>
        }
        onClose={() => {
          setConfirmUndoTarget(null);
        }}
        open={confirmUndoTarget !== null}
        title="Undo latest completed reconciliation?"
      >
        <p className="field-help">
          This will unlock all {confirmUndoTarget?.clearedCount ?? 0} entries from the{" "}
          {confirmUndoTarget?.statementEndDate} reconciliation and record the change in Audit
          History.
        </p>
      </Dialog>

      <ReconciliationSnapshotDialog
        item={viewingSnapshot}
        onClose={() => {
          setViewingSnapshot(null);
        }}
      />
    </div>
  );
}
