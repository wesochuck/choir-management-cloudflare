import { queueBookkeepingBackfillInStore } from "./backfillStore";
import { isBookkeepingModuleEnabledInStore } from "./derivedEntries";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY,
  FORM_990_N_THRESHOLD_CENTS,
  STARTER_BOOKKEEPING_CATEGORIES,
  bookkeepingReviewCadenceMonths,
  bookkeepingReviewCadenceSchema,
  type BookkeepingReviewCadence,
  type BookkeepingSettings,
  type BookkeepingSettingsUpdateRequest,
} from "@choir/contracts";
import {
  addDaysToDateOnly,
  addMonthsToDateOnly,
  COMPLIANCE_REMINDER_LEAD_DAYS,
  datePartInTimeZone,
  defaultBooksStartDate,
  zonedLocalDateTimeToUtc,
} from "@choir/domain";

export interface BookkeepingActor {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export class BookkeepingStoreError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 409;

  constructor(code: string, message: string, status: 400 | 404 | 409) {
    super(`[bookkeeping:${String(status)}:${code}] ${message}`);
    this.name = "BookkeepingStoreError";
    this.code = code;
    this.status = status;
  }
}

interface SettingsRow {
  readonly [column: string]: SqlStorageValue;
  readonly bank_account_name: string;
  readonly bank_opening_balance_cents: number;
  readonly books_start_date: string;
  readonly fiscal_year_start_month: number;
  readonly form_990_n_threshold_cents: number;
  readonly review_cadence: string;
  readonly review_reminder_task_id: string | null;
  readonly stripe_opening_balance_cents: number;
  readonly undeposited_opening_balance_cents: number;
  readonly updated_at: string;
}

export interface BookkeepingStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ): {
      toArray(): T[];
    };
  };
  transactionSync<T>(fn: () => T): T;
}

export function assertOrganizationIdentity(
  storage: BookkeepingStorage,
  organizationId: string,
): { readonly timezone: string } {
  const row = storage.sql
    .exec<{ readonly organization_id: string; readonly timezone: string }>(
      "SELECT organization_id, timezone FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  if (row?.organization_id !== organizationId) {
    throw new BookkeepingStoreError(
      "organization_not_found",
      "The Organization store was not found.",
      404,
    );
  }
  return { timezone: row.timezone || "UTC" };
}

export function writeBookkeepingAudit(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  action: string,
  targetType: string,
  targetId: string,
  summary: Record<string, unknown>,
  occurredAt: string,
): void {
  storage.sql.exec(
    `INSERT INTO audit_events
      (id, actor_type, actor_id, action, target_type, target_id,
       request_id, change_summary, occurred_at)
     VALUES (?, 'organization_member', ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    actor.actorUserId,
    action,
    targetType,
    targetId,
    actor.requestId,
    JSON.stringify(summary),
    occurredAt,
  );
}

function hasCompletedReconciliation(storage: BookkeepingStorage): boolean {
  const row = storage.sql
    .exec<{ readonly found: number }>(
      "SELECT 1 AS found FROM reconciliations WHERE account = 'bank' AND status = 'completed' LIMIT 1",
    )
    .toArray()
    .at(0);
  return row?.found === 1;
}

function reminderAtForDueDate(dueDate: string, timezone: string): string {
  const leadDate = addDaysToDateOnly(dueDate, -COMPLIANCE_REMINDER_LEAD_DAYS);
  const utc = zonedLocalDateTimeToUtc(`${leadDate}T09:00`, timezone);
  return utc ?? `${leadDate}T09:00:00.000Z`;
}

function syncReviewReminderTask(
  storage: BookkeepingStorage,
  input: {
    readonly existingTaskId: string | null;
    readonly nowIso: string;
    readonly reviewCadence: BookkeepingReviewCadence;
    readonly timezone: string;
  },
): string | null {
  const existingRow = input.existingTaskId
    ? storage.sql
        .exec<{ readonly id: string; readonly next_due_date: string | null }>(
          "SELECT id, next_due_date FROM organization_compliance_tasks WHERE id = ? LIMIT 1",
          input.existingTaskId,
        )
        .toArray()
        .at(0)
    : storage.sql
        .exec<{ readonly id: string; readonly next_due_date: string | null }>(
          `SELECT id, next_due_date FROM organization_compliance_tasks
           WHERE template_key = ? LIMIT 1`,
          BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY,
        )
        .toArray()
        .at(0);

  if (input.reviewCadence === "none") {
    if (existingRow) {
      storage.sql.exec(
        `UPDATE organization_compliance_tasks
         SET applicable = 0, next_reminder_at = NULL, updated_at = ?
         WHERE id = ?`,
        input.nowIso,
        existingRow.id,
      );
      return existingRow.id;
    }
    return null;
  }

  const recurrenceMonths = bookkeepingReviewCadenceMonths[input.reviewCadence];
  const today = datePartInTimeZone(new Date(input.nowIso), input.timezone);
  const nextDueDate = addMonthsToDateOnly(today, recurrenceMonths);
  const nextReminderAt = reminderAtForDueDate(nextDueDate, input.timezone);

  if (existingRow) {
    storage.sql.exec(
      `UPDATE organization_compliance_tasks
       SET applicable = 1, archived = 0, recurrence_months = ?, next_due_date = ?,
           next_reminder_at = ?, updated_at = ?
       WHERE id = ?`,
      recurrenceMonths,
      nextDueDate,
      nextReminderAt,
      input.nowIso,
      existingRow.id,
    );
    return existingRow.id;
  }

  const taskId = crypto.randomUUID();
  storage.sql.exec(
    `INSERT INTO organization_compliance_tasks
      (id, kind, template_key, source, title, description, reference_url,
       applicable, archived, recurrence_months, next_due_date, last_completed_date,
       next_reminder_at, reminder_interval_days, responsible_membership_id,
       responsible_user_id, created_at, updated_at)
     VALUES (?, 'bookkeeping_review', ?, 'builtin',
       'Bookkeeping review & bank reconciliation',
       'Review uncategorized entries, match imported bank statement lines, and reconcile the Bank account.',
       NULL, 1, 0, ?, ?, NULL, ?, 7, NULL, NULL, ?, ?)`,
    taskId,
    BOOKKEEPING_REVIEW_TASK_TEMPLATE_KEY,
    recurrenceMonths,
    nextDueDate,
    nextReminderAt,
    input.nowIso,
    input.nowIso,
  );
  return taskId;
}

function seedStarterCategoriesIfEmpty(storage: BookkeepingStorage, nowIso: string): void {
  const existing = storage.sql
    .exec<{ readonly count: number }>("SELECT COUNT(*) AS count FROM bookkeeping_categories")
    .toArray()
    .at(0);
  if ((existing?.count ?? 0) > 0) return;

  for (const cat of STARTER_BOOKKEEPING_CATEGORIES) {
    storage.sql.exec(
      `INSERT INTO bookkeeping_categories
        (id, name, kind, form990_line, functional_class, system_key, built_in, archived, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)`,
      crypto.randomUUID(),
      cat.name,
      cat.kind,
      cat.form990Line,
      cat.functionalClass,
      cat.systemKey,
      cat.sortOrder,
      nowIso,
      nowIso,
    );
  }
}

export function ensureBookkeepingInitialized(
  storage: BookkeepingStorage,
  organizationId: string,
  nowIso: string = new Date().toISOString(),
): SettingsRow {
  const { timezone } = assertOrganizationIdentity(storage, organizationId);
  const existing = storage.sql
    .exec<SettingsRow>("SELECT * FROM bookkeeping_settings WHERE singleton = 1 LIMIT 1")
    .toArray()
    .at(0);

  if (existing) {
    seedStarterCategoriesIfEmpty(storage, nowIso);
    return existing;
  }

  return storage.transactionSync(() => {
    const inside = storage.sql
      .exec<SettingsRow>("SELECT * FROM bookkeeping_settings WHERE singleton = 1 LIMIT 1")
      .toArray()
      .at(0);
    if (inside) {
      seedStarterCategoriesIfEmpty(storage, nowIso);
      return inside;
    }

    const fiscalYearStartMonth = 1;
    const booksStartDate = defaultBooksStartDate(nowIso, timezone, fiscalYearStartMonth);
    const reviewCadence: BookkeepingReviewCadence = "quarterly";
    const taskId = syncReviewReminderTask(storage, {
      existingTaskId: null,
      nowIso,
      reviewCadence,
      timezone,
    });

    storage.sql.exec(
      `INSERT INTO bookkeeping_settings
        (singleton, fiscal_year_start_month, books_start_date,
         bank_opening_balance_cents, stripe_opening_balance_cents, undeposited_opening_balance_cents,
         form_990_n_threshold_cents, bank_account_name, csv_mapping_json, review_cadence,
         review_reminder_task_id, updated_at)
       VALUES (1, ?, ?, 0, 0, 0, ?, 'Primary checking', NULL, ?, ?, ?)`,
      fiscalYearStartMonth,
      booksStartDate,
      FORM_990_N_THRESHOLD_CENTS,
      reviewCadence,
      taskId,
      nowIso,
    );
    seedStarterCategoriesIfEmpty(storage, nowIso);

    const created = storage.sql
      .exec<SettingsRow>("SELECT * FROM bookkeeping_settings WHERE singleton = 1 LIMIT 1")
      .toArray()
      .at(0);
    if (!created) {
      throw new Error("Failed to initialize bookkeeping_settings row.");
    }
    return created;
  });
}

function rowToSettings(row: SettingsRow, locked: boolean): BookkeepingSettings {
  const cadenceParsed = bookkeepingReviewCadenceSchema.safeParse(row.review_cadence);
  return {
    bankAccountName: row.bank_account_name,
    bankOpeningBalanceCents: row.bank_opening_balance_cents,
    booksStartDate: row.books_start_date,
    fiscalYearStartMonth: row.fiscal_year_start_month,
    form990NThresholdCents: row.form_990_n_threshold_cents,
    hasCompletedReconciliation: locked,
    reviewCadence: cadenceParsed.success ? cadenceParsed.data : "quarterly",
    reviewReminderTaskId: row.review_reminder_task_id,
    stripeOpeningBalanceCents: row.stripe_opening_balance_cents,
    undepositedOpeningBalanceCents: row.undeposited_opening_balance_cents,
    updatedAt: row.updated_at,
  };
}

export function readBookkeepingSettingsFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): BookkeepingSettings {
  const row = ensureBookkeepingInitialized(storage, organizationId);
  return rowToSettings(row, hasCompletedReconciliation(storage));
}

function isChangingOpeningOrStartDate(
  current: SettingsRow,
  input: BookkeepingSettingsUpdateRequest,
): boolean {
  return (
    (input.booksStartDate !== undefined && input.booksStartDate !== current.books_start_date) ||
    (input.bankOpeningBalanceCents !== undefined &&
      input.bankOpeningBalanceCents !== current.bank_opening_balance_cents) ||
    (input.stripeOpeningBalanceCents !== undefined &&
      input.stripeOpeningBalanceCents !== current.stripe_opening_balance_cents) ||
    (input.undepositedOpeningBalanceCents !== undefined &&
      input.undepositedOpeningBalanceCents !== current.undeposited_opening_balance_cents)
  );
}

function parseReviewCadence(value: string): BookkeepingReviewCadence {
  const parsed = bookkeepingReviewCadenceSchema.safeParse(value);
  return parsed.success ? parsed.data : "quarterly";
}

function maybeQueueBackfillOnStartDateMove(
  storage: BookkeepingStorage,
  organizationId: string,
  currentStartDate: string,
  nextStartDate: string,
  locked: boolean,
  nowIso: string,
): void {
  if (nextStartDate < currentStartDate && !locked && isBookkeepingModuleEnabledInStore(storage)) {
    queueBookkeepingBackfillInStore(storage, organizationId, nextStartDate, nowIso);
  }
}

function mergeSettingsValues(current: SettingsRow, input: BookkeepingSettingsUpdateRequest) {
  const trimmedBankName = input.bankAccountName?.trim() ?? "";
  return {
    bankAccountName: trimmedBankName.length > 0 ? trimmedBankName : current.bank_account_name,
    bankOpeningBalanceCents: input.bankOpeningBalanceCents ?? current.bank_opening_balance_cents,
    booksStartDate: input.booksStartDate ?? current.books_start_date,
    fiscalYearStartMonth: input.fiscalYearStartMonth ?? current.fiscal_year_start_month,
    form990NThresholdCents: input.form990NThresholdCents ?? current.form_990_n_threshold_cents,
    stripeOpeningBalanceCents:
      input.stripeOpeningBalanceCents ?? current.stripe_opening_balance_cents,
    undepositedOpeningBalanceCents:
      input.undepositedOpeningBalanceCents ?? current.undeposited_opening_balance_cents,
  };
}

export function updateBookkeepingSettingsInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingSettingsUpdateRequest,
): BookkeepingSettings {
  const { timezone } = assertOrganizationIdentity(storage, actor.organizationId);
  const nowIso = new Date().toISOString();

  return storage.transactionSync(() => {
    const current = ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const locked = hasCompletedReconciliation(storage);

    if (locked && isChangingOpeningOrStartDate(current, input)) {
      throw new BookkeepingStoreError(
        "opening_balances_locked",
        "Books Start Date and opening balances cannot be changed after a completed reconciliation.",
        409,
      );
    }

    const next = mergeSettingsValues(current, input);
    const currentCadence = parseReviewCadence(current.review_cadence);
    const nextReviewCadence = input.reviewCadence ?? currentCadence;

    const nextTaskId =
      input.reviewCadence !== undefined && input.reviewCadence !== currentCadence
        ? syncReviewReminderTask(storage, {
            existingTaskId: current.review_reminder_task_id,
            nowIso,
            reviewCadence: nextReviewCadence,
            timezone,
          })
        : current.review_reminder_task_id;

    storage.sql.exec(
      `UPDATE bookkeeping_settings
       SET fiscal_year_start_month = ?,
           form_990_n_threshold_cents = ?,
           books_start_date = ?,
           bank_opening_balance_cents = ?,
           stripe_opening_balance_cents = ?,
           undeposited_opening_balance_cents = ?,
           bank_account_name = ?,
           review_cadence = ?,
           review_reminder_task_id = ?,
           updated_at = ?
       WHERE singleton = 1`,
      next.fiscalYearStartMonth,
      next.form990NThresholdCents,
      next.booksStartDate,
      next.bankOpeningBalanceCents,
      next.stripeOpeningBalanceCents,
      next.undepositedOpeningBalanceCents,
      next.bankAccountName,
      nextReviewCadence,
      nextTaskId,
      nowIso,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.settings.updated",
      "bookkeeping_settings",
      "singleton",
      {
        bankAccountName: next.bankAccountName,
        booksStartDate: next.booksStartDate,
        fiscalYearStartMonth: next.fiscalYearStartMonth,
        form990NThresholdCents: next.form990NThresholdCents,
        reviewCadence: nextReviewCadence,
      },
      nowIso,
    );

    maybeQueueBackfillOnStartDateMove(
      storage,
      actor.organizationId,
      current.books_start_date,
      next.booksStartDate,
      locked,
      nowIso,
    );

    const updated = storage.sql
      .exec<SettingsRow>("SELECT * FROM bookkeeping_settings WHERE singleton = 1 LIMIT 1")
      .toArray()
      .at(0);
    if (!updated) {
      throw new Error("Failed to read updated bookkeeping_settings.");
    }
    return rowToSettings(updated, locked);
  });
}
