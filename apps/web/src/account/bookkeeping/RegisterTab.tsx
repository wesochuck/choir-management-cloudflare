import {
  ACCOUNT_LABELS,
  SOURCE_TYPE_LABELS,
  type BookkeepingAccount,
  type BookkeepingLedgerEntry,
  type BookkeepingOpenReceipt,
  type BookkeepingRegisterRow,
  type BookkeepingStatusSummary,
} from "@choir/contracts";
import { formatCents } from "@choir/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import {
  getBookkeepingRegister,
  getBookkeepingStatus,
  listBookkeepingCategories,
  listOpenUndepositedReceipts,
  undoBookkeepingDeposit,
} from "../../api/bookkeeping";
import { AuthApiError } from "../../api/client";
import { queryKeys } from "../../api/queryKeys";
import { EntryDrawer } from "./EntryDrawer";
import { RecordDepositDialog, RecordStripePayoutDialog } from "./TransferDialogs";

const ACCOUNTS: readonly BookkeepingAccount[] = ["bank", "stripe_balance", "undeposited_funds"];

function sourceHref(entry: BookkeepingLedgerEntry): string | null {
  if (!entry.sourceId) return null;
  if (entry.sourceType === "donation") return "/admin/donations";
  if (entry.sourceType === "ticket" || entry.sourceType === "bundle") return "/admin/ticketing";
  if (entry.sourceType === "dues") return "/admin/seasons";
  return null;
}

function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10);
}

function StatusSummaryBanner({ status }: { readonly status: BookkeepingStatusSummary }) {
  return (
    <section aria-label="Bookkeeping status summary" className="panel">
      <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Reconciled through:{" "}
            <strong>{status.reconciledThroughDate ?? "Not reconciled yet"}</strong>
          </span>
          <span>
            Expected Stripe Balance:{" "}
            <strong className="tabular-nums">
              {formatCents(status.expectedStripeBalanceCents)}
            </strong>
          </span>
          <span>
            Unmatched import lines:{" "}
            <strong className="tabular-nums">{String(status.unmatchedImportLineCount)}</strong>
          </span>
        </div>
        {status.staleReceiptCount > 0 ? (
          <div className="notice notice--info" role="status">
            {String(status.staleReceiptCount)} check/cash{" "}
            {status.staleReceiptCount === 1 ? "receipt is" : "receipts are"} older than 60 days (
            <span className="tabular-nums">{formatCents(status.staleReceiptTotalCents)}</span>{" "}
            waiting to deposit).
          </div>
        ) : null}
      </div>
    </section>
  );
}

function OpenReceiptsPanel(props: {
  readonly isPending: boolean;
  readonly onOpenDeposit: () => void;
  readonly receipts: readonly BookkeepingOpenReceipt[];
}) {
  return (
    <section className="panel" style={{ minWidth: 0 }}>
      <div className="section-heading--actions">
        <div>
          <h2>Checks &amp; cash to deposit</h2>
          <p className="field-help">Open receipts waiting to be grouped into a bank deposit.</p>
        </div>
        <button
          className="button button--primary button--control-height"
          onClick={props.onOpenDeposit}
          type="button"
        >
          Record deposit
        </button>
      </div>
      {props.isPending ? (
        <p className="field-help mt-3">Loading open receipts…</p>
      ) : props.receipts.length === 0 ? (
        <p className="field-help mt-3">All checks and cash have been deposited.</p>
      ) : (
        <div className="data-table-container mt-3" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0, width: "100%" }}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Received from</th>
                <th scope="col">Source</th>
                <th scope="col">Age</th>
                <th className="text-right" scope="col">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {props.receipts.map((receipt) => (
                <tr key={receipt.id}>
                  <td className="tabular-nums whitespace-nowrap">{receipt.entryDate}</td>
                  <td>
                    <div>{receipt.payee || receipt.memo || "—"}</div>
                    {receipt.memo && receipt.payee ? (
                      <div className="text-xs text-[var(--color-text-muted)]">{receipt.memo}</div>
                    ) : null}
                  </td>
                  <td>
                    <span className="badge">{SOURCE_TYPE_LABELS[receipt.sourceType]}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    {receipt.isStaleOver60Days ? (
                      <span className="badge">{String(receipt.ageDays)} days old</span>
                    ) : (
                      `${String(receipt.ageDays)} days`
                    )}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    {formatCents(receipt.amountCents)}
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

function entryCategoryLabel(entry: BookkeepingLedgerEntry): string {
  if (entry.entryKind === "transfer" || entry.entryKind === "deposit") return "Transfer";
  if (entry.isSplit) return `Split (${String(entry.splits?.length ?? 0)} categories)`;
  return entry.categoryName ?? "Uncategorized";
}

function RegisterEntryRow(props: {
  readonly entry: BookkeepingLedgerEntry;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onUndoDeposit: (transferGroupId: string) => void;
  readonly runningBalanceCents: number;
  readonly undoPending: boolean;
}) {
  const { entry } = props;
  const href = sourceHref(entry);
  const canUndoDeposit =
    entry.sourceType === "deposit" &&
    entry.transferGroupId !== null &&
    entry.status === "active" &&
    entry.reconciliationId === null;
  return (
    <tr className={entry.status === "voided" ? "opacity-60 line-through" : undefined}>
      <td className="tabular-nums whitespace-nowrap">{entry.entryDate}</td>
      <td>
        <div>{entry.payee || entry.memo || "—"}</div>
        {entry.memo && entry.payee ? (
          <div className="text-xs text-[var(--color-text-muted)]">{entry.memo}</div>
        ) : null}
      </td>
      <td>{entryCategoryLabel(entry)}</td>
      <td>
        {href ? (
          <a className="badge underline" href={href}>
            {SOURCE_TYPE_LABELS[entry.sourceType]}
          </a>
        ) : (
          <span className="badge">{SOURCE_TYPE_LABELS[entry.sourceType]}</span>
        )}
        {entry.priorPeriodTransfer ? <span className="badge ml-1">Prior period</span> : null}
        {entry.reconciliationId ? <span className="badge ml-1">Reconciled</span> : null}
      </td>
      <td className="text-right tabular-nums whitespace-nowrap">
        {formatCents(entry.amountCents)}
      </td>
      <td className="text-right tabular-nums whitespace-nowrap">
        {formatCents(props.runningBalanceCents)}
      </td>
      <td className="text-right whitespace-nowrap">
        {canUndoDeposit ? (
          <button
            className="button button--danger button--ghost button--control-height mr-1"
            disabled={props.undoPending}
            onClick={() => {
              if (entry.transferGroupId) props.onUndoDeposit(entry.transferGroupId);
            }}
            type="button"
          >
            Undo deposit
          </button>
        ) : null}
        <button
          className="button button--ghost button--control-height"
          onClick={() => {
            props.onEdit(entry);
          }}
          type="button"
        >
          Edit
        </button>
      </td>
    </tr>
  );
}

function RegisterGroupRow(props: {
  readonly expanded: boolean;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onToggle: (groupId: string) => void;
  readonly row: Extract<BookkeepingRegisterRow, { readonly rowType: "group" }>;
}) {
  const { row } = props;
  return (
    <Fragment>
      <tr className="bg-[var(--color-surface-subtle)]">
        <td className="tabular-nums whitespace-nowrap">{row.entryDate}</td>
        <td>
          <button
            aria-expanded={props.expanded}
            className="font-medium underline"
            onClick={() => {
              props.onToggle(row.id);
            }}
            type="button"
          >
            {props.expanded ? "Hide" : "Show"} {row.label}
          </button>
        </td>
        <td>Multiple / {SOURCE_TYPE_LABELS[row.sourceType]}</td>
        <td>
          <span className="badge">{SOURCE_TYPE_LABELS[row.sourceType]}</span>
        </td>
        <td className="text-right tabular-nums whitespace-nowrap">
          {formatCents(row.totalAmountCents)}
        </td>
        <td className="text-right tabular-nums whitespace-nowrap">
          {formatCents(row.runningBalanceCents)}
        </td>
        <td />
      </tr>
      {props.expanded
        ? row.entries.map((entry) => {
            const href = sourceHref(entry);
            return (
              <tr key={entry.id}>
                <td className="pl-6 tabular-nums whitespace-nowrap text-sm">{entry.entryDate}</td>
                <td className="pl-6 text-sm">
                  <div>{entry.payee || entry.memo || "—"}</div>
                  {entry.memo && entry.payee ? (
                    <div className="text-xs text-[var(--color-text-muted)]">{entry.memo}</div>
                  ) : null}
                </td>
                <td className="text-sm">{entry.categoryName ?? "Uncategorized"}</td>
                <td>
                  {href ? (
                    <a className="badge underline" href={href}>
                      {SOURCE_TYPE_LABELS[entry.sourceType]}
                    </a>
                  ) : (
                    <span className="badge">{SOURCE_TYPE_LABELS[entry.sourceType]}</span>
                  )}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap text-sm">
                  {formatCents(entry.amountCents)}
                </td>
                <td />
                <td className="text-right">
                  <button
                    className="button button--ghost button--control-height"
                    onClick={() => {
                      props.onEdit(entry);
                    }}
                    type="button"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            );
          })
        : null}
    </Fragment>
  );
}

function RegisterTableCard(props: {
  readonly expandedGroups: ReadonlySet<string>;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onToggleGroup: (groupId: string) => void;
  readonly onUndoDeposit: (transferGroupId: string) => void;
  readonly rows: readonly BookkeepingRegisterRow[];
  readonly undoPending: boolean;
}) {
  return (
    <section className="panel" style={{ minWidth: 0 }}>
      {props.isPending ? (
        <p className="field-help">Loading register…</p>
      ) : props.isError ? (
        <div className="notice notice--error" role="alert">
          Unable to load register entries.
        </div>
      ) : props.rows.length === 0 ? (
        <div className="section-heading">
          <h2>No entries yet</h2>
          <p className="field-help">
            Add an expense or other income entry, or enable online payments to record sales
            automatically.
          </p>
        </div>
      ) : (
        <div className="data-table-container" style={{ minWidth: 0 }}>
          <table className="data-table" style={{ minWidth: 0, width: "100%" }}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Payee / Description</th>
                <th scope="col">Category</th>
                <th scope="col">Source</th>
                <th className="text-right" scope="col">
                  Amount
                </th>
                <th className="text-right" scope="col">
                  Balance
                </th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {props.rows.map((row) =>
                row.rowType === "group" ? (
                  <RegisterGroupRow
                    expanded={props.expandedGroups.has(row.id)}
                    key={row.id}
                    onEdit={props.onEdit}
                    onToggle={props.onToggleGroup}
                    row={row}
                  />
                ) : (
                  <RegisterEntryRow
                    entry={row.entry}
                    key={row.id}
                    onEdit={props.onEdit}
                    onUndoDeposit={props.onUndoDeposit}
                    runningBalanceCents={row.runningBalanceCents}
                    undoPending={props.undoPending}
                  />
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RegisterBalanceSummary({
  account,
  endingBalanceCents,
  reconciledThroughDate,
}: {
  readonly account: BookkeepingAccount;
  readonly endingBalanceCents: number;
  readonly reconciledThroughDate: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm">
      <span>
        Balance: <strong className="tabular-nums">{formatCents(endingBalanceCents)}</strong>
      </span>
      {account === "bank" && reconciledThroughDate ? (
        <span className="text-[var(--color-text-muted)]">
          Reconciled through {reconciledThroughDate}
        </span>
      ) : null}
    </div>
  );
}

export function RegisterTab() {
  const queryClient = useQueryClient();
  const [account, setAccount] = useState<BookkeepingAccount>("bank");
  const [search, setSearch] = useState("");
  const [includeVoided, setIncludeVoided] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [drawerState, setDrawerState] = useState<{
    readonly entry?: BookkeepingLedgerEntry | null;
    readonly mode: "create_expense" | "create_income" | "edit";
  } | null>(null);

  const registerQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: () =>
      getBookkeepingRegister({
        account,
        includeVoided,
        ...(search.trim() ? { search: search.trim() } : {}),
      }),
    queryKey: queryKeys.organization.bookkeepingRegister(account, search.trim(), includeVoided),
  });

  const statusQuery = useQuery({
    queryFn: getBookkeepingStatus,
    queryKey: queryKeys.organization.bookkeepingStatus,
  });

  const openReceiptsQuery = useQuery({
    enabled: account === "undeposited_funds",
    queryFn: listOpenUndepositedReceipts,
    queryKey: queryKeys.organization.bookkeepingOpenReceipts,
  });

  const categoriesQuery = useQuery({
    queryFn: listBookkeepingCategories,
    queryKey: queryKeys.organization.bookkeepingCategories,
  });

  const undoDepositMutation = useMutation({
    mutationFn: (transferGroupId: string) => undoBookkeepingDeposit(transferGroupId),
    onError: (error: unknown) => {
      setActionError(
        error instanceof AuthApiError || error instanceof Error
          ? error.message
          : "Unable to undo deposit.",
      );
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organization", "bookkeeping", "register"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingStatus }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.bookkeepingOpenReceipts }),
      ]);
    },
  });

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const rows: readonly BookkeepingRegisterRow[] = registerQuery.data?.rows ?? [];
  const categories = categoriesQuery.data ?? [];
  const status = statusQuery.data;
  const openReceipts = openReceiptsQuery.data?.receipts ?? [];

  return (
    <div className="form-stack">
      {status ? <StatusSummaryBanner status={status} /> : null}

      {actionError ? (
        <div className="notice notice--error" role="alert">
          {actionError}
        </div>
      ) : null}

      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div aria-label="Money accounts" className="ticketing-tabs" role="tablist">
            {ACCOUNTS.map((item) => (
              <button
                aria-selected={account === item}
                className={
                  account === item
                    ? "ticketing-tabs__tab ticketing-tabs__tab--active"
                    : "ticketing-tabs__tab"
                }
                key={item}
                onClick={() => {
                  setAccount(item);
                }}
                role="tab"
                type="button"
              >
                {ACCOUNT_LABELS[item]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              className="button button--ghost button--control-height"
              onClick={() => {
                setDepositOpen(true);
              }}
              type="button"
            >
              Record deposit
            </button>
            <button
              className="button button--ghost button--control-height"
              onClick={() => {
                setPayoutOpen(true);
              }}
              type="button"
            >
              Stripe payout to bank
            </button>
            <button
              className="button button--ghost button--control-height"
              onClick={() => {
                setDrawerState({ mode: "create_income" });
              }}
              type="button"
            >
              Add other income
            </button>
            <button
              className="button button--primary button--control-height"
              onClick={() => {
                setDrawerState({ mode: "create_expense" });
              }}
              type="button"
            >
              Add expense
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="field" style={{ width: "auto" }}>
              <span className="sr-only">Search register</span>
              <input
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
                placeholder="Search payee, memo, or category…"
                style={{ minWidth: "15rem", width: "auto" }}
                type="search"
                value={search}
              />
            </label>
            <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
              <input
                checked={includeVoided}
                onChange={(event) => {
                  setIncludeVoided(event.target.checked);
                }}
                type="checkbox"
              />
              <span>Show voided</span>
            </label>
          </div>

          {registerQuery.data ? (
            <RegisterBalanceSummary
              account={account}
              endingBalanceCents={registerQuery.data.endingBalanceCents}
              reconciledThroughDate={registerQuery.data.reconciledThroughDate}
            />
          ) : null}
        </div>
      </section>

      {account === "undeposited_funds" ? (
        <OpenReceiptsPanel
          isPending={openReceiptsQuery.isPending}
          onOpenDeposit={() => {
            setDepositOpen(true);
          }}
          receipts={openReceipts}
        />
      ) : null}

      <RegisterTableCard
        expandedGroups={expandedGroups}
        isError={registerQuery.isError}
        isPending={registerQuery.isPending}
        onEdit={(entry) => {
          setDrawerState({ entry, mode: "edit" });
        }}
        onToggleGroup={toggleGroup}
        onUndoDeposit={(transferGroupId) => {
          undoDepositMutation.mutate(transferGroupId);
        }}
        rows={rows}
        undoPending={undoDepositMutation.isPending}
      />

      {drawerState ? (
        <EntryDrawer
          account={account}
          categories={categories}
          defaultDate={todayDateOnly()}
          editingEntry={drawerState.entry ?? null}
          mode={drawerState.mode}
          onClose={() => {
            setDrawerState(null);
          }}
          open
        />
      ) : null}

      <RecordDepositDialog
        defaultDate={todayDateOnly()}
        onClose={() => {
          setDepositOpen(false);
        }}
        open={depositOpen}
      />

      <RecordStripePayoutDialog
        defaultDate={todayDateOnly()}
        expectedStripeBalanceCents={status?.expectedStripeBalanceCents ?? null}
        onClose={() => {
          setPayoutOpen(false);
        }}
        open={payoutOpen}
      />
    </div>
  );
}
