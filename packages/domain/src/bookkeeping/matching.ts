import type {
  BookkeepingCategoryKind,
  BookkeepingImportBucket,
  BookkeepingImportSuggestion,
} from "@choir/contracts";

export const BANK_MATCH_MAX_DAYS = 60;

export interface BankEntryMatchCandidate {
  readonly amountCents: number;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense" | "transfer" | "deposit";
  readonly id: string;
  readonly importLineId: string | null;
  readonly payee: string;
  readonly reconciliationId: string | null;
  readonly status: "active" | "voided";
}

export interface OpenReceiptMatchCandidate {
  readonly amountCents: number;
  readonly entryDate: string;
  readonly id: string;
}

export interface RememberedCategoryCandidate {
  readonly categoryId: string;
  readonly categoryKind: BookkeepingCategoryKind;
  readonly categoryName: string;
}

export interface BankImportLineForMatching {
  readonly amountCents: number;
  readonly description: string;
  readonly entryDate: string;
  readonly normalizedDescription: string;
}

function dateOnlyToUtcDay(dateStr: string): number {
  const parts = dateStr.split("-");
  const year = Number(parts[0] ?? 0);
  const month = Number(parts[1] ?? 1);
  const day = Number(parts[2] ?? 1);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function absDaysApart(a: string, b: string): number {
  return Math.abs(dateOnlyToUtcDay(a) - dateOnlyToUtcDay(b));
}

function isMatchableBankEntry(
  line: BankImportLineForMatching,
  candidate: BankEntryMatchCandidate,
  options?: {
    readonly excludeEntryIds?: ReadonlySet<string> | undefined;
    readonly onlyDeposits?: boolean | undefined;
  },
): boolean {
  if (candidate.status !== "active" || candidate.reconciliationId !== null) return false;
  if (candidate.importLineId !== null || options?.excludeEntryIds?.has(candidate.id)) return false;
  if (
    options?.onlyDeposits ? candidate.entryKind !== "deposit" : candidate.entryKind === "deposit"
  ) {
    return false;
  }
  return candidate.amountCents === line.amountCents;
}

/**
 * Finds the closest unreconciled, unlinked Bank entry with the exact same
 * signed amount within 60 days.
 */
export function findBankEntryMatch(
  line: BankImportLineForMatching,
  candidates: readonly BankEntryMatchCandidate[],
  options?: {
    readonly excludeEntryIds?: ReadonlySet<string> | undefined;
    readonly onlyDeposits?: boolean | undefined;
  },
): BankEntryMatchCandidate | null {
  let best: BankEntryMatchCandidate | null = null;
  let bestDiff = BANK_MATCH_MAX_DAYS + 1;

  for (const candidate of candidates) {
    if (!isMatchableBankEntry(line, candidate, options)) continue;
    const diff = absDaysApart(line.entryDate, candidate.entryDate);
    if (diff > BANK_MATCH_MAX_DAYS) continue;
    if (
      diff < bestDiff ||
      (diff === bestDiff && (best === null || candidate.id.localeCompare(best.id) < 0))
    ) {
      best = candidate;
      bestDiff = diff;
    }
  }

  return best;
}

/**
 * Linear O(n) sliding window finding date-consecutive open Undeposited Funds
 * receipts (dated on or before the bank deposit line) whose amounts sum
 * exactly to the positive line amount. Avoids exponential subset-sum search.
 */
export function findSlidingWindowDepositMatch(
  line: BankImportLineForMatching,
  orderedReceipts: readonly OpenReceiptMatchCandidate[],
  excludedReceiptIds?: ReadonlySet<string>,
): OpenReceiptMatchCandidate[] | null {
  if (line.amountCents <= 0) return null;

  const target = line.amountCents;
  const eligible = orderedReceipts.filter(
    (receipt) =>
      receipt.amountCents > 0 &&
      receipt.entryDate <= line.entryDate &&
      !excludedReceiptIds?.has(receipt.id),
  );

  let windowStart = 0;
  let windowSum = 0;

  for (let windowEnd = 0; windowEnd < eligible.length; windowEnd += 1) {
    const endReceipt = eligible[windowEnd];
    if (!endReceipt) continue;
    windowSum += endReceipt.amountCents;

    while (windowSum > target && windowStart <= windowEnd) {
      const startReceipt = eligible[windowStart];
      if (startReceipt) {
        windowSum -= startReceipt.amountCents;
      }
      windowStart += 1;
    }

    if (windowSum === target && windowStart <= windowEnd) {
      return eligible.slice(windowStart, windowEnd + 1);
    }
  }

  return null;
}

const STRIPE_PAYOUT_PATTERN = /\bstripe\b/;

/**
 * Detects likely Stripe payouts on positive Bank statement lines.
 */
export function isLikelyStripePayout(line: BankImportLineForMatching): boolean {
  if (line.amountCents <= 0) return false;
  return STRIPE_PAYOUT_PATTERN.test(line.normalizedDescription);
}

/**
 * Computes the single best suggestion for a pending bank import line following
 * ADR 0093 priority order:
 * 1. Unreconciled Bank entry (60 days, closest date)
 * 2. Pending Deposit (60 days) or linear sliding-window Deposit reconstruction
 * 3. Likely Stripe payout
 * 4. Remembered Finance Category by normalized description/payee
 */
export function suggestForBankImportLine(
  line: BankImportLineForMatching,
  context: {
    readonly bankEntriesByAmount: ReadonlyMap<number, readonly BankEntryMatchCandidate[]>;
    readonly excludedEntryIds?: ReadonlySet<string>;
    readonly excludedReceiptIds?: ReadonlySet<string>;
    readonly orderedOpenReceipts: readonly OpenReceiptMatchCandidate[];
    readonly rememberedByPayee: ReadonlyMap<string, RememberedCategoryCandidate>;
  },
): BookkeepingImportSuggestion | null {
  const sameAmountEntries = context.bankEntriesByAmount.get(line.amountCents) ?? [];

  // 1. Unreconciled non-deposit Bank entry match within 60 days.
  const bankMatch = findBankEntryMatch(line, sameAmountEntries, {
    excludeEntryIds: context.excludedEntryIds,
    onlyDeposits: false,
  });
  if (bankMatch) {
    return {
      label: `Matches ${bankMatch.payee || "Bank entry"} (${bankMatch.entryDate})`,
      matchedEntryDate: bankMatch.entryDate,
      matchedEntryId: bankMatch.id,
      matchedEntryPayee: bankMatch.payee,
      type: "bank_entry",
    };
  }

  // 2a. Pending Deposit match within 60 days.
  const depositMatch = findBankEntryMatch(line, sameAmountEntries, {
    excludeEntryIds: context.excludedEntryIds,
    onlyDeposits: true,
  });
  if (depositMatch) {
    return {
      label: `Matches deposit (${depositMatch.entryDate})`,
      matchedEntryDate: depositMatch.entryDate,
      matchedEntryId: depositMatch.id,
      matchedEntryPayee: depositMatch.payee,
      type: "pending_deposit",
    };
  }

  // 2b. Linear sliding-window Deposit reconstruction.
  const reconstructed = findSlidingWindowDepositMatch(
    line,
    context.orderedOpenReceipts,
    context.excludedReceiptIds,
  );
  if (reconstructed && reconstructed.length > 0) {
    const countLabel =
      reconstructed.length === 1
        ? "1 receipt"
        : `${String(reconstructed.length)} consecutive receipts`;
    return {
      label: `Deposit of ${countLabel}`,
      receiptIds: reconstructed.map((r) => r.id),
      type: "reconstructed_deposit",
    };
  }

  // 3. Likely Stripe payout.
  if (isLikelyStripePayout(line)) {
    return {
      label: "Likely Stripe payout",
      type: "stripe_payout",
    };
  }

  // 4. Remembered Finance Category matching sign.
  if (line.normalizedDescription) {
    const remembered = context.rememberedByPayee.get(line.normalizedDescription);
    const expectedKind: BookkeepingCategoryKind = line.amountCents > 0 ? "income" : "expense";
    if (remembered?.categoryKind === expectedKind) {
      return {
        categoryId: remembered.categoryId,
        categoryName: remembered.categoryName,
        label: `Suggested category: ${remembered.categoryName}`,
        type: "remembered_category",
      };
    }
  }

  return null;
}

/**
 * Places a bank import line into one of the three review buckets.
 */
export function classifyImportLineBucket(
  line: BankImportLineForMatching,
  suggestion: BookkeepingImportSuggestion | null,
): BookkeepingImportBucket {
  if (
    suggestion &&
    (suggestion.type === "bank_entry" ||
      suggestion.type === "pending_deposit" ||
      suggestion.type === "reconstructed_deposit" ||
      suggestion.type === "stripe_payout")
  ) {
    return "matched";
  }
  if (line.amountCents > 0) {
    return "deposits";
  }
  return "needs_category";
}
