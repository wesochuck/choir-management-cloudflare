import {
  ACCOUNT_LABELS,
  SOURCE_TYPE_LABELS,
  type BookkeepingAccount,
  type BookkeepingCategory,
  type BookkeepingEventOption,
  type BookkeepingLedgerEntry,
  type BookkeepingOpenReceipt,
  type BookkeepingRegisterRow,
  type BookkeepingStatusSummary,
} from "@choir/contracts";
import { formatCents } from "@choir/domain";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";

import {
  getBookkeepingRegister,
  getBookkeepingStatus,
  listBookkeepingCategories,
  listBookkeepingEvents,
  listOpenUndepositedReceipts,
} from "../../api/bookkeeping";
import { queryKeys } from "../../api/queryKeys";
import { DepositDetailsDialog } from "./DepositDetailsDialog";
import { EntryDrawer } from "./EntryDrawer";
import { bookkeepingSourceLink } from "./sourceLinks";
import { RecordDepositDialog, RecordStripePayoutDialog } from "./TransferDialogs";

const ACCOUNTS: readonly BookkeepingAccount[] = ["bank", "stripe_balance", "undeposited_funds"];

const ACCOUNT_DESCRIPTIONS: Readonly<Record<BookkeepingAccount, string>> = {
  bank: "Primary checking register for expenses, income, deposits, and Stripe payouts.",
  stripe_balance: "Online ticket, donation, and dues payments awaiting payout to Bank.",
  undeposited_funds:
    "Checks and cash received in person, grouped into deposits when taken to Bank.",
};

function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10);
}

function AttentionNotices({ status }: { readonly status: BookkeepingStatusSummary }) {
  const hasUnmatched = status.unmatchedImportLineCount > 0;
  const hasStale = status.staleReceiptCount > 0;
  if (!hasUnmatched && !hasStale) return null;

  return (
    <div aria-label="Bookkeeping attention notices" className="notice notice--info" role="status">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {hasUnmatched ? (
          <span>
            Unmatched import lines:{" "}
            <strong className="tabular-nums">{String(status.unmatchedImportLineCount)}</strong>
          </span>
        ) : null}
        {hasStale ? (
          <span>
            {String(status.staleReceiptCount)} check/cash{" "}
            {status.staleReceiptCount === 1 ? "receipt is" : "receipts are"} older than 60 days (
            <span className="tabular-nums">{formatCents(status.staleReceiptTotalCents)}</span>{" "}
            waiting to deposit).
          </span>
        ) : null}
      </div>
    </div>
  );
}

function AccountSwitcherCards(props: {
  readonly activeAccount: BookkeepingAccount;
  readonly activeBalanceCents: number | null;
  readonly activeReconciledThroughDate: string | null;
  readonly onSelect: (account: BookkeepingAccount) => void;
  readonly status: BookkeepingStatusSummary | undefined;
}) {
  const { activeAccount, activeBalanceCents, activeReconciledThroughDate, onSelect, status } =
    props;

  const reconciledDate = status?.reconciledThroughDate ?? activeReconciledThroughDate;
  const openCount = status?.openReceiptCount ?? 0;

  const balanceFor = (item: BookkeepingAccount): number => {
    if (status) {
      if (item === "bank") return status.bankBalanceCents;
      if (item === "stripe_balance") return status.expectedStripeBalanceCents;
      return status.undepositedFundsBalanceCents;
    }
    return item === activeAccount ? (activeBalanceCents ?? 0) : 0;
  };

  const metaFor = (item: BookkeepingAccount): string => {
    if (item === "bank") {
      return reconciledDate ? `Reconciled through ${reconciledDate}` : "Not reconciled yet";
    }
    if (item === "stripe_balance") {
      return "Awaiting payout to bank";
    }
    return openCount === 0
      ? "All checks & cash deposited"
      : `${String(openCount)} ${openCount === 1 ? "receipt" : "receipts"} waiting to deposit`;
  };

  return (
    <div aria-label="Money accounts" className="account-cards" role="tablist">
      {ACCOUNTS.map((item) => {
        const isActive = activeAccount === item;
        return (
          <button
            aria-selected={isActive}
            className={isActive ? "account-card is-active" : "account-card"}
            key={item}
            onClick={() => {
              onSelect(item);
            }}
            role="tab"
            type="button"
          >
            <span className="account-card__name">{ACCOUNT_LABELS[item]}</span>
            <strong className="account-card__balance">{formatCents(balanceFor(item))}</strong>
            <span className="account-card__meta">{metaFor(item)}</span>
          </button>
        );
      })}
    </div>
  );
}

function RegisterPagination(props: {
  readonly ariaLabel?: string;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
}) {
  const pageCount = Math.max(1, Math.ceil(props.totalItems / props.pageSize));
  const currentPage = Math.min(Math.max(1, props.page), pageCount);
  const startIndex = (currentPage - 1) * props.pageSize;
  const visibleCount = Math.min(props.pageSize, Math.max(0, props.totalItems - startIndex));
  return (
    <nav aria-label={props.ariaLabel ?? "Pagination"} className="data-table-pagination">
      <label className="data-table-pagination__size">
        Items per page:{" "}
        <select
          aria-label="Items per page"
          onChange={(event) => {
            props.onPageSizeChange(Number(event.target.value));
          }}
          value={String(props.pageSize)}
        >
          {REGISTER_PAGE_SIZE_OPTIONS.map((option) => (
            <option key={option} value={String(option)}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <span aria-live="polite" className="data-table-pagination__range">
        {startIndex + 1}–{startIndex + visibleCount} of {props.totalItems} items
      </span>
      <div className="data-table-pagination__controls">
        <label className="data-table-pagination__page">
          <select
            aria-label="Page number"
            onChange={(event) => {
              props.onPageChange(Number(event.target.value));
            }}
            value={String(currentPage)}
          >
            {Array.from({ length: pageCount }, (_, index) => (
              <option key={index + 1} value={String(index + 1)}>
                {index + 1}
              </option>
            ))}
          </select>{" "}
          of {pageCount} pages
        </label>
        <button
          aria-label="Previous page"
          className="data-table-pagination__button"
          disabled={currentPage === 1}
          onClick={() => {
            props.onPageChange(currentPage - 1);
          }}
          type="button"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="M10 3 5 8l5 5" />
          </svg>
        </button>
        <button
          aria-label="Next page"
          className="data-table-pagination__button"
          disabled={currentPage === pageCount}
          onClick={() => {
            props.onPageChange(currentPage + 1);
          }}
          type="button"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="m6 3 5 5-5 5" />
          </svg>
        </button>
      </div>
    </nav>
  );
}

function OpenReceiptsSection(props: {
  readonly entryById: ReadonlyMap<string, BookkeepingLedgerEntry>;
  readonly isPending: boolean;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly page: number;
  readonly pageSize: number;
  readonly receipts: readonly BookkeepingOpenReceipt[];
}) {
  if (props.isPending) {
    return (
      <div className="register-open-receipts">
        <p className="field-help">Loading open receipts…</p>
      </div>
    );
  }
  if (props.receipts.length === 0) return null;

  const pageCount = Math.max(1, Math.ceil(props.receipts.length / props.pageSize));
  const currentPage = Math.min(Math.max(1, props.page), pageCount);
  const startIndex = (currentPage - 1) * props.pageSize;
  const visibleReceipts = props.receipts.slice(startIndex, startIndex + props.pageSize);

  return (
    <div className="register-open-receipts">
      <h3>Open receipts waiting for deposit ({String(props.receipts.length)})</h3>
      <div className="data-table-container" style={{ minWidth: 0 }}>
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
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleReceipts.map((receipt) => {
              const entry = props.entryById.get(receipt.id);
              return (
                <tr
                  className={entry ? "cursor-pointer" : undefined}
                  key={receipt.id}
                  onClick={
                    entry
                      ? (event) => {
                          if (shouldOpenRowOnClick(event)) {
                            props.onEdit(entry);
                          }
                        }
                      : undefined
                  }
                >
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
                  <td className="text-right whitespace-nowrap">
                    {entry ? (
                      <button
                        className="button button--secondary button--control-height"
                        onClick={() => {
                          props.onEdit(entry);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <RegisterPagination
          ariaLabel="Open receipts pagination"
          onPageChange={props.onPageChange}
          onPageSizeChange={props.onPageSizeChange}
          page={currentPage}
          pageSize={props.pageSize}
          totalItems={props.receipts.length}
        />
      </div>
    </div>
  );
}

function entryCategoryLabel(entry: BookkeepingLedgerEntry): string {
  if (entry.entryKind === "transfer" || entry.entryKind === "deposit") return "Transfer";
  if (entry.isSplit) return `Split (${String(entry.splits?.length ?? 0)} categories)`;
  return entry.categoryName ?? "Uncategorized";
}

function entryAssignmentLabel(entry: BookkeepingLedgerEntry): string | null {
  if (entry.eventTitle) return `Event: ${entry.eventTitle}`;
  if (entry.seriesName) return `Series: ${entry.seriesName}`;
  return null;
}

function shouldOpenRowOnClick(event: { readonly target: EventTarget | null }): boolean {
  const target = event.target;
  if (target instanceof Element && target.closest("a, button, input, select, textarea")) {
    return false;
  }
  const selection = window.getSelection();
  if (selection && selection.toString().trim().length > 0) {
    return false;
  }
  return true;
}

function SourceBadge({ entry }: { readonly entry: BookkeepingLedgerEntry }) {
  const href = bookkeepingSourceLink(entry)?.href ?? null;
  if (href) {
    return (
      <a className="badge underline" href={href}>
        {SOURCE_TYPE_LABELS[entry.sourceType]}
      </a>
    );
  }
  return <span className="badge">{SOURCE_TYPE_LABELS[entry.sourceType]}</span>;
}

function RegisterAmountPill({ amountCents }: { readonly amountCents: number }) {
  if (amountCents === 0) {
    return <span className="tabular-nums">{formatCents(0)}</span>;
  }
  const isIncome = amountCents > 0;
  const formatted = isIncome
    ? `+${formatCents(amountCents)}`
    : `−${formatCents(Math.abs(amountCents))}`;
  return (
    <span
      className={
        isIncome
          ? "register-amount-pill register-amount-pill--income"
          : "register-amount-pill register-amount-pill--expense"
      }
    >
      <svg
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        viewBox="0 0 12 12"
      >
        {isIncome ? <path d="M6 9.5V2.5M3 5.5l3-3 3 3" /> : <path d="M6 2.5v7M3 6.5l3 3 3-3" />}
      </svg>
      <span>{formatted}</span>
      <span className="sr-only">{isIncome ? " (income)" : " (expense)"}</span>
    </span>
  );
}

function formatDepositSubtitle(entry: BookkeepingLedgerEntry): string | null {
  if (entry.sourceType !== "deposit") return null;
  if (entry.priorPeriodTransfer) {
    return "Prior-period deposit · no linked receipts";
  }
  const count = entry.depositReceiptCount;
  if (count === undefined || count === 0) return null;
  const countLabel = `${String(count)} ${count === 1 ? "receipt" : "receipts"}`;
  const categories = entry.depositCategories ?? [];
  if (categories.length === 0) return countLabel;
  const summary =
    categories.length <= 2
      ? categories.join(", ")
      : `${categories.slice(0, 2).join(", ")} +${String(categories.length - 2)} more`;
  return `${countLabel} · ${summary}`;
}

function RegisterEntryRow(props: {
  readonly entry: BookkeepingLedgerEntry;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly runningBalanceCents: number;
}) {
  const { entry } = props;
  const isDeposit = entry.sourceType === "deposit";
  const depositSubtitle = formatDepositSubtitle(entry);
  return (
    <tr
      className={
        entry.status === "voided" ? "cursor-pointer opacity-60 line-through" : "cursor-pointer"
      }
      onClick={(event) => {
        if (shouldOpenRowOnClick(event)) {
          props.onEdit(entry);
        }
      }}
    >
      <td className="tabular-nums whitespace-nowrap">{entry.entryDate}</td>
      <td>
        <div>
          {entry.payee || entry.memo || "—"}
          {entry.referenceNumber ? (
            <span className="ml-2 text-xs text-[var(--color-text-muted)]">
              #{entry.referenceNumber}
            </span>
          ) : null}
        </div>
        {depositSubtitle ? (
          <div className="text-xs text-[var(--color-text-muted)]">{depositSubtitle}</div>
        ) : null}
        {entry.memo && entry.payee ? (
          <div className="text-xs text-[var(--color-text-muted)]">{entry.memo}</div>
        ) : null}
        {(() => {
          const assignment = entryAssignmentLabel(entry);
          return assignment ? (
            <div className="text-xs text-[var(--color-text-muted)]">{assignment}</div>
          ) : null;
        })()}
      </td>
      <td>{entryCategoryLabel(entry)}</td>
      <td>
        <SourceBadge entry={entry} />
        {entry.priorPeriodTransfer ? <span className="badge ml-1">Prior period</span> : null}
        {entry.reconciliationId ? <span className="badge ml-1">Reconciled</span> : null}
      </td>
      <td className="text-right whitespace-nowrap">
        <RegisterAmountPill amountCents={entry.amountCents} />
      </td>
      <td className="text-right tabular-nums whitespace-nowrap">
        {formatCents(props.runningBalanceCents)}
      </td>
      <td className="text-right whitespace-nowrap">
        <button
          className="button button--secondary button--control-height"
          onClick={() => {
            props.onEdit(entry);
          }}
          type="button"
        >
          {isDeposit ? "Details" : "Edit"}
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
        <td className="text-right whitespace-nowrap">
          <RegisterAmountPill amountCents={row.totalAmountCents} />
        </td>
        <td className="text-right tabular-nums whitespace-nowrap">
          {formatCents(row.runningBalanceCents)}
        </td>
        <td />
      </tr>
      {props.expanded
        ? row.entries.map((entry) => {
            const href = bookkeepingSourceLink(entry)?.href ?? null;
            return (
              <tr
                className="cursor-pointer"
                key={entry.id}
                onClick={(event) => {
                  if (shouldOpenRowOnClick(event)) {
                    props.onEdit(entry);
                  }
                }}
              >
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
                <td className="text-right whitespace-nowrap">
                  <RegisterAmountPill amountCents={entry.amountCents} />
                </td>
                <td />
                <td className="text-right">
                  <button
                    className="button button--secondary button--control-height"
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

const REGISTER_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

function RegisterTableContent(props: {
  readonly account: BookkeepingAccount;
  readonly expandedGroups: ReadonlySet<string>;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly onToggleGroup: (groupId: string) => void;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly BookkeepingRegisterRow[];
}) {
  if (props.isPending) {
    return <p className="field-help">Loading register…</p>;
  }
  if (props.isError) {
    return (
      <div className="notice notice--error" role="alert">
        Unable to load register entries.
      </div>
    );
  }
  if (props.rows.length === 0) {
    const emptyCopy =
      props.account === "stripe_balance"
        ? "Online ticket, donation, and dues payments will appear here automatically once received."
        : props.account === "undeposited_funds"
          ? "Checks and cash received in person will appear here until you record a bank deposit."
          : "Add an expense or other income entry, or import a bank statement to get started.";
    return (
      <div className="section-heading">
        <h3>No entries yet</h3>
        <p className="field-help">{emptyCopy}</p>
      </div>
    );
  }
  const pageCount = Math.max(1, Math.ceil(props.rows.length / props.pageSize));
  const currentPage = Math.min(Math.max(1, props.page), pageCount);
  const startIndex = (currentPage - 1) * props.pageSize;
  const visibleRows = props.rows.slice(startIndex, startIndex + props.pageSize);
  const showPagination = props.rows.length > 0;
  return (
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
          {visibleRows.map((row) =>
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
                runningBalanceCents={row.runningBalanceCents}
              />
            ),
          )}
        </tbody>
      </table>
      {showPagination ? (
        <RegisterPagination
          onPageChange={props.onPageChange}
          onPageSizeChange={props.onPageSizeChange}
          page={currentPage}
          pageSize={props.pageSize}
          totalItems={props.rows.length}
        />
      ) : null}
    </div>
  );
}

function RegisterHeaderActions(props: {
  readonly account: BookkeepingAccount;
  readonly onAddExpense: () => void;
  readonly onAddIncome: () => void;
  readonly onRecordDeposit: () => void;
  readonly onRecordPayout: () => void;
}) {
  if (props.account === "bank") {
    return (
      <>
        <button
          className="button button--secondary button--control-height"
          onClick={props.onAddIncome}
          type="button"
        >
          Add other income
        </button>
        <button
          className="button button--primary button--control-height"
          onClick={props.onAddExpense}
          type="button"
        >
          Add expense
        </button>
      </>
    );
  }
  if (props.account === "stripe_balance") {
    return (
      <button
        className="button button--primary button--control-height"
        onClick={props.onRecordPayout}
        type="button"
      >
        Stripe payout to bank
      </button>
    );
  }
  return (
    <>
      <button
        className="button button--secondary button--control-height"
        onClick={props.onAddIncome}
        type="button"
      >
        Add other income
      </button>
      <button
        className="button button--primary button--control-height"
        onClick={props.onRecordDeposit}
        type="button"
      >
        Record deposit
      </button>
    </>
  );
}

function collectEntriesById(
  rows: readonly BookkeepingRegisterRow[],
): ReadonlyMap<string, BookkeepingLedgerEntry> {
  const byId = new Map<string, BookkeepingLedgerEntry>();
  for (const row of rows) {
    if (row.rowType === "entry") {
      byId.set(row.entry.id, row.entry);
    } else {
      for (const entry of row.entries) {
        byId.set(entry.id, entry);
      }
    }
  }
  return byId;
}

function filterOpenReceipts(
  receipts: readonly BookkeepingOpenReceipt[],
  rawSearch: string,
): readonly BookkeepingOpenReceipt[] {
  const query = rawSearch.trim().toLowerCase();
  if (!query) return receipts;
  return receipts.filter((receipt) => {
    const sourceLabel = SOURCE_TYPE_LABELS[receipt.sourceType].toLowerCase();
    return (
      receipt.payee.toLowerCase().includes(query) ||
      receipt.memo.toLowerCase().includes(query) ||
      sourceLabel.includes(query)
    );
  });
}

function entrySearchText(entry: BookkeepingLedgerEntry): string {
  return [
    entry.payee,
    entry.memo,
    entry.referenceNumber ?? "",
    entry.eventTitle ?? "",
    entry.seriesName ?? "",
    entry.categoryName ?? "",
    SOURCE_TYPE_LABELS[entry.sourceType],
    ...(entry.splits?.flatMap((s) => [
      s.categoryName,
      s.memo,
      s.eventTitle ?? "",
      s.seriesName ?? "",
    ]) ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

function summarizeFilteredGroup(
  row: Extract<BookkeepingRegisterRow, { readonly rowType: "group" }>,
  entries: Extract<BookkeepingRegisterRow, { readonly rowType: "entry" }>["entry"][],
): BookkeepingRegisterRow {
  const totalAmountCents = entries.reduce((sum, entry) => sum + entry.amountCents, 0);
  if (entries.length === 1 && entries[0]) {
    const entry = entries[0];
    return {
      entry,
      id: entry.id,
      rowType: "entry",
      runningBalanceCents: row.runningBalanceCents,
    };
  }
  return {
    ...row,
    count: entries.length,
    entries,
    label: `${String(entries.length)} ${row.sourceType} entries`,
    totalAmountCents,
  };
}

function filterRegisterRowsBySearch(
  rows: readonly BookkeepingRegisterRow[],
  search: string,
  searchIndex: ReadonlyMap<string, string>,
): readonly BookkeepingRegisterRow[] {
  const query = search.trim().toLowerCase();
  if (!query) return rows;
  const filtered: BookkeepingRegisterRow[] = [];
  for (const row of rows) {
    if (row.rowType === "entry") {
      const hay = searchIndex.get(row.id) ?? entrySearchText(row.entry);
      if (hay.includes(query)) {
        filtered.push(row);
      }
    } else {
      const groupHay = searchIndex.get(row.id) ?? "";
      if (groupHay.includes(query)) {
        filtered.push(row);
        continue;
      }
      const matchingEntries = row.entries.filter((entry) => entrySearchText(entry).includes(query));
      if (matchingEntries.length > 0) {
        filtered.push(summarizeFilteredGroup(row, matchingEntries));
      }
    }
  }
  return filtered;
}

function filterRowsExcludingIds(
  rows: readonly BookkeepingRegisterRow[],
  excludedIds: ReadonlySet<string>,
): readonly BookkeepingRegisterRow[] {
  if (excludedIds.size === 0) return rows;
  const filtered: BookkeepingRegisterRow[] = [];
  for (const row of rows) {
    if (row.rowType === "entry") {
      if (!excludedIds.has(row.entry.id)) {
        filtered.push(row);
      }
    } else {
      const remainingEntries = row.entries.filter((entry) => !excludedIds.has(entry.id));
      if (remainingEntries.length === row.entries.length) {
        filtered.push(row);
      } else if (remainingEntries.length > 0) {
        filtered.push(summarizeFilteredGroup(row, remainingEntries));
      }
    }
  }
  return filtered;
}

function collectPayeeSuggestions(
  rows: readonly BookkeepingRegisterRow[],
  openReceipts: readonly BookkeepingOpenReceipt[],
): string[] {
  const byKey = new Map<string, string>();
  const addName = (raw: string | null | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, trimmed);
  };
  for (const row of rows) {
    if (row.rowType === "entry") {
      addName(row.entry.payee);
    } else {
      for (const entry of row.entries) addName(entry.payee);
    }
  }
  for (const receipt of openReceipts) addName(receipt.payee);
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

interface DepositFilterState {
  readonly amountCents: number;
  readonly entry: BookkeepingLedgerEntry;
  readonly entryDate: string;
  readonly payee: string;
  readonly transferGroupId: string;
}

function filterRowsByDepositId(
  rows: readonly BookkeepingRegisterRow[],
  transferGroupId: string,
): readonly BookkeepingRegisterRow[] {
  const filtered: BookkeepingRegisterRow[] = [];
  for (const row of rows) {
    if (row.rowType === "entry") {
      if (
        row.entry.depositId === transferGroupId ||
        row.entry.transferGroupId === transferGroupId
      ) {
        filtered.push(row);
      }
    } else {
      const matchingEntries = row.entries.filter(
        (entry) => entry.depositId === transferGroupId || entry.transferGroupId === transferGroupId,
      );
      if (matchingEntries.length > 0) {
        filtered.push(summarizeFilteredGroup(row, matchingEntries));
      }
    }
  }
  return filtered;
}

function RegisterDialogs(props: {
  readonly account: BookkeepingAccount;
  readonly backToDeposit: {
    readonly label: string;
    readonly onBack: () => void;
  } | null;
  readonly categories: readonly BookkeepingCategory[];
  readonly depositDialogEntry: BookkeepingLedgerEntry | null;
  readonly depositOpen: boolean;
  readonly drawerState: {
    readonly entry?: BookkeepingLedgerEntry | null;
    readonly mode: "create_expense" | "create_income" | "edit";
  } | null;
  readonly events: readonly BookkeepingEventOption[];
  readonly eventsError: boolean;
  readonly eventsLoading: boolean;
  readonly expectedStripeBalanceCents: number | null;
  readonly onCloseDeposit: () => void;
  readonly onCloseDepositDetails: () => void;
  readonly onCloseDrawer: () => void;
  readonly onClosePayout: () => void;
  readonly onEditReceiptFromDeposit: (
    receipt: BookkeepingLedgerEntry,
    depositEntry: BookkeepingLedgerEntry,
  ) => void;
  readonly onRetryEvents: () => void;
  readonly onSavedDrawer: () => void;
  readonly onViewInUndeposited: (depositEntry: BookkeepingLedgerEntry) => void;
  readonly payeeSuggestions: readonly string[];
  readonly payoutOpen: boolean;
}) {
  const defaultDate = todayDateOnly();
  return (
    <>
      {props.drawerState ? (
        <EntryDrawer
          account={props.drawerState.entry?.account ?? props.account}
          backToDeposit={props.backToDeposit}
          categories={props.categories}
          defaultDate={defaultDate}
          editingEntry={props.drawerState.entry ?? null}
          events={props.events}
          eventsError={props.eventsError}
          eventsLoading={props.eventsLoading}
          mode={props.drawerState.mode}
          onClose={props.onCloseDrawer}
          onRetryEvents={props.onRetryEvents}
          onSaved={props.onSavedDrawer}
          open
          payeeSuggestions={props.payeeSuggestions}
        />
      ) : null}

      {props.depositDialogEntry ? (
        <DepositDetailsDialog
          entry={props.depositDialogEntry}
          onClose={props.onCloseDepositDetails}
          onEditReceipt={props.onEditReceiptFromDeposit}
          onViewInUndeposited={props.onViewInUndeposited}
          open
        />
      ) : null}

      <RecordDepositDialog
        defaultDate={defaultDate}
        onClose={props.onCloseDeposit}
        open={props.depositOpen}
      />

      <RecordStripePayoutDialog
        defaultDate={defaultDate}
        expectedStripeBalanceCents={props.expectedStripeBalanceCents}
        onClose={props.onClosePayout}
        open={props.payoutOpen}
      />
    </>
  );
}

function useRegisterQueries(account: BookkeepingAccount, includeVoided: boolean) {
  const registerQuery = useQuery({
    queryFn: () =>
      getBookkeepingRegister({
        account,
        includeVoided,
      }),
    queryKey: queryKeys.organization.bookkeepingRegister(account, "", includeVoided),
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

  const eventsQuery = useQuery({
    queryFn: listBookkeepingEvents,
    queryKey: queryKeys.organization.bookkeepingEvents,
  });

  const rows = useMemo(() => registerQuery.data?.rows ?? [], [registerQuery.data?.rows]);
  const openReceipts = useMemo(
    () => openReceiptsQuery.data?.receipts ?? [],
    [openReceiptsQuery.data?.receipts],
  );
  const payeeSuggestions = useMemo(
    () => collectPayeeSuggestions(rows, openReceipts),
    [rows, openReceipts],
  );

  return {
    categories: categoriesQuery.data ?? [],
    endingBalanceCents: registerQuery.data?.endingBalanceCents ?? null,
    events: eventsQuery.data ?? [],
    eventsError: eventsQuery.isError,
    eventsLoading: eventsQuery.isPending,
    expectedStripeBalanceCents: statusQuery.data?.expectedStripeBalanceCents ?? null,
    isError: registerQuery.isError,
    isPending: registerQuery.isPending,
    openReceipts,
    openReceiptsError: account === "undeposited_funds" && openReceiptsQuery.isError,
    waitingForReceipts: account === "undeposited_funds" && !openReceiptsQuery.isSuccess,
    retryOpenReceipts: () => {
      void openReceiptsQuery.refetch();
    },
    openReceiptsPending: openReceiptsQuery.isPending,
    payeeSuggestions,
    reconciledThroughDate: registerQuery.data?.reconciledThroughDate ?? null,
    retryEvents: () => {
      void eventsQuery.refetch();
    },
    rows,
    status: statusQuery.data,
  };
}

function DepositFilterBanner(props: {
  readonly filter: DepositFilterState;
  readonly onBackToBank: () => void;
  readonly onClear: () => void;
  readonly onOpenDeposit: () => void;
}) {
  return (
    <div
      aria-label="Deposit filter"
      className="notice notice--info deposit-filter-banner"
      role="status"
    >
      <span>
        Showing <strong>{props.filter.payee}</strong> ({props.filter.entryDate} ·{" "}
        <span className="tabular-nums">{formatCents(Math.abs(props.filter.amountCents))}</span>)
      </span>
      <div className="deposit-filter-banner__actions">
        <button
          className="button button--secondary button--control-height"
          onClick={props.onOpenDeposit}
          type="button"
        >
          Open deposit
        </button>
        <button
          className="button button--secondary button--control-height"
          onClick={props.onBackToBank}
          type="button"
        >
          Back to Bank
        </button>
        <button
          className="button button--primary button--control-height"
          onClick={props.onClear}
          type="button"
        >
          Clear filter
        </button>
      </div>
    </div>
  );
}

function buildDepositBackLink(
  returnToDepositEntry: BookkeepingLedgerEntry | null,
  onBack: () => void,
) {
  if (!returnToDepositEntry) return null;
  const label = `${returnToDepositEntry.payee || "Bank deposit"} (${formatCents(Math.abs(returnToDepositEntry.amountCents))})`;
  return { label, onBack };
}

function RegisterOpenReceiptsOrError(props: {
  readonly entryById: ReadonlyMap<string, BookkeepingLedgerEntry>;
  readonly error: boolean;
  readonly isUndeposited: boolean;
  readonly onEdit: (entry: BookkeepingLedgerEntry) => void;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly onRetry: () => void;
  readonly page: number;
  readonly pageSize: number;
  readonly pending: boolean;
  readonly receipts: readonly BookkeepingOpenReceipt[];
}) {
  if (!props.isUndeposited) return null;
  if (props.error) {
    return (
      <div role="alert" className="notice notice--error">
        Could not load open receipts.{" "}
        <button type="button" className="button button--secondary" onClick={props.onRetry}>
          Retry open receipts
        </button>
      </div>
    );
  }
  return (
    <OpenReceiptsSection
      entryById={props.entryById}
      isPending={props.pending}
      onEdit={props.onEdit}
      onPageChange={props.onPageChange}
      onPageSizeChange={props.onPageSizeChange}
      page={props.page}
      pageSize={props.pageSize}
      receipts={props.receipts}
    />
  );
}

function shouldShowRegisterTable(params: {
  readonly hasActiveDepositFilter: boolean;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly isUndeposited: boolean;
  readonly ledgerRowCount: number;
  readonly visibleOpenReceiptCount: number;
  readonly waitingForReceipts: boolean;
}): boolean {
  if (!params.hasActiveDepositFilter && params.waitingForReceipts) return false;
  return (
    !params.isUndeposited ||
    params.hasActiveDepositFilter ||
    params.isPending ||
    params.isError ||
    params.ledgerRowCount > 0 ||
    params.visibleOpenReceiptCount === 0
  );
}

function shouldShowLedgerHeading(
  isUndeposited: boolean,
  visibleOpenReceiptCount: number,
  ledgerRowCount: number,
): boolean {
  return isUndeposited && visibleOpenReceiptCount > 0 && ledgerRowCount > 0;
}

export function RegisterTab() {
  const [account, setAccount] = useState<BookkeepingAccount>("bank");
  const [search, setSearch] = useState("");
  const [includeVoided, setIncludeVoided] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [openReceiptsPage, setOpenReceiptsPage] = useState(1);
  const [openReceiptsPageSize, setOpenReceiptsPageSize] = useState(25);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [depositOpen, setDepositOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [depositDialogEntry, setDepositDialogEntry] = useState<BookkeepingLedgerEntry | null>(null);
  const [returnToDepositEntry, setReturnToDepositEntry] = useState<BookkeepingLedgerEntry | null>(
    null,
  );
  const [depositFilter, setDepositFilter] = useState<DepositFilterState | null>(null);
  const [drawerState, setDrawerState] = useState<{
    readonly entry?: BookkeepingLedgerEntry | null;
    readonly mode: "create_expense" | "create_income" | "edit";
  } | null>(null);

  const data = useRegisterQueries(account, includeVoided);
  const isUndeposited = account === "undeposited_funds";
  const hasActiveDepositFilter = isUndeposited && depositFilter !== null;

  const entryById = useMemo(() => collectEntriesById(data.rows), [data.rows]);
  const registerSearchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of data.rows) {
      if (row.rowType === "entry") {
        map.set(row.id, entrySearchText(row.entry));
      } else {
        map.set(row.id, `${row.label} ${SOURCE_TYPE_LABELS[row.sourceType]}`.toLowerCase());
      }
    }
    return map;
  }, [data.rows]);
  const openReceiptIds = useMemo(
    () => (isUndeposited ? new Set(data.openReceipts.map((r) => r.id)) : new Set<string>()),
    [data.openReceipts, isUndeposited],
  );
  const visibleOpenReceipts = useMemo(
    () =>
      isUndeposited && !hasActiveDepositFilter ? filterOpenReceipts(data.openReceipts, search) : [],
    [data.openReceipts, hasActiveDepositFilter, isUndeposited, search],
  );
  const ledgerRows = useMemo(() => {
    const baseRows = hasActiveDepositFilter
      ? filterRowsByDepositId(data.rows, depositFilter.transferGroupId)
      : isUndeposited
        ? filterRowsExcludingIds(data.rows, openReceiptIds)
        : data.rows;
    return filterRegisterRowsBySearch(baseRows, search, registerSearchIndex);
  }, [
    data.rows,
    depositFilter,
    hasActiveDepositFilter,
    isUndeposited,
    openReceiptIds,
    registerSearchIndex,
    search,
  ]);
  const showRegisterTable = shouldShowRegisterTable({
    hasActiveDepositFilter,
    isError: data.isError,
    isPending: data.isPending,
    isUndeposited,
    ledgerRowCount: ledgerRows.length,
    visibleOpenReceiptCount: visibleOpenReceipts.length,
    waitingForReceipts: data.waitingForReceipts,
  });

  const openEntryOrDeposit = (entry: BookkeepingLedgerEntry) => {
    if (entry.sourceType === "deposit") {
      setDepositDialogEntry(entry);
      return;
    }
    setReturnToDepositEntry(null);
    setDrawerState({ entry, mode: "edit" });
  };

  const reopenParentDeposit = () => {
    if (!returnToDepositEntry) {
      setDrawerState(null);
      return;
    }
    const target = returnToDepositEntry;
    setDrawerState(null);
    setReturnToDepositEntry(null);
    setDepositDialogEntry(target);
  };

  const backToDeposit = buildDepositBackLink(returnToDepositEntry, reopenParentDeposit);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <div className="form-stack">
      <AccountSwitcherCards
        activeAccount={account}
        activeBalanceCents={data.endingBalanceCents}
        activeReconciledThroughDate={data.reconciledThroughDate}
        onSelect={(nextAccount) => {
          setAccount(nextAccount);
          setDepositFilter(null);
          setPage(1);
          setOpenReceiptsPage(1);
        }}
        status={data.status}
      />

      {data.status ? <AttentionNotices status={data.status} /> : null}

      {hasActiveDepositFilter ? (
        <DepositFilterBanner
          filter={depositFilter}
          onBackToBank={() => {
            setDepositFilter(null);
            setAccount("bank");
            setPage(1);
          }}
          onClear={() => {
            setDepositFilter(null);
            setPage(1);
          }}
          onOpenDeposit={() => {
            setDepositDialogEntry(depositFilter.entry);
          }}
        />
      ) : null}

      <section className="panel" style={{ minWidth: 0 }}>
        <div className="register-panel__header">
          <div className="register-panel__title">
            <h2>{ACCOUNT_LABELS[account]}</h2>
            <p className="field-help">{ACCOUNT_DESCRIPTIONS[account]}</p>
          </div>

          <div className="register-panel__actions">
            <RegisterHeaderActions
              account={account}
              onAddExpense={() => {
                setReturnToDepositEntry(null);
                setDrawerState({ mode: "create_expense" });
              }}
              onAddIncome={() => {
                setReturnToDepositEntry(null);
                setDrawerState({ mode: "create_income" });
              }}
              onRecordDeposit={() => {
                setDepositOpen(true);
              }}
              onRecordPayout={() => {
                setPayoutOpen(true);
              }}
            />
          </div>
        </div>

        <div className="register-filter-row">
          <label className="field register-filter-row__search">
            <span className="sr-only">Search register</span>
            <input
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
                setOpenReceiptsPage(1);
              }}
              placeholder="Search payee, memo, or category…"
              type="search"
              value={search}
            />
          </label>
          <label className="checkbox-row" style={{ height: "var(--control-height)" }}>
            <input
              checked={includeVoided}
              onChange={(event) => {
                setIncludeVoided(event.target.checked);
                setPage(1);
              }}
              type="checkbox"
            />
            <span>Show voided</span>
          </label>
        </div>

        <RegisterOpenReceiptsOrError
          entryById={entryById}
          error={data.openReceiptsError}
          isUndeposited={isUndeposited && !hasActiveDepositFilter}
          onEdit={openEntryOrDeposit}
          onPageChange={setOpenReceiptsPage}
          onPageSizeChange={(nextPageSize) => {
            setOpenReceiptsPageSize(nextPageSize);
            setOpenReceiptsPage(1);
          }}
          onRetry={data.retryOpenReceipts}
          page={openReceiptsPage}
          pageSize={openReceiptsPageSize}
          pending={data.openReceiptsPending}
          receipts={visibleOpenReceipts}
        />

        {showRegisterTable ? (
          <div className="register-ledger-section">
            {shouldShowLedgerHeading(
              isUndeposited,
              visibleOpenReceipts.length,
              ledgerRows.length,
            ) ? (
              <h3 className="register-ledger-heading">Deposit &amp; transfer history</h3>
            ) : null}
            <RegisterTableContent
              account={account}
              expandedGroups={expandedGroups}
              isError={data.isError}
              isPending={data.isPending}
              onEdit={openEntryOrDeposit}
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize);
                setPage(1);
              }}
              onToggleGroup={toggleGroup}
              page={page}
              pageSize={pageSize}
              rows={ledgerRows}
            />
          </div>
        ) : null}
      </section>

      <RegisterDialogs
        account={account}
        backToDeposit={backToDeposit}
        categories={data.categories}
        depositDialogEntry={depositDialogEntry}
        depositOpen={depositOpen}
        drawerState={drawerState}
        events={data.events}
        eventsError={data.eventsError}
        eventsLoading={data.eventsLoading}
        expectedStripeBalanceCents={data.expectedStripeBalanceCents}
        onCloseDeposit={() => {
          setDepositOpen(false);
        }}
        onCloseDepositDetails={() => {
          setDepositDialogEntry(null);
        }}
        onCloseDrawer={() => {
          setDrawerState(null);
          setReturnToDepositEntry(null);
        }}
        onClosePayout={() => {
          setPayoutOpen(false);
        }}
        onEditReceiptFromDeposit={(receipt, depositEntry) => {
          setReturnToDepositEntry(depositEntry);
          setDepositDialogEntry(null);
          setDrawerState({ entry: receipt, mode: "edit" });
        }}
        onRetryEvents={data.retryEvents}
        onSavedDrawer={() => {
          if (returnToDepositEntry) {
            reopenParentDeposit();
          } else {
            setDrawerState(null);
          }
        }}
        onViewInUndeposited={(depositEntry) => {
          if (!depositEntry.transferGroupId) return;
          setDepositDialogEntry(null);
          setAccount("undeposited_funds");
          setSearch("");
          setPage(1);
          setDepositFilter({
            amountCents: depositEntry.amountCents,
            entry: depositEntry,
            entryDate: depositEntry.entryDate,
            payee: depositEntry.payee || "Bank deposit",
            transferGroupId: depositEntry.transferGroupId,
          });
        }}
        payeeSuggestions={data.payeeSuggestions}
        payoutOpen={payoutOpen}
      />
    </div>
  );
}
