import {
  FORM_990_LINE_LABELS,
  FORM_990_N_THRESHOLD_CENTS,
  FUNCTIONAL_CLASS_LABELS,
  type BookkeepingCategory,
  type BookkeepingEntryKind,
  type BookkeepingForm990AnnualReceipts,
  type BookkeepingForm990FunctionalRow,
  type BookkeepingForm990Line,
  type BookkeepingForm990LineRow,
  type BookkeepingForm990Summary,
  type BookkeepingForm990UnmappedRow,
  type BookkeepingFunctionalClass,
  type BookkeepingIncomeExpenseReport,
  type BookkeepingReportCategoryRow,
} from "@choir/contracts";

import { fiscalYearRange } from "./fiscalYear";

export const FORM_990_DISCLAIMER =
  "Preparation worksheet only. This summary is not tax advice and does not file anything with the IRS. Review figures with your accountant or tax preparer before filing.";

export interface ReportLedgerEntryInput {
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingEntryKind;
  readonly id: string;
  readonly isSplit: boolean;
  readonly splits?: readonly {
    readonly amountCents: number;
    readonly categoryId: string;
  }[];
  readonly status: "active" | "voided";
}

interface ExpandedReportLine {
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryKind: "income" | "expense";
}

/**
 * Expands active income/expense entries into reporting lines.
 * Splits expand to their child lines so the parent total is NEVER double-counted.
 * Transfers, deposits, and voided entries are always excluded from income & expense.
 */
function expandReportLines(entries: readonly ReportLedgerEntryInput[]): ExpandedReportLine[] {
  const lines: ExpandedReportLine[] = [];
  for (const entry of entries) {
    if (entry.status !== "active") continue;
    if (entry.entryKind !== "income" && entry.entryKind !== "expense") continue;
    if (entry.isSplit && entry.splits && entry.splits.length > 0) {
      for (const split of entry.splits) {
        lines.push({
          amountCents: split.amountCents,
          categoryId: split.categoryId,
          entryKind: entry.entryKind,
        });
      }
    } else {
      lines.push({
        amountCents: entry.amountCents,
        categoryId: entry.categoryId,
        entryKind: entry.entryKind,
      });
    }
  }
  return lines;
}

interface CategoryAccumulator {
  amountCents: number;
  categoryId: string | null;
  categoryName: string;
  comparisonAmountCents: number;
  entryCount: number;
}

function accumulatePeriod(
  entries: readonly ReportLedgerEntryInput[],
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
  target: "current" | "comparison",
): {
  readonly expenses: Map<string, CategoryAccumulator>;
  readonly income: Map<string, CategoryAccumulator>;
  readonly totalExpenseCents: number;
  readonly totalIncomeCents: number;
} {
  const income = new Map<string, CategoryAccumulator>();
  const expenses = new Map<string, CategoryAccumulator>();
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;

  for (const line of expandReportLines(entries)) {
    const key = line.categoryId ?? "__uncategorized__";
    const category = line.categoryId ? categoryMap.get(line.categoryId) : undefined;
    const categoryName = category?.name ?? "Uncategorized";
    const map = line.entryKind === "income" ? income : expenses;

    // Income lines display as positive income (refunds are negative and reduce total income).
    // Expense lines display as positive expense (signed negative outflows negated).
    const displayAmount = line.entryKind === "income" ? line.amountCents : -line.amountCents;

    let acc = map.get(key);
    if (!acc) {
      acc = {
        amountCents: 0,
        categoryId: line.categoryId,
        categoryName,
        comparisonAmountCents: 0,
        entryCount: 0,
      };
      map.set(key, acc);
    }

    if (target === "current") {
      acc.amountCents += displayAmount;
      acc.entryCount += 1;
      if (line.entryKind === "income") {
        totalIncomeCents += displayAmount;
      } else {
        totalExpenseCents += displayAmount;
      }
    } else {
      acc.comparisonAmountCents += displayAmount;
      if (line.entryKind === "income") {
        totalIncomeCents += displayAmount;
      } else {
        totalExpenseCents += displayAmount;
      }
    }
  }

  return { expenses, income, totalExpenseCents, totalIncomeCents };
}

function mergeAccumulators(
  current: Map<string, CategoryAccumulator>,
  comparison: Map<string, CategoryAccumulator> | null,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
): BookkeepingReportCategoryRow[] {
  const merged = new Map<string, CategoryAccumulator>();
  for (const [key, acc] of current) {
    merged.set(key, { ...acc });
  }
  if (comparison) {
    for (const [key, comp] of comparison) {
      const existing = merged.get(key);
      if (existing) {
        existing.comparisonAmountCents = comp.comparisonAmountCents;
      } else {
        merged.set(key, {
          amountCents: 0,
          categoryId: comp.categoryId,
          categoryName: comp.categoryName,
          comparisonAmountCents: comp.comparisonAmountCents,
          entryCount: 0,
        });
      }
    }
  }

  return [...merged.values()]
    .sort((a, b) => {
      const aSort = a.categoryId ? (categoryMap.get(a.categoryId)?.sortOrder ?? 9999) : 99999;
      const bSort = b.categoryId ? (categoryMap.get(b.categoryId)?.sortOrder ?? 9999) : 99999;
      if (aSort !== bSort) return aSort - bSort;
      return a.categoryName.localeCompare(b.categoryName);
    })
    .map((item) => ({
      amountCents: item.amountCents,
      categoryId: item.categoryId,
      categoryName: item.categoryName,
      comparisonAmountCents: comparison ? item.comparisonAmountCents : null,
      entryCount: item.entryCount,
    }));
}

function buildComparisonSummary(
  compPeriod: NonNullable<Parameters<typeof buildIncomeExpenseReport>[0]["comparison"]> | null,
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
) {
  if (!compPeriod) {
    return {
      comparisonEndDate: null,
      comparisonLabel: null,
      comparisonNetCents: null,
      comparisonStartDate: null,
      comparisonTotalExpenseCents: null,
      comparisonTotalIncomeCents: null,
      expenses: null,
      income: null,
    };
  }
  const comp = accumulatePeriod(
    compPeriod.entries.filter(
      (entry) => entry.entryDate >= compPeriod.startDate && entry.entryDate <= compPeriod.endDate,
    ),
    categoryMap,
    "comparison",
  );
  return {
    comparisonEndDate: compPeriod.endDate,
    comparisonLabel: compPeriod.label,
    comparisonNetCents: comp.totalIncomeCents - comp.totalExpenseCents,
    comparisonStartDate: compPeriod.startDate,
    comparisonTotalExpenseCents: comp.totalExpenseCents,
    comparisonTotalIncomeCents: comp.totalIncomeCents,
    expenses: comp.expenses,
    income: comp.income,
  };
}

export function buildIncomeExpenseReport(input: {
  readonly categories: readonly BookkeepingCategory[];
  readonly comparison?: {
    readonly endDate: string;
    readonly entries: readonly ReportLedgerEntryInput[];
    readonly label: string;
    readonly startDate: string;
  } | null;
  readonly endDate: string;
  readonly entries: readonly ReportLedgerEntryInput[];
  readonly label: string;
  readonly startDate: string;
}): BookkeepingIncomeExpenseReport {
  const categoryMap = new Map<string, BookkeepingCategory>();
  for (const category of input.categories) {
    categoryMap.set(category.id, category);
  }

  const currentPeriodEntries = input.entries.filter(
    (entry) => entry.entryDate >= input.startDate && entry.entryDate <= input.endDate,
  );
  const current = accumulatePeriod(currentPeriodEntries, categoryMap, "current");
  const comp = buildComparisonSummary(input.comparison ?? null, categoryMap);

  return {
    comparisonEndDate: comp.comparisonEndDate,
    comparisonLabel: comp.comparisonLabel,
    comparisonNetCents: comp.comparisonNetCents,
    comparisonStartDate: comp.comparisonStartDate,
    comparisonTotalExpenseCents: comp.comparisonTotalExpenseCents,
    comparisonTotalIncomeCents: comp.comparisonTotalIncomeCents,
    endDate: input.endDate,
    expenseRows: mergeAccumulators(current.expenses, comp.expenses, categoryMap),
    incomeRows: mergeAccumulators(current.income, comp.income, categoryMap),
    label: input.label,
    netCents: current.totalIncomeCents - current.totalExpenseCents,
    startDate: input.startDate,
    totalExpenseCents: current.totalExpenseCents,
    totalIncomeCents: current.totalIncomeCents,
  };
}

const FUNCTIONAL_CLASS_ORDER: readonly BookkeepingFunctionalClass[] = [
  "program",
  "management_general",
  "fundraising",
];

function computeGrossReceiptsCents(entries: readonly ReportLedgerEntryInput[]): number {
  let total = 0;
  for (const line of expandReportLines(entries)) {
    if (line.entryKind === "income") {
      total += line.amountCents;
    }
  }
  return total;
}

type LineAccumulatorMap = Map<
  BookkeepingForm990Line,
  { amountCents: number; byCategory: Map<string, { amountCents: number; name: string }> }
>;

function addMappedLineAmount(
  map: LineAccumulatorMap,
  mappedLine: BookkeepingForm990Line,
  category: BookkeepingCategory,
  displayAmount: number,
): void {
  let bucket = map.get(mappedLine);
  if (!bucket) {
    bucket = { amountCents: 0, byCategory: new Map() };
    map.set(mappedLine, bucket);
  }
  bucket.amountCents += displayAmount;
  const catEntry = bucket.byCategory.get(category.id);
  if (catEntry) {
    catEntry.amountCents += displayAmount;
  } else {
    bucket.byCategory.set(category.id, { amountCents: displayAmount, name: category.name });
  }
}

function addUnmappedAmount(
  map: Map<string, BookkeepingForm990UnmappedRow>,
  kind: "income" | "expense",
  categoryId: string | null,
  categoryName: string,
  displayAmount: number,
): void {
  const key = `${kind}:${categoryId ?? "__none__"}`;
  const prev = map.get(key);
  if (prev) {
    map.set(key, { ...prev, amountCents: prev.amountCents + displayAmount });
  } else {
    map.set(key, { amountCents: displayAmount, categoryId, categoryName, kind });
  }
}

function buildLineRows(map: LineAccumulatorMap): BookkeepingForm990LineRow[] {
  return [...map.entries()]
    .map(([line, bucket]) => ({
      amountCents: bucket.amountCents,
      categories: [...bucket.byCategory.entries()]
        .map(([categoryId, data]) => ({
          amountCents: data.amountCents,
          categoryId,
          categoryName: data.name,
        }))
        .sort((a, b) => a.categoryName.localeCompare(b.categoryName)),
      label: FORM_990_LINE_LABELS[line],
      line,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function computeForm990History(input: {
  readonly allEntries: readonly ReportLedgerEntryInput[];
  readonly booksStartDate: string;
  readonly fiscalYear: number;
  readonly fiscalYearStartMonth: number;
}): {
  readonly annualGrossReceiptsCents: number;
  readonly historyYears: BookkeepingForm990AnnualReceipts[];
  readonly threeYearAverageCents: number;
  readonly yearsIncluded: number;
} {
  const historyYears: BookkeepingForm990AnnualReceipts[] = [];
  for (const yr of [input.fiscalYear - 2, input.fiscalYear - 1, input.fiscalYear]) {
    const range = fiscalYearRange(yr, input.fiscalYearStartMonth);
    if (yr < input.fiscalYear && range.endDate < input.booksStartDate) {
      continue;
    }
    const yearEntries = input.allEntries.filter(
      (entry) => entry.entryDate >= range.startDate && entry.entryDate <= range.endDate,
    );
    historyYears.push({
      endDate: range.endDate,
      fiscalYear: yr,
      grossReceiptsCents: computeGrossReceiptsCents(yearEntries),
      label: range.label,
      startDate: range.startDate,
    });
  }
  const yearsIncluded = Math.max(1, historyYears.length);
  const sumReceipts = historyYears.reduce((sum, item) => sum + item.grossReceiptsCents, 0);
  const threeYearAverageCents = Math.round(sumReceipts / yearsIncluded);
  const annualGrossReceiptsCents =
    historyYears.find((y) => y.fiscalYear === input.fiscalYear)?.grossReceiptsCents ?? 0;
  return { annualGrossReceiptsCents, historyYears, threeYearAverageCents, yearsIncluded };
}

function accumulateForm990Lines(
  entries: readonly ReportLedgerEntryInput[],
  categoryMap: ReadonlyMap<string, BookkeepingCategory>,
) {
  const revLineTotals: LineAccumulatorMap = new Map();
  const expLineTotals: LineAccumulatorMap = new Map();
  const funcTotals = new Map<BookkeepingFunctionalClass, number>([
    ["program", 0],
    ["management_general", 0],
    ["fundraising", 0],
  ]);
  const unmappedTotals = new Map<string, BookkeepingForm990UnmappedRow>();
  let totalRevenueCents = 0;
  let totalExpensesCents = 0;

  for (const line of expandReportLines(entries)) {
    const category = line.categoryId ? categoryMap.get(line.categoryId) : undefined;
    const displayAmount = line.entryKind === "income" ? line.amountCents : -line.amountCents;
    if (line.entryKind === "income") {
      totalRevenueCents += displayAmount;
    } else {
      totalExpensesCents += displayAmount;
      if (category?.functionalClass) {
        funcTotals.set(
          category.functionalClass,
          (funcTotals.get(category.functionalClass) ?? 0) + displayAmount,
        );
      }
    }
    const mappedLine = category?.form990Line ?? null;
    if (!mappedLine || !category) {
      addUnmappedAmount(
        unmappedTotals,
        line.entryKind,
        line.categoryId,
        category?.name ?? "Uncategorized",
        displayAmount,
      );
    } else {
      addMappedLineAmount(
        line.entryKind === "income" ? revLineTotals : expLineTotals,
        mappedLine,
        category,
        displayAmount,
      );
    }
  }

  return {
    expLineTotals,
    funcTotals,
    revLineTotals,
    totalExpensesCents,
    totalRevenueCents,
    unmappedTotals,
  };
}

export function buildForm990Summary(input: {
  readonly allEntries: readonly ReportLedgerEntryInput[];
  readonly booksStartDate: string;
  readonly categories: readonly BookkeepingCategory[];
  readonly fiscalYear: number;
  readonly fiscalYearStartMonth: number;
  readonly thresholdCents?: number;
}): BookkeepingForm990Summary {
  const thresholdCents = input.thresholdCents ?? FORM_990_N_THRESHOLD_CENTS;
  const categoryMap = new Map<string, BookkeepingCategory>();
  for (const category of input.categories) {
    categoryMap.set(category.id, category);
  }

  const targetRange = fiscalYearRange(input.fiscalYear, input.fiscalYearStartMonth);
  const targetEntries = input.allEntries.filter(
    (entry) => entry.entryDate >= targetRange.startDate && entry.entryDate <= targetRange.endDate,
  );
  const history = computeForm990History(input);
  const acc = accumulateForm990Lines(targetEntries, categoryMap);

  const expenseByFunctionalClass: BookkeepingForm990FunctionalRow[] = FUNCTIONAL_CLASS_ORDER.map(
    (functionalClass) => ({
      amountCents: acc.funcTotals.get(functionalClass) ?? 0,
      functionalClass,
      label: FUNCTIONAL_CLASS_LABELS[functionalClass],
    }),
  );

  const unmappedCategories = [...acc.unmappedTotals.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
    return a.categoryName.localeCompare(b.categoryName);
  });

  return {
    annualGrossReceiptsCents: history.annualGrossReceiptsCents,
    disclaimer: FORM_990_DISCLAIMER,
    endDate: targetRange.endDate,
    expenseByFunctionalClass,
    expenseByLine: buildLineRows(acc.expLineTotals),
    fiscalYear: input.fiscalYear,
    label: targetRange.label,
    ninetyNineN: {
      eligible: history.threeYearAverageCents <= thresholdCents,
      hasFullThreeYearHistory: history.yearsIncluded === 3,
      historyYears: history.historyYears,
      thresholdCents,
      threeYearAverageCents: history.threeYearAverageCents,
      yearsIncluded: history.yearsIncluded,
    },
    revenueByLine: buildLineRows(acc.revLineTotals),
    startDate: targetRange.startDate,
    totalExpensesCents: acc.totalExpensesCents,
    totalRevenueCents: acc.totalRevenueCents,
    unmappedCategories,
  };
}
