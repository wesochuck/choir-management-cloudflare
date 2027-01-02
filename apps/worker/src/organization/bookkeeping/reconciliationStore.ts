import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY,
  bookkeepingEntryKindSchema,
  bookkeepingReconciliationSnapshotSchema,
  bookkeepingReconciliationStatusSchema,
  bookkeepingSourceTypeSchema,
  type BookkeepingActiveReconciliation,
  type BookkeepingReconciliationCandidate,
  type BookkeepingReconciliationOverviewResponse,
  type BookkeepingReconciliationSnapshot,
  type BookkeepingReconciliationSnapshotEntry,
  type BookkeepingReconciliationStartRequest,
  type BookkeepingReconciliationSummary,
  type BookkeepingReconciliationUpdateRequest,
} from "@choir/contracts";
import {
  addDaysToDateOnly,
  addMonthsToDateOnly,
  COMPLIANCE_REMINDER_LEAD_DAYS,
  computeReconciliationSummary,
  generateDiscrepancyHints,
  zonedLocalDateTimeToUtc,
} from "@choir/domain";

import {
  assertOrganizationIdentity,
  BookkeepingStoreError,
  ensureBookkeepingInitialized,
  writeBookkeepingAudit,
  type BookkeepingActor,
  type BookkeepingStorage,
} from "./settingsStore";

interface ReconciliationRow {
  readonly [column: string]: SqlStorageValue;
  readonly account: string;
  readonly cleared_entry_ids_json: string;
  readonly cleared_net_cents: number;
  readonly completed_at: string | null;
  readonly completed_by: string | null;
  readonly created_at: string;
  readonly id: string;
  readonly opening_balance_cents: number;
  readonly snapshot_json: string | null;
  readonly statement_end_date: string;
  readonly statement_ending_balance_cents: number;
  readonly status: string;
  readonly undone_at: string | null;
  readonly undone_by: string | null;
}

interface CandidateEntryRow {
  readonly [column: string]: SqlStorageValue;
  readonly amount_cents: number;
  readonly category_name: string | null;
  readonly entry_date: string;
  readonly entry_kind: string;
  readonly id: string;
  readonly import_line_id: string | null;
  readonly is_split: number;
  readonly memo: string;
  readonly payee: string;
  readonly reconciliation_id: string | null;
  readonly source_type: string;
  readonly status: string;
}

interface ComplianceReminderRow {
  readonly [column: string]: SqlStorageValue;
  readonly applicable: number;
  readonly id: string;
  readonly next_due_date: string | null;
  readonly recurrence_months: number;
}

function parseClearedIdsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function parseSnapshotJson(raw: string | null): BookkeepingReconciliationSnapshot | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = bookkeepingReconciliationSnapshotSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

function rowToSummary(row: ReconciliationRow): BookkeepingReconciliationSummary {
  const statusParsed = bookkeepingReconciliationStatusSchema.safeParse(row.status);
  const snapshot = parseSnapshotJson(row.snapshot_json);
  const clearedIds = parseClearedIdsJson(row.cleared_entry_ids_json);
  return {
    account: "bank",
    clearedCount: snapshot ? snapshot.clearedCount : clearedIds.length,
    clearedNetCents: row.cleared_net_cents,
    completedAt: row.completed_at,
    completedBy: row.completed_by,
    createdAt: row.created_at,
    id: row.id,
    openingBalanceCents: row.opening_balance_cents,
    snapshot,
    statementEndDate: row.statement_end_date,
    statementEndingBalanceCents: row.statement_ending_balance_cents,
    status: statusParsed.success ? statusParsed.data : "in_progress",
    undoneAt: row.undone_at,
    undoneBy: row.undone_by,
  };
}

function loadLatestCompleted(storage: BookkeepingStorage): ReconciliationRow | null {
  return (
    storage.sql
      .exec<ReconciliationRow>(
        `SELECT * FROM reconciliations
         WHERE account = 'bank' AND status = 'completed'
         ORDER BY statement_end_date DESC, completed_at DESC, created_at DESC
         LIMIT 1`,
      )
      .toArray()
      .at(0) ?? null
  );
}

function loadInProgress(storage: BookkeepingStorage): ReconciliationRow | null {
  return (
    storage.sql
      .exec<ReconciliationRow>(
        `SELECT * FROM reconciliations
         WHERE account = 'bank' AND status = 'in_progress'
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .toArray()
      .at(0) ?? null
  );
}

function loadReconciliationById(
  storage: BookkeepingStorage,
  reconciliationId: string,
): ReconciliationRow | null {
  return (
    storage.sql
      .exec<ReconciliationRow>(
        "SELECT * FROM reconciliations WHERE id = ? AND account = 'bank' LIMIT 1",
        reconciliationId,
      )
      .toArray()
      .at(0) ?? null
  );
}

function loadCandidateBankEntries(
  storage: BookkeepingStorage,
  statementEndDate: string,
): CandidateEntryRow[] {
  // Access path: idx_ledger_entries_account_date (account, entry_date, id).
  return storage.sql
    .exec<CandidateEntryRow>(
      `SELECT e.id, e.entry_date, e.amount_cents, e.entry_kind, e.is_split,
              e.payee, e.memo, e.source_type, e.import_line_id,
              e.reconciliation_id, e.status, c.name AS category_name
       FROM ledger_entries e
       LEFT JOIN bookkeeping_categories c ON c.id = e.category_id
       WHERE e.account = 'bank'
         AND e.status = 'active'
         AND e.reconciliation_id IS NULL
         AND e.entry_date <= ?
       ORDER BY e.entry_date ASC, e.created_at ASC, e.id ASC`,
      statementEndDate,
    )
    .toArray();
}

function nextPeriodStartDateFor(
  lastCompleted: ReconciliationRow | null,
  booksStartDate: string,
): string {
  if (!lastCompleted) return booksStartDate;
  return addDaysToDateOnly(lastCompleted.statement_end_date, 1);
}

function buildActiveReconciliation(
  storage: BookkeepingStorage,
  row: ReconciliationRow,
  lastCompleted: ReconciliationRow | null,
  booksStartDate: string,
): BookkeepingActiveReconciliation {
  const candidateRows = loadCandidateBankEntries(storage, row.statement_end_date);
  const storedClearedSet = new Set(parseClearedIdsJson(row.cleared_entry_ids_json));
  const clearedEntryIds: string[] = [];
  const clearedAmounts: number[] = [];

  const candidates: BookkeepingReconciliationCandidate[] = candidateRows.map((entry) => {
    const isCleared = storedClearedSet.has(entry.id);
    if (isCleared) {
      clearedEntryIds.push(entry.id);
      clearedAmounts.push(entry.amount_cents);
    }
    const kindParsed = bookkeepingEntryKindSchema.safeParse(entry.entry_kind);
    const sourceTypeParsed = bookkeepingSourceTypeSchema.safeParse(entry.source_type);
    return {
      amountCents: entry.amount_cents,
      categoryName: entry.category_name,
      entryDate: entry.entry_date,
      entryKind: kindParsed.success ? kindParsed.data : "expense",
      id: entry.id,
      importLineId: entry.import_line_id,
      isCleared,
      isImported: entry.import_line_id !== null,
      isSplit: entry.is_split === 1,
      memo: entry.memo,
      payee: entry.payee,
      sourceType: sourceTypeParsed.success ? sourceTypeParsed.data : "manual",
    };
  });

  const settingsOpeningBalance =
    lastCompleted === null
      ? storage.sql
          .exec<{ readonly bank_opening_balance_cents: number }>(
            "SELECT bank_opening_balance_cents FROM bookkeeping_settings WHERE singleton = 1 LIMIT 1",
          )
          .toArray()
          .at(0)?.bank_opening_balance_cents
      : undefined;
  const effectiveOpeningBalanceCents = settingsOpeningBalance ?? row.opening_balance_cents;

  const summary = computeReconciliationSummary(
    effectiveOpeningBalanceCents,
    row.statement_ending_balance_cents,
    clearedAmounts,
  );
  const hints = generateDiscrepancyHints({
    candidates,
    differenceCents: summary.differenceCents,
    hasPriorCompletedReconciliation: lastCompleted !== null,
  });

  return {
    calculatedEndingBalanceCents: summary.calculatedEndingBalanceCents,
    candidates,
    clearedCount: summary.clearedCount,
    clearedEntryIds,
    clearedNetCents: summary.clearedNetCents,
    differenceCents: summary.differenceCents,
    discrepancyHints: [...hints],
    id: row.id,
    isBalanced: summary.isBalanced,
    openingBalanceCents: effectiveOpeningBalanceCents,
    periodStartDate: nextPeriodStartDateFor(lastCompleted, booksStartDate),
    statementEndDate: row.statement_end_date,
    statementEndingBalanceCents: row.statement_ending_balance_cents,
  };
}

function reminderAtForDueDate(dueDate: string, timezone: string): string {
  const leadDate = addDaysToDateOnly(dueDate, -COMPLIANCE_REMINDER_LEAD_DAYS);
  const utc = zonedLocalDateTimeToUtc(`${leadDate}T09:00`, timezone);
  return utc ?? `${leadDate}T09:00:00.000Z`;
}

function maybeAutoCompleteReviewReminder(
  storage: BookkeepingStorage,
  params: {
    readonly nowIso: string;
    readonly reviewReminderTaskId: string | null;
    readonly statementEndDate: string;
    readonly timezone: string;
  },
): string | null {
  const task = params.reviewReminderTaskId
    ? storage.sql
        .exec<ComplianceReminderRow>(
          `SELECT id, applicable, next_due_date, recurrence_months
           FROM organization_compliance_tasks
           WHERE id = ? LIMIT 1`,
          params.reviewReminderTaskId,
        )
        .toArray()
        .at(0)
    : storage.sql
        .exec<ComplianceReminderRow>(
          `SELECT id, applicable, next_due_date, recurrence_months
           FROM organization_compliance_tasks
           WHERE template_key = ? LIMIT 1`,
          BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY,
        )
        .toArray()
        .at(0);

  if (!task?.next_due_date || task.applicable !== 1) {
    return null;
  }
  if (params.statementEndDate < task.next_due_date) {
    return null;
  }

  const recurrenceMonths = task.recurrence_months > 0 ? task.recurrence_months : 3;
  // Advance past the reconciled statement end date so multi-quarter catch-ups stay current.
  let nextDueDate = addMonthsToDateOnly(task.next_due_date, recurrenceMonths);
  let guard = 0;
  while (nextDueDate <= params.statementEndDate && guard < 120) {
    nextDueDate = addMonthsToDateOnly(nextDueDate, recurrenceMonths);
    guard += 1;
  }
  const nextReminderAt = reminderAtForDueDate(nextDueDate, params.timezone);

  storage.sql.exec(
    `UPDATE organization_compliance_tasks
     SET last_completed_date = ?,
         next_due_date = ?,
         next_reminder_at = ?,
         updated_at = ?
     WHERE id = ?`,
    params.statementEndDate,
    nextDueDate,
    nextReminderAt,
    params.nowIso,
    task.id,
  );
  return task.id;
}

export function readReconciliationOverviewFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  requestId: string,
): BookkeepingReconciliationOverviewResponse {
  const settings = ensureBookkeepingInitialized(storage, organizationId);
  const lastCompleted = loadLatestCompleted(storage);
  const activeRow = loadInProgress(storage);

  const historyRows = storage.sql
    .exec<ReconciliationRow>(
      `SELECT * FROM reconciliations
       WHERE account = 'bank' AND status IN ('completed', 'undone')
       ORDER BY statement_end_date DESC, COALESCE(completed_at, created_at) DESC
       LIMIT 100`,
    )
    .toArray();

  const nextOpeningBalanceCents = lastCompleted
    ? lastCompleted.statement_ending_balance_cents
    : settings.bank_opening_balance_cents;

  return {
    active: activeRow
      ? buildActiveReconciliation(storage, activeRow, lastCompleted, settings.books_start_date)
      : null,
    history: historyRows.map(rowToSummary),
    nextOpeningBalanceCents,
    nextPeriodStartDate: nextPeriodStartDateFor(lastCompleted, settings.books_start_date),
    reconciledThroughDate: lastCompleted?.statement_end_date ?? null,
    requestId,
  };
}

export function startReconciliationInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingReconciliationStartRequest,
): BookkeepingActiveReconciliation {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    const settings = ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const existing = loadInProgress(storage);
    if (existing) {
      throw new BookkeepingStoreError(
        "reconciliation_in_progress",
        "Finish or discard the current in-progress reconciliation before starting another.",
        409,
      );
    }

    const lastCompleted = loadLatestCompleted(storage);
    if (lastCompleted && input.statementEndDate < lastCompleted.statement_end_date) {
      throw new BookkeepingStoreError(
        "reconciliation_date_invalid",
        `Statement end date must be on or after the last reconciled date (${lastCompleted.statement_end_date}).`,
        400,
      );
    }
    if (!lastCompleted && input.statementEndDate < settings.books_start_date) {
      throw new BookkeepingStoreError(
        "reconciliation_date_invalid",
        `Statement end date must be on or after your Books Start Date (${settings.books_start_date}).`,
        400,
      );
    }

    const openingBalanceCents = lastCompleted
      ? lastCompleted.statement_ending_balance_cents
      : settings.bank_opening_balance_cents;

    // Pre-select Bank entries created from or matched to an imported bank line dated <= statement end date.
    const candidates = loadCandidateBankEntries(storage, input.statementEndDate);
    const preselectedIds: string[] = [];
    let clearedNetCents = 0;
    for (const entry of candidates) {
      if (entry.import_line_id !== null) {
        preselectedIds.push(entry.id);
        clearedNetCents += entry.amount_cents;
      }
    }

    const id = crypto.randomUUID();
    storage.sql.exec(
      `INSERT INTO reconciliations
        (id, account, statement_end_date, opening_balance_cents,
         statement_ending_balance_cents, cleared_net_cents, status,
         snapshot_json, cleared_entry_ids_json, completed_by, completed_at,
         undone_by, undone_at, created_at)
       VALUES (?, 'bank', ?, ?, ?, ?, 'in_progress', NULL, ?, NULL, NULL, NULL, NULL, ?)`,
      id,
      input.statementEndDate,
      openingBalanceCents,
      input.statementEndingBalanceCents,
      clearedNetCents,
      JSON.stringify(preselectedIds),
      nowIso,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.reconciliation.started",
      "reconciliation",
      id,
      {
        openingBalanceCents,
        preselectedCount: preselectedIds.length,
        statementEndDate: input.statementEndDate,
        statementEndingBalanceCents: input.statementEndingBalanceCents,
      },
      nowIso,
    );

    const created = loadReconciliationById(storage, id);
    if (!created) {
      throw new Error("Failed to reload created reconciliation.");
    }
    return buildActiveReconciliation(storage, created, lastCompleted, settings.books_start_date);
  });
}

export function updateReconciliationInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  reconciliationId: string,
  input: BookkeepingReconciliationUpdateRequest,
): BookkeepingActiveReconciliation {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    const settings = ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const current = loadReconciliationById(storage, reconciliationId);
    if (!current) {
      throw new BookkeepingStoreError(
        "reconciliation_not_found",
        "The reconciliation was not found.",
        404,
      );
    }
    if (current.status !== "in_progress") {
      throw new BookkeepingStoreError(
        "reconciliation_not_in_progress",
        "Only an in-progress reconciliation can be modified.",
        409,
      );
    }

    const lastCompleted = loadLatestCompleted(storage);
    const nextStatementEndDate = input.statementEndDate ?? current.statement_end_date;
    if (lastCompleted && nextStatementEndDate < lastCompleted.statement_end_date) {
      throw new BookkeepingStoreError(
        "reconciliation_date_invalid",
        `Statement end date must be on or after the last reconciled date (${lastCompleted.statement_end_date}).`,
        400,
      );
    }
    if (!lastCompleted && nextStatementEndDate < settings.books_start_date) {
      throw new BookkeepingStoreError(
        "reconciliation_date_invalid",
        `Statement end date must be on or after your Books Start Date (${settings.books_start_date}).`,
        400,
      );
    }

    const nextEndingBalance =
      input.statementEndingBalanceCents ?? current.statement_ending_balance_cents;

    const candidates = loadCandidateBankEntries(storage, nextStatementEndDate);
    const candidateById = new Map<string, CandidateEntryRow>();
    for (const candidate of candidates) {
      candidateById.set(candidate.id, candidate);
    }

    const requestedIds =
      input.clearedEntryIds !== undefined
        ? [...new Set(input.clearedEntryIds)]
        : parseClearedIdsJson(current.cleared_entry_ids_json);

    // Keep only valid active unreconciled Bank entries within the statement end date.
    const validClearedIds: string[] = [];
    let clearedNetCents = 0;
    for (const id of requestedIds) {
      const candidate = candidateById.get(id);
      if (candidate) {
        validClearedIds.push(id);
        clearedNetCents += candidate.amount_cents;
      }
    }

    storage.sql.exec(
      `UPDATE reconciliations
       SET statement_end_date = ?,
           statement_ending_balance_cents = ?,
           cleared_net_cents = ?,
           cleared_entry_ids_json = ?
       WHERE id = ?`,
      nextStatementEndDate,
      nextEndingBalance,
      clearedNetCents,
      JSON.stringify(validClearedIds),
      reconciliationId,
    );

    const updated = loadReconciliationById(storage, reconciliationId);
    if (!updated) {
      throw new Error("Failed to reload updated reconciliation.");
    }
    return buildActiveReconciliation(storage, updated, lastCompleted, settings.books_start_date);
  });
}

export function discardReconciliationInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  reconciliationId: string,
): { readonly discardedId: string } {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const current = loadReconciliationById(storage, reconciliationId);
    if (!current) {
      throw new BookkeepingStoreError(
        "reconciliation_not_found",
        "The reconciliation was not found.",
        404,
      );
    }
    if (current.status !== "in_progress") {
      throw new BookkeepingStoreError(
        "reconciliation_not_in_progress",
        "Only an in-progress reconciliation can be discarded.",
        409,
      );
    }

    storage.sql.exec("DELETE FROM reconciliations WHERE id = ?", reconciliationId);
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.reconciliation.discarded",
      "reconciliation",
      reconciliationId,
      { statementEndDate: current.statement_end_date },
      nowIso,
    );
    return { discardedId: reconciliationId };
  });
}

export function completeReconciliationInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  reconciliationId: string,
): {
  readonly completedReminderTaskId: string | null;
  readonly reconciliation: BookkeepingReconciliationSummary;
} {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    const { timezone } = assertOrganizationIdentity(storage, actor.organizationId);
    const settings = ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const current = loadReconciliationById(storage, reconciliationId);
    if (!current) {
      throw new BookkeepingStoreError(
        "reconciliation_not_found",
        "The reconciliation was not found.",
        404,
      );
    }
    if (current.status !== "in_progress") {
      throw new BookkeepingStoreError(
        "reconciliation_not_in_progress",
        "Only an in-progress reconciliation can be completed.",
        409,
      );
    }

    const lastCompleted = loadLatestCompleted(storage);
    const effectiveOpeningBalanceCents =
      lastCompleted === null ? settings.bank_opening_balance_cents : current.opening_balance_cents;
    const candidates = loadCandidateBankEntries(storage, current.statement_end_date);
    const clearedSet = new Set(parseClearedIdsJson(current.cleared_entry_ids_json));
    const clearedRows = candidates.filter((entry) => clearedSet.has(entry.id));

    const summary = computeReconciliationSummary(
      effectiveOpeningBalanceCents,
      current.statement_ending_balance_cents,
      clearedRows.map((entry) => entry.amount_cents),
    );

    if (summary.differenceCents !== 0) {
      throw new BookkeepingStoreError(
        "reconciliation_not_balanced",
        "Reconciliation can only be completed when the difference is exactly $0.00.",
        400,
      );
    }

    const snapshotEntries: BookkeepingReconciliationSnapshotEntry[] = clearedRows.map((entry) => {
      const kindParsed = bookkeepingEntryKindSchema.safeParse(entry.entry_kind);
      const sourceTypeParsed = bookkeepingSourceTypeSchema.safeParse(entry.source_type);
      return {
        amountCents: entry.amount_cents,
        categoryName: entry.category_name,
        entryDate: entry.entry_date,
        entryKind: kindParsed.success ? kindParsed.data : "expense",
        id: entry.id,
        isImported: entry.import_line_id !== null,
        memo: entry.memo,
        payee: entry.payee,
        sourceType: sourceTypeParsed.success ? sourceTypeParsed.data : "manual",
      };
    });

    const periodStartDate = nextPeriodStartDateFor(lastCompleted, settings.books_start_date);
    const snapshot: BookkeepingReconciliationSnapshot = {
      clearedCount: summary.clearedCount,
      clearedNetCents: summary.clearedNetCents,
      completedAt: nowIso,
      completedBy: actor.actorUserId,
      entries: snapshotEntries,
      openingBalanceCents: effectiveOpeningBalanceCents,
      periodStartDate,
      statementEndDate: current.statement_end_date,
      statementEndingBalanceCents: current.statement_ending_balance_cents,
    };

    for (const entry of clearedRows) {
      storage.sql.exec(
        `UPDATE ledger_entries
         SET reconciliation_id = ?, updated_by = ?, updated_at = ?
         WHERE id = ? AND reconciliation_id IS NULL`,
        reconciliationId,
        actor.actorUserId,
        nowIso,
        entry.id,
      );
    }

    storage.sql.exec(
      `UPDATE reconciliations
       SET status = 'completed',
           opening_balance_cents = ?,
           cleared_net_cents = ?,
           cleared_entry_ids_json = ?,
           snapshot_json = ?,
           completed_by = ?,
           completed_at = ?
       WHERE id = ?`,
      effectiveOpeningBalanceCents,
      summary.clearedNetCents,
      JSON.stringify(clearedRows.map((entry) => entry.id)),
      JSON.stringify(snapshot),
      actor.actorUserId,
      nowIso,
      reconciliationId,
    );

    const completedReminderTaskId = maybeAutoCompleteReviewReminder(storage, {
      nowIso,
      reviewReminderTaskId: settings.review_reminder_task_id,
      statementEndDate: current.statement_end_date,
      timezone,
    });

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.reconciliation.completed",
      "reconciliation",
      reconciliationId,
      {
        clearedCount: summary.clearedCount,
        clearedNetCents: summary.clearedNetCents,
        completedReminderTaskId,
        openingBalanceCents: effectiveOpeningBalanceCents,
        statementEndDate: current.statement_end_date,
        statementEndingBalanceCents: current.statement_ending_balance_cents,
      },
      nowIso,
    );

    const completed = loadReconciliationById(storage, reconciliationId);
    if (!completed) {
      throw new Error("Failed to reload completed reconciliation.");
    }
    return {
      completedReminderTaskId,
      reconciliation: rowToSummary(completed),
    };
  });
}

export function undoLatestReconciliationInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  reconciliationId: string,
): {
  readonly reconciliation: BookkeepingReconciliationSummary;
  readonly unlockedEntryCount: number;
} {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const target = loadReconciliationById(storage, reconciliationId);
    if (!target) {
      throw new BookkeepingStoreError(
        "reconciliation_not_found",
        "The reconciliation was not found.",
        404,
      );
    }
    if (target.status !== "completed") {
      throw new BookkeepingStoreError(
        "reconciliation_not_completed",
        "Only a completed reconciliation can be undone.",
        409,
      );
    }

    if (loadInProgress(storage)) {
      throw new BookkeepingStoreError(
        "reconciliation_in_progress",
        "Discard or complete the in-progress reconciliation before undoing a completed one.",
        409,
      );
    }

    const latest = loadLatestCompleted(storage);
    if (latest?.id !== target.id) {
      throw new BookkeepingStoreError(
        "reconciliation_not_latest",
        "Only the most recent completed reconciliation can be undone.",
        409,
      );
    }

    // Access path: idx_ledger_entries_reconciliation (reconciliation_id WHERE reconciliation_id IS NOT NULL).
    const lockedRows = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM ledger_entries WHERE reconciliation_id = ?",
        reconciliationId,
      )
      .toArray();

    storage.sql.exec(
      `UPDATE ledger_entries
       SET reconciliation_id = NULL, updated_by = ?, updated_at = ?
       WHERE reconciliation_id = ?`,
      actor.actorUserId,
      nowIso,
      reconciliationId,
    );

    storage.sql.exec(
      `UPDATE reconciliations
       SET status = 'undone',
           undone_by = ?,
           undone_at = ?
       WHERE id = ?`,
      actor.actorUserId,
      nowIso,
      reconciliationId,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.reconciliation.undone",
      "reconciliation",
      reconciliationId,
      {
        statementEndDate: target.statement_end_date,
        unlockedEntryCount: lockedRows.length,
      },
      nowIso,
    );

    const undone = loadReconciliationById(storage, reconciliationId);
    if (!undone) {
      throw new Error("Failed to reload undone reconciliation.");
    }
    return {
      reconciliation: rowToSummary(undone),
      unlockedEntryCount: lockedRows.length,
    };
  });
}
