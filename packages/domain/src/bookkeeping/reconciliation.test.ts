import { describe, expect, it } from "vitest";

import {
  computeReconciliationSummary,
  generateDiscrepancyHints,
  type ReconciliationCandidateForHints,
} from "./reconciliation";

describe("bookkeeping reconciliation domain", () => {
  it("computes balanced and unbalanced summaries in exact integer cents", () => {
    const balanced = computeReconciliationSummary(100_000, 125_000, [50_000, -25_000]);
    expect(balanced).toEqual({
      calculatedEndingBalanceCents: 125_000,
      clearedCount: 2,
      clearedNetCents: 25_000,
      differenceCents: 0,
      isBalanced: true,
    });

    const offByOneCent = computeReconciliationSummary(100_000, 125_001, [50_000, -25_000]);
    expect(offByOneCent.differenceCents).toBe(-1);
    expect(offByOneCent.isBalanced).toBe(false);
  });

  it("proves one quarterly reconciliation equals three sequential monthly reconciliations", () => {
    const opening = 10_000;
    const jan = [5_000, -2_000];
    const feb = [8_000, -3_500];
    const mar = [12_000, -4_500];

    const m1 = computeReconciliationSummary(opening, opening + 3_000, jan);
    const m2 = computeReconciliationSummary(
      m1.calculatedEndingBalanceCents,
      m1.calculatedEndingBalanceCents + 4_500,
      feb,
    );
    const m3 = computeReconciliationSummary(
      m2.calculatedEndingBalanceCents,
      m2.calculatedEndingBalanceCents + 7_500,
      mar,
    );

    const quarter = computeReconciliationSummary(opening, m3.calculatedEndingBalanceCents, [
      ...jan,
      ...feb,
      ...mar,
    ]);

    expect(m1.isBalanced).toBe(true);
    expect(m2.isBalanced).toBe(true);
    expect(m3.isBalanced).toBe(true);
    expect(quarter.isBalanced).toBe(true);
    expect(quarter.clearedNetCents).toBe(
      m1.clearedNetCents + m2.clearedNetCents + m3.clearedNetCents,
    );
    expect(quarter.calculatedEndingBalanceCents).toBe(m3.calculatedEndingBalanceCents);
  });

  it("returns no hints when balanced and targeted hints when unbalanced", () => {
    const candidates: readonly ReconciliationCandidateForHints[] = [
      {
        amountCents: -4_500,
        entryDate: "2026-01-10",
        id: "1",
        isCleared: false,
        isImported: true,
        payee: "Music Store",
      },
      {
        amountCents: 2_500,
        entryDate: "2026-01-15",
        id: "2",
        isCleared: true,
        isImported: false,
        payee: "Venue Rental",
      },
    ];

    expect(
      generateDiscrepancyHints({
        candidates,
        differenceCents: 0,
        hasPriorCompletedReconciliation: true,
      }),
    ).toEqual([]);

    const hintsUncleared = generateDiscrepancyHints({
      candidates,
      differenceCents: 4_500,
      hasPriorCompletedReconciliation: false,
    });
    expect(hintsUncleared.some((h) => h.includes("Music Store"))).toBe(true);
    expect(hintsUncleared.some((h) => h.includes("1 imported bank line"))).toBe(true);
    expect(hintsUncleared.some((h) => h.includes("opening balance"))).toBe(true);

    const hintsReversed = generateDiscrepancyHints({
      candidates,
      differenceCents: 5_000,
      hasPriorCompletedReconciliation: true,
    });
    expect(hintsReversed.some((h) => h.includes("income instead of expense"))).toBe(true);
  });
});
