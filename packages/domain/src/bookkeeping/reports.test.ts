import { describe, expect, it } from "vitest";
import type { BookkeepingCategory } from "@choir/contracts";

import {
  buildForm990Summary,
  buildIncomeExpenseReport,
  type ReportLedgerEntryInput,
} from "./reports";

const now = "2026-06-01T12:00:00.000Z";

function cat(
  overrides: Partial<BookkeepingCategory> & { id: string; name: string },
): BookkeepingCategory {
  return {
    archived: false,
    builtIn: true,
    createdAt: now,
    form990Line: null,
    functionalClass: null,
    kind: "income",
    sortOrder: 10,
    systemKey: null,
    updatedAt: now,
    ...overrides,
  };
}

const donations = cat({
  form990Line: "contributions",
  id: "00000000-0000-4000-8000-000000000001",
  kind: "income",
  name: "Donations & contributions",
  sortOrder: 10,
  systemKey: "donations",
});
const dues = cat({
  form990Line: null, // unmapped by default!
  id: "00000000-0000-4000-8000-000000000002",
  kind: "income",
  name: "Member dues",
  sortOrder: 20,
  systemKey: "dues",
});
const venue = cat({
  form990Line: "occupancy",
  functionalClass: "program",
  id: "00000000-0000-4000-8000-000000000003",
  kind: "expense",
  name: "Venue & rehearsal space",
  sortOrder: 10,
});
const marketing = cat({
  form990Line: "printing_publications",
  functionalClass: "fundraising",
  id: "00000000-0000-4000-8000-000000000004",
  kind: "expense",
  name: "Printing & marketing",
  sortOrder: 20,
});
const fees = cat({
  form990Line: "other_expenses",
  functionalClass: "management_general",
  id: "00000000-0000-4000-8000-000000000005",
  kind: "expense",
  name: "Processing fees",
  sortOrder: 30,
  systemKey: "processing_fees",
});

const categories = [donations, dues, venue, marketing, fees];

describe("buildIncomeExpenseReport", () => {
  it("expands split entries without double-counting parent totals and excludes transfers/voids", () => {
    const entries: ReportLedgerEntryInput[] = [
      {
        amountCents: 10000,
        categoryId: donations.id,
        entryDate: "2026-02-01",
        entryKind: "income",
        id: "e1",
        isSplit: false,
        status: "active",
      },
      // Split expense totaling -$150.00 (-$100 venue, -$50 marketing)
      {
        amountCents: -15000,
        categoryId: null,
        entryDate: "2026-02-10",
        entryKind: "expense",
        id: "e2",
        isSplit: true,
        splits: [
          { amountCents: -10000, categoryId: venue.id },
          { amountCents: -5000, categoryId: marketing.id },
        ],
        status: "active",
      },
      // Transfer MUST be excluded
      {
        amountCents: 50000,
        categoryId: null,
        entryDate: "2026-02-15",
        entryKind: "transfer",
        id: "e3",
        isSplit: false,
        status: "active",
      },
      // Deposit MUST be excluded
      {
        amountCents: 20000,
        categoryId: null,
        entryDate: "2026-02-16",
        entryKind: "deposit",
        id: "e4",
        isSplit: false,
        status: "active",
      },
      // Voided MUST be excluded
      {
        amountCents: 99999,
        categoryId: donations.id,
        entryDate: "2026-02-20",
        entryKind: "income",
        id: "e5",
        isSplit: false,
        status: "voided",
      },
    ];

    const report = buildIncomeExpenseReport({
      categories,
      endDate: "2026-03-31",
      entries,
      label: "Q1 FY2026",
      startDate: "2026-01-01",
    });

    expect(report.totalIncomeCents).toBe(10000);
    expect(report.totalExpenseCents).toBe(15000);
    expect(report.netCents).toBe(-5000);
    expect(report.expenseRows).toHaveLength(2);
    expect(report.expenseRows.find((r) => r.categoryId === venue.id)?.amountCents).toBe(10000);
    expect(report.expenseRows.find((r) => r.categoryId === marketing.id)?.amountCents).toBe(5000);
  });

  it("includes prior-period comparison rows cleanly", () => {
    const report = buildIncomeExpenseReport({
      categories,
      comparison: {
        endDate: "2025-12-31",
        entries: [
          {
            amountCents: 8000,
            categoryId: donations.id,
            entryDate: "2025-11-01",
            entryKind: "income",
            id: "p1",
            isSplit: false,
            status: "active",
          },
        ],
        label: "Q4 FY2025",
        startDate: "2025-10-01",
      },
      endDate: "2026-03-31",
      entries: [
        {
          amountCents: 12000,
          categoryId: donations.id,
          entryDate: "2026-01-15",
          entryKind: "income",
          id: "c1",
          isSplit: false,
          status: "active",
        },
      ],
      label: "Q1 FY2026",
      startDate: "2026-01-01",
    });

    expect(report.comparisonTotalIncomeCents).toBe(8000);
    expect(report.incomeRows[0]?.comparisonAmountCents).toBe(8000);
  });
});

describe("buildForm990Summary", () => {
  it("flags 990-N eligibility and notes partial history with 1 year of books", () => {
    const summary = buildForm990Summary({
      allEntries: [
        {
          amountCents: 2_000_000,
          categoryId: donations.id,
          entryDate: "2026-03-01",
          entryKind: "income",
          id: "1",
          isSplit: false,
          status: "active",
        },
        {
          amountCents: 500_000,
          categoryId: dues.id,
          entryDate: "2026-04-01",
          entryKind: "income",
          id: "2",
          isSplit: false,
          status: "active",
        },
        {
          amountCents: -100_000,
          categoryId: venue.id,
          entryDate: "2026-05-01",
          entryKind: "expense",
          id: "3",
          isSplit: false,
          status: "active",
        },
      ],
      booksStartDate: "2026-01-01",
      categories,
      fiscalYear: 2026,
      fiscalYearStartMonth: 1,
    });

    expect(summary.ninetyNineN.hasFullThreeYearHistory).toBe(false);
    expect(summary.ninetyNineN.yearsIncluded).toBe(1);
    expect(summary.ninetyNineN.eligible).toBe(true);
    expect(summary.annualGrossReceiptsCents).toBe(2_500_000);
    expect(summary.unmappedCategories).toHaveLength(1);
    expect(summary.unmappedCategories[0]?.categoryName).toBe("Member dues");
    expect(
      summary.expenseByFunctionalClass.find((r) => r.functionalClass === "program")?.amountCents,
    ).toBe(100_000);
  });

  it("computes 3-year average accurately and marks ineligible above $50,000", () => {
    const summary = buildForm990Summary({
      allEntries: [
        {
          amountCents: 6_000_000,
          categoryId: donations.id,
          entryDate: "2024-05-01",
          entryKind: "income",
          id: "y1",
          isSplit: false,
          status: "active",
        },
        {
          amountCents: 5_500_000,
          categoryId: donations.id,
          entryDate: "2025-05-01",
          entryKind: "income",
          id: "y2",
          isSplit: false,
          status: "active",
        },
        {
          amountCents: 4_000_000,
          categoryId: donations.id,
          entryDate: "2026-05-01",
          entryKind: "income",
          id: "y3",
          isSplit: false,
          status: "active",
        },
      ],
      booksStartDate: "2024-01-01",
      categories,
      fiscalYear: 2026,
      fiscalYearStartMonth: 1,
    });

    expect(summary.ninetyNineN.hasFullThreeYearHistory).toBe(true);
    expect(summary.ninetyNineN.yearsIncluded).toBe(3);
    expect(summary.ninetyNineN.threeYearAverageCents).toBe(Math.round(15_500_000 / 3));
    expect(summary.ninetyNineN.eligible).toBe(false);
  });

  it("recomputes retroactively when category mappings change", () => {
    const remappedDues = cat({
      ...dues,
      form990Line: "membership_dues",
    });
    const summary = buildForm990Summary({
      allEntries: [
        {
          amountCents: 500_000,
          categoryId: dues.id,
          entryDate: "2026-04-01",
          entryKind: "income",
          id: "2",
          isSplit: false,
          status: "active",
        },
      ],
      booksStartDate: "2026-01-01",
      categories: [donations, remappedDues, venue, marketing, fees],
      fiscalYear: 2026,
      fiscalYearStartMonth: 1,
    });

    expect(summary.unmappedCategories).toHaveLength(0);
    expect(summary.revenueByLine.find((r) => r.line === "membership_dues")?.amountCents).toBe(
      500_000,
    );
  });
});
