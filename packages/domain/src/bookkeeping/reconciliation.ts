import { formatCents } from "./money";

export interface ReconciliationCandidateForHints {
  readonly amountCents: number;
  readonly entryDate: string;
  readonly id: string;
  readonly isCleared: boolean;
  readonly isImported: boolean;
  readonly payee: string;
}

export interface ReconciliationSummary {
  readonly calculatedEndingBalanceCents: number;
  readonly clearedCount: number;
  readonly clearedNetCents: number;
  readonly differenceCents: number;
  readonly isBalanced: boolean;
}

export function computeReconciliationSummary(
  openingBalanceCents: number,
  statementEndingBalanceCents: number,
  clearedAmountsCents: readonly number[],
): ReconciliationSummary {
  let clearedNetCents = 0;
  for (const amount of clearedAmountsCents) {
    clearedNetCents += amount;
  }
  const calculatedEndingBalanceCents = openingBalanceCents + clearedNetCents;
  const differenceCents = calculatedEndingBalanceCents - statementEndingBalanceCents;
  return {
    calculatedEndingBalanceCents,
    clearedCount: clearedAmountsCents.length,
    clearedNetCents,
    differenceCents,
    isBalanced: differenceCents === 0,
  };
}

function findMatchingEntryHints(
  candidates: readonly ReconciliationCandidateForHints[],
  differenceCents: number,
): string[] {
  const hints: string[] = [];
  const exactUncleared = candidates.find(
    (candidate) => !candidate.isCleared && candidate.amountCents === -differenceCents,
  );
  if (exactUncleared) {
    const label = exactUncleared.payee.trim() || "an entry";
    hints.push(
      `One uncleared entry (${label} on ${exactUncleared.entryDate} for ${formatCents(exactUncleared.amountCents)}) matches this exact difference.`,
    );
  }

  const exactCleared = candidates.find(
    (candidate) => candidate.isCleared && candidate.amountCents === differenceCents,
  );
  if (exactCleared) {
    const label = exactCleared.payee.trim() || "an entry";
    hints.push(
      `A checked entry (${label} on ${exactCleared.entryDate} for ${formatCents(exactCleared.amountCents)}) matches the exact difference if unchecked.`,
    );
  }

  if (Math.abs(differenceCents) % 2 === 0) {
    const half = differenceCents / 2;
    const reversed = candidates.find(
      (candidate) => candidate.isCleared && candidate.amountCents === half,
    );
    if (reversed) {
      const label = reversed.payee.trim() || "an entry";
      hints.push(
        `Double-check whether ${label} (${formatCents(reversed.amountCents)}) was entered as income instead of expense (or vice versa).`,
      );
    }
  }
  return hints;
}

export function generateDiscrepancyHints(params: {
  readonly candidates: readonly ReconciliationCandidateForHints[];
  readonly differenceCents: number;
  readonly hasPriorCompletedReconciliation: boolean;
}): readonly string[] {
  const { candidates, differenceCents, hasPriorCompletedReconciliation } = params;
  if (differenceCents === 0) return [];

  const direction = differenceCents > 0 ? "higher" : "lower";
  const hints: string[] = [
    `Your cleared balance is ${formatCents(Math.abs(differenceCents))} ${direction} than the statement ending balance.`,
    ...findMatchingEntryHints(candidates, differenceCents),
  ];

  const unclearedImportedCount = candidates.filter(
    (candidate) => !candidate.isCleared && candidate.isImported,
  ).length;
  if (unclearedImportedCount > 0) {
    hints.push(
      `${String(unclearedImportedCount)} imported bank ${unclearedImportedCount === 1 ? "line is" : "lines are"} currently unchecked.`,
    );
  }

  hints.push(
    hasPriorCompletedReconciliation
      ? "Check whether a bank fee, interest payment, deposit, or check is missing from the Register."
      : "If this is your first reconciliation, double-check your Bank opening balance and statement ending balance in Settings.",
  );

  return hints;
}
