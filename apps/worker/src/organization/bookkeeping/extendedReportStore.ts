import type {
  BookkeepingAccount,
  BookkeepingCashFlowQuery,
  BookkeepingCashFlowReport,
  BookkeepingEventFinancialQuery,
  BookkeepingEventFinancialReport,
  BookkeepingEventOption,
  BookkeepingLedgerEntry,
  BookkeepingTransactionDetailQuery,
  BookkeepingTransactionDetailReport,
} from "@choir/contracts";
import {
  buildCashFlowReport,
  buildEventFinancialReport,
  buildTransactionDetailReport,
  classifyTicketSaleChannel,
  datePartInTimeZone,
  type BundleEventWeight,
  type CashFlowEntryInput,
  type EventReportBundleEntryInput,
  type EventReportEntryInput,
  type TransactionDetailEntryInput,
} from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";

import { listBookkeepingCategoriesFromStore } from "./categoryStore";
import {
  loadSplitsByEntryId,
  readOrganizationTimeZone,
  resolveIncomeExpensePeriod,
} from "./reportStore";
import {
  assertOrganizationIdentity,
  BookkeepingStoreError,
  readBookkeepingSettingsFromStore,
  type BookkeepingStorage,
} from "./settingsStore";

interface RawEventRow {
  readonly [key: string]: SqlStorageValue;
  readonly id: string;
  readonly startsAt: string;
  readonly title: string;
}

interface RawEventLedgerRow {
  readonly [key: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingLedgerEntry["entryKind"];
  readonly eventId: string | null;
  readonly id: string;
  readonly isSplit: number;
  readonly memo: string;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly sourceId: string | null;
  readonly sourceRole: BookkeepingLedgerEntry["sourceRole"];
  readonly sourceType: BookkeepingLedgerEntry["sourceType"];
  readonly status: BookkeepingLedgerEntry["status"];
}

interface RawTicketTimingRow {
  readonly [key: string]: SqlStorageValue;
  readonly createdAt: string;
  readonly eventStartsAt: string;
  readonly eventTimezone: string;
  readonly id: string;
}

interface RawBundlePurchaseRow {
  readonly [key: string]: SqlStorageValue;
  readonly bundleId: string | null;
  readonly purchaseId: string;
}

interface RawBundleAllocationRow {
  readonly [key: string]: SqlStorageValue;
  readonly advancePriceCents: number;
  readonly eventId: string;
  readonly purchaseId: string;
}

interface RawBundleEventRow {
  readonly [key: string]: SqlStorageValue;
  readonly advancePriceCents: number;
  readonly bundleId: string;
  readonly eventId: string;
}

interface RawBundleLedgerRow {
  readonly [key: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: "income" | "expense";
  readonly id: string;
  readonly memo: string;
  readonly payee: string;
  readonly purchaseId: string;
  readonly referenceNumber: string;
  readonly sourceType: BookkeepingLedgerEntry["sourceType"];
}

interface RawEventOptionRow {
  readonly [key: string]: SqlStorageValue;
  readonly id: string;
  readonly seriesId: string | null;
  readonly seriesName: string | null;
  readonly startsAt: string;
  readonly title: string;
}

interface RawEventIdRow {
  readonly [key: string]: SqlStorageValue;
  readonly eventId: string;
}

function loadEventIdsWithFinancialActivity(storage: BookkeepingStorage): Set<string> {
  const rows = storage.sql
    .exec<RawEventIdRow>(
      `SELECT DISTINCT eventId FROM (
         SELECT le.event_id AS eventId
         FROM ledger_entries le
         WHERE le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND le.amount_cents != 0
           AND le.event_id IS NOT NULL
         UNION
         SELECT s.event_id AS eventId
         FROM ledger_entry_splits s
         INNER JOIN ledger_entries le ON le.id = s.entry_id
         WHERE le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND s.amount_cents != 0
           AND s.event_id IS NOT NULL
         UNION
         SELECT a.event_id AS eventId
         FROM ticket_bundle_allocations a
         INNER JOIN ticket_purchases tp ON tp.id = a.purchase_id
         INNER JOIN ledger_entries le ON le.source_type = 'bundle' AND le.source_id = tp.id
         WHERE tp.bundle_id IS NOT NULL
           AND tp.status IN ('paid', 'refunded')
           AND le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND le.amount_cents != 0
         UNION
         SELECT be.event_id AS eventId
         FROM ticket_bundle_events be
         INNER JOIN ticket_purchases tp ON tp.bundle_id = be.bundle_id
         INNER JOIN ledger_entries le ON le.source_type = 'bundle' AND le.source_id = tp.id
         WHERE tp.bundle_id IS NOT NULL
           AND tp.status IN ('paid', 'refunded')
           AND le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND le.amount_cents != 0
         UNION
         SELECT a.event_id AS eventId
         FROM ticket_bundle_allocations a
         INNER JOIN ticket_purchases tp ON tp.id = a.purchase_id
         INNER JOIN donations d ON d.ticket_purchase_id = tp.id
         INNER JOIN ledger_entries le ON le.source_type = 'donation' AND le.source_id = d.id
         WHERE tp.bundle_id IS NOT NULL
           AND tp.status IN ('paid', 'refunded')
           AND le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND le.event_id IS NULL
           AND le.amount_cents != 0
         UNION
         SELECT be.event_id AS eventId
         FROM ticket_bundle_events be
         INNER JOIN ticket_purchases tp ON tp.bundle_id = be.bundle_id
         INNER JOIN donations d ON d.ticket_purchase_id = tp.id
         INNER JOIN ledger_entries le ON le.source_type = 'donation' AND le.source_id = d.id
         WHERE tp.bundle_id IS NOT NULL
           AND tp.status IN ('paid', 'refunded')
           AND le.status = 'active'
           AND le.entry_kind IN ('income', 'expense')
           AND le.event_id IS NULL
           AND le.amount_cents != 0
       )`,
    )
    .toArray();
  return new Set(rows.map((row) => row.eventId));
}

export function listBookkeepingEventsFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): BookkeepingEventOption[] {
  assertOrganizationIdentity(storage, organizationId);
  const activeEventIds = loadEventIdsWithFinancialActivity(storage);
  return storage.sql
    .exec<RawEventOptionRow>(
      `SELECT e.id, e.title, e.starts_at AS startsAt,
              e.series_id AS seriesId, ps.name AS seriesName
       FROM events e
       LEFT JOIN performance_series ps ON ps.id = e.series_id
       WHERE e.type IN ('Performance', 'Other')
         AND e.is_canceled = 0
       ORDER BY e.starts_at DESC, e.title ASC
       LIMIT 500`,
    )
    .toArray()
    .map((row) => ({
      hasFinancialActivity: activeEventIds.has(row.id),
      id: row.id,
      seriesId: row.seriesId,
      seriesName: row.seriesName,
      startsAt: row.startsAt,
      title: row.title,
    }));
}

function loadTicketChannelMap(
  storage: BookkeepingStorage,
  purchaseIds: readonly string[],
  fallbackTimezone: string,
): Map<string, "presale" | "day_of"> {
  const map = new Map<string, "presale" | "day_of">();
  if (purchaseIds.length === 0) return map;
  const CHUNK = 200;
  for (let i = 0; i < purchaseIds.length; i += CHUNK) {
    const chunk = purchaseIds.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<RawTicketTimingRow>(
        `SELECT id, created_at AS createdAt, event_starts_at AS eventStartsAt,
                event_timezone AS eventTimezone
         FROM ticket_purchases
         WHERE id IN (${placeholders})`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) {
      const tz = row.eventTimezone.trim() ? row.eventTimezone : fallbackTimezone;
      map.set(row.id, classifyTicketSaleChannel(row.createdAt, row.eventStartsAt, tz));
    }
  }
  return map;
}

function loadBundleWeights(
  storage: BookkeepingStorage,
  purchaseIds: readonly string[],
  bundleIds: readonly string[],
): {
  readonly weightsByBundle: Map<string, BundleEventWeight[]>;
  readonly weightsByPurchase: Map<string, BundleEventWeight[]>;
} {
  const weightsByPurchase = new Map<string, BundleEventWeight[]>();
  const weightsByBundle = new Map<string, BundleEventWeight[]>();
  const CHUNK = 200;

  for (let i = 0; i < purchaseIds.length; i += CHUNK) {
    const chunk = purchaseIds.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const allocRows = storage.sql
      .exec<RawBundleAllocationRow>(
        `SELECT a.purchase_id AS purchaseId, a.event_id AS eventId,
                COALESCE(ev.advance_price_cents, 0) AS advancePriceCents
         FROM ticket_bundle_allocations a
         LEFT JOIN events ev ON ev.id = a.event_id
         WHERE a.purchase_id IN (${placeholders})
         ORDER BY a.purchase_id ASC, ev.starts_at ASC, a.event_id ASC`,
        ...chunk,
      )
      .toArray();
    for (const row of allocRows) {
      const list = weightsByPurchase.get(row.purchaseId) ?? [];
      list.push({ advancePriceCents: row.advancePriceCents, eventId: row.eventId });
      weightsByPurchase.set(row.purchaseId, list);
    }
  }

  for (let i = 0; i < bundleIds.length; i += CHUNK) {
    const chunk = bundleIds.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const beRows = storage.sql
      .exec<RawBundleEventRow>(
        `SELECT be.bundle_id AS bundleId, be.event_id AS eventId,
                COALESCE(ev.advance_price_cents, 0) AS advancePriceCents
         FROM ticket_bundle_events be
         LEFT JOIN events ev ON ev.id = be.event_id
         WHERE be.bundle_id IN (${placeholders})
         ORDER BY be.bundle_id ASC, be.sort_order ASC, be.event_id ASC`,
        ...chunk,
      )
      .toArray();
    for (const row of beRows) {
      const list = weightsByBundle.get(row.bundleId) ?? [];
      list.push({ advancePriceCents: row.advancePriceCents, eventId: row.eventId });
      weightsByBundle.set(row.bundleId, list);
    }
  }

  return { weightsByBundle, weightsByPurchase };
}

function loadBundleEntriesForEvent(
  storage: BookkeepingStorage,
  eventId: string,
): EventReportBundleEntryInput[] {
  const purchaseRows = storage.sql
    .exec<RawBundlePurchaseRow>(
      `SELECT DISTINCT tp.id AS purchaseId, tp.bundle_id AS bundleId
       FROM ticket_purchases tp
       WHERE tp.bundle_id IS NOT NULL
         AND tp.status IN ('paid', 'refunded')
         AND (
           EXISTS (
             SELECT 1 FROM ticket_bundle_allocations a
             WHERE a.purchase_id = tp.id AND a.event_id = ?
           )
           OR EXISTS (
             SELECT 1 FROM ticket_bundle_events be
             WHERE be.bundle_id = tp.bundle_id AND be.event_id = ?
           )
         )`,
      eventId,
      eventId,
    )
    .toArray();

  if (purchaseRows.length === 0) return [];

  const purchaseIds = purchaseRows.map((r) => r.purchaseId);
  const bundleIds = [
    ...new Set(purchaseRows.map((r) => r.bundleId).filter((v): v is string => v !== null)),
  ];
  const { weightsByBundle, weightsByPurchase } = loadBundleWeights(storage, purchaseIds, bundleIds);
  const bundleIdByPurchase = new Map<string, string | null>(
    purchaseRows.map((r) => [r.purchaseId, r.bundleId]),
  );

  const CHUNK = 200;
  const results: EventReportBundleEntryInput[] = [];
  for (let i = 0; i < purchaseIds.length; i += CHUNK) {
    const chunk = purchaseIds.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");

    const ledgerRows = storage.sql
      .exec<RawBundleLedgerRow>(
        `SELECT id, entry_date AS entryDate, amount_cents AS amountCents,
                entry_kind AS entryKind, category_id AS categoryId,
                payee, memo, reference_number AS referenceNumber,
                source_type AS sourceType, source_id AS purchaseId
         FROM ledger_entries
         WHERE status = 'active'
           AND entry_kind IN ('income', 'expense')
           AND source_type = 'bundle'
           AND source_id IN (${placeholders})`,
        ...chunk,
      )
      .toArray();

    const donationLedgerRows = storage.sql
      .exec<RawBundleLedgerRow>(
        `SELECT e.id, e.entry_date AS entryDate, e.amount_cents AS amountCents,
                e.entry_kind AS entryKind, e.category_id AS categoryId,
                e.payee, e.memo, e.reference_number AS referenceNumber,
                e.source_type AS sourceType, d.ticket_purchase_id AS purchaseId
         FROM ledger_entries e
         INNER JOIN donations d ON d.id = e.source_id
         WHERE e.status = 'active'
           AND e.entry_kind IN ('income', 'expense')
           AND e.source_type = 'donation'
           AND e.event_id IS NULL
           AND d.ticket_purchase_id IN (${placeholders})`,
        ...chunk,
      )
      .toArray();

    for (const row of [...ledgerRows, ...donationLedgerRows]) {
      const bundleId = bundleIdByPurchase.get(row.purchaseId) ?? null;
      const includedEvents =
        weightsByPurchase.get(row.purchaseId) ??
        (bundleId ? (weightsByBundle.get(bundleId) ?? []) : []);
      if (includedEvents.length === 0) continue;
      results.push({
        amountCents: row.amountCents,
        categoryId: row.categoryId,
        entryDate: row.entryDate,
        entryKind: row.entryKind,
        id: row.id,
        includedEvents,
        memo: row.memo,
        payee: row.payee,
        referenceNumber: row.referenceNumber,
        sourceType: row.sourceType,
      });
    }
  }

  return results;
}

export function readEventFinancialReportFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingEventFinancialQuery,
): BookkeepingEventFinancialReport {
  assertOrganizationIdentity(storage, organizationId);
  const eventRow = storage.sql
    .exec<RawEventRow>(
      "SELECT id, title, starts_at AS startsAt FROM events WHERE id = ? LIMIT 1",
      query.eventId,
    )
    .toArray()
    .at(0);
  if (!eventRow) {
    throw new BookkeepingStoreError("event_not_found", "The requested event was not found.", 404);
  }

  const categories = listBookkeepingCategoriesFromStore(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);

  const rawRows = storage.sql
    .exec<RawEventLedgerRow>(
      `SELECT id, entry_date AS entryDate, amount_cents AS amountCents,
              entry_kind AS entryKind, category_id AS categoryId,
              event_id AS eventId, is_split AS isSplit, payee, memo,
              reference_number AS referenceNumber,
              source_type AS sourceType, source_id AS sourceId,
              source_role AS sourceRole, status
       FROM ledger_entries
       WHERE status = 'active'
         AND entry_kind IN ('income', 'expense')
         AND (
           event_id = ?
           OR (is_split = 1 AND EXISTS (
             SELECT 1 FROM ledger_entry_splits s
             WHERE s.entry_id = ledger_entries.id AND s.event_id = ?
           ))
         )
       ORDER BY entry_date ASC, id ASC`,
      query.eventId,
      query.eventId,
    )
    .toArray();

  const splitIds = rawRows.filter((r) => r.isSplit === 1).map((r) => r.id);
  const splitsMap = loadSplitsByEntryId(storage, splitIds);

  const ticketPurchaseIds = [
    ...new Set(
      rawRows
        .filter((r) => r.sourceType === "ticket" && r.sourceId !== null)
        .map((r) => r.sourceId)
        .filter((v): v is string => v !== null),
    ),
  ];
  const ticketChannelMap = loadTicketChannelMap(storage, ticketPurchaseIds, tz);

  const entries: EventReportEntryInput[] = rawRows.map((row) => ({
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    entryDate: row.entryDate,
    entryKind: row.entryKind,
    eventId: row.eventId,
    id: row.id,
    isSplit: row.isSplit === 1,
    memo: row.memo,
    payee: row.payee,
    referenceNumber: row.referenceNumber,
    sourceId: row.sourceId,
    sourceRole: row.sourceRole,
    sourceType: row.sourceType,
    ...(row.isSplit === 1
      ? {
          splits: (splitsMap.get(row.id) ?? []).map((s) => ({
            amountCents: s.amountCents,
            categoryId: s.categoryId,
            eventId: s.eventId ?? null,
            memo: s.memo,
          })),
        }
      : {}),
    status: row.status,
    ticketChannel:
      row.sourceType === "ticket" && row.sourceId
        ? (ticketChannelMap.get(row.sourceId) ?? "presale")
        : null,
  }));

  const bundleEntries =
    query.bundleAllocation === "exclude" ? [] : loadBundleEntriesForEvent(storage, query.eventId);

  return buildEventFinancialReport({
    bundleAllocation: query.bundleAllocation,
    bundleEntries,
    categories,
    entries,
    eventId: eventRow.id,
    eventStartsAt: eventRow.startsAt,
    eventTitle: eventRow.title,
  });
}

interface RawDetailEntryRow {
  readonly [key: string]: SqlStorageValue;
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly entryDate: string;
  readonly entryKind: BookkeepingLedgerEntry["entryKind"];
  readonly eventTitle: string | null;
  readonly id: string;
  readonly isSplit: number;
  readonly memo: string;
  readonly payee: string;
  readonly referenceNumber: string;
  readonly sourceType: BookkeepingLedgerEntry["sourceType"];
  readonly status: BookkeepingLedgerEntry["status"];
}

export function readTransactionDetailReportFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingTransactionDetailQuery,
): BookkeepingTransactionDetailReport {
  assertOrganizationIdentity(storage, organizationId);
  const settings = readBookkeepingSettingsFromStore(storage, organizationId);
  const categories = listBookkeepingCategoriesFromStore(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);
  const today = datePartInTimeZone(new Date(), tz);
  const period = resolveIncomeExpensePeriod(
    {
      compare: false,
      endDate: query.endDate,
      fiscalYear: query.fiscalYear,
      period: query.period,
      quarter: query.quarter,
      startDate: query.startDate,
    },
    settings.fiscalYearStartMonth,
    today,
  );

  const conditions = [
    "e.status = 'active'",
    "e.entry_kind IN ('income', 'expense')",
    "e.entry_date >= ?",
    "e.entry_date <= ?",
  ];
  const bindings: (string | number)[] = [period.startDate, period.endDate];
  if (query.account) {
    conditions.push("e.account = ?");
    bindings.push(query.account);
  }

  const rows = storage.sql
    .exec<RawDetailEntryRow>(
      `SELECT e.id, e.account, e.entry_date AS entryDate, e.amount_cents AS amountCents,
              e.entry_kind AS entryKind, e.category_id AS categoryId,
              COALESCE(ev.title, ps.name) AS eventTitle, e.is_split AS isSplit,
              e.payee, e.memo, e.reference_number AS referenceNumber,
              e.source_type AS sourceType, e.status
       FROM ledger_entries e
       LEFT JOIN events ev ON ev.id = e.event_id
       LEFT JOIN performance_series ps ON ps.id = e.series_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY e.entry_date ASC, e.id ASC`,
      ...bindings,
    )
    .toArray();

  const splitIds = rows.filter((r) => r.isSplit === 1).map((r) => r.id);
  const splitsMap = loadSplitsByEntryId(storage, splitIds);

  const entries: TransactionDetailEntryInput[] = rows.map((row) => ({
    account: row.account,
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    entryDate: row.entryDate,
    entryKind: row.entryKind,
    eventTitle: row.eventTitle,
    id: row.id,
    isSplit: row.isSplit === 1,
    memo: row.memo,
    payee: row.payee,
    referenceNumber: row.referenceNumber,
    sourceType: row.sourceType,
    ...(row.isSplit === 1
      ? {
          splits: (splitsMap.get(row.id) ?? []).map((s) => ({
            amountCents: s.amountCents,
            categoryId: s.categoryId,
            eventTitle: s.eventTitle ?? s.seriesName ?? null,
            memo: s.memo,
          })),
        }
      : {}),
    status: row.status,
  }));

  const categoryIds =
    query.categoryIds && query.categoryIds.length > 0
      ? query.categoryIds
      : query.categoryId
        ? [query.categoryId]
        : [];

  return buildTransactionDetailReport({
    account: query.account ?? null,
    categories,
    categoryId: categoryIds.length === 1 ? (categoryIds[0] ?? null) : null,
    categoryIds,
    endDate: period.endDate,
    entries,
    label: period.label,
    startDate: period.startDate,
  });
}

interface RawCashFlowEntryRow {
  readonly [key: string]: SqlStorageValue;
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly entryDate: string;
  readonly entryKind: BookkeepingLedgerEntry["entryKind"];
  readonly status: BookkeepingLedgerEntry["status"];
}

export function readCashFlowReportFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingCashFlowQuery,
): BookkeepingCashFlowReport {
  assertOrganizationIdentity(storage, organizationId);
  const settings = readBookkeepingSettingsFromStore(storage, organizationId);
  const tz = readOrganizationTimeZone(storage, organizationId);
  const today = datePartInTimeZone(new Date(), tz);
  const period = resolveIncomeExpensePeriod(
    {
      compare: query.compare,
      endDate: query.endDate,
      fiscalYear: query.fiscalYear,
      period: query.period,
      quarter: query.quarter,
      startDate: query.startDate,
    },
    settings.fiscalYearStartMonth,
    today,
  );

  const maxEndDate =
    period.comparisonRange && period.comparisonRange.endDate > period.endDate
      ? period.comparisonRange.endDate
      : period.endDate;

  const rows = storage.sql
    .exec<RawCashFlowEntryRow>(
      `SELECT account, entry_date AS entryDate, amount_cents AS amountCents,
              entry_kind AS entryKind, status
       FROM ledger_entries
       WHERE status = 'active'
         AND entry_date <= ?
       ORDER BY entry_date ASC, id ASC`,
      maxEndDate,
    )
    .toArray();

  const allEntries: CashFlowEntryInput[] = rows.map((row) => ({
    account: row.account,
    amountCents: row.amountCents,
    entryDate: row.entryDate,
    entryKind: row.entryKind,
    status: row.status,
  }));

  return buildCashFlowReport({
    allEntries,
    comparison: period.comparisonRange,
    endDate: period.endDate,
    label: period.label,
    openingBalances: {
      bank: settings.bankOpeningBalanceCents,
      stripe_balance: settings.stripeOpeningBalanceCents,
      undeposited_funds: settings.undepositedOpeningBalanceCents,
    },
    startDate: period.startDate,
  });
}
