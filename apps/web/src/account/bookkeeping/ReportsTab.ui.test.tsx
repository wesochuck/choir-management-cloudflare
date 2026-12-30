import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BookkeepingForm990Summary, BookkeepingIncomeExpenseReport } from "@choir/contracts";
import { fiscalYearRangeForDate } from "@choir/domain";

import { getBookkeepingIncomeExpenseReport, getBookkeepingSettings } from "../../api/bookkeeping";
import { renderWithQueryClient } from "../../shared/queryTestUtils";
import { ReportsTab } from "./ReportsTab";

const { sampleForm990, sampleIeReport } = vi.hoisted(() => ({
  sampleIeReport: {
    comparisonEndDate: null,
    comparisonLabel: null,
    comparisonNetCents: null,
    comparisonStartDate: null,
    comparisonTotalExpenseCents: null,
    comparisonTotalIncomeCents: null,
    endDate: "2026-12-31",
    expenseRows: [
      {
        amountCents: 100_000,
        categoryId: "00000000-0000-4000-8000-000000000002",
        categoryName: "Venue & rehearsal space",
        comparisonAmountCents: null,
        entryCount: 2,
      },
    ],
    incomeRows: [
      {
        amountCents: 250_000,
        categoryId: "00000000-0000-4000-8000-000000000001",
        categoryName: "Donations & contributions",
        comparisonAmountCents: null,
        entryCount: 5,
      },
    ],
    label: "FY2026",
    netCents: 150_000,
    startDate: "2026-01-01",
    totalExpenseCents: 100_000,
    totalIncomeCents: 250_000,
  } satisfies BookkeepingIncomeExpenseReport,
  sampleForm990: {
    annualGrossReceiptsCents: 250_000,
    disclaimer:
      "Preparation worksheet only. This summary is not tax advice and does not file anything with the IRS.",
    endDate: "2026-12-31",
    expenseByFunctionalClass: [
      { amountCents: 100_000, functionalClass: "program", label: "Program" },
      { amountCents: 0, functionalClass: "management_general", label: "Management & general" },
      { amountCents: 0, functionalClass: "fundraising", label: "Fundraising" },
    ],
    expenseByLine: [],
    fiscalYear: 2026,
    label: "FY2026",
    ninetyNineN: {
      eligible: true,
      hasFullThreeYearHistory: false,
      historyYears: [
        {
          endDate: "2026-12-31",
          fiscalYear: 2026,
          grossReceiptsCents: 250_000,
          label: "FY2026",
          startDate: "2026-01-01",
        },
      ],
      thresholdCents: 5_000_000,
      threeYearAverageCents: 250_000,
      yearsIncluded: 1,
    },
    revenueByLine: [
      {
        amountCents: 200_000,
        categories: [
          {
            amountCents: 200_000,
            categoryId: "00000000-0000-4000-8000-000000000001",
            categoryName: "Donations & contributions",
          },
        ],
        label: "Contributions & grants",
        line: "contributions",
      },
    ],
    startDate: "2026-01-01",
    totalExpensesCents: 100_000,
    totalRevenueCents: 250_000,
    unmappedCategories: [
      {
        amountCents: 50_000,
        categoryId: "00000000-0000-4000-8000-000000000003",
        categoryName: "Member dues",
        kind: "income",
      },
    ],
  } satisfies BookkeepingForm990Summary,
}));

vi.mock("../../api/bookkeeping", () => ({
  getBookkeepingSettings: vi.fn().mockResolvedValue({
    bankAccountName: "Primary checking",
    bankOpeningBalanceCents: 0,
    booksStartDate: "2026-01-01",
    fiscalYearStartMonth: 1,
    form990NThresholdCents: 5_000_000,
    hasCompletedReconciliation: false,
    reviewCadence: "quarterly",
    reviewReminderTaskId: null,
    stripeOpeningBalanceCents: 0,
    undepositedOpeningBalanceCents: 0,
    updatedAt: "2026-12-29T00:00:00.000Z",
  }),
  getBookkeepingForm990Summary: vi.fn().mockResolvedValue(sampleForm990),
  getBookkeepingIncomeExpenseReport: vi.fn().mockResolvedValue(sampleIeReport),
  getBookkeepingLedgerCsvUrl: vi.fn(() => "/api/organization/bookkeeping/reports/ledger.csv"),
  getBookkeepingReconciliationOverview: vi.fn().mockResolvedValue({
    active: null,
    history: [],
    nextOpeningBalanceCents: 0,
    nextPeriodStartDate: "2026-01-01",
    reconciledThroughDate: null,
    requestId: "req-1",
  }),
}));

describe("ReportsTab", () => {
  it("renders Income & Expense totals, Form 990-N header with disclaimer, and Ledger CSV link", async () => {
    renderWithQueryClient(<ReportsTab />);

    expect(await screen.findByText("Donations & contributions")).toBeInTheDocument();
    expect(screen.getAllByText("$2,500.00").length).toBeGreaterThan(0);
    expect(screen.getByText("+$1,500.00")).toBeInTheDocument();

    const csvLink = screen.getByRole("link", { name: "Download Ledger CSV" });
    expect(csvLink).toHaveAttribute("href", "/api/organization/bookkeeping/reports/ledger.csv");

    fireEvent.click(screen.getByRole("button", { name: "Form 990 Summary" }));

    expect(await screen.findByText(/Not tax advice:/i)).toBeInTheDocument();
    expect(screen.getByText("Within $50,000.00 threshold")).toBeInTheDocument();
    expect(screen.getByText(/Partial history:/i)).toBeInTheDocument();
    expect(screen.getByText("Member dues")).toBeInTheDocument();
  });

  it("waits for bookkeeping settings before choosing and fetching the default fiscal year", async () => {
    vi.mocked(getBookkeepingIncomeExpenseReport).mockClear();
    const octoberSettings = {
      bankAccountName: "Primary checking",
      bankOpeningBalanceCents: 0,
      booksStartDate: "2026-01-01",
      fiscalYearStartMonth: 10,
      form990NThresholdCents: 5_000_000,
      hasCompletedReconciliation: false,
      reviewCadence: "quarterly" as const,
      reviewReminderTaskId: null,
      stripeOpeningBalanceCents: 0,
      undepositedOpeningBalanceCents: 0,
      updatedAt: "2026-12-29T00:00:00.000Z",
    };
    let resolveSettings: ((value: typeof octoberSettings) => void) | undefined;
    vi.mocked(getBookkeepingSettings).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSettings = resolve;
        }),
    );
    vi.mocked(getBookkeepingSettings).mockResolvedValue(octoberSettings);

    renderWithQueryClient(<ReportsTab />);
    expect(screen.getByText("Loading bookkeeping reports…")).toBeInTheDocument();
    expect(getBookkeepingIncomeExpenseReport).not.toHaveBeenCalled();

    const expectedFiscalYear = fiscalYearRangeForDate(
      new Date().toISOString().slice(0, 10),
      10,
    ).fiscalYear;
    resolveSettings?.(octoberSettings);

    await waitFor(() => {
      expect(getBookkeepingIncomeExpenseReport).toHaveBeenCalledTimes(1);
    });
    expect(getBookkeepingIncomeExpenseReport).toHaveBeenCalledWith({
      compare: false,
      fiscalYear: expectedFiscalYear,
      period: "fiscal_year",
    });
    expect(await screen.findByLabelText("Fiscal year")).toHaveValue(String(expectedFiscalYear));
  });
});
