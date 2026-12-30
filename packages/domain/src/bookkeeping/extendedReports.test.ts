import type { BookkeepingCategory } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import {
  allocateBundleCents,
  buildCashFlowReport,
  buildEventFinancialReport,
  buildTransactionDetailReport,
  classifyTicketSaleChannel,
} from "./extendedReports";

const BASE_TS = "2026-01-01T00:00:00.000Z";

function makeCategory(
  overrides: Partial<BookkeepingCategory> & {
    id: string;
    kind: "income" | "expense";
    name: string;
  },
): BookkeepingCategory {
  return {
    archived: false,
    builtIn: true,
    createdAt: BASE_TS,
    form990Line: null,
    functionalClass: overrides.kind === "expense" ? "program" : null,
    sortOrder: 10,
    systemKey: null,
    updatedAt: BASE_TS,
    ...overrides,
  };
}

const CAT_TICKETS = makeCategory({
  id: "11111111-1111-4111-8111-111111111111",
  kind: "income",
  name: "Tickets",
  sortOrder: 20,
  systemKey: "tickets",
});

const CAT_DONATIONS = makeCategory({
  id: "22222222-2222-4222-8222-222222222222",
  kind: "income",
  name: "Concert donations",
  sortOrder: 10,
  systemKey: "donations",
});

const CAT_CONTRACT = makeCategory({
  id: "33333333-3333-4333-8333-333333333333",
  kind: "expense",
  name: "Contract services",
  sortOrder: 10,
});

const CAT_FEES = makeCategory({
  id: "44444444-4444-4444-8444-444444444444",
  kind: "expense",
  name: "Financial expenses/fees",
  sortOrder: 70,
  systemKey: "processing_fees",
});

const EVENT_XMAS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_SPRING = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("allocateBundleCents", () => {
  const twoEvents = [
    { advancePriceCents: 2000, eventId: EVENT_XMAS },
    { advancePriceCents: 1000, eventId: EVENT_SPRING },
  ];

  it("splits evenly with deterministic remainder pennies summing to exact total", () => {
    const a = allocateBundleCents(1001, twoEvents, EVENT_XMAS, "even");
    const b = allocateBundleCents(1001, twoEvents, EVENT_SPRING, "even");
    expect(a).toBe(501);
    expect(b).toBe(500);
    expect(a + b).toBe(1001);
  });

  it("splits proportionally by advance ticket price with exact penny conservation", () => {
    const a = allocateBundleCents(1000, twoEvents, EVENT_XMAS, "proportional");
    const b = allocateBundleCents(1000, twoEvents, EVENT_SPRING, "proportional");
    expect(a).toBe(667);
    expect(b).toBe(333);
    expect(a + b).toBe(1000);
  });

  it("preserves negative signs for refunds and processor fees", () => {
    const a = allocateBundleCents(-301, twoEvents, EVENT_XMAS, "even");
    const b = allocateBundleCents(-301, twoEvents, EVENT_SPRING, "even");
    expect(a).toBe(-151);
    expect(b).toBe(-150);
    expect(a + b).toBe(-301);
  });

  it("returns 0 when mode is exclude", () => {
    expect(allocateBundleCents(5000, twoEvents, EVENT_XMAS, "exclude")).toBe(0);
  });
});

describe("classifyTicketSaleChannel", () => {
  it("classifies purchases before concert day as presale and on concert day as day_of", () => {
    expect(
      classifyTicketSaleChannel(
        "2026-12-11T23:59:00.000Z",
        "2026-12-12T23:00:00.000Z",
        "America/New_York",
      ),
    ).toBe("presale");
    expect(
      classifyTicketSaleChannel(
        "2026-12-12T15:00:00.000Z",
        "2026-12-12T23:00:00.000Z",
        "America/New_York",
      ),
    ).toBe("day_of");
  });
});

describe("buildEventFinancialReport", () => {
  const categories = [CAT_TICKETS, CAT_DONATIONS, CAT_CONTRACT, CAT_FEES];
  const entries = [
    {
      amountCents: 10000,
      categoryId: CAT_TICKETS.id,
      entryDate: "2026-12-01",
      entryKind: "income" as const,
      eventId: EVENT_XMAS,
      id: "e1",
      isSplit: false,
      memo: "Online presale",
      payee: "Alice",
      referenceNumber: "",
      sourceId: "p1",
      sourceRole: "gross",
      sourceType: "ticket" as const,
      status: "active" as const,
      ticketChannel: "presale" as const,
    },
    {
      amountCents: 4000,
      categoryId: CAT_TICKETS.id,
      entryDate: "2026-12-12",
      entryKind: "income" as const,
      eventId: EVENT_XMAS,
      id: "e2",
      isSplit: false,
      memo: "Online day-of",
      payee: "Bob",
      referenceNumber: "",
      sourceId: "p2",
      sourceRole: "gross",
      sourceType: "ticket" as const,
      status: "active" as const,
      ticketChannel: "day_of" as const,
    },
    {
      amountCents: 50000,
      categoryId: CAT_TICKETS.id,
      entryDate: "2026-12-14",
      entryKind: "income" as const,
      eventId: EVENT_XMAS,
      id: "e3",
      isSplit: false,
      memo: "Door cash",
      payee: "Box office",
      referenceNumber: "",
      sourceId: null,
      sourceRole: null,
      sourceType: "manual" as const,
      status: "active" as const,
    },
    {
      amountCents: -83300,
      categoryId: CAT_CONTRACT.id,
      entryDate: "2026-12-12",
      entryKind: "expense" as const,
      eventId: EVENT_XMAS,
      id: "e4",
      isSplit: false,
      memo: "Xmas concert director",
      payee: "Mark Severance",
      referenceNumber: "1283",
      sourceId: null,
      sourceRole: null,
      sourceType: "manual" as const,
      status: "active" as const,
    },
  ];
  const bundleEntries = [
    {
      amountCents: 3000,
      categoryId: CAT_TICKETS.id,
      entryDate: "2026-11-15",
      entryKind: "income" as const,
      id: "b1",
      includedEvents: [
        { advancePriceCents: 2000, eventId: EVENT_XMAS },
        { advancePriceCents: 1000, eventId: EVENT_SPRING },
      ],
      memo: "Season Bundle",
      payee: "Carol",
      referenceNumber: "",
      sourceType: "bundle" as const,
    },
    {
      amountCents: -120,
      categoryId: CAT_FEES.id,
      entryDate: "2026-11-15",
      entryKind: "expense" as const,
      id: "b2",
      includedEvents: [
        { advancePriceCents: 2000, eventId: EVENT_XMAS },
        { advancePriceCents: 1000, eventId: EVENT_SPRING },
      ],
      memo: "Stripe fee",
      payee: "Stripe",
      referenceNumber: "",
      sourceType: "bundle" as const,
    },
  ];

  it("includes presale, day-of, manual, and even bundle allocation sublines", () => {
    const report = buildEventFinancialReport({
      bundleAllocation: "even",
      bundleEntries,
      categories,
      entries,
      eventId: EVENT_XMAS,
      eventStartsAt: "2026-12-12T23:00:00.000Z",
      eventTitle: "2026 Xmas Concert",
    });

    expect(report.totalIncomeCents).toBe(10000 + 4000 + 50000 + 1500);
    expect(report.totalExpenseCents).toBe(83300 + 60);
    expect(report.netCents).toBe(report.totalIncomeCents - report.totalExpenseCents);
    const ticketRow = report.incomeRows.find((r) => r.categoryId === CAT_TICKETS.id);
    expect(ticketRow?.sublines?.map((s) => [s.channel, s.amountCents])).toEqual([
      ["presale", 10000],
      ["day_of", 4000],
      ["bundle", 1500],
      ["manual", 50000],
    ]);
    expect(report.expenseItems.map((e) => [e.payee, e.referenceNumber, e.amountCents])).toEqual([
      ["Stripe (bundle allocation)", "", 60],
      ["Mark Severance", "1283", 83300],
    ]);
  });

  it("supports proportional and exclude bundle allocation modes", () => {
    const prop = buildEventFinancialReport({
      bundleAllocation: "proportional",
      bundleEntries,
      categories,
      entries,
      eventId: EVENT_XMAS,
      eventStartsAt: "2026-12-12T23:00:00.000Z",
      eventTitle: "2026 Xmas Concert",
    });
    expect(prop.totalIncomeCents).toBe(10000 + 4000 + 50000 + 2000);
    expect(prop.totalExpenseCents).toBe(83300 + 80);

    const excl = buildEventFinancialReport({
      bundleAllocation: "exclude",
      bundleEntries,
      categories,
      entries,
      eventId: EVENT_XMAS,
      eventStartsAt: "2026-12-12T23:00:00.000Z",
      eventTitle: "2026 Xmas Concert",
    });
    expect(excl.totalIncomeCents).toBe(10000 + 4000 + 50000);
    expect(excl.totalExpenseCents).toBe(83300);
  });
});

describe("buildTransactionDetailReport", () => {
  it("groups by category, expands splits without double counting, and computes running balance", () => {
    const report = buildTransactionDetailReport({
      account: null,
      categories: [CAT_TICKETS, CAT_CONTRACT, CAT_FEES],
      categoryId: null,
      endDate: "2026-12-31",
      entries: [
        {
          account: "bank",
          amountCents: 10000,
          categoryId: CAT_TICKETS.id,
          entryDate: "2026-12-14",
          entryKind: "income",
          eventTitle: "Xmas Concert",
          id: "00000000-0000-4000-8000-000000000001",
          isSplit: false,
          memo: "Door",
          payee: "Deposit",
          referenceNumber: "",
          sourceType: "manual",
          status: "active",
        },
        {
          account: "bank",
          amountCents: -15000,
          categoryId: null,
          entryDate: "2026-12-12",
          entryKind: "expense",
          eventTitle: null,
          id: "00000000-0000-4000-8000-000000000002",
          isSplit: true,
          memo: "Combined check",
          payee: "Mark",
          referenceNumber: "1283",
          sourceType: "manual",
          splits: [
            {
              amountCents: -10000,
              categoryId: CAT_CONTRACT.id,
              eventTitle: "Xmas Concert",
              memo: "Director",
            },
            {
              amountCents: -5000,
              categoryId: CAT_FEES.id,
              eventTitle: null,
              memo: "Reimbursement",
            },
          ],
          status: "active",
        },
      ],
      label: "December 2026",
      startDate: "2026-12-01",
    });

    expect(report.totalIncomeCents).toBe(10000);
    expect(report.totalExpenseCents).toBe(15000);
    expect(report.netCents).toBe(-5000);
    expect(report.groups).toHaveLength(3);
    expect(report.groups[0]?.categoryName).toBe("Tickets");
    expect(report.groups[0]?.rows[0]?.runningBalanceCents).toBe(10000);
    expect(report.groups[1]?.rows[0]?.referenceNumber).toBe("1283");
    expect(report.groups[1]?.totalCents).toBe(10000);
  });

  it("filters to multiple selected categoryIds when provided", () => {
    const report = buildTransactionDetailReport({
      account: null,
      categories: [CAT_TICKETS, CAT_CONTRACT, CAT_FEES],
      categoryId: null,
      categoryIds: [CAT_TICKETS.id, CAT_FEES.id],
      endDate: "2026-12-31",
      entries: [
        {
          account: "bank",
          amountCents: 10000,
          categoryId: CAT_TICKETS.id,
          entryDate: "2026-12-14",
          entryKind: "income",
          eventTitle: null,
          id: "00000000-0000-4000-8000-000000000001",
          isSplit: false,
          memo: "Door",
          payee: "Deposit",
          referenceNumber: "",
          sourceType: "manual",
          status: "active",
        },
        {
          account: "bank",
          amountCents: -10000,
          categoryId: CAT_CONTRACT.id,
          entryDate: "2026-12-13",
          entryKind: "expense",
          eventTitle: null,
          id: "00000000-0000-4000-8000-000000000002",
          isSplit: false,
          memo: "Director",
          payee: "Mark",
          referenceNumber: "",
          sourceType: "manual",
          status: "active",
        },
        {
          account: "stripe_balance",
          amountCents: -500,
          categoryId: CAT_FEES.id,
          entryDate: "2026-12-14",
          entryKind: "expense",
          eventTitle: null,
          id: "00000000-0000-4000-8000-000000000003",
          isSplit: false,
          memo: "Fee",
          payee: "Stripe",
          referenceNumber: "",
          sourceType: "ticket",
          status: "active",
        },
      ],
      label: "December 2026",
      startDate: "2026-12-01",
    });

    expect(report.categoryId).toBeNull();
    expect(report.categoryIds).toEqual([CAT_TICKETS.id, CAT_FEES.id]);
    expect(report.availableCategoryIds).toEqual([CAT_CONTRACT.id, CAT_TICKETS.id, CAT_FEES.id]);
    expect(report.groups.map((g) => g.categoryName)).toEqual([CAT_TICKETS.name, CAT_FEES.name]);
    expect(report.totalIncomeCents).toBe(10000);
    expect(report.totalExpenseCents).toBe(500);
  });
});

describe("buildCashFlowReport", () => {
  it("reconciles beginning cash + net cash change = ending cash across accounts", () => {
    const report = buildCashFlowReport({
      allEntries: [
        // Prior period income
        {
          account: "bank",
          amountCents: 100000,
          entryDate: "2026-09-15",
          entryKind: "income",
          status: "active",
        },
        // Current period income in stripe + payout transfer to bank + bank expense
        {
          account: "stripe_balance",
          amountCents: 50000,
          entryDate: "2026-10-10",
          entryKind: "income",
          status: "active",
        },
        {
          account: "stripe_balance",
          amountCents: -50000,
          entryDate: "2026-10-15",
          entryKind: "transfer",
          status: "active",
        },
        {
          account: "bank",
          amountCents: 50000,
          entryDate: "2026-10-15",
          entryKind: "transfer",
          status: "active",
        },
        {
          account: "bank",
          amountCents: -20000,
          entryDate: "2026-11-01",
          entryKind: "expense",
          status: "active",
        },
      ],
      endDate: "2026-12-29",
      label: "Q4 2026",
      openingBalances: { bank: 500000, stripe_balance: 0, undeposited_funds: 0 },
      startDate: "2026-10-01",
    });

    expect(report.beginningCashCents).toBe(600000);
    expect(report.operatingIncomeCents).toBe(50000);
    expect(report.operatingExpensesCents).toBe(20000);
    expect(report.operatingNetCashCents).toBe(30000);
    expect(report.netCashChangeCents).toBe(30000);
    expect(report.endingCashCents).toBe(630000);
    expect(report.beginningCashCents + report.netCashChangeCents).toBe(report.endingCashCents);
  });
});
