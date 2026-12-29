import { describe, expect, it } from "vitest";

import {
  classifyImportLineBucket,
  findBankEntryMatch,
  findSlidingWindowDepositMatch,
  isLikelyStripePayout,
  suggestForBankImportLine,
  type BankEntryMatchCandidate,
} from "./matching";

function makeEntry(overrides: Partial<BankEntryMatchCandidate>): BankEntryMatchCandidate {
  return {
    amountCents: -10000,
    entryDate: "2026-03-01",
    entryKind: "expense",
    id: "entry-1",
    importLineId: null,
    payee: "Rehearsal Hall",
    reconciliationId: null,
    status: "active",
    ...overrides,
  };
}

describe("bookkeeping bank import matching", () => {
  it("matches unreconciled Bank entries within 60 days picking the closest date", () => {
    const candidates = [
      makeEntry({ entryDate: "2026-01-10", id: "older" }),
      makeEntry({ entryDate: "2026-02-25", id: "closer" }),
      makeEntry({ entryDate: "2026-03-01", id: "already-linked", importLineId: "line-9" }),
      makeEntry({ entryDate: "2026-03-01", id: "reconciled", reconciliationId: "rec-1" }),
      makeEntry({ entryDate: "2026-03-01", id: "voided", status: "voided" }),
    ];

    const match = findBankEntryMatch(
      {
        amountCents: -10000,
        description: "CHECK 1042",
        entryDate: "2026-03-01",
        normalizedDescription: "check 1042",
      },
      candidates,
    );
    expect(match?.id).toBe("closer");

    // 61 days apart must not match
    const tooFar = findBankEntryMatch(
      {
        amountCents: -10000,
        description: "CHECK 1042",
        entryDate: "2026-05-01",
        normalizedDescription: "check 1042",
      },
      [makeEntry({ entryDate: "2026-03-01", id: "e-61" })],
    );
    expect(tooFar).toBeNull();
  });

  it("finds date-consecutive receipts using linear sliding window without subset-sum", () => {
    const receipts = [
      { amountCents: 2500, entryDate: "2026-01-01", id: "r1" },
      { amountCents: 5000, entryDate: "2026-01-02", id: "r2" },
      { amountCents: 7500, entryDate: "2026-01-03", id: "r3" },
      { amountCents: 10000, entryDate: "2026-01-10", id: "r4-future" },
    ];

    // Consecutive r2 + r3 = 12500
    const hit = findSlidingWindowDepositMatch(
      {
        amountCents: 12500,
        description: "DEPOSIT",
        entryDate: "2026-01-05",
        normalizedDescription: "deposit",
      },
      receipts,
    );
    expect(hit?.map((r) => r.id)).toEqual(["r2", "r3"]);

    // Non-consecutive r1 + r3 = 10000 must NOT match (r4-future is after line date)
    const miss = findSlidingWindowDepositMatch(
      {
        amountCents: 10000,
        description: "DEPOSIT",
        entryDate: "2026-01-05",
        normalizedDescription: "deposit",
      },
      receipts,
    );
    expect(miss).toBeNull();
  });

  it("detects likely Stripe payouts only on positive lines", () => {
    expect(
      isLikelyStripePayout({
        amountCents: 45000,
        description: "STRIPE TRANSFER",
        entryDate: "2026-02-01",
        normalizedDescription: "stripe transfer",
      }),
    ).toBe(true);
    expect(
      isLikelyStripePayout({
        amountCents: -45000,
        description: "STRIPE FEE",
        entryDate: "2026-02-01",
        normalizedDescription: "stripe fee",
      }),
    ).toBe(false);
  });

  it("respects priority order and classifies lines into the 3 buckets", () => {
    const bankEntry = makeEntry({ amountCents: 15000, entryDate: "2026-02-01", id: "b1" });
    const bankEntriesByAmount = new Map<number, BankEntryMatchCandidate[]>([[15000, [bankEntry]]]);
    const rememberedByPayee = new Map([
      [
        "acme printing",
        {
          categoryId: "cat-print",
          categoryKind: "expense" as const,
          categoryName: "Printing & marketing",
        },
      ],
    ]);

    // 1. Bank entry match beats Stripe payout label
    const s1 = suggestForBankImportLine(
      {
        amountCents: 15000,
        description: "STRIPE TRANSFER",
        entryDate: "2026-02-02",
        normalizedDescription: "stripe transfer",
      },
      {
        bankEntriesByAmount,
        orderedOpenReceipts: [],
        rememberedByPayee,
      },
    );
    expect(s1?.type).toBe("bank_entry");
    expect(
      classifyImportLineBucket(
        {
          amountCents: 15000,
          description: "STRIPE TRANSFER",
          entryDate: "2026-02-02",
          normalizedDescription: "stripe transfer",
        },
        s1,
      ),
    ).toBe("matched");

    // 2. Unmatched positive line goes to deposits bucket
    const s2 = suggestForBankImportLine(
      {
        amountCents: 20000,
        description: "BRANCH DEPOSIT",
        entryDate: "2026-02-02",
        normalizedDescription: "branch deposit",
      },
      {
        bankEntriesByAmount: new Map(),
        orderedOpenReceipts: [],
        rememberedByPayee,
      },
    );
    expect(s2).toBeNull();
    expect(
      classifyImportLineBucket(
        {
          amountCents: 20000,
          description: "BRANCH DEPOSIT",
          entryDate: "2026-02-02",
          normalizedDescription: "branch deposit",
        },
        s2,
      ),
    ).toBe("deposits");

    // 3. Remembered category expense stays in needs_category with suggestion
    const s3 = suggestForBankImportLine(
      {
        amountCents: -4500,
        description: "ACME PRINTING",
        entryDate: "2026-02-03",
        normalizedDescription: "acme printing",
      },
      {
        bankEntriesByAmount: new Map(),
        orderedOpenReceipts: [],
        rememberedByPayee,
      },
    );
    expect(s3?.type).toBe("remembered_category");
    expect(s3?.categoryId).toBe("cat-print");
    expect(
      classifyImportLineBucket(
        {
          amountCents: -4500,
          description: "ACME PRINTING",
          entryDate: "2026-02-03",
          normalizedDescription: "acme printing",
        },
        s3,
      ),
    ).toBe("needs_category");
  });
});
