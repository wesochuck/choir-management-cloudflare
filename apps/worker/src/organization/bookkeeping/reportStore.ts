import type { SqlStorageValue } from "@cloudflare/workers-types";
import type {
  BookkeepingAccount,
  BookkeepingForm990Query,
  BookkeepingForm990Summary,
  BookkeepingIncomeExpenseQuery,
  BookkeepingIncomeExpenseReport,
  BookkeepingLedgerCsvQuery,
  BookkeepingLedgerEntry,
  BookkeepingSplitLine,
} from "@choir/contracts";
import {
  buildForm990Summary,
  buildIncomeExpenseReport,
  datePartInTimeZone,
  fiscalQuarterRangeForDate,
  fiscalQuartersForYear,
  fiscalYearRange,
  fiscalYearRangeForDate,
  renderBookkeepingLedgerCsv,
  type ReportLedgerEntryInput,
} from "@choir/domain";

import { listBookkeepingCategoriesFromStore } from "./categoryStore";
import {
  assertOrganizationIdentity,
  readBookkeepingSettingsFromStore,
  type BookkeepingStorage,
} from "./settingsStore";

interface RawReportEntryRow {
  readonly [key: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingLedgerEntry["entryKind"];
  readonly id: string;
  readonly isSplit: number;
  readonly status: BookkeepingLedgerEntry["status"];
}

interface RawSplitRow {
  readonly [key: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly entryId: string;
  readonly eventId: string | null;
  readonly eventTitle: string | null;
  readonly id: string;
  readonly memo: string;
  readonly seriesId: string | null;
  readonly seriesName: string | null;
  readonly sortOrder: number;
}

interface RawFullEntryRow {
  readonly [key: string]: SqlStorageValue;
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly depositId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingLedgerEntry["entryKind"];
  readonly eventId: string | null;
  readonly eventTitle: string | null;
  readonly id: string;
  readonly importLineId: string | null;
  readonly isSplit: number;
  readonly memo: string;
  readonly payee: string;
  readonly priorPeriodTransfer: number;
  readonly reconciliationId: string | null;
  readonly referenceNumber: string;
  readonly seriesId: string | null;
  readonly seriesName: string | null;
  readonly sourceId: string | null;
  readonly sourceRole: BookkeepingLedgerEntry["sourceRole"];
  readonly sourceType: BookkeepingLedgerEntry["sourceType"];
  readonly status: BookkeepingLedgerEntry["status"];
  readonly transferGroupId: string | null;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export function readOrganizationTimeZone(
  storage: BookkeepingStorage,
  organizationId: string,
): string {
  const row = storage.sql
    .exec<{ readonly timezone: string | null }>(
      "SELECT timezone FROM organization_metadata WHERE organization_id = ? LIMIT 1",
      organizationId,
    )
    .toArray()
    .at(0);
  return row?.timezone && row.timezone.trim().length > 0 ? row.timezone : "UTC";
}

export function loadSplitsByEntryId(
  storage: BookkeepingStorage,
  entryIds: readonly string[],
): Map<string, BookkeepingSplitLine[]> {
  const map = new Map<string, BookkeepingSplitLine[]>();
  if (entryIds.length === 0) return map;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < entryIds.length; i += CHUNK_SIZE) {
    const chunk = entryIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<RawSplitRow>(
        `SELECT s.id, s.entry_id AS entryId, s.category_id AS categoryId,
                c.name AS categoryName, s.amount_cents AS amountCents,
                s.memo, s.event_id AS eventId, ev.title AS eventTitle,
                s.series_id AS seriesId, ps.name AS seriesName,
                s.sort_order AS sortOrder
         FROM ledger_entry_splits s
         INNER JOIN bookkeeping_categories c ON c.id = s.category_id
         LEFT JOIN events ev ON ev.id = s.event_id
         LEFT JOIN performance_series ps ON ps.id = s.series_id
         WHERE s.entry_id IN (${placeholders})
         ORDER BY s.entry_id, s.sort_order`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) {
      let list = map.get(row.entryId);
      if (!list) {
        list = [];
        map.set(row.entryId, list);
      }
      list.push({
        amountCents: row.amountCents,
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        eventId: row.eventId,
        eventTitle: row.eventTitle,
        id: row.id,
        memo: row.memo,
        seriesId: row.seriesId,
        seriesName: row.seriesName,
        sortOrder: row.sortOrder,
      });
    }
  }
  return map;
}

function loadReportEntries(
  storage: BookkeepingStorage,
  startDate: string,
  endDate: string,
): ReportLedgerEntryInput[] {
  const rows = storage.sql
    .exec<RawReportEntryRow>(
      `SELECT id, entry_date AS entryDate, amount_cents AS amountCents,
              entry_kind AS entryKind, category_id AS categoryId,
              is_split AS isSplit, status
       FROM ledger_entries
       WHERE status = 'active'
         AND entry_kind IN ('income', 'expense')
         AND entry_date >= ? AND entry_date <= ?
       ORDER BY entry_date ASC, id ASC`,
      startDate,
      endDate,
    )
    .toArray();

  const splitEntryIds = rows.filter((r) => r.isSplit === 1).map((r) => r.id);
  const splitsMap = loadSplitsByEntryId(storage, splitEntryIds);

  return rows.map((row): ReportLedgerEntryInput => {
    const base: ReportLedgerEntryInput = {
      amountCents: row.amountCents,
      categoryId: row.categoryId,
      entryDate: row.entryDate,
      entryKind: row.entryKind,
      id: row.id,
      isSplit: row.isSplit === 1,
      status: row.status,
    };
    if (row.isSplit === 1) {
      return {
        ...base,
        splits: (splitsMap.get(row.id) ?? []).map((s) => ({
          amountCents: s.amountCents,
          categoryId: s.categoryId,
        })),
      };
    }
    return base;
  });
}

interface ResolvedReportPeriod {
  readonly comparisonRange: {
    readonly endDate: string;
    readonly label: string;
    readonly startDate: string;
  } | null;
  readonly endDate: string;
  readonly label: string;
  readonly startDate: string;
}

function resolveCustomPeriod(
  startInput: string,
  endInput: string,
  compare: boolean,
): ResolvedReportPeriod {
  const startDate = startInput <= endInput ? startInput : endInput;
  const endDate = startInput <= endInput ? endInput : startInput;
  if (!compare) {
    return { comparisonRange: null, endDate, label: `${startDate} to ${endDate}`, startDate };
  }
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  const spanDays = Math.round((endMs - startMs) / 86_400_000) + 1;
  const compEnd = new Date(startMs - 86_400_000).toISOString().slice(0, 10);
  const compStart = new Date(startMs - spanDays * 86_400_000).toISOString().slice(0, 10);
  return {
    comparisonRange: {
      endDate: compEnd,
      label: `${compStart} to ${compEnd}`,
      startDate: compStart,
    },
    endDate,
    label: `${startDate} to ${endDate}`,
    startDate,
  };
}

function resolveQuarterPeriod(
  targetFy: number,
  quarter: number,
  fiscalYearStartMonth: number,
  compare: boolean,
): ResolvedReportPeriod {
  const quarters = fiscalQuartersForYear(targetFy, fiscalYearStartMonth);
  const qIndex = quarter - 1;
  const targetQ = quarters[qIndex] ?? quarters[0];
  if (!targetQ) {
    throw new Error("Unable to resolve fiscal quarter range.");
  }
  if (!compare) {
    return {
      comparisonRange: null,
      endDate: targetQ.endDate,
      label: targetQ.label,
      startDate: targetQ.startDate,
    };
  }
  const prevYear = targetQ.quarter === 1 ? targetFy - 1 : targetFy;
  const prevQIndex = targetQ.quarter === 1 ? 3 : qIndex - 1;
  const prevQuarters = fiscalQuartersForYear(prevYear, fiscalYearStartMonth);
  const prevQ = prevQuarters[prevQIndex] ?? prevQuarters[0];
  return {
    comparisonRange: prevQ
      ? { endDate: prevQ.endDate, label: prevQ.label, startDate: prevQ.startDate }
      : null,
    endDate: targetQ.endDate,
    label: targetQ.label,
    startDate: targetQ.startDate,
  };
}

export function resolveIncomeExpensePeriod(
  query: BookkeepingIncomeExpenseQuery,
  fiscalYearStartMonth: number,
  today: string,
): ResolvedReportPeriod {
  if (query.period === "custom" && query.startDate && query.endDate) {
    return resolveCustomPeriod(query.startDate, query.endDate, query.compare);
  }
  const currentFy = fiscalYearRangeForDate(today, fiscalYearStartMonth);
  const targetFy = query.fiscalYear ?? currentFy.fiscalYear;
  if (query.period === "fiscal_quarter") {
    const currentQ = fiscalQuarterRangeForDate(today, fiscalYearStartMonth);
    return resolveQuarterPeriod(
      targetFy,
      query.quarter ?? currentQ.quarter,
      fiscalYearStartMonth,
      query.compare,
    );
  }
  const range = fiscalYearRange(targetFy, fiscalYearStartMonth);
  if (!query.compare) {
    return {
      comparisonRange: null,
      endDate: range.endDate,
      label: range.label,
      startDate: range.startDate,
    };
  }
  const prev = fiscalYearRange(targetFy - 1, fiscalYearStartMonth);
  return {
    comparisonRange: { endDate: prev.endDate, label: prev.label, startDate: prev.startDate },
    endDate: range.endDate,
    label: range.label,
    startDate: range.startDate,
  };
}

export function readIncomeExpenseReportFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingIncomeExpenseQuery,
): BookkeepingIncomeExpenseReport {
  assertOrganizationIdentity(storage, organizationId);
  const settings = readBookkeepingSettingsFromStore(storage, organizationId);
  const categories = listBookkeepingCategoriesFromStore(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);
  const today = datePartInTimeZone(new Date(), tz);
  const period = resolveIncomeExpensePeriod(query, settings.fiscalYearStartMonth, today);

  const entries = loadReportEntries(storage, period.startDate, period.endDate);
  const comparison = period.comparisonRange
    ? {
        ...period.comparisonRange,
        entries: loadReportEntries(
          storage,
          period.comparisonRange.startDate,
          period.comparisonRange.endDate,
        ),
      }
    : null;

  return buildIncomeExpenseReport({
    categories,
    comparison,
    endDate: period.endDate,
    entries,
    label: period.label,
    startDate: period.startDate,
  });
}

export function readForm990SummaryFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingForm990Query,
): BookkeepingForm990Summary {
  assertOrganizationIdentity(storage, organizationId);
  const settings = readBookkeepingSettingsFromStore(storage, organizationId);
  const categories = listBookkeepingCategoriesFromStore(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);
  const today = datePartInTimeZone(new Date(), tz);
  const targetFy =
    query.fiscalYear ?? fiscalYearRangeForDate(today, settings.fiscalYearStartMonth).fiscalYear;

  const earliest = fiscalYearRange(targetFy - 2, settings.fiscalYearStartMonth).startDate;
  const latest = fiscalYearRange(targetFy, settings.fiscalYearStartMonth).endDate;
  const allEntries = loadReportEntries(storage, earliest, latest);

  return buildForm990Summary({
    allEntries,
    booksStartDate: settings.booksStartDate,
    categories,
    fiscalYear: targetFy,
    fiscalYearStartMonth: settings.fiscalYearStartMonth,
    thresholdCents: settings.form990NThresholdCents,
  });
}

export function exportBookkeepingLedgerCsvFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingLedgerCsvQuery,
): {
  readonly csv: string;
  readonly filename: string;
  readonly rowCount: number;
} {
  assertOrganizationIdentity(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);
  const conditions: string[] = [];
  const bindings: (string | number)[] = [];

  if (query.account) {
    conditions.push("e.account = ?");
    bindings.push(query.account);
  }
  if (!query.includeVoided) {
    conditions.push("e.status = 'active'");
  }
  if (query.from) {
    conditions.push("e.entry_date >= ?");
    bindings.push(query.from);
  }
  if (query.to) {
    conditions.push("e.entry_date <= ?");
    bindings.push(query.to);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = storage.sql
    .exec<RawFullEntryRow>(
      `SELECT e.id, e.account, e.entry_date AS entryDate, e.amount_cents AS amountCents,
              e.entry_kind AS entryKind, e.category_id AS categoryId, c.name AS categoryName,
              e.event_id AS eventId, ev.title AS eventTitle,
              e.series_id AS seriesId, ps.name AS seriesName,
              e.reference_number AS referenceNumber,
              e.is_split AS isSplit, e.payee, e.memo, e.source_type AS sourceType,
              e.source_id AS sourceId, e.source_role AS sourceRole,
              e.transfer_group_id AS transferGroupId, e.deposit_id AS depositId,
              e.import_line_id AS importLineId, e.reconciliation_id AS reconciliationId,
              e.prior_period_transfer AS priorPeriodTransfer, e.status,
              e.created_by AS createdBy, e.updated_by AS updatedBy,
              e.created_at AS createdAt, e.updated_at AS updatedAt
       FROM ledger_entries e
       LEFT JOIN bookkeeping_categories c ON c.id = e.category_id
       LEFT JOIN events ev ON ev.id = e.event_id
       LEFT JOIN performance_series ps ON ps.id = e.series_id
       ${where}
       ORDER BY e.entry_date ASC, e.id ASC`,
      ...bindings,
    )
    .toArray();

  const splitIds = rows.filter((r) => r.isSplit === 1).map((r) => r.id);
  const splitsMap = loadSplitsByEntryId(storage, splitIds);

  const entries: BookkeepingLedgerEntry[] = rows.map((row) => {
    const base: BookkeepingLedgerEntry = {
      account: row.account,
      amountCents: row.amountCents,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      depositId: row.depositId,
      entryDate: row.entryDate,
      entryKind: row.entryKind,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      id: row.id,
      importLineId: row.importLineId,
      isSplit: row.isSplit === 1,
      memo: row.memo,
      payee: row.payee,
      priorPeriodTransfer: row.priorPeriodTransfer === 1,
      reconciliationId: row.reconciliationId,
      referenceNumber: row.referenceNumber,
      seriesId: row.seriesId,
      seriesName: row.seriesName,
      sourceId: row.sourceId,
      sourceRole: row.sourceRole,
      sourceType: row.sourceType,
      status: row.status,
      transferGroupId: row.transferGroupId,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
    };
    if (row.isSplit === 1) {
      return { ...base, splits: splitsMap.get(row.id) ?? [] };
    }
    return base;
  });

  const createdAt = new Date();
  const csv = renderBookkeepingLedgerCsv(entries, { createdAt, timezone: tz });
  const dateTag = datePartInTimeZone(createdAt, tz);
  const filename = `bookkeeping-ledger-${dateTag}.csv`;
  return { csv, filename, rowCount: entries.length };
}
