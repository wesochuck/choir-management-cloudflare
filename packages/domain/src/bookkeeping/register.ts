import {
  SOURCE_TYPE_LABELS,
  type BookkeepingAccount,
  type BookkeepingLedgerEntry,
  type BookkeepingRegisterRow,
  type BookkeepingSourceType,
} from "@choir/contracts";

const GROUPABLE_SOURCE_TYPES: ReadonlySet<BookkeepingSourceType> = new Set([
  "ticket",
  "bundle",
  "donation",
  "dues",
  "dispute",
]);

function compareChronological(a: BookkeepingLedgerEntry, b: BookkeepingLedgerEntry): number {
  if (a.entryDate !== b.entryDate) {
    return a.entryDate < b.entryDate ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function groupLabel(sourceType: BookkeepingSourceType, count: number): string {
  const countText = String(count);
  const base = SOURCE_TYPE_LABELS[sourceType];
  if (sourceType === "ticket") return `${countText} ticket sales`;
  if (sourceType === "bundle") return `${countText} ticket bundles`;
  if (sourceType === "donation") return `${countText} donations`;
  if (sourceType === "dues") return `${countText} dues payments`;
  if (sourceType === "dispute") return `${countText} dispute entries`;
  return `${countText} ${base.toLowerCase()} entries`;
}

function buildGroupRow(
  key: string,
  account: BookkeepingAccount,
  bucket: readonly BookkeepingLedgerEntry[],
  balanceByEntryId: ReadonlyMap<string, number>,
  fallbackBalance: number,
): BookkeepingRegisterRow {
  const first = bucket[0];
  const last = bucket.at(-1);
  if (!first) {
    throw new Error("Cannot build group row from empty bucket.");
  }
  return {
    account,
    count: bucket.length,
    entries: [...bucket],
    entryDate: first.entryDate,
    id: `group:${key}`,
    label: groupLabel(first.sourceType, bucket.length),
    rowType: "group",
    runningBalanceCents: last
      ? (balanceByEntryId.get(last.id) ?? fallbackBalance)
      : fallbackBalance,
    sourceType: first.sourceType,
    totalAmountCents: bucket.reduce((sum, item) => sum + item.amountCents, 0),
  };
}

/**
 * Computes running balances chronologically from `openingBalanceCents`, groups
 * active Derived Entries by `(entryDate, sourceType, account)` when 2+ entries
 * share a bucket, and returns rows ordered newest-first for the Register UI.
 */
export function buildRegisterRows(
  entries: readonly BookkeepingLedgerEntry[],
  account: BookkeepingAccount,
  openingBalanceCents: number,
): {
  readonly endingBalanceCents: number;
  readonly rows: readonly BookkeepingRegisterRow[];
} {
  const sorted = [...entries].sort(compareChronological);

  let running = openingBalanceCents;
  const balanceByEntryId = new Map<string, number>();
  const groupBuckets = new Map<string, BookkeepingLedgerEntry[]>();
  for (const entry of sorted) {
    if (entry.status === "active") {
      running += entry.amountCents;
      if (GROUPABLE_SOURCE_TYPES.has(entry.sourceType)) {
        const key = `${entry.entryDate}|${entry.sourceType}|${entry.account}`;
        const bucket = groupBuckets.get(key);
        if (bucket) bucket.push(entry);
        else groupBuckets.set(key, [entry]);
      }
    }
    balanceByEntryId.set(entry.id, running);
  }

  const emittedGroups = new Set<string>();
  const chronologicalRows: BookkeepingRegisterRow[] = [];

  for (const entry of sorted) {
    const runningBalanceCents = balanceByEntryId.get(entry.id) ?? openingBalanceCents;
    const key = `${entry.entryDate}|${entry.sourceType}|${entry.account}`;
    const bucket = entry.status === "active" ? groupBuckets.get(key) : undefined;
    if (bucket && bucket.length >= 2) {
      const lastEntry = bucket.at(-1);
      if (lastEntry && entry.id === lastEntry.id && !emittedGroups.has(key)) {
        emittedGroups.add(key);
        chronologicalRows.push(
          buildGroupRow(key, account, bucket, balanceByEntryId, runningBalanceCents),
        );
      }
      continue;
    }
    chronologicalRows.push({ entry, id: entry.id, rowType: "entry", runningBalanceCents });
  }

  return { endingBalanceCents: running, rows: chronologicalRows.reverse() };
}
