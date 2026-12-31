import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  BookkeepingCategory,
  BookkeepingEventFinancialReport,
  BookkeepingEventOption,
  BookkeepingForm990Summary,
  BookkeepingIncomeExpenseReport,
  BookkeepingTransactionDetailReport,
} from "@choir/contracts";
import { fiscalYearRangeForDate } from "@choir/domain";

import {
  getBookkeepingForm990Summary,
  getBookkeepingEventFinancialReport,
  getBookkeepingIncomeExpenseReport,
  getBookkeepingSettings,
  getBookkeepingTransactionDetailReport,
  listBookkeepingCategories,
  listBookkeepingEvents,
} from "../../api/bookkeeping";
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
    booksStartDate: "2024-01-01",
    fiscalYearStartMonth: 1,
    form990NThresholdCents: 5_000_000,
    hasCompletedReconciliation: false,
    reviewCadence: "quarterly",
    reviewReminderTaskId: null,
    stripeOpeningBalanceCents: 0,
    undepositedOpeningBalanceCents: 0,
    updatedAt: "2026-12-29T00:00:00.000Z",
  }),
  getBookkeepingEventFinancialReport: vi.fn(),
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
  getBookkeepingTransactionDetailReport: vi.fn(),
  listBookkeepingCategories: vi.fn().mockResolvedValue([]),
  listBookkeepingEvents: vi.fn().mockResolvedValue([]),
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
    vi.mocked(getBookkeepingForm990Summary).mockReturnValueOnce(
      Promise.withResolvers<BookkeepingForm990Summary>().promise,
    );
    fireEvent.change(screen.getByLabelText("Fiscal year"), { target: { value: "2024" } });
    expect(screen.queryByText("Member dues")).toBeNull();
    expect(screen.getByText(/Loading Form 990/)).toBeVisible();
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

  it("auto-selects the event closest to today with financial activity and supports searching", async () => {
    const todayMs = Date.now();
    const isoOffsetDays = (days: number) => new Date(todayMs + days * 86_400_000).toISOString();
    const recentEvent = {
      hasFinancialActivity: true,
      id: "00000000-0000-4000-8000-000000000103",
      startsAt: isoOffsetDays(-10),
      title: "Recent Funded Concert",
    } satisfies BookkeepingEventOption;
    const olderEvent = {
      hasFinancialActivity: true,
      id: "00000000-0000-4000-8000-000000000104",
      startsAt: isoOffsetDays(-90),
      title: "Older Spring Gala",
    } satisfies BookkeepingEventOption;
    const events: BookkeepingEventOption[] = [
      {
        hasFinancialActivity: false,
        id: "00000000-0000-4000-8000-000000000101",
        startsAt: isoOffsetDays(350),
        title: "Future Empty Concert",
      },
      {
        hasFinancialActivity: false,
        id: "00000000-0000-4000-8000-000000000102",
        startsAt: isoOffsetDays(1),
        title: "Tomorrow Empty Event",
      },
      recentEvent,
      olderEvent,
    ];
    vi.mocked(listBookkeepingEvents).mockResolvedValueOnce(events);
    vi.mocked(getBookkeepingEventFinancialReport).mockImplementation(({ eventId }) => {
      const matched = events.find((ev) => ev.id === eventId) ?? recentEvent;
      return Promise.resolve({
        bundleAllocation: "even",
        eventId: matched.id,
        eventStartsAt: matched.startsAt,
        eventTitle: matched.title,
        expenseItems: [],
        incomeRows: [],
        netCents: 12_500,
        totalExpenseCents: 0,
        totalIncomeCents: 12_500,
      } satisfies BookkeepingEventFinancialReport);
    });

    renderWithQueryClient(<ReportsTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Event Financial" }));

    await waitFor(() => {
      expect(getBookkeepingEventFinancialReport).toHaveBeenCalledWith({
        bundleAllocation: "even",
        eventId: recentEvent.id,
      });
    });

    const picker = await screen.findByRole("combobox", { name: "Concert / Event" });
    expect(picker).toHaveValue(`Recent Funded Concert (${recentEvent.startsAt.slice(0, 10)})`);

    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: "gala" } });
    fireEvent.click(await screen.findByRole("option", { name: /Older Spring Gala/i }));

    await waitFor(() => {
      expect(getBookkeepingEventFinancialReport).toHaveBeenCalledWith({
        bundleAllocation: "even",
        eventId: olderEvent.id,
      });
    });
    expect(picker).toHaveValue(`Older Spring Gala (${olderEvent.startsAt.slice(0, 10)})`);
  });

  it("supports multi-selecting categories in Transaction Detail report", async () => {
    const catDonations: BookkeepingCategory = {
      archived: false,
      builtIn: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      form990Line: null,
      functionalClass: null,
      id: "00000000-0000-4000-8000-000000000201",
      kind: "income",
      name: "Donations",
      sortOrder: 1,
      systemKey: null,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const catVenue: BookkeepingCategory = {
      archived: false,
      builtIn: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      form990Line: null,
      functionalClass: null,
      id: "00000000-0000-4000-8000-000000000202",
      kind: "expense",
      name: "Venue Rental",
      sortOrder: 2,
      systemKey: null,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const catEmpty: BookkeepingCategory = {
      archived: false,
      builtIn: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      form990Line: null,
      functionalClass: null,
      id: "00000000-0000-4000-8000-000000000203",
      kind: "expense",
      name: "Unused Category",
      sortOrder: 3,
      systemKey: null,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    vi.mocked(listBookkeepingCategories).mockResolvedValueOnce([catDonations, catVenue, catEmpty]);
    vi.mocked(getBookkeepingTransactionDetailReport).mockResolvedValue({
      account: null,
      availableCategoryIds: [catDonations.id, catVenue.id],
      categoryId: null,
      endDate: "2026-12-31",
      groups: [],
      label: "FY2026",
      netCents: 0,
      startDate: "2026-01-01",
      totalExpenseCents: 0,
      totalIncomeCents: 0,
    } satisfies BookkeepingTransactionDetailReport);

    renderWithQueryClient(<ReportsTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Transaction Detail" }));

    const trigger = await screen.findByText("All categories");
    fireEvent.click(trigger);

    fireEvent.click(await screen.findByRole("checkbox", { name: /Donations/i }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Venue Rental/i }));
    expect(screen.queryByRole("checkbox", { name: /Unused Category/i })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(getBookkeepingTransactionDetailReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          categoryIds: [catDonations.id, catVenue.id],
        }),
      );
    });
    expect(screen.getByText("2 categories")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => {
      expect(screen.getByText("All categories")).toBeInTheDocument();
    });
  });
});
