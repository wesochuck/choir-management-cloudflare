import { ACCOUNT_LABELS, SOURCE_TYPE_LABELS, type BookkeepingLedgerEntry } from "@choir/contracts";

import { escapeCsvField, withCsvExportTimestamp } from "../csvRows";
import { formatCentsForInput } from "./money";

export const BOOKKEEPING_LEDGER_CSV_HEADERS = [
  "Entry ID",
  "Date",
  "Account",
  "Type",
  "Reference",
  "Amount",
  "Category",
  "Event",
  "Payee",
  "Memo",
  "Split Line",
  "Source",
  "Status",
  "Reconciled",
] as const;

const FORMULA_PREFIX_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * Neutralizes spreadsheet formula injection (CSV injection) on untrusted text fields
 * while leaving valid numeric amounts untouched.
 */
export function neutralizeCsvFormula(value: string): string {
  if (value.length === 0) return value;
  const first = value.charAt(0);
  if (FORMULA_PREFIX_CHARS.has(first)) {
    return `'${value}`;
  }
  return value;
}

function safeTextField(value: string): string {
  return escapeCsvField(value);
}

/**
 * Formats a validated integer-cent amount as a plain decimal CSV field so spreadsheets
 * can sum the Amount column directly while never containing untrusted formula characters.
 */
function numericAmountField(cents: number): string {
  return `"${formatCentsForInput(cents)}"`;
}

const ENTRY_TYPE_LABELS: Readonly<Record<BookkeepingLedgerEntry["entryKind"], string>> = {
  deposit: "Deposit",
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
};

function renderEntryRows(entry: BookkeepingLedgerEntry): string[] {
  const accountLabel = ACCOUNT_LABELS[entry.account];
  const sourceLabel = SOURCE_TYPE_LABELS[entry.sourceType];
  const reconciledLabel = entry.reconciliationId ? "Yes" : "No";
  const statusLabel = entry.status === "active" ? "Active" : "Voided";
  const typeLabel = ENTRY_TYPE_LABELS[entry.entryKind];

  const referenceLabel = entry.referenceNumber ?? "";
  const entryEventLabel = entry.eventTitle ?? entry.seriesName ?? "";

  if (entry.isSplit && entry.splits && entry.splits.length > 0) {
    const splitCount = entry.splits.length;
    return entry.splits.map((split, i) => {
      const memo = split.memo.trim() || entry.memo;
      const splitEventLabel = split.eventTitle ?? split.seriesName ?? entryEventLabel;
      return [
        escapeCsvField(entry.id),
        escapeCsvField(entry.entryDate),
        safeTextField(accountLabel),
        safeTextField(typeLabel),
        safeTextField(referenceLabel),
        numericAmountField(split.amountCents),
        safeTextField(split.categoryName),
        safeTextField(splitEventLabel),
        safeTextField(entry.payee),
        safeTextField(memo),
        escapeCsvField(`${String(i + 1)} of ${String(splitCount)}`),
        safeTextField(sourceLabel),
        safeTextField(statusLabel),
        escapeCsvField(reconciledLabel),
      ].join(",");
    });
  }

  return [
    [
      escapeCsvField(entry.id),
      escapeCsvField(entry.entryDate),
      safeTextField(accountLabel),
      safeTextField(typeLabel),
      safeTextField(referenceLabel),
      numericAmountField(entry.amountCents),
      safeTextField(entry.categoryName ?? ""),
      safeTextField(entryEventLabel),
      safeTextField(entry.payee),
      safeTextField(entry.memo),
      escapeCsvField(""),
      safeTextField(sourceLabel),
      safeTextField(statusLabel),
      escapeCsvField(reconciledLabel),
    ].join(","),
  ];
}

/**
 * Renders Bookkeeping Ledger Entries to RFC 4180 CSV.
 * Split entries expand into one row per split line sharing the parent `Entry ID`
 * so summing the `Amount` column equals the exact net ledger total with zero double-counting.
 */
export function renderBookkeepingLedgerCsv(
  entries: readonly BookkeepingLedgerEntry[],
  options?: {
    readonly createdAt?: Date;
    readonly timezone?: string;
  },
): string {
  const rows: string[] = [BOOKKEEPING_LEDGER_CSV_HEADERS.map(escapeCsvField).join(",")];
  for (const entry of entries) {
    rows.push(...renderEntryRows(entry));
  }

  const csv = rows.join("\r\n");
  if (options?.createdAt && options.timezone) {
    return withCsvExportTimestamp(csv, options.createdAt, options.timezone);
  }
  return csv;
}
