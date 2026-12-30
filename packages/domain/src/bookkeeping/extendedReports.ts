import {
  ACCOUNT_LABELS,
  type BookkeepingAccount,
  type BookkeepingBundleAllocationMode,
  type BookkeepingCashFlowAccountRow,
  type BookkeepingCashFlowReport,
  type BookkeepingCategory,
  type BookkeepingEntryKind,
  type BookkeepingEventExpenseItem,
  type BookkeepingEventFinancialReport,
  type BookkeepingEventIncomeRow,
  type BookkeepingEventTicketSubline,
  type BookkeepingSourceType,
  type BookkeepingTransactionDetailCategoryGroup,
  type BookkeepingTransactionDetailReport,
  type BookkeepingTransactionDetailRow,
} from "@choir/contracts";

import { entryDateInOrganizationTimeZone } from "./routing";

export interface BundleEventWeight {
  readonly advancePriceCents: number;
  readonly eventId: string;
}

/**
 * Deterministically allocates a signed integer-cent amount from a multi-concert bundle
 * to a single target event, guaranteeing the sum across all included events equals `totalCents`.
 */
export function allocateBundleCents(
  totalCents: number,
  includedEvents: readonly BundleEventWeight[],
  targetEventId: string,
  mode: BookkeepingBundleAllocationMode,
): number {
  if (mode === "exclude" || totalCents === 0 || includedEvents.length === 0) {
    return 0;
  }
  const targetIndex = includedEvents.findIndex((item) => item.eventId === targetEventId);
  if (targetIndex === -1) return 0;
  if (includedEvents.length === 1) return totalCents;

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);

  if (mode === "proportional") {
    const totalWeight = includedEvents.reduce(
      (sum, item) => sum + Math.max(0, item.advancePriceCents),
      0,
    );
    if (totalWeight > 0) {
      const shares = includedEvents.map((item) => {
        const weight = Math.max(0, item.advancePriceCents);
        const exact = (absTotal * weight) / totalWeight;
        const floor = Math.floor(exact);
        return { eventId: item.eventId, floor, remainder: exact - floor };
      });
      const allocated = shares.reduce((sum, s) => sum + s.floor, 0);
      const leftover = absTotal - allocated;
      // Distribute leftover pennies deterministically to highest fractional remainder, then index.
      const order = shares
        .map((s, idx) => ({ idx, remainder: s.remainder }))
        .sort((a, b) => (b.remainder !== a.remainder ? b.remainder - a.remainder : a.idx - b.idx));
      const bonusSet = new Set(order.slice(0, leftover).map((o) => o.idx));
      const targetShare = shares[targetIndex];
      const cents = (targetShare?.floor ?? 0) + (bonusSet.has(targetIndex) ? 1 : 0);
      return sign * cents;
    }
  }

  // Even split (or fallback when advance prices sum to 0).
  const count = includedEvents.length;
  const base = Math.floor(absTotal / count);
  const remainder = absTotal - base * count;
  const cents = base + (targetIndex < remainder ? 1 : 0);
  return sign * cents;
}

/**
 * Classifies an online single-ticket purchase as "presale" (purchased before the concert's
 * calendar day in the event timezone) or "day_of" (purchased on or after the concert's calendar day).
 */
export function classifyTicketSaleChannel(
  purchasedAtIso: string,
  eventStartsAtIso: string,
  timezone: string,
): "presale" | "day_of" {
  const purchaseDate = entryDateInOrganizationTimeZone(purchasedAtIso, timezone);
  const eventDate = entryDateInOrganizationTimeZone(eventStartsAtIso, timezone);
  return purchaseDate >= eventDate ? "day_of" : "presale";
}

export interface EventReportEntryInput {
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingEntryKind;
  readonly eventId: string | null;
  readonly id: string;
  readonly isSplit: boolean;
  readonly memo: string;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly sourceId: string | null;
  readonly sourceRole: string | null;
  readonly sourceType: BookkeepingSourceType;
  readonly splits?: readonly {
    readonly amountCents: number;
    readonly categoryId: string;
    readonly eventId: string | null;
    readonly memo: string;
  }[];
  readonly status: "active" | "voided";
  readonly ticketChannel?: "presale" | "day_of" | null;
}

export interface EventReportBundleEntryInput {
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense";
  readonly id: string;
  readonly includedEvents: readonly BundleEventWeight[];
  readonly memo: string;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly sourceType: BookkeepingSourceType;
}

const TICKET_CHANNEL_LABELS: Readonly<Record<BookkeepingEventTicketSubline["channel"], string>> = {
  bundle: "Online — Bundle allocation",
  day_of: "Online — Day-of",
  manual: "Manual / box office",
  presale: "Online — Pre-sale (Advance)",
};

const TICKET_CHANNEL_ORDER: readonly BookkeepingEventTicketSubline["channel"][] = [
  "presale",
  "day_of",
  "bundle",
  "manual",
];

interface EventIncomeAccumulator {
  amountCents: number;
  categoryId: string | null;
  categoryName: string;
  entryCount: number;
  isTicketCategory: boolean;
  sublines: Map<
    BookkeepingEventTicketSubline["channel"],
    { amountCents: number; entryCount: number }
  >;
}

function addIncomeToAccumulator(
  map: Map<string, EventIncomeAccumulator>,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
  categoryId: string | null,
  amountCents: number,
  ticketChannel: BookkeepingEventTicketSubline["channel"] | null,
): void {
  const key = categoryId ?? "__uncategorized__";
  const category = categoryId ? categoryMap.get(categoryId) : undefined;
  const isTicketCategory = category?.systemKey === "tickets" || ticketChannel !== null;
  let acc = map.get(key);
  if (!acc) {
    acc = {
      amountCents: 0,
      categoryId,
      categoryName: category?.name ?? "Uncategorized",
      entryCount: 0,
      isTicketCategory,
      sublines: new Map(),
    };
    map.set(key, acc);
  }
  acc.amountCents += amountCents;
  acc.entryCount += 1;
  if (isTicketCategory) {
    acc.isTicketCategory = true;
    const ch = ticketChannel ?? "manual";
    const sub = acc.sublines.get(ch) ?? { amountCents: 0, entryCount: 0 };
    sub.amountCents += amountCents;
    sub.entryCount += 1;
    acc.sublines.set(ch, sub);
  }
}

function accumulateSplitEventLines(
  entry: EventReportEntryInput,
  eventId: string,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
  incomeMap: Map<string, EventIncomeAccumulator>,
  expenseItems: BookkeepingEventExpenseItem[],
): { readonly expenseCents: number; readonly incomeCents: number } {
  let incomeCents = 0;
  let expenseCents = 0;
  for (const split of entry.splits ?? []) {
    if (split.eventId !== eventId) continue;
    if (entry.entryKind === "income") {
      addIncomeToAccumulator(incomeMap, categoryMap, split.categoryId, split.amountCents, null);
      incomeCents += split.amountCents;
    } else {
      const displayAmount = -split.amountCents;
      const cat = categoryMap.get(split.categoryId);
      expenseItems.push({
        amountCents: displayAmount,
        categoryId: split.categoryId,
        categoryName: cat?.name ?? "Uncategorized",
        entryDate: entry.entryDate,
        entryId: entry.id,
        memo: split.memo.trim() || entry.memo,
        payee: entry.payee,
        referenceNumber: entry.referenceNumber,
        sourceType: entry.sourceType,
      });
      expenseCents += displayAmount;
    }
  }
  return { expenseCents, incomeCents };
}

function accumulateSingleEventEntry(
  entry: EventReportEntryInput,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
  incomeMap: Map<string, EventIncomeAccumulator>,
  expenseItems: BookkeepingEventExpenseItem[],
): { readonly expenseCents: number; readonly incomeCents: number } {
  if (entry.entryKind === "income") {
    const channel: BookkeepingEventTicketSubline["channel"] | null =
      entry.sourceType === "ticket"
        ? (entry.ticketChannel ?? "presale")
        : entry.sourceType === "bundle"
          ? "bundle"
          : null;
    addIncomeToAccumulator(incomeMap, categoryMap, entry.categoryId, entry.amountCents, channel);
    return { expenseCents: 0, incomeCents: entry.amountCents };
  }
  const displayAmount = -entry.amountCents;
  const cat = entry.categoryId ? categoryMap.get(entry.categoryId) : undefined;
  expenseItems.push({
    amountCents: displayAmount,
    categoryId: entry.categoryId,
    categoryName: cat?.name ?? "Uncategorized",
    entryDate: entry.entryDate,
    entryId: entry.id,
    memo: entry.memo,
    payee: entry.payee,
    referenceNumber: entry.referenceNumber,
    sourceType: entry.sourceType,
  });
  return { expenseCents: displayAmount, incomeCents: 0 };
}

function accumulateTaggedEventEntries(input: {
  readonly categoryMap: ReadonlyMap<string, BookkeepingCategory>;
  readonly entries: readonly EventReportEntryInput[];
  readonly eventId: string;
  readonly expenseItems: BookkeepingEventExpenseItem[];
  readonly incomeMap: Map<string, EventIncomeAccumulator>;
}): { readonly totalExpenseCents: number; readonly totalIncomeCents: number } {
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;

  for (const entry of input.entries) {
    if (entry.status !== "active") continue;
    if (entry.entryKind !== "income" && entry.entryKind !== "expense") continue;

    if (entry.isSplit && entry.splits && entry.splits.length > 0) {
      const delta = accumulateSplitEventLines(
        entry,
        input.eventId,
        input.categoryMap,
        input.incomeMap,
        input.expenseItems,
      );
      totalIncomeCents += delta.incomeCents;
      totalExpenseCents += delta.expenseCents;
      continue;
    }

    if (entry.eventId !== input.eventId) continue;
    const delta = accumulateSingleEventEntry(
      entry,
      input.categoryMap,
      input.incomeMap,
      input.expenseItems,
    );
    totalIncomeCents += delta.incomeCents;
    totalExpenseCents += delta.expenseCents;
  }

  return { totalExpenseCents, totalIncomeCents };
}

function accumulateBundleEntriesForEvent(input: {
  readonly bundleAllocation: BookkeepingBundleAllocationMode;
  readonly bundleEntries: readonly EventReportBundleEntryInput[];
  readonly categoryMap: ReadonlyMap<string, BookkeepingCategory>;
  readonly eventId: string;
  readonly eventStartsAt: string;
  readonly expenseItems: BookkeepingEventExpenseItem[];
  readonly incomeMap: Map<string, EventIncomeAccumulator>;
}): { readonly totalExpenseCents: number; readonly totalIncomeCents: number } {
  if (input.bundleAllocation === "exclude") {
    return { totalExpenseCents: 0, totalIncomeCents: 0 };
  }

  let totalIncomeCents = 0;
  let totalExpenseCents = 0;
  let allocatedBundleFeeCents = 0;
  let allocatedBundleFeeCategoryId: string | null = null;
  let lastBundleFeeDate = "";

  for (const bundleEntry of input.bundleEntries) {
    const allocated = allocateBundleCents(
      bundleEntry.amountCents,
      bundleEntry.includedEvents,
      input.eventId,
      input.bundleAllocation,
    );
    if (allocated === 0) continue;

    if (bundleEntry.entryKind === "income") {
      const channel = bundleEntry.sourceType === "bundle" ? "bundle" : null;
      addIncomeToAccumulator(
        input.incomeMap,
        input.categoryMap,
        bundleEntry.categoryId,
        allocated,
        channel,
      );
      totalIncomeCents += allocated;
    } else {
      const displayAmount = -allocated;
      allocatedBundleFeeCents += displayAmount;
      allocatedBundleFeeCategoryId = bundleEntry.categoryId;
      if (bundleEntry.entryDate > lastBundleFeeDate) {
        lastBundleFeeDate = bundleEntry.entryDate;
      }
      totalExpenseCents += displayAmount;
    }
  }

  if (allocatedBundleFeeCents !== 0) {
    const cat = allocatedBundleFeeCategoryId
      ? input.categoryMap.get(allocatedBundleFeeCategoryId)
      : undefined;
    input.expenseItems.push({
      amountCents: allocatedBundleFeeCents,
      categoryId: allocatedBundleFeeCategoryId,
      categoryName: cat?.name ?? "Financial expenses/fees",
      entryDate: lastBundleFeeDate || input.eventStartsAt.slice(0, 10),
      entryId: `bundle-fees:${input.eventId}`,
      memo: "Allocated Stripe processing fees from multi-concert bundles",
      payee: "Stripe (bundle allocation)",
      referenceNumber: "",
      sourceType: "bundle",
    });
  }

  return { totalExpenseCents, totalIncomeCents };
}

function finalizeEventIncomeRows(
  incomeMap: ReadonlyMap<string, EventIncomeAccumulator>,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
): BookkeepingEventIncomeRow[] {
  return [...incomeMap.values()]
    .sort((a, b) => {
      const aSort = a.categoryId ? (categoryMap.get(a.categoryId)?.sortOrder ?? 9999) : 99999;
      const bSort = b.categoryId ? (categoryMap.get(b.categoryId)?.sortOrder ?? 9999) : 99999;
      if (aSort !== bSort) return aSort - bSort;
      return a.categoryName.localeCompare(b.categoryName);
    })
    .map((item) => {
      if (!item.isTicketCategory || item.sublines.size === 0) {
        return {
          amountCents: item.amountCents,
          categoryId: item.categoryId,
          categoryName: item.categoryName,
          entryCount: item.entryCount,
        };
      }
      const sublines: BookkeepingEventTicketSubline[] = [];
      for (const channel of TICKET_CHANNEL_ORDER) {
        const sub = item.sublines.get(channel);
        if (sub && (sub.amountCents !== 0 || sub.entryCount > 0)) {
          sublines.push({
            amountCents: sub.amountCents,
            channel,
            entryCount: sub.entryCount,
            label: TICKET_CHANNEL_LABELS[channel],
          });
        }
      }
      return {
        amountCents: item.amountCents,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        entryCount: item.entryCount,
        ...(sublines.length > 0 ? { sublines } : {}),
      };
    });
}

export function buildEventFinancialReport(input: {
  readonly bundleAllocation: BookkeepingBundleAllocationMode;
  readonly bundleEntries: readonly EventReportBundleEntryInput[];
  readonly categories: readonly BookkeepingCategory[];
  readonly entries: readonly EventReportEntryInput[];
  readonly eventId: string;
  readonly eventStartsAt: string;
  readonly eventTitle: string;
}): BookkeepingEventFinancialReport {
  const categoryMap = new Map<string, BookkeepingCategory>();
  for (const cat of input.categories) {
    categoryMap.set(cat.id, cat);
  }

  const incomeMap = new Map<string, EventIncomeAccumulator>();
  const expenseItems: BookkeepingEventExpenseItem[] = [];

  const direct = accumulateTaggedEventEntries({
    categoryMap,
    entries: input.entries,
    eventId: input.eventId,
    expenseItems,
    incomeMap,
  });
  const bundles = accumulateBundleEntriesForEvent({
    bundleAllocation: input.bundleAllocation,
    bundleEntries: input.bundleEntries,
    categoryMap,
    eventId: input.eventId,
    eventStartsAt: input.eventStartsAt,
    expenseItems,
    incomeMap,
  });

  const totalIncomeCents = direct.totalIncomeCents + bundles.totalIncomeCents;
  const totalExpenseCents = direct.totalExpenseCents + bundles.totalExpenseCents;

  expenseItems.sort((a, b) => {
    if (a.entryDate !== b.entryDate) return a.entryDate.localeCompare(b.entryDate);
    if (a.payee !== b.payee) return a.payee.localeCompare(b.payee);
    return a.entryId.localeCompare(b.entryId);
  });

  return {
    bundleAllocation: input.bundleAllocation,
    eventId: input.eventId,
    eventStartsAt: input.eventStartsAt,
    eventTitle: input.eventTitle,
    expenseItems,
    incomeRows: finalizeEventIncomeRows(incomeMap, categoryMap),
    netCents: totalIncomeCents - totalExpenseCents,
    totalExpenseCents,
    totalIncomeCents,
  };
}

export interface TransactionDetailEntryInput {
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingEntryKind;
  readonly eventTitle: string | null;
  readonly id: string;
  readonly isSplit: boolean;
  readonly memo: string;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly sourceType: BookkeepingSourceType;
  readonly splits?: readonly {
    readonly amountCents: number;
    readonly categoryId: string;
    readonly eventTitle: string | null;
    readonly memo: string;
  }[];
  readonly status: "active" | "voided";
}

export function buildTransactionDetailReport(input: {
  readonly account: BookkeepingAccount | null;
  readonly categories: readonly BookkeepingCategory[];
  readonly categoryId: string | null;
  readonly categoryIds?: readonly string[];
  readonly endDate: string;
  readonly entries: readonly TransactionDetailEntryInput[];
  readonly label: string;
  readonly startDate: string;
}): BookkeepingTransactionDetailReport {
  const categoryMap = new Map<string, BookkeepingCategory>();
  for (const cat of input.categories) {
    categoryMap.set(cat.id, cat);
  }
  const selectedCategoryIds =
    input.categoryIds && input.categoryIds.length > 0
      ? [...new Set(input.categoryIds)]
      : input.categoryId !== null
        ? [input.categoryId]
        : [];
  const selectedCategorySet = new Set(selectedCategoryIds);

  interface MutableGroup {
    categoryId: string | null;
    categoryName: string;
    kind: "income" | "expense";
    rows: BookkeepingTransactionDetailRow[];
    totalCents: number;
  }

  const groupMap = new Map<string, MutableGroup>();
  const availableCategoryIdSet = new Set<string>();
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;

  const sortedEntries = [...input.entries]
    .filter(
      (entry) =>
        entry.status === "active" &&
        (entry.entryKind === "income" || entry.entryKind === "expense") &&
        entry.entryDate >= input.startDate &&
        entry.entryDate <= input.endDate &&
        (input.account === null || entry.account === input.account),
    )
    .sort((a, b) =>
      a.entryDate !== b.entryDate
        ? a.entryDate.localeCompare(b.entryDate)
        : a.id.localeCompare(b.id),
    );

  const pushLine = (line: {
    readonly account: BookkeepingAccount;
    readonly amountCents: number;
    readonly categoryId: string | null;
    readonly entryDate: string;
    readonly entryId: string;
    readonly entryKind: "income" | "expense";
    readonly eventTitle: string | null;
    readonly memo: string;
    readonly payee: string;
    readonly referenceNumber: string;
    readonly sourceType: BookkeepingSourceType;
  }) => {
    if (line.categoryId !== null) {
      availableCategoryIdSet.add(line.categoryId);
    }
    if (
      selectedCategorySet.size > 0 &&
      (line.categoryId === null || !selectedCategorySet.has(line.categoryId))
    ) {
      return;
    }
    const category = line.categoryId ? categoryMap.get(line.categoryId) : undefined;
    const categoryName = category?.name ?? "Uncategorized";
    const groupKey = `${line.entryKind}:${line.categoryId ?? "__uncategorized__"}`;
    const displayAmount = line.entryKind === "income" ? line.amountCents : -line.amountCents;

    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        categoryId: line.categoryId,
        categoryName,
        kind: line.entryKind,
        rows: [],
        totalCents: 0,
      };
      groupMap.set(groupKey, group);
    }

    group.totalCents += displayAmount;
    group.rows.push({
      account: line.account,
      amountCents: displayAmount,
      entryDate: line.entryDate,
      entryId: line.entryId,
      entryKind: line.entryKind,
      eventTitle: line.eventTitle,
      memo: line.memo,
      payee: line.payee,
      referenceNumber: line.referenceNumber,
      runningBalanceCents: group.totalCents,
      sourceType: line.sourceType,
    });

    if (line.entryKind === "income") {
      totalIncomeCents += displayAmount;
    } else {
      totalExpenseCents += displayAmount;
    }
  };

  for (const entry of sortedEntries) {
    const kind = entry.entryKind === "income" ? "income" : "expense";
    if (entry.isSplit && entry.splits && entry.splits.length > 0) {
      for (const split of entry.splits) {
        pushLine({
          account: entry.account,
          amountCents: split.amountCents,
          categoryId: split.categoryId,
          entryDate: entry.entryDate,
          entryId: entry.id,
          entryKind: kind,
          eventTitle: split.eventTitle ?? entry.eventTitle,
          memo: split.memo.trim() || entry.memo,
          payee: entry.payee,
          referenceNumber: entry.referenceNumber,
          sourceType: entry.sourceType,
        });
      }
    } else {
      pushLine({
        account: entry.account,
        amountCents: entry.amountCents,
        categoryId: entry.categoryId,
        entryDate: entry.entryDate,
        entryId: entry.id,
        entryKind: kind,
        eventTitle: entry.eventTitle,
        memo: entry.memo,
        payee: entry.payee,
        referenceNumber: entry.referenceNumber,
        sourceType: entry.sourceType,
      });
    }
  }

  const groups: BookkeepingTransactionDetailCategoryGroup[] = [...groupMap.values()].sort(
    (a, b) => {
      if (a.kind !== b.kind) return a.kind === "income" ? -1 : 1;
      const aSort = a.categoryId ? (categoryMap.get(a.categoryId)?.sortOrder ?? 9999) : 99999;
      const bSort = b.categoryId ? (categoryMap.get(b.categoryId)?.sortOrder ?? 9999) : 99999;
      if (aSort !== bSort) return aSort - bSort;
      return a.categoryName.localeCompare(b.categoryName);
    },
  );

  return {
    account: input.account,
    availableCategoryIds: [...availableCategoryIdSet],
    categoryId: selectedCategoryIds.length === 1 ? (selectedCategoryIds[0] ?? null) : null,
    categoryIds: selectedCategoryIds,
    endDate: input.endDate,
    groups,
    label: input.label,
    netCents: totalIncomeCents - totalExpenseCents,
    startDate: input.startDate,
    totalExpenseCents,
    totalIncomeCents,
  };
}

export interface CashFlowEntryInput {
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly entryDate: string;
  readonly entryKind: BookkeepingEntryKind;
  readonly status: "active" | "voided";
}

export interface CashFlowOpeningBalances {
  readonly bank: number;
  readonly stripe_balance: number;
  readonly undeposited_funds: number;
}

const CASH_FLOW_ACCOUNT_ORDER: readonly BookkeepingAccount[] = [
  "bank",
  "stripe_balance",
  "undeposited_funds",
];

function computeCashFlowPeriod(
  openingBalances: CashFlowOpeningBalances,
  allEntries: readonly CashFlowEntryInput[],
  startDate: string,
  endDate: string,
): {
  readonly accounts: BookkeepingCashFlowAccountRow[];
  readonly beginningCashCents: number;
  readonly endingCashCents: number;
  readonly netCashChangeCents: number;
  readonly operatingExpensesCents: number;
  readonly operatingIncomeCents: number;
  readonly operatingNetCashCents: number;
} {
  const beginningByAccount = new Map<BookkeepingAccount, number>([
    ["bank", openingBalances.bank],
    ["stripe_balance", openingBalances.stripe_balance],
    ["undeposited_funds", openingBalances.undeposited_funds],
  ]);
  const periodChangeByAccount = new Map<BookkeepingAccount, number>([
    ["bank", 0],
    ["stripe_balance", 0],
    ["undeposited_funds", 0],
  ]);

  let operatingIncomeCents = 0;
  let operatingExpensesCents = 0;

  for (const entry of allEntries) {
    if (entry.status !== "active") continue;
    if (entry.entryDate < startDate) {
      beginningByAccount.set(
        entry.account,
        (beginningByAccount.get(entry.account) ?? 0) + entry.amountCents,
      );
    } else if (entry.entryDate <= endDate) {
      periodChangeByAccount.set(
        entry.account,
        (periodChangeByAccount.get(entry.account) ?? 0) + entry.amountCents,
      );
      if (entry.entryKind === "income") {
        operatingIncomeCents += entry.amountCents;
      } else if (entry.entryKind === "expense") {
        operatingExpensesCents += -entry.amountCents;
      }
    }
  }

  let beginningCashCents = 0;
  let netCashChangeCents = 0;
  let endingCashCents = 0;

  const accounts: BookkeepingCashFlowAccountRow[] = CASH_FLOW_ACCOUNT_ORDER.map((account) => {
    const beginningBalanceCents = beginningByAccount.get(account) ?? 0;
    const netChangeCents = periodChangeByAccount.get(account) ?? 0;
    const endingBalanceCents = beginningBalanceCents + netChangeCents;
    beginningCashCents += beginningBalanceCents;
    netCashChangeCents += netChangeCents;
    endingCashCents += endingBalanceCents;
    return {
      account,
      beginningBalanceCents,
      endingBalanceCents,
      label: ACCOUNT_LABELS[account],
      netChangeCents,
    };
  });

  return {
    accounts,
    beginningCashCents,
    endingCashCents,
    netCashChangeCents,
    operatingExpensesCents,
    operatingIncomeCents,
    operatingNetCashCents: operatingIncomeCents - operatingExpensesCents,
  };
}

export function buildCashFlowReport(input: {
  readonly allEntries: readonly CashFlowEntryInput[];
  readonly comparison?: {
    readonly endDate: string;
    readonly label: string;
    readonly startDate: string;
  } | null;
  readonly endDate: string;
  readonly label: string;
  readonly openingBalances: CashFlowOpeningBalances;
  readonly startDate: string;
}): BookkeepingCashFlowReport {
  const current = computeCashFlowPeriod(
    input.openingBalances,
    input.allEntries,
    input.startDate,
    input.endDate,
  );
  const comp = input.comparison
    ? computeCashFlowPeriod(
        input.openingBalances,
        input.allEntries,
        input.comparison.startDate,
        input.comparison.endDate,
      )
    : null;

  return {
    accounts: current.accounts,
    beginningCashCents: current.beginningCashCents,
    comparisonBeginningCashCents: comp ? comp.beginningCashCents : null,
    comparisonEndDate: input.comparison?.endDate ?? null,
    comparisonEndingCashCents: comp ? comp.endingCashCents : null,
    comparisonLabel: input.comparison?.label ?? null,
    comparisonNetCashChangeCents: comp ? comp.netCashChangeCents : null,
    comparisonOperatingExpensesCents: comp ? comp.operatingExpensesCents : null,
    comparisonOperatingIncomeCents: comp ? comp.operatingIncomeCents : null,
    comparisonStartDate: input.comparison?.startDate ?? null,
    endDate: input.endDate,
    endingCashCents: current.endingCashCents,
    label: input.label,
    netCashChangeCents: current.netCashChangeCents,
    operatingExpensesCents: current.operatingExpensesCents,
    operatingIncomeCents: current.operatingIncomeCents,
    operatingNetCashCents: current.operatingNetCashCents,
    startDate: input.startDate,
  };
}
