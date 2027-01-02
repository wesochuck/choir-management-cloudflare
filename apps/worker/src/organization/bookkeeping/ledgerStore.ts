import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  bookkeepingAccountSchema,
  bookkeepingEntryKindSchema,
  bookkeepingEntryStatusSchema,
  bookkeepingSourceRoleSchema,
  bookkeepingSourceTypeSchema,
  type BookkeepingAccount,
  type BookkeepingEntryUpdateRequest,
  type BookkeepingLedgerEntry,
  type BookkeepingManualEntryCreateRequest,
  type BookkeepingRegisterQuery,
  type BookkeepingRegisterResponse,
  type BookkeepingSplitLine,
} from "@choir/contracts";
import {
  applyEntrySign,
  buildRegisterRows,
  normalizePayee,
  validateSimpleSplits,
} from "@choir/domain";

import {
  BookkeepingStoreError,
  ensureBookkeepingInitialized,
  writeBookkeepingAudit,
  type BookkeepingActor,
  type BookkeepingStorage,
} from "./settingsStore";

const DERIVED_SOURCE_TYPES = new Set(["ticket", "bundle", "donation", "dues", "dispute"]);

interface LedgerEntryRow {
  readonly [column: string]: SqlStorageValue;
  readonly account: string;
  readonly amount_cents: number;
  readonly category_id: string | null;
  readonly category_name: string | null;
  readonly created_at: string;
  readonly created_by: string;
  readonly deposit_id: string | null;
  readonly entry_date: string;
  readonly entry_kind: string;
  readonly event_id: string | null;
  readonly event_title: string | null;
  readonly id: string;
  readonly import_line_id: string | null;
  readonly is_split: number;
  readonly memo: string;
  readonly normalized_payee: string;
  readonly payee: string;
  readonly prior_period_transfer: number;
  readonly reconciliation_id: string | null;
  readonly reference_number: string;
  readonly series_id: string | null;
  readonly series_name: string | null;
  readonly source_id: string | null;
  readonly source_role: string | null;
  readonly source_type: string;
  readonly status: string;
  readonly transfer_group_id: string | null;
  readonly updated_at: string;
  readonly updated_by: string;
  readonly void_reason: string;
}

interface SplitRow {
  readonly [column: string]: SqlStorageValue;
  readonly amount_cents: number;
  readonly category_id: string;
  readonly category_name: string;
  readonly entry_id: string;
  readonly event_id: string | null;
  readonly event_title: string | null;
  readonly id: string;
  readonly memo: string;
  readonly series_id: string | null;
  readonly series_name: string | null;
  readonly sort_order: number;
}

interface CategoryCheckRow {
  readonly [column: string]: SqlStorageValue;
  readonly archived: number;
  readonly id: string;
  readonly kind: string;
  readonly name: string;
}

interface DepositSummary {
  readonly categories: readonly string[];
  readonly count: number;
}

interface DepositSummaryRow {
  readonly [column: string]: SqlStorageValue;
  readonly category_name: string;
  readonly deposit_id: string;
  readonly receipt_count: number;
}

const ENTRY_SELECT_SQL = `
  SELECT e.*, c.name AS category_name, ev.title AS event_title, ps.name AS series_name
  FROM ledger_entries e
  LEFT JOIN bookkeeping_categories c ON c.id = e.category_id
  LEFT JOIN events ev ON ev.id = e.event_id
  LEFT JOIN performance_series ps ON ps.id = e.series_id
`;

function rowToEntry(
  row: LedgerEntryRow,
  splitsByEntryId?: ReadonlyMap<string, readonly BookkeepingSplitLine[]>,
  depositSummary?: DepositSummary,
): BookkeepingLedgerEntry {
  const accountParsed = bookkeepingAccountSchema.safeParse(row.account);
  const kindParsed = bookkeepingEntryKindSchema.safeParse(row.entry_kind);
  const sourceTypeParsed = bookkeepingSourceTypeSchema.safeParse(row.source_type);
  const sourceRoleParsed =
    row.source_role !== null ? bookkeepingSourceRoleSchema.safeParse(row.source_role) : null;
  const statusParsed = bookkeepingEntryStatusSchema.safeParse(row.status);
  const splits = row.is_split === 1 ? (splitsByEntryId?.get(row.id) ?? []) : undefined;

  return {
    account: accountParsed.success ? accountParsed.data : "bank",
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    categoryName: row.category_name,
    createdAt: row.created_at,
    createdBy: row.created_by,
    ...(depositSummary
      ? {
          depositCategories: [...depositSummary.categories],
          depositReceiptCount: depositSummary.count,
        }
      : {}),
    depositId: row.deposit_id,
    entryDate: row.entry_date,
    entryKind: kindParsed.success ? kindParsed.data : "expense",
    eventId: row.event_id,
    eventTitle: row.event_title,
    id: row.id,
    importLineId: row.import_line_id,
    isSplit: row.is_split === 1,
    memo: row.memo,
    payee: row.payee,
    priorPeriodTransfer: row.prior_period_transfer === 1,
    reconciliationId: row.reconciliation_id,
    referenceNumber: row.reference_number,
    seriesId: row.series_id,
    seriesName: row.series_name,
    sourceId: row.source_id,
    sourceRole: sourceRoleParsed?.success ? sourceRoleParsed.data : null,
    sourceType: sourceTypeParsed.success ? sourceTypeParsed.data : "manual",
    ...(splits ? { splits: [...splits] } : {}),
    status: statusParsed.success ? statusParsed.data : "active",
    transferGroupId: row.transfer_group_id,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    voidReason: row.void_reason,
  };
}

function loadDepositSummariesForGroupIds(
  storage: BookkeepingStorage,
  transferGroupIds: readonly string[],
): Map<string, DepositSummary> {
  const result = new Map<string, { categories: string[]; count: number }>();
  if (transferGroupIds.length === 0) return result;
  const CHUNK_SIZE = 80;
  for (let i = 0; i < transferGroupIds.length; i += CHUNK_SIZE) {
    const chunk = transferGroupIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    // Access path: idx_ledger_entries_deposit (deposit_id WHERE deposit_id IS NOT NULL).
    const rows = storage.sql
      .exec<DepositSummaryRow>(
        `SELECT e.deposit_id,
                COALESCE(c.name, 'Uncategorized') AS category_name,
                COUNT(*) AS receipt_count
         FROM ledger_entries e
         LEFT JOIN bookkeeping_categories c ON c.id = e.category_id
         WHERE e.deposit_id IN (${placeholders})
           AND e.account = 'undeposited_funds'
           AND e.entry_kind = 'income'
           AND e.status = 'active'
         GROUP BY e.deposit_id, COALESCE(c.name, 'Uncategorized')
         ORDER BY receipt_count DESC, category_name ASC`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) {
      const existing = result.get(row.deposit_id) ?? { categories: [], count: 0 };
      existing.count += row.receipt_count;
      if (!existing.categories.includes(row.category_name)) {
        existing.categories.push(row.category_name);
      }
      result.set(row.deposit_id, existing);
    }
  }
  return result;
}

function summarizeReceiptCategories(receipts: readonly BookkeepingLedgerEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const receipt of receipts) {
    const name = receipt.categoryName ?? "Uncategorized";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

function loadSplitsForEntryIds(
  storage: BookkeepingStorage,
  entryIds: readonly string[],
): Map<string, BookkeepingSplitLine[]> {
  const result = new Map<string, BookkeepingSplitLine[]>();
  if (entryIds.length === 0) return result;
  const CHUNK_SIZE = 80;
  for (let i = 0; i < entryIds.length; i += CHUNK_SIZE) {
    const chunk = entryIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = storage.sql
      .exec<SplitRow>(
        `SELECT s.id, s.entry_id, s.category_id, s.amount_cents, s.memo, s.sort_order,
                s.event_id, s.series_id, c.name AS category_name, ev.title AS event_title,
                ps.name AS series_name
         FROM ledger_entry_splits s
         JOIN bookkeeping_categories c ON c.id = s.category_id
         LEFT JOIN events ev ON ev.id = s.event_id
         LEFT JOIN performance_series ps ON ps.id = s.series_id
         WHERE s.entry_id IN (${placeholders})
         ORDER BY s.entry_id ASC, s.sort_order ASC`,
        ...chunk,
      )
      .toArray();
    for (const row of rows) {
      const list = result.get(row.entry_id) ?? [];
      list.push({
        amountCents: row.amount_cents,
        categoryId: row.category_id,
        categoryName: row.category_name,
        eventId: row.event_id,
        eventTitle: row.event_title,
        id: row.id,
        memo: row.memo,
        seriesId: row.series_id,
        seriesName: row.series_name,
        sortOrder: row.sort_order,
      });
      result.set(row.entry_id, list);
    }
  }
  return result;
}

function assertCategoryValidForKind(
  storage: BookkeepingStorage,
  categoryId: string,
  expectedKind: "income" | "expense",
): CategoryCheckRow {
  const category = storage.sql
    .exec<CategoryCheckRow>(
      "SELECT id, kind, name, archived FROM bookkeeping_categories WHERE id = ? LIMIT 1",
      categoryId,
    )
    .toArray()
    .at(0);
  if (!category) {
    throw new BookkeepingStoreError(
      "category_not_found",
      "The selected Finance Category was not found.",
      404,
    );
  }
  if (category.kind !== expectedKind) {
    throw new BookkeepingStoreError(
      "category_kind_mismatch",
      `Choose an ${expectedKind} Finance Category for this entry.`,
      400,
    );
  }
  return category;
}

function openingBalanceForAccount(
  settings: {
    readonly bank_opening_balance_cents: number;
    readonly stripe_opening_balance_cents: number;
    readonly undeposited_opening_balance_cents: number;
  },
  account: BookkeepingAccount,
): number {
  if (account === "stripe_balance") return settings.stripe_opening_balance_cents;
  if (account === "undeposited_funds") return settings.undeposited_opening_balance_cents;
  return settings.bank_opening_balance_cents;
}

export function readReconciledThroughDate(storage: BookkeepingStorage): string | null {
  const row = storage.sql
    .exec<{ readonly statement_end_date: string }>(
      `SELECT statement_end_date FROM reconciliations
       WHERE account = 'bank' AND status = 'completed'
       ORDER BY statement_end_date DESC
       LIMIT 1`,
    )
    .toArray()
    .at(0);
  return row?.statement_end_date ?? null;
}

export function readLedgerEntryFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  entryId: string,
): BookkeepingLedgerEntry {
  ensureBookkeepingInitialized(storage, organizationId);
  const row = storage.sql
    .exec<LedgerEntryRow>(`${ENTRY_SELECT_SQL} WHERE e.id = ? LIMIT 1`, entryId)
    .toArray()
    .at(0);
  if (!row) {
    throw new BookkeepingStoreError("entry_not_found", "The Ledger Entry was not found.", 404);
  }
  const splits = row.is_split === 1 ? loadSplitsForEntryIds(storage, [row.id]) : undefined;
  return rowToEntry(row, splits);
}

export function readDepositEntriesFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  transferGroupId: string,
): {
  readonly bankEntry: BookkeepingLedgerEntry | null;
  readonly receipts: BookkeepingLedgerEntry[];
  readonly sourceEntry: BookkeepingLedgerEntry | null;
  readonly transferGroupId: string;
} {
  ensureBookkeepingInitialized(storage, organizationId);
  const legs = storage.sql
    .exec<LedgerEntryRow>(
      `${ENTRY_SELECT_SQL}
       WHERE e.transfer_group_id = ? AND e.source_type = 'deposit'`,
      transferGroupId,
    )
    .toArray();
  if (legs.length === 0) {
    throw new BookkeepingStoreError("deposit_not_found", "The Deposit was not found.", 404);
  }

  // Access path: idx_ledger_entries_deposit (deposit_id WHERE deposit_id IS NOT NULL).
  const receiptRows = storage.sql
    .exec<LedgerEntryRow>(
      `${ENTRY_SELECT_SQL}
       WHERE e.deposit_id = ?
         AND e.account = 'undeposited_funds'
         AND e.entry_kind = 'income'
         AND e.status = 'active'
       ORDER BY e.entry_date ASC, e.created_at ASC, e.id ASC`,
      transferGroupId,
    )
    .toArray();

  const splitIds = receiptRows.filter((row) => row.is_split === 1).map((row) => row.id);
  const splitsByEntryId = loadSplitsForEntryIds(storage, splitIds);
  const receipts = receiptRows.map((row) => rowToEntry(row, splitsByEntryId));
  const summary: DepositSummary = {
    categories: summarizeReceiptCategories(receipts),
    count: receipts.length,
  };

  const bankRow = legs.find((leg) => leg.account === "bank") ?? null;
  const sourceRow = legs.find((leg) => leg.account === "undeposited_funds") ?? null;

  return {
    bankEntry: bankRow ? rowToEntry(bankRow, undefined, summary) : null,
    receipts,
    sourceEntry: sourceRow ? rowToEntry(sourceRow, undefined, summary) : null,
    transferGroupId,
  };
}

export function listRegisterFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  query: BookkeepingRegisterQuery,
  requestId: string,
): BookkeepingRegisterResponse {
  const settings = ensureBookkeepingInitialized(storage, organizationId);
  const account = query.account;
  const baseOpening = openingBalanceForAccount(settings, account);

  const allAccountRows = storage.sql
    .exec<LedgerEntryRow>(
      `${ENTRY_SELECT_SQL}
       WHERE e.account = ?
       ORDER BY e.entry_date ASC, e.created_at ASC, e.id ASC`,
      account,
    )
    .toArray();

  const splitIds = allAccountRows.filter((row) => row.is_split === 1).map((row) => row.id);
  const splitsByEntryId = loadSplitsForEntryIds(storage, splitIds);

  const depositGroupIdSet = new Set<string>();
  for (const row of allAccountRows) {
    if (
      row.source_type === "deposit" &&
      row.transfer_group_id !== null &&
      row.prior_period_transfer === 0
    ) {
      depositGroupIdSet.add(row.transfer_group_id);
    }
  }
  const depositSummariesByGroupId = loadDepositSummariesForGroupIds(storage, [
    ...depositGroupIdSet,
  ]);

  const allEntries = allAccountRows.map((row) => {
    let depositSummary: DepositSummary | undefined;
    if (row.source_type === "deposit") {
      depositSummary =
        row.prior_period_transfer === 1 || row.transfer_group_id === null
          ? { categories: [], count: 0 }
          : (depositSummariesByGroupId.get(row.transfer_group_id) ?? {
              categories: [],
              count: 0,
            });
    }
    return rowToEntry(row, splitsByEntryId, depositSummary);
  });
  const includeVoided = query.includeVoided;
  const searchLower = (query.search ?? "").trim().toLowerCase();

  // Compute ending balance across all active rows for this account.
  let running = baseOpening;
  for (const entry of allEntries) {
    if (entry.status === "active") {
      running += entry.amountCents;
    }
  }

  const filtered = allEntries.filter((entry) => {
    if (!includeVoided && entry.status === "voided") return false;
    if (query.from && entry.entryDate < query.from) return false;
    if (query.to && entry.entryDate > query.to) return false;
    if (searchLower.length > 0) {
      const hay = [
        entry.payee,
        entry.memo,
        entry.referenceNumber ?? "",
        entry.eventTitle ?? "",
        entry.seriesName ?? "",
        entry.categoryName ?? "",
        ...(entry.splits?.flatMap((s) => [
          s.categoryName,
          s.memo,
          s.eventTitle ?? "",
          s.seriesName ?? "",
        ]) ?? []),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  // Compute opening balance for the filtered window when `from` is provided.
  let windowOpening = baseOpening;
  if (query.from) {
    for (const entry of allEntries) {
      if (entry.status === "active" && entry.entryDate < query.from) {
        windowOpening += entry.amountCents;
      }
    }
  }

  const built = buildRegisterRows(filtered, account, windowOpening);

  return {
    account,
    endingBalanceCents: query.from || query.to || searchLower ? built.endingBalanceCents : running,
    openingBalanceCents: windowOpening,
    reconciledThroughDate: readReconciledThroughDate(storage),
    requestId,
    rows: [...built.rows],
  };
}

export function createManualLedgerEntryInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingManualEntryCreateRequest,
): BookkeepingLedgerEntry {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const signedAmount = applyEntrySign(input.amountCents, input.entryKind);
    const hasSplits = input.splits !== undefined && input.splits.length > 0;
    const expectedCategoryKind = input.entryKind;

    if (hasSplits) {
      if (input.account !== "bank") {
        throw new BookkeepingStoreError(
          "splits_bank_only",
          "Split entries are only supported in the Bank account.",
          400,
        );
      }
      const validation = validateSimpleSplits(signedAmount, input.splits ?? []);
      if (!validation.ok) {
        throw new BookkeepingStoreError("split_sum_mismatch", validation.error, 400);
      }
      for (const line of validation.signedSplits) {
        assertCategoryValidForKind(storage, line.categoryId, expectedCategoryKind);
      }

      const id = crypto.randomUUID();
      const payee = input.payee.trim();
      const memo = input.memo.trim();
      const referenceNumber = (input.referenceNumber ?? "").trim();
      storage.sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
           payee, normalized_payee, memo, event_id, series_id, reference_number,
           source_type, source_id, source_role,
           transfer_group_id, deposit_id, import_line_id, reconciliation_id,
           prior_period_transfer, provider_payout_id, status, created_by, updated_by,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?, ?, NULL, NULL, ?, 'manual', NULL, NULL,
                 NULL, NULL, NULL, NULL, 0, NULL, 'active', ?, ?, ?, ?)`,
        id,
        input.account,
        input.entryDate,
        signedAmount,
        input.entryKind,
        payee,
        normalizePayee(payee),
        memo,
        referenceNumber,
        actor.actorUserId,
        actor.actorUserId,
        nowIso,
        nowIso,
      );
      for (const line of validation.signedSplits) {
        storage.sql.exec(
          `INSERT INTO ledger_entry_splits
            (id, entry_id, category_id, amount_cents, memo, event_id, series_id, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          crypto.randomUUID(),
          id,
          line.categoryId,
          line.amountCents,
          line.memo,
          line.eventId,
          line.seriesId,
          line.sortOrder,
        );
      }
      writeBookkeepingAudit(
        storage,
        actor,
        "bookkeeping.entry.created",
        "ledger_entry",
        id,
        {
          account: input.account,
          amountCents: signedAmount,
          entryDate: input.entryDate,
          entryKind: input.entryKind,
          isSplit: true,
          splitCount: validation.signedSplits.length,
        },
        nowIso,
      );
      return readLedgerEntryFromStore(storage, actor.organizationId, id);
    }

    if (!input.categoryId) {
      throw new BookkeepingStoreError(
        "validation_failed",
        "Choose a Finance Category or add at least two split lines.",
        400,
      );
    }
    assertCategoryValidForKind(storage, input.categoryId, expectedCategoryKind);

    const id = crypto.randomUUID();
    const payee = input.payee.trim();
    const memo = input.memo.trim();
    const referenceNumber = (input.referenceNumber ?? "").trim();
    const seriesId = input.seriesId ?? null;
    const eventId = seriesId ? null : (input.eventId ?? null);
    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, event_id, series_id, reference_number,
         source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status, created_by, updated_by,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'manual', NULL, NULL,
               NULL, NULL, NULL, NULL, 0, NULL, 'active', ?, ?, ?, ?)`,
      id,
      input.account,
      input.entryDate,
      signedAmount,
      input.entryKind,
      input.categoryId,
      payee,
      normalizePayee(payee),
      memo,
      eventId,
      seriesId,
      referenceNumber,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.entry.created",
      "ledger_entry",
      id,
      {
        account: input.account,
        amountCents: signedAmount,
        categoryId: input.categoryId,
        entryDate: input.entryDate,
        entryKind: input.entryKind,
        isSplit: false,
      },
      nowIso,
    );
    return readLedgerEntryFromStore(storage, actor.organizationId, id);
  });
}

interface EntryMutabilityFlags {
  readonly isDerived: boolean;
  readonly isReconciled: boolean;
  readonly isTransferOrDeposit: boolean;
}

function assertCoreFieldChangeAllowed(
  fieldLabel: "Date" | "Amount",
  flags: EntryMutabilityFlags,
): void {
  if (flags.isReconciled) {
    throw new BookkeepingStoreError(
      "entry_reconciled_locked",
      `${fieldLabel} cannot be changed on a reconciled entry.`,
      409,
    );
  }
  if (flags.isDerived) {
    throw new BookkeepingStoreError(
      "derived_entry_immutable",
      `Derived Entry ${fieldLabel.toLowerCase()}s come from the source payment record and cannot be edited here.`,
      409,
    );
  }
  if (flags.isTransferOrDeposit) {
    throw new BookkeepingStoreError(
      "transfer_entry_immutable",
      `${fieldLabel} cannot be changed on a transfer or deposit leg.`,
      409,
    );
  }
}

function assertAmountChangeAllowed(
  existing: LedgerEntryRow,
  amountCents: number | undefined,
  flags: EntryMutabilityFlags,
): void {
  if (amountCents === undefined) return;
  const sign = existing.amount_cents < 0 ? -1 : 1;
  const candidateSigned = sign * Math.abs(amountCents);
  if (candidateSigned === existing.amount_cents) return;
  assertCoreFieldChangeAllowed("Amount", flags);
  if (existing.deposit_id !== null) {
    throw new BookkeepingStoreError(
      "receipt_already_deposited",
      "Undo the deposit containing this receipt before changing its amount.",
      409,
    );
  }
}

function assertMutableFieldsAllowed(
  existing: LedgerEntryRow,
  input: BookkeepingEntryUpdateRequest,
): void {
  if (existing.status === "voided") {
    throw new BookkeepingStoreError(
      "entry_voided_locked",
      "Voided Ledger Entries cannot be edited.",
      409,
    );
  }
  const flags: EntryMutabilityFlags = {
    isDerived: DERIVED_SOURCE_TYPES.has(existing.source_type),
    isReconciled: existing.reconciliation_id !== null,
    isTransferOrDeposit:
      existing.entry_kind === "transfer" ||
      existing.entry_kind === "deposit" ||
      existing.transfer_group_id !== null,
  };

  if (input.entryDate !== undefined && input.entryDate !== existing.entry_date) {
    assertCoreFieldChangeAllowed("Date", flags);
  }
  assertAmountChangeAllowed(existing, input.amountCents, flags);

  const hasSplitsUpdate = input.splits !== undefined && input.splits !== null;
  if (flags.isTransferOrDeposit && (input.categoryId !== undefined || hasSplitsUpdate)) {
    throw new BookkeepingStoreError(
      "transfer_entry_immutable",
      "Categories and splits cannot be assigned to a transfer or deposit leg.",
      409,
    );
  }

  if (flags.isDerived && hasSplitsUpdate) {
    throw new BookkeepingStoreError(
      "derived_entry_immutable",
      "Derived Entries cannot be split because each source fact is its own row.",
      409,
    );
  }
}

function applyCategoryOrSplitUpdate(
  storage: BookkeepingStorage,
  existing: LedgerEntryRow,
  entryId: string,
  nextSignedAmount: number,
  categoryKind: "income" | "expense",
  input: BookkeepingEntryUpdateRequest,
): { readonly categoryId: string | null; readonly isSplit: number } {
  if (input.splits !== undefined) {
    if (input.splits === null) {
      if (!input.categoryId) {
        throw new BookkeepingStoreError(
          "validation_failed",
          "Choose a Finance Category when removing splits.",
          400,
        );
      }
      assertCategoryValidForKind(storage, input.categoryId, categoryKind);
      storage.sql.exec("DELETE FROM ledger_entry_splits WHERE entry_id = ?", entryId);
      return { categoryId: input.categoryId, isSplit: 0 };
    }
    if (existing.account !== "bank") {
      throw new BookkeepingStoreError(
        "splits_bank_only",
        "Split entries are only supported in the Bank account.",
        400,
      );
    }
    const validation = validateSimpleSplits(nextSignedAmount, input.splits);
    if (!validation.ok) {
      throw new BookkeepingStoreError("split_sum_mismatch", validation.error, 400);
    }
    for (const line of validation.signedSplits) {
      assertCategoryValidForKind(storage, line.categoryId, categoryKind);
    }
    storage.sql.exec("DELETE FROM ledger_entry_splits WHERE entry_id = ?", entryId);
    for (const line of validation.signedSplits) {
      storage.sql.exec(
        `INSERT INTO ledger_entry_splits
          (id, entry_id, category_id, amount_cents, memo, event_id, series_id, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        entryId,
        line.categoryId,
        line.amountCents,
        line.memo,
        line.eventId,
        line.seriesId,
        line.sortOrder,
      );
    }
    return { categoryId: null, isSplit: 1 };
  }
  if (input.categoryId !== undefined && input.categoryId !== null) {
    assertCategoryValidForKind(storage, input.categoryId, categoryKind);
    if (existing.is_split === 1) {
      storage.sql.exec("DELETE FROM ledger_entry_splits WHERE entry_id = ?", entryId);
    }
    return { categoryId: input.categoryId, isSplit: 0 };
  }
  if (existing.is_split === 1 && nextSignedAmount !== existing.amount_cents) {
    throw new BookkeepingStoreError(
      "split_sum_mismatch",
      "Update split line amounts so they match the new entry total.",
      400,
    );
  }
  return { categoryId: existing.category_id, isSplit: existing.is_split };
}

function resolveNextEventAndSeries(
  existing: LedgerEntryRow,
  input: BookkeepingEntryUpdateRequest,
  nextIsSplit: number,
): { readonly eventId: string | null; readonly seriesId: string | null } {
  if (nextIsSplit === 1) return { eventId: null, seriesId: null };
  if (input.seriesId !== undefined && input.seriesId !== null) {
    return { eventId: null, seriesId: input.seriesId };
  }
  if (input.eventId !== undefined && input.eventId !== null) {
    return { eventId: input.eventId, seriesId: null };
  }
  return {
    eventId: input.eventId === null ? null : existing.event_id,
    seriesId: input.seriesId === null ? null : existing.series_id,
  };
}

export function updateLedgerEntryInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  entryId: string,
  input: BookkeepingEntryUpdateRequest,
): BookkeepingLedgerEntry {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const existing = storage.sql
      .exec<LedgerEntryRow>(`${ENTRY_SELECT_SQL} WHERE e.id = ? LIMIT 1`, entryId)
      .toArray()
      .at(0);
    if (!existing) {
      throw new BookkeepingStoreError("entry_not_found", "The Ledger Entry was not found.", 404);
    }
    assertMutableFieldsAllowed(existing, input);

    const sign = existing.amount_cents < 0 ? -1 : 1;
    const nextDate = input.entryDate ?? existing.entry_date;
    const nextSignedAmount =
      input.amountCents !== undefined ? sign * Math.abs(input.amountCents) : existing.amount_cents;
    const nextPayee = input.payee !== undefined ? input.payee.trim() : existing.payee;
    const nextMemo = input.memo !== undefined ? input.memo.trim() : existing.memo;
    const nextReferenceNumber =
      input.referenceNumber !== undefined
        ? input.referenceNumber.trim()
        : existing.reference_number;
    const categoryKind: "income" | "expense" =
      existing.entry_kind === "income" ? "income" : "expense";

    const { categoryId: nextCategoryId, isSplit: nextIsSplit } = applyCategoryOrSplitUpdate(
      storage,
      existing,
      entryId,
      nextSignedAmount,
      categoryKind,
      input,
    );
    const { eventId: nextEventId, seriesId: nextSeriesId } = resolveNextEventAndSeries(
      existing,
      input,
      nextIsSplit,
    );

    storage.sql.exec(
      `UPDATE ledger_entries
       SET entry_date = ?, amount_cents = ?, category_id = ?, is_split = ?,
           payee = ?, normalized_payee = ?, memo = ?, event_id = ?, series_id = ?, reference_number = ?,
           updated_by = ?, updated_at = ?
       WHERE id = ?`,
      nextDate,
      nextSignedAmount,
      nextCategoryId,
      nextIsSplit,
      nextPayee,
      normalizePayee(nextPayee),
      nextMemo,
      nextEventId,
      nextSeriesId,
      nextReferenceNumber,
      actor.actorUserId,
      nowIso,
      entryId,
    );

    if (existing.source_type === "deposit" && existing.transfer_group_id !== null) {
      storage.sql.exec(
        `UPDATE ledger_entries
         SET payee = ?, normalized_payee = ?, memo = ?, reference_number = ?,
             updated_by = ?, updated_at = ?
         WHERE transfer_group_id = ?
           AND source_type = 'deposit'
           AND id <> ?
           AND status = 'active'`,
        nextPayee,
        normalizePayee(nextPayee),
        nextMemo,
        nextReferenceNumber,
        actor.actorUserId,
        nowIso,
        existing.transfer_group_id,
        entryId,
      );
    }

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.entry.updated",
      "ledger_entry",
      entryId,
      {
        amountCents: nextSignedAmount,
        categoryId: nextCategoryId,
        entryDate: nextDate,
        isSplit: nextIsSplit === 1,
        reconciledEdit: existing.reconciliation_id !== null,
      },
      nowIso,
    );

    return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
  });
}

export function voidLedgerEntryInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  entryId: string,
  reason = "",
): BookkeepingLedgerEntry {
  const nowIso = new Date().toISOString();
  const trimmedReason = reason.trim().slice(0, 500);
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const existing = storage.sql
      .exec<LedgerEntryRow>(`${ENTRY_SELECT_SQL} WHERE e.id = ? LIMIT 1`, entryId)
      .toArray()
      .at(0);
    if (!existing) {
      throw new BookkeepingStoreError("entry_not_found", "The Ledger Entry was not found.", 404);
    }
    if (existing.reconciliation_id !== null) {
      throw new BookkeepingStoreError(
        "entry_reconciled_locked",
        "Reconciled entries cannot be voided.",
        409,
      );
    }
    if (DERIVED_SOURCE_TYPES.has(existing.source_type)) {
      throw new BookkeepingStoreError(
        "derived_entry_immutable",
        "Derived Entries come from payment records. Refund or update the source record instead.",
        409,
      );
    }
    if (existing.status === "voided") {
      return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
    }

    if (existing.transfer_group_id !== null && existing.source_type === "deposit") {
      const legs = storage.sql
        .exec<{ readonly id: string; readonly reconciliation_id: string | null }>(
          `SELECT id, reconciliation_id FROM ledger_entries
           WHERE transfer_group_id = ? AND source_type = 'deposit'`,
          existing.transfer_group_id,
        )
        .toArray();
      if (legs.some((leg) => leg.reconciliation_id !== null)) {
        throw new BookkeepingStoreError(
          "entry_reconciled_locked",
          "Reconciled deposits cannot be voided.",
          409,
        );
      }
      storage.sql.exec(
        `UPDATE ledger_entries
         SET status = 'voided', void_reason = ?, updated_by = ?, updated_at = ?
         WHERE transfer_group_id = ? AND source_type = 'deposit'`,
        trimmedReason,
        actor.actorUserId,
        nowIso,
        existing.transfer_group_id,
      );
      storage.sql.exec(
        `UPDATE ledger_entries
         SET deposit_id = NULL, updated_by = ?, updated_at = ?
         WHERE deposit_id = ? AND account = 'undeposited_funds' AND entry_kind = 'income'`,
        actor.actorUserId,
        nowIso,
        existing.transfer_group_id,
      );
      writeBookkeepingAudit(
        storage,
        actor,
        "bookkeeping.deposit.undone",
        "ledger_entry",
        existing.transfer_group_id,
        {
          ...(trimmedReason ? { reason: trimmedReason } : {}),
          transferGroupId: existing.transfer_group_id,
          viaEntryId: entryId,
        },
        nowIso,
      );
      return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
    }

    if (existing.transfer_group_id !== null && existing.source_type === "transfer") {
      const legs = storage.sql
        .exec<{ readonly id: string; readonly reconciliation_id: string | null }>(
          `SELECT id, reconciliation_id FROM ledger_entries
           WHERE transfer_group_id = ? AND source_type = 'transfer'`,
          existing.transfer_group_id,
        )
        .toArray();
      if (legs.some((leg) => leg.reconciliation_id !== null)) {
        throw new BookkeepingStoreError(
          "entry_reconciled_locked",
          "Reconciled transfers cannot be voided.",
          409,
        );
      }
      storage.sql.exec(
        `UPDATE ledger_entries
         SET status = 'voided', void_reason = ?, updated_by = ?, updated_at = ?
         WHERE transfer_group_id = ? AND source_type = 'transfer'`,
        trimmedReason,
        actor.actorUserId,
        nowIso,
        existing.transfer_group_id,
      );
      writeBookkeepingAudit(
        storage,
        actor,
        "bookkeeping.transfer.voided",
        "ledger_entry",
        existing.transfer_group_id,
        {
          ...(trimmedReason ? { reason: trimmedReason } : {}),
          transferGroupId: existing.transfer_group_id,
          viaEntryId: entryId,
        },
        nowIso,
      );
      return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
    }

    if (existing.deposit_id !== null) {
      throw new BookkeepingStoreError(
        "receipt_already_deposited",
        "Undo the deposit containing this receipt before voiding it.",
        409,
      );
    }

    storage.sql.exec(
      `UPDATE ledger_entries
       SET status = 'voided', void_reason = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`,
      trimmedReason,
      actor.actorUserId,
      nowIso,
      entryId,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.entry.voided",
      "ledger_entry",
      entryId,
      {
        account: existing.account,
        amountCents: existing.amount_cents,
        entryDate: existing.entry_date,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      },
      nowIso,
    );

    return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
  });
}
