import type { BookkeepingEntryKind } from "@choir/contracts";

export interface SplitCandidate {
  readonly amountCents: number;
  readonly categoryId: string;
  readonly eventId?: string | null | undefined;
  readonly memo?: string | undefined;
  readonly seriesId?: string | null | undefined;
}

export interface SignedSplitLine {
  readonly amountCents: number;
  readonly categoryId: string;
  readonly eventId: string | null;
  readonly memo: string;
  readonly seriesId: string | null;
  readonly sortOrder: number;
}

export type SplitValidationResult =
  | {
      readonly ok: true;
      readonly signedSplits: readonly SignedSplitLine[];
      readonly totalPositiveCents: number;
    }
  | {
      readonly differenceCents: number;
      readonly error: string;
      readonly ok: false;
    };

export function applyEntrySign(
  positiveAmountCents: number,
  entryKind: Extract<BookkeepingEntryKind, "income" | "expense">,
): number {
  const abs = Math.abs(positiveAmountCents);
  return entryKind === "expense" ? -abs : abs;
}

export function splitRemainingCents(
  parentPositiveAmountCents: number,
  splits: readonly { readonly amountCents: number }[],
): number {
  let sum = 0;
  for (const line of splits) {
    sum += Number.isFinite(line.amountCents) ? Math.trunc(line.amountCents) : 0;
  }
  return Math.trunc(parentPositiveAmountCents) - sum;
}

export function validateSimpleSplits(
  parentSignedAmountCents: number,
  splits: readonly SplitCandidate[],
): SplitValidationResult {
  if (!Number.isSafeInteger(parentSignedAmountCents) || parentSignedAmountCents === 0) {
    return {
      differenceCents: 0,
      error: "Parent entry amount must be a non-zero integer number of cents.",
      ok: false,
    };
  }
  if (splits.length < 2) {
    return {
      differenceCents: Math.abs(parentSignedAmountCents),
      error: "Split entries require at least two lines.",
      ok: false,
    };
  }

  const parentPositive = Math.abs(parentSignedAmountCents);
  const sign = parentSignedAmountCents < 0 ? -1 : 1;
  let sumPositive = 0;
  const signedSplits: SignedSplitLine[] = [];

  for (let i = 0; i < splits.length; i += 1) {
    const line = splits[i];
    if (!line) continue;
    if (!Number.isSafeInteger(line.amountCents) || line.amountCents <= 0) {
      return {
        differenceCents: parentPositive - sumPositive,
        error: `Split line ${String(i + 1)} must be a positive dollar amount.`,
        ok: false,
      };
    }
    const nextSum = sumPositive + line.amountCents;
    if (!Number.isSafeInteger(nextSum)) {
      return {
        differenceCents: 0,
        error: "Split total exceeds the maximum supported amount.",
        ok: false,
      };
    }
    sumPositive = nextSum;
    const seriesId = line.seriesId ?? null;
    signedSplits.push({
      amountCents: sign * line.amountCents,
      categoryId: line.categoryId,
      eventId: seriesId ? null : (line.eventId ?? null),
      memo: (line.memo ?? "").trim(),
      seriesId,
      sortOrder: i,
    });
  }

  const differenceCents = parentPositive - sumPositive;
  if (differenceCents !== 0) {
    return {
      differenceCents,
      error: "Split line amounts must add up exactly to the entry total.",
      ok: false,
    };
  }

  return { ok: true, signedSplits, totalPositiveCents: sumPositive };
}

export function normalizePayee(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}
