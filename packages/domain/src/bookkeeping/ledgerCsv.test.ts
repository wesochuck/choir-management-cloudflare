import { describe, expect, it } from "vitest";
import type { BookkeepingLedgerEntry } from "@choir/contracts";

import { parseCsvRows } from "../csvRows";
import { neutralizeCsvFormula, renderBookkeepingLedgerCsv } from "./ledgerCsv";

const now = "2026-06-01T12:00:00.000Z";

function entry(overrides: Partial<BookkeepingLedgerEntry>): BookkeepingLedgerEntry {
  return {
    account: "bank",
    amountCents: 1000,
    categoryId: "00000000-0000-4000-8000-000000000001",
    categoryName: "Donations & contributions",
    createdAt: now,
    createdBy: "user-1",
    depositId: null,
    entryDate: "2026-03-10",
    entryKind: "income",
    eventId: null,
    eventTitle: null,
    id: "00000000-0000-4000-8000-000000000099",
    importLineId: null,
    isSplit: false,
    memo: "",
    payee: "Jane Donor",
    priorPeriodTransfer: false,
    reconciliationId: null,
    referenceNumber: "",
    sourceId: null,
    sourceRole: null,
    sourceType: "manual",
    status: "active",
    transferGroupId: null,
    updatedAt: now,
    updatedBy: "user-1",
    ...overrides,
  };
}

describe("neutralizeCsvFormula", () => {
  it("prefixes spreadsheet formula characters with single quote", () => {
    expect(neutralizeCsvFormula("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula("+123")).toBe("'+123");
    expect(neutralizeCsvFormula("-cmd|' /C calc'")).toBe("'-cmd|' /C calc'");
    expect(neutralizeCsvFormula("@evil")).toBe("'@evil");
    expect(neutralizeCsvFormula("Normal payee")).toBe("Normal payee");
  });
});

describe("renderBookkeepingLedgerCsv", () => {
  it("expands split entries into one row per split sharing the Entry ID and sums to exact net total", () => {
    const csv = renderBookkeepingLedgerCsv(
      [
        entry({
          amountCents: 10000,
          id: "00000000-0000-4000-8000-000000000010",
          payee: "=SUM(A1)",
        }),
        entry({
          amountCents: -7500,
          categoryId: null,
          categoryName: null,
          entryKind: "expense",
          id: "00000000-0000-4000-8000-000000000020",
          isSplit: true,
          payee: "Costco",
          reconciliationId: "rec-1",
          referenceNumber: "1283",
          splits: [
            {
              amountCents: -5000,
              categoryId: "00000000-0000-4000-8000-000000000002",
              categoryName: "Venue & rehearsal space",
              eventId: "00000000-0000-4000-8000-000000000077",
              eventTitle: "2026 Xmas Concert",
              id: "s1",
              memo: "Chairs",
              sortOrder: 0,
            },
            {
              amountCents: -2500,
              categoryId: "00000000-0000-4000-8000-000000000003",
              categoryName: "Printing & marketing",
              eventId: null,
              eventTitle: null,
              id: "s2",
              memo: "Flyers",
              sortOrder: 1,
            },
          ],
        }),
      ],
      {
        createdAt: new Date("2026-06-01T15:30:00.000Z"),
        timezone: "America/New_York",
      },
    );

    expect(csv).toContain("Export created at 2026-06-01");
    expect(csv).toContain("'=SUM(A1)");

    const parsed = parseCsvRows(csv);
    expect(parsed.length).toBeGreaterThanOrEqual(4); // header + 1 income + 2 splits (+ optional footer)
    const dataRows = parsed.slice(1).filter((row) => row.length === 14);
    expect(dataRows).toHaveLength(3);
    expect(dataRows[1]?.[0]).toBe("00000000-0000-4000-8000-000000000020");
    expect(dataRows[2]?.[0]).toBe("00000000-0000-4000-8000-000000000020");
    expect(dataRows[1]?.[4]).toBe("1283");
    expect(dataRows[1]?.[7]).toBe("2026 Xmas Concert");
    expect(dataRows[1]?.[10]).toBe("1 of 2");
    expect(dataRows[2]?.[10]).toBe("2 of 2");
    expect(dataRows[1]?.[13]).toBe("Yes");

    const sumCents = dataRows.reduce((sum, row) => sum + Math.round(Number(row[5]) * 100), 0);
    expect(sumCents).toBe(2500); // 10000 - 5000 - 2500
  });
});
