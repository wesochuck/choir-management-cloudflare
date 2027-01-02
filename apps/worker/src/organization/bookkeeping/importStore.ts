import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  bookkeepingBankImportStatusSchema,
  bookkeepingCategoryKindSchema,
  bookkeepingCsvColumnMappingSchema,
  bookkeepingEntryKindSchema,
  bookkeepingImportLineReviewStatusSchema,
  type BookkeepingBankImportLine,
  type BookkeepingBankImportSummary,
  type BookkeepingCsvColumnMapping,
  type BookkeepingImportBatchConfirmFilter,
  type BookkeepingImportCreateEntryRequest,
  type BookkeepingImportCreateRequest,
  type BookkeepingImportReconstructDepositRequest,
  type BookkeepingImportStripePayoutRequest,
  type BookkeepingImportSuggestion,
  type BookkeepingLedgerEntry,
} from "@choir/contracts";
import {
  BankCsvImportError,
  classifyImportLineBucket,
  normalizeBankDescription,
  normalizePayee,
  parseBankCsvForImport,
  suggestForBankImportLine,
  validateSimpleSplits,
  type BankEntryMatchCandidate,
  type OpenReceiptMatchCandidate,
  type RememberedCategoryCandidate,
} from "@choir/domain";

import { readLedgerEntryFromStore } from "./ledgerStore";
import {
  assertOrganizationIdentity,
  BookkeepingStoreError,
  ensureBookkeepingInitialized,
  writeBookkeepingAudit,
  type BookkeepingActor,
  type BookkeepingStorage,
} from "./settingsStore";
import { recordDepositInStore, recordStripePayoutInStore } from "./transferStore";

const FINGERPRINT_CHUNK_SIZE = 100;

interface BankImportRow {
  readonly [column: string]: SqlStorageValue;
  readonly completed_at: string | null;
  readonly created_at: string;
  readonly file_name: string;
  readonly id: string;
  readonly row_count: number;
  readonly skipped_duplicate_count: number;
  readonly status: string;
  readonly uploaded_by: string;
}

interface BankImportLineRow {
  readonly [column: string]: SqlStorageValue;
  readonly amount_cents: number;
  readonly description: string;
  readonly entry_date: string;
  readonly fingerprint: string;
  readonly id: string;
  readonly import_id: string;
  readonly matched_entry_id: string | null;
  readonly normalized_description: string;
  readonly review_status: string;
  readonly row_index: number;
  readonly updated_at: string;
}

interface LineCountRow {
  readonly [column: string]: SqlStorageValue;
  readonly count: number;
  readonly import_id: string;
  readonly review_status: string;
}

interface MatchBankEntryRow {
  readonly [column: string]: SqlStorageValue;
  readonly amount_cents: number;
  readonly entry_date: string;
  readonly entry_kind: string;
  readonly id: string;
  readonly import_line_id: string | null;
  readonly payee: string;
  readonly reconciliation_id: string | null;
  readonly status: string;
}

interface OpenReceiptRow {
  readonly [column: string]: SqlStorageValue;
  readonly amount_cents: number;
  readonly entry_date: string;
  readonly id: string;
}

interface RememberedPayeeRow {
  readonly [column: string]: SqlStorageValue;
  readonly category_id: string;
  readonly category_kind: string;
  readonly category_name: string;
  readonly normalized_payee: string;
}

interface CategoryCheckRow {
  readonly [column: string]: SqlStorageValue;
  readonly archived: number;
  readonly id: string;
  readonly kind: string;
}

export function readSavedCsvMappingFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): BookkeepingCsvColumnMapping | null {
  assertOrganizationIdentity(storage, organizationId);
  const row = storage.sql
    .exec<{ readonly csv_mapping_json: string | null }>(
      "SELECT csv_mapping_json FROM bookkeeping_settings WHERE singleton = 1",
    )
    .toArray()
    .at(0);
  if (!row?.csv_mapping_json) return null;
  try {
    const parsed: unknown = JSON.parse(row.csv_mapping_json);
    const validated = bookkeepingCsvColumnMappingSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

function saveCsvMapping(
  storage: BookkeepingStorage,
  mapping: BookkeepingCsvColumnMapping,
  nowIso: string,
): void {
  storage.sql.exec(
    "UPDATE bookkeeping_settings SET csv_mapping_json = ?, updated_at = ? WHERE singleton = 1",
    JSON.stringify(mapping),
    nowIso,
  );
}

function loadImportCountsMap(
  storage: BookkeepingStorage,
  importIds: readonly string[],
): Map<string, { pending: number; matched: number; created: number; skipped: number }> {
  const countsMap = new Map<
    string,
    { pending: number; matched: number; created: number; skipped: number }
  >();
  for (const id of importIds) {
    countsMap.set(id, { created: 0, matched: 0, pending: 0, skipped: 0 });
  }
  if (importIds.length === 0) return countsMap;

  const placeholders = importIds.map(() => "?").join(", ");
  const rows = storage.sql
    .exec<LineCountRow>(
      `SELECT import_id, review_status, COUNT(*) AS count
       FROM bank_import_lines
       WHERE import_id IN (${placeholders})
       GROUP BY import_id, review_status`,
      ...importIds,
    )
    .toArray();

  for (const row of rows) {
    const entry = countsMap.get(row.import_id);
    if (!entry) continue;
    if (row.review_status === "pending") entry.pending = row.count;
    else if (row.review_status === "matched") entry.matched = row.count;
    else if (row.review_status === "created") entry.created = row.count;
    else if (row.review_status === "skipped") entry.skipped = row.count;
  }
  return countsMap;
}

function toImportSummary(
  row: BankImportRow,
  counts: { pending: number; matched: number; created: number; skipped: number },
): BookkeepingBankImportSummary {
  const statusParsed = bookkeepingBankImportStatusSchema.safeParse(row.status);
  return {
    completedAt: row.completed_at,
    createdAt: row.created_at,
    createdCount: counts.created,
    fileName: row.file_name,
    id: row.id,
    matchedCount: counts.matched,
    pendingCount: counts.pending,
    rowCount: row.row_count,
    skippedCount: counts.skipped,
    skippedDuplicateCount: row.skipped_duplicate_count,
    status: statusParsed.success ? statusParsed.data : "draft",
    uploadedBy: row.uploaded_by,
  };
}

function loadMatchingContext(storage: BookkeepingStorage): {
  readonly bankEntriesByAmount: Map<number, BankEntryMatchCandidate[]>;
  readonly orderedOpenReceipts: OpenReceiptMatchCandidate[];
  readonly rememberedByPayee: Map<string, RememberedCategoryCandidate>;
} {
  // Access path: idx_ledger_entries_account_date / idx_ledger_entries_match.
  const bankRows = storage.sql
    .exec<MatchBankEntryRow>(
      `SELECT id, entry_date, amount_cents, entry_kind, payee, import_line_id, reconciliation_id, status
       FROM ledger_entries
       WHERE account = 'bank'
         AND status = 'active'
         AND reconciliation_id IS NULL
         AND import_line_id IS NULL
       ORDER BY entry_date ASC, id ASC`,
    )
    .toArray();

  const bankEntriesByAmount = new Map<number, BankEntryMatchCandidate[]>();
  for (const row of bankRows) {
    const kindParsed = bookkeepingEntryKindSchema.safeParse(row.entry_kind);
    const candidate: BankEntryMatchCandidate = {
      amountCents: row.amount_cents,
      entryDate: row.entry_date,
      entryKind: kindParsed.success ? kindParsed.data : "expense",
      id: row.id,
      importLineId: row.import_line_id,
      payee: row.payee,
      reconciliationId: row.reconciliation_id,
      status: row.status === "voided" ? "voided" : "active",
    };
    const bucket = bankEntriesByAmount.get(row.amount_cents);
    if (bucket) bucket.push(candidate);
    else bankEntriesByAmount.set(row.amount_cents, [candidate]);
  }

  // Access path: idx_ledger_entries_open_undeposited.
  const receiptRows = storage.sql
    .exec<OpenReceiptRow>(
      `SELECT id, entry_date, amount_cents
       FROM ledger_entries
       WHERE account = 'undeposited_funds'
         AND deposit_id IS NULL
         AND status = 'active'
         AND entry_kind = 'income'
         AND amount_cents > 0
       ORDER BY entry_date ASC, created_at ASC, id ASC`,
    )
    .toArray();

  const orderedOpenReceipts: OpenReceiptMatchCandidate[] = receiptRows.map((row) => ({
    amountCents: row.amount_cents,
    entryDate: row.entry_date,
    id: row.id,
  }));

  // Access path: idx_ledger_entries_payee_recent.
  const payeeRows = storage.sql
    .exec<RememberedPayeeRow>(
      `SELECT e.normalized_payee, e.category_id, c.name AS category_name, c.kind AS category_kind
       FROM ledger_entries e
       INNER JOIN bookkeeping_categories c ON c.id = e.category_id
       WHERE e.normalized_payee != ''
         AND e.category_id IS NOT NULL
         AND e.status = 'active'
         AND c.archived = 0
       ORDER BY e.updated_at DESC, e.id DESC
       LIMIT 500`,
    )
    .toArray();

  const rememberedByPayee = new Map<string, RememberedCategoryCandidate>();
  for (const row of payeeRows) {
    const key = normalizeBankDescription(row.normalized_payee);
    if (!key || rememberedByPayee.has(key)) continue;
    const kindParsed = bookkeepingCategoryKindSchema.safeParse(row.category_kind);
    if (!kindParsed.success) continue;
    rememberedByPayee.set(key, {
      categoryId: row.category_id,
      categoryKind: kindParsed.data,
      categoryName: row.category_name,
    });
  }

  return { bankEntriesByAmount, orderedOpenReceipts, rememberedByPayee };
}

function hydrateImportLines(
  storage: BookkeepingStorage,
  lineRows: readonly BankImportLineRow[],
): BookkeepingBankImportLine[] {
  const context = loadMatchingContext(storage);
  const excludedEntryIds = new Set<string>();
  const excludedReceiptIds = new Set<string>();

  return lineRows.map((row) => {
    const statusParsed = bookkeepingImportLineReviewStatusSchema.safeParse(row.review_status);
    const reviewStatus = statusParsed.success ? statusParsed.data : "pending";
    const lineForMatch = {
      amountCents: row.amount_cents,
      description: row.description,
      entryDate: row.entry_date,
      normalizedDescription: row.normalized_description,
    };

    let suggestion: BookkeepingImportSuggestion | null = null;
    if (reviewStatus === "pending") {
      suggestion = suggestForBankImportLine(lineForMatch, {
        ...context,
        excludedEntryIds,
        excludedReceiptIds,
      });
      if (suggestion?.matchedEntryId) {
        excludedEntryIds.add(suggestion.matchedEntryId);
      }
      if (suggestion?.receiptIds) {
        for (const rid of suggestion.receiptIds) {
          excludedReceiptIds.add(rid);
        }
      }
    }

    const bucket = classifyImportLineBucket(lineForMatch, suggestion);
    return {
      amountCents: row.amount_cents,
      bucket,
      description: row.description,
      entryDate: row.entry_date,
      id: row.id,
      importId: row.import_id,
      matchedEntryId: row.matched_entry_id,
      normalizedDescription: row.normalized_description,
      reviewStatus,
      rowIndex: row.row_index,
      suggestion,
      updatedAt: row.updated_at,
    };
  });
}

function readImportRow(storage: BookkeepingStorage, importId: string): BankImportRow {
  const row = storage.sql
    .exec<BankImportRow>(
      `SELECT id, file_name, row_count, skipped_duplicate_count, status, uploaded_by, created_at, completed_at
       FROM bank_imports
       WHERE id = ?`,
      importId,
    )
    .toArray()
    .at(0);
  if (!row) {
    throw new BookkeepingStoreError("import_not_found", "The bank import was not found.", 404);
  }
  return row;
}

function readImportLineRow(
  storage: BookkeepingStorage,
  importId: string,
  lineId: string,
): BankImportLineRow {
  const row = storage.sql
    .exec<BankImportLineRow>(
      `SELECT id, import_id, row_index, entry_date, amount_cents, description, normalized_description,
              fingerprint, review_status, matched_entry_id, updated_at
       FROM bank_import_lines
       WHERE id = ? AND import_id = ?`,
      lineId,
      importId,
    )
    .toArray()
    .at(0);
  if (!row) {
    throw new BookkeepingStoreError(
      "import_line_not_found",
      "The bank import line was not found.",
      404,
    );
  }
  return row;
}

function loadImportDetailInternal(
  storage: BookkeepingStorage,
  importId: string,
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly lines: BookkeepingBankImportLine[];
} {
  const importRow = readImportRow(storage, importId);
  // Access path: idx_bank_import_lines_import_order.
  const lineRows = storage.sql
    .exec<BankImportLineRow>(
      `SELECT id, import_id, row_index, entry_date, amount_cents, description, normalized_description,
              fingerprint, review_status, matched_entry_id, updated_at
       FROM bank_import_lines
       WHERE import_id = ?
       ORDER BY row_index ASC`,
      importId,
    )
    .toArray();

  const countsMap = loadImportCountsMap(storage, [importId]);
  const counts = countsMap.get(importId) ?? { created: 0, matched: 0, pending: 0, skipped: 0 };
  const lines = hydrateImportLines(storage, lineRows);

  return {
    bankImport: toImportSummary(importRow, counts),
    lines,
  };
}

export function listBankImportsFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): {
  readonly activeDraft: BookkeepingBankImportSummary | null;
  readonly imports: BookkeepingBankImportSummary[];
  readonly savedMapping: BookkeepingCsvColumnMapping | null;
} {
  assertOrganizationIdentity(storage, organizationId);
  ensureBookkeepingInitialized(storage, organizationId);
  const savedMapping = readSavedCsvMappingFromStore(storage, organizationId);

  // Access path: idx_bank_imports_created.
  const rows = storage.sql
    .exec<BankImportRow>(
      `SELECT id, file_name, row_count, skipped_duplicate_count, status, uploaded_by, created_at, completed_at
       FROM bank_imports
       ORDER BY created_at DESC
       LIMIT 50`,
    )
    .toArray();

  const countsMap = loadImportCountsMap(
    storage,
    rows.map((r) => r.id),
  );
  const imports = rows.map((row) =>
    toImportSummary(
      row,
      countsMap.get(row.id) ?? { created: 0, matched: 0, pending: 0, skipped: 0 },
    ),
  );
  const activeDraft = imports.find((item) => item.status === "draft") ?? null;

  return {
    activeDraft,
    imports,
    savedMapping,
  };
}

export function readBankImportDetailFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  importId: string,
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly lines: BookkeepingBankImportLine[];
} {
  assertOrganizationIdentity(storage, organizationId);
  ensureBookkeepingInitialized(storage, organizationId);
  return loadImportDetailInternal(storage, importId);
}

export function createBankImportDraftInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingImportCreateRequest,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly lines: BookkeepingBankImportLine[];
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  let parsedLines;
  try {
    parsedLines = parseBankCsvForImport(input.csvText, input.mapping);
  } catch (error: unknown) {
    if (error instanceof BankCsvImportError) {
      throw new BookkeepingStoreError(error.code, error.message, 400);
    }
    throw error;
  }

  return storage.transactionSync(() => {
    const existingFingerprints = new Set<string>();
    const allFingerprints = parsedLines.map((l) => l.fingerprint);
    for (let i = 0; i < allFingerprints.length; i += FINGERPRINT_CHUNK_SIZE) {
      const chunk = allFingerprints.slice(i, i + FINGERPRINT_CHUNK_SIZE);
      if (chunk.length === 0) continue;
      const placeholders = chunk.map(() => "?").join(", ");
      const found = storage.sql
        .exec<{ readonly fingerprint: string }>(
          `SELECT fingerprint FROM bank_import_lines WHERE fingerprint IN (${placeholders})`,
          ...chunk,
        )
        .toArray();
      for (const row of found) {
        existingFingerprints.add(row.fingerprint);
      }
    }

    const newLines = parsedLines.filter((line) => !existingFingerprints.has(line.fingerprint));
    const skippedDuplicateCount = parsedLines.length - newLines.length;
    const importId = crypto.randomUUID();
    const initialStatus = newLines.length === 0 ? "completed" : "draft";

    storage.sql.exec(
      `INSERT INTO bank_imports
        (id, file_name, row_count, skipped_duplicate_count, status, uploaded_by, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      importId,
      input.fileName,
      newLines.length,
      skippedDuplicateCount,
      initialStatus,
      actor.actorUserId,
      nowIso,
      initialStatus === "completed" ? nowIso : null,
    );

    for (let idx = 0; idx < newLines.length; idx += 1) {
      const line = newLines[idx];
      if (!line) continue;
      storage.sql.exec(
        `INSERT INTO bank_import_lines
          (id, import_id, row_index, entry_date, amount_cents, description, normalized_description,
           fingerprint, review_status, matched_entry_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`,
        crypto.randomUUID(),
        importId,
        idx,
        line.entryDate,
        line.amountCents,
        line.description,
        line.normalizedDescription,
        line.fingerprint,
        nowIso,
      );
    }

    saveCsvMapping(storage, input.mapping, nowIso);

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.created",
      "bank_import",
      importId,
      {
        fileName: input.fileName,
        rowCount: newLines.length,
        skippedDuplicateCount,
      },
      nowIso,
    );

    return loadImportDetailInternal(storage, importId);
  });
}

function assertDraftImport(importRow: BankImportRow): void {
  if (importRow.status !== "draft") {
    throw new BookkeepingStoreError(
      "import_not_draft",
      "Only draft bank imports can be modified.",
      409,
    );
  }
}

function assertPendingLine(lineRow: BankImportLineRow): void {
  if (lineRow.review_status !== "pending") {
    throw new BookkeepingStoreError(
      "import_line_already_reviewed",
      "This bank import line has already been reviewed.",
      409,
    );
  }
}

function confirmSingleSuggestionInTransaction(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  lineRow: BankImportLineRow,
  suggestion: BookkeepingImportSuggestion,
  nowIso: string,
): BookkeepingLedgerEntry | null {
  if (suggestion.type === "bank_entry" || suggestion.type === "pending_deposit") {
    const entryId = suggestion.matchedEntryId;
    if (!entryId) return null;

    const existing = storage.sql
      .exec<MatchBankEntryRow>(
        `SELECT id, entry_date, amount_cents, entry_kind, payee, import_line_id, reconciliation_id, status
         FROM ledger_entries
         WHERE id = ?`,
        entryId,
      )
      .toArray()
      .at(0);

    if (
      existing?.status !== "active" ||
      existing.reconciliation_id !== null ||
      existing.import_line_id !== null
    ) {
      throw new BookkeepingStoreError(
        "import_match_unavailable",
        "The suggested Bank entry is no longer available to match.",
        409,
      );
    }

    storage.sql.exec(
      "UPDATE ledger_entries SET import_line_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      lineRow.id,
      actor.actorUserId,
      nowIso,
      entryId,
    );
    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'matched', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      entryId,
      nowIso,
      lineRow.id,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_matched",
      "bank_import_line",
      lineRow.id,
      { importId: lineRow.import_id, matchedEntryId: entryId, suggestionType: suggestion.type },
      nowIso,
    );
    return readLedgerEntryFromStore(storage, actor.organizationId, entryId);
  }

  if (suggestion.type === "reconstructed_deposit") {
    const receiptIds = suggestion.receiptIds ?? [];
    if (receiptIds.length === 0) return null;
    const deposit = recordDepositInStore(storage, actor, {
      entryDate: lineRow.entry_date,
      memo: "Reconstructed from bank statement import",
      payee: lineRow.description || "Bank deposit",
      priorPeriodDeposit: false,
      receiptIds,
    });
    storage.sql.exec(
      "UPDATE ledger_entries SET import_line_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      lineRow.id,
      actor.actorUserId,
      nowIso,
      deposit.bankEntry.id,
    );
    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'created', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      deposit.bankEntry.id,
      nowIso,
      lineRow.id,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_deposit_reconstructed",
      "bank_import_line",
      lineRow.id,
      {
        bankEntryId: deposit.bankEntry.id,
        importId: lineRow.import_id,
        receiptCount: receiptIds.length,
      },
      nowIso,
    );
    return readLedgerEntryFromStore(storage, actor.organizationId, deposit.bankEntry.id);
  }

  if (suggestion.type === "stripe_payout") {
    if (lineRow.amount_cents <= 0) return null;
    const payout = recordStripePayoutInStore(storage, actor, {
      amountCents: lineRow.amount_cents,
      entryDate: lineRow.entry_date,
      memo: "Created from bank statement import",
      payee: lineRow.description || "Stripe payout",
      priorPeriodTransfer: false,
    });
    storage.sql.exec(
      "UPDATE ledger_entries SET import_line_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      lineRow.id,
      actor.actorUserId,
      nowIso,
      payout.bankEntry.id,
    );
    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'created', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      payout.bankEntry.id,
      nowIso,
      lineRow.id,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_stripe_payout",
      "bank_import_line",
      lineRow.id,
      {
        amountCents: lineRow.amount_cents,
        bankEntryId: payout.bankEntry.id,
        importId: lineRow.import_id,
      },
      nowIso,
    );
    return readLedgerEntryFromStore(storage, actor.organizationId, payout.bankEntry.id);
  }

  return null;
}

export function confirmBankImportSuggestionInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  lineId: string,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly entry: BookkeepingLedgerEntry | null;
  readonly line: BookkeepingBankImportLine;
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);
    const lineRow = readImportLineRow(storage, importId, lineId);
    assertPendingLine(lineRow);

    const detail = loadImportDetailInternal(storage, importId);
    const hydratedLine = detail.lines.find((l) => l.id === lineId);
    if (!hydratedLine?.suggestion) {
      throw new BookkeepingStoreError(
        "import_suggestion_not_found",
        "No match suggestion is available for this line.",
        409,
      );
    }
    if (hydratedLine.suggestion.type === "remembered_category") {
      throw new BookkeepingStoreError(
        "import_suggestion_not_match",
        "Use Create Entry to post a line with a suggested Finance Category.",
        400,
      );
    }

    const entry = confirmSingleSuggestionInTransaction(
      storage,
      actor,
      lineRow,
      hydratedLine.suggestion,
      nowIso,
    );
    const refreshed = loadImportDetailInternal(storage, importId);
    const updatedLine = refreshed.lines.find((l) => l.id === lineId);
    if (!updatedLine) {
      throw new BookkeepingStoreError(
        "import_line_not_found",
        "The bank import line was not found.",
        404,
      );
    }
    return {
      bankImport: refreshed.bankImport,
      entry,
      line: updatedLine,
    };
  });
}

export function batchConfirmBankImportSuggestionsInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  filter: BookkeepingImportBatchConfirmFilter,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly confirmedCount: number;
  readonly lines: BookkeepingBankImportLine[];
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);

    const initial = loadImportDetailInternal(storage, importId);
    let confirmedCount = 0;

    for (const line of initial.lines) {
      if (line.reviewStatus !== "pending") continue;
      if (!line.suggestion) continue;
      if (line.suggestion.type === "remembered_category") continue;
      if (filter !== "all" && line.suggestion.type !== filter) continue;

      const lineRow = readImportLineRow(storage, importId, line.id);
      if (lineRow.review_status !== "pending") continue;

      confirmSingleSuggestionInTransaction(storage, actor, lineRow, line.suggestion, nowIso);
      confirmedCount += 1;
    }

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.batch_confirmed",
      "bank_import",
      importId,
      { confirmedCount, filter },
      nowIso,
    );

    const refreshed = loadImportDetailInternal(storage, importId);
    return {
      bankImport: refreshed.bankImport,
      confirmedCount,
      lines: refreshed.lines,
    };
  });
}

function assertCategoryKind(
  storage: BookkeepingStorage,
  categoryId: string,
  expectedKind: "income" | "expense",
): void {
  const row = storage.sql
    .exec<CategoryCheckRow>(
      "SELECT id, kind, archived FROM bookkeeping_categories WHERE id = ?",
      categoryId,
    )
    .toArray()
    .at(0);
  if (!row) {
    throw new BookkeepingStoreError(
      "category_not_found",
      "The requested Finance Category was not found.",
      404,
    );
  }
  if (row.kind !== expectedKind) {
    throw new BookkeepingStoreError(
      "category_kind_mismatch",
      `Choose an ${expectedKind} Finance Category for this bank line.`,
      400,
    );
  }
}

function validateImportLineEntryCategories(
  storage: BookkeepingStorage,
  absAmountCents: number,
  entryKind: "income" | "expense",
  input: BookkeepingImportCreateEntryRequest,
): boolean {
  const hasSplits = input.splits !== undefined && input.splits.length > 0;
  if (hasSplits && input.splits) {
    const splitValidation = validateSimpleSplits(absAmountCents, input.splits);
    if (!splitValidation.ok) {
      throw new BookkeepingStoreError("split_sum_mismatch", splitValidation.error, 400);
    }
    for (const split of input.splits) {
      assertCategoryKind(storage, split.categoryId, entryKind);
    }
    return true;
  }
  if (input.categoryId !== null) {
    assertCategoryKind(storage, input.categoryId, entryKind);
    return false;
  }
  throw new BookkeepingStoreError(
    "validation_failed",
    "Choose a Finance Category or add at least two split lines.",
    400,
  );
}

function resolveEventAndSeriesForImport(
  hasSplits: boolean,
  input: {
    readonly eventId?: string | null | undefined;
    readonly seriesId?: string | null | undefined;
  },
): { readonly eventId: string | null; readonly seriesId: string | null } {
  if (hasSplits) return { eventId: null, seriesId: null };
  const seriesId = input.seriesId ?? null;
  return { eventId: seriesId ? null : (input.eventId ?? null), seriesId };
}

function insertImportEntrySplits(
  storage: BookkeepingStorage,
  entryId: string,
  lineAmountCents: number,
  splits: NonNullable<BookkeepingImportCreateEntryRequest["splits"]>,
): void {
  const sign = lineAmountCents < 0 ? -1 : 1;
  for (const [idx, split] of splits.entries()) {
    const splitSeriesId = split.seriesId ?? null;
    const splitEventId = splitSeriesId ? null : (split.eventId ?? null);
    storage.sql.exec(
      `INSERT INTO ledger_entry_splits
        (id, entry_id, category_id, amount_cents, memo, event_id, series_id, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      entryId,
      split.categoryId,
      sign * split.amountCents,
      split.memo,
      splitEventId,
      splitSeriesId,
      idx,
    );
  }
}

export function createEntryFromBankImportLineInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  lineId: string,
  input: BookkeepingImportCreateEntryRequest,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly entry: BookkeepingLedgerEntry;
  readonly line: BookkeepingBankImportLine;
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);
    const lineRow = readImportLineRow(storage, importId, lineId);
    assertPendingLine(lineRow);

    const entryKind: "income" | "expense" = lineRow.amount_cents > 0 ? "income" : "expense";
    const absAmountCents = Math.abs(lineRow.amount_cents);
    const payee = (input.payee ?? lineRow.description).trim();
    const normalized = normalizePayee(payee || lineRow.description);
    const hasSplits = validateImportLineEntryCategories(storage, absAmountCents, entryKind, input);

    const entryId = crypto.randomUUID();
    const referenceNumber = (input.referenceNumber ?? "").trim();
    const { eventId, seriesId } = resolveEventAndSeriesForImport(hasSplits, input);
    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, event_id, series_id, reference_number,
         source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status,
         created_by, updated_by, created_at, updated_at)
       VALUES (?, 'bank', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bank_import', NULL, NULL,
               NULL, NULL, ?, NULL, 0, NULL, 'active', ?, ?, ?, ?)`,
      entryId,
      lineRow.entry_date,
      lineRow.amount_cents,
      entryKind,
      hasSplits ? null : input.categoryId,
      hasSplits ? 1 : 0,
      payee,
      normalized,
      input.memo,
      eventId,
      seriesId,
      referenceNumber,
      lineRow.id,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );

    if (hasSplits && input.splits) {
      insertImportEntrySplits(storage, entryId, lineRow.amount_cents, input.splits);
    }

    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'created', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      entryId,
      nowIso,
      lineRow.id,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_created_entry",
      "bank_import_line",
      lineRow.id,
      {
        amountCents: lineRow.amount_cents,
        entryId,
        importId,
        isSplit: hasSplits,
      },
      nowIso,
    );

    const entry = readLedgerEntryFromStore(storage, actor.organizationId, entryId);
    const refreshed = loadImportDetailInternal(storage, importId);
    const updatedLine = refreshed.lines.find((l) => l.id === lineId);
    if (!updatedLine) {
      throw new BookkeepingStoreError(
        "import_line_not_found",
        "The bank import line was not found.",
        404,
      );
    }
    return {
      bankImport: refreshed.bankImport,
      entry,
      line: updatedLine,
    };
  });
}

export function reconstructDepositFromBankImportLineInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  lineId: string,
  input: BookkeepingImportReconstructDepositRequest,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly entry: BookkeepingLedgerEntry;
  readonly line: BookkeepingBankImportLine;
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);
    const lineRow = readImportLineRow(storage, importId, lineId);
    assertPendingLine(lineRow);

    if (lineRow.amount_cents <= 0) {
      throw new BookkeepingStoreError(
        "deposit_requires_positive_line",
        "Only positive bank deposit lines can be linked to checks & cash receipts.",
        400,
      );
    }

    const deposit = recordDepositInStore(storage, actor, {
      amountCents: lineRow.amount_cents,
      entryDate: lineRow.entry_date,
      memo: input.memo,
      payee: input.payee ?? (lineRow.description || "Bank deposit"),
      priorPeriodDeposit: input.priorPeriodDeposit,
      receiptIds: input.priorPeriodDeposit ? [] : input.receiptIds,
    });

    storage.sql.exec(
      "UPDATE ledger_entries SET import_line_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      lineRow.id,
      actor.actorUserId,
      nowIso,
      deposit.bankEntry.id,
    );
    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'created', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      deposit.bankEntry.id,
      nowIso,
      lineRow.id,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_deposit_reconstructed",
      "bank_import_line",
      lineRow.id,
      {
        bankEntryId: deposit.bankEntry.id,
        importId,
        priorPeriodDeposit: input.priorPeriodDeposit,
        receiptCount: input.receiptIds.length,
      },
      nowIso,
    );

    const entry = readLedgerEntryFromStore(storage, actor.organizationId, deposit.bankEntry.id);
    const refreshed = loadImportDetailInternal(storage, importId);
    const updatedLine = refreshed.lines.find((l) => l.id === lineId);
    if (!updatedLine) {
      throw new BookkeepingStoreError(
        "import_line_not_found",
        "The bank import line was not found.",
        404,
      );
    }
    return {
      bankImport: refreshed.bankImport,
      entry,
      line: updatedLine,
    };
  });
}

export function recordStripePayoutFromBankImportLineInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  lineId: string,
  input: BookkeepingImportStripePayoutRequest,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly entry: BookkeepingLedgerEntry;
  readonly line: BookkeepingBankImportLine;
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);
    const lineRow = readImportLineRow(storage, importId, lineId);
    assertPendingLine(lineRow);

    if (lineRow.amount_cents <= 0) {
      throw new BookkeepingStoreError(
        "stripe_payout_requires_positive_line",
        "Only positive bank lines can be recorded as a Stripe payout.",
        400,
      );
    }

    const payout = recordStripePayoutInStore(storage, actor, {
      amountCents: lineRow.amount_cents,
      entryDate: lineRow.entry_date,
      memo: input.memo,
      payee: input.payee ?? (lineRow.description || "Stripe payout"),
      priorPeriodTransfer: input.priorPeriodTransfer,
    });

    storage.sql.exec(
      "UPDATE ledger_entries SET import_line_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      lineRow.id,
      actor.actorUserId,
      nowIso,
      payout.bankEntry.id,
    );
    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'created', matched_entry_id = ?, updated_at = ? WHERE id = ?",
      payout.bankEntry.id,
      nowIso,
      lineRow.id,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_stripe_payout",
      "bank_import_line",
      lineRow.id,
      {
        amountCents: lineRow.amount_cents,
        bankEntryId: payout.bankEntry.id,
        importId,
        priorPeriodTransfer: input.priorPeriodTransfer,
      },
      nowIso,
    );

    const entry = readLedgerEntryFromStore(storage, actor.organizationId, payout.bankEntry.id);
    const refreshed = loadImportDetailInternal(storage, importId);
    const updatedLine = refreshed.lines.find((l) => l.id === lineId);
    if (!updatedLine) {
      throw new BookkeepingStoreError(
        "import_line_not_found",
        "The bank import line was not found.",
        404,
      );
    }
    return {
      bankImport: refreshed.bankImport,
      entry,
      line: updatedLine,
    };
  });
}

export function skipBankImportLineInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  lineId: string,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly entry: null;
  readonly line: BookkeepingBankImportLine;
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);
    const lineRow = readImportLineRow(storage, importId, lineId);
    assertPendingLine(lineRow);

    storage.sql.exec(
      "UPDATE bank_import_lines SET review_status = 'skipped', updated_at = ? WHERE id = ?",
      nowIso,
      lineRow.id,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.line_skipped",
      "bank_import_line",
      lineRow.id,
      { importId },
      nowIso,
    );

    const refreshed = loadImportDetailInternal(storage, importId);
    const updatedLine = refreshed.lines.find((l) => l.id === lineId);
    if (!updatedLine) {
      throw new BookkeepingStoreError(
        "import_line_not_found",
        "The bank import line was not found.",
        404,
      );
    }
    return {
      bankImport: refreshed.bankImport,
      entry: null,
      line: updatedLine,
    };
  });
}

export function completeBankImportInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly lines: BookkeepingBankImportLine[];
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);

    storage.sql.exec(
      "UPDATE bank_imports SET status = 'completed', completed_at = ? WHERE id = ?",
      nowIso,
      importId,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.completed",
      "bank_import",
      importId,
      {},
      nowIso,
    );

    return loadImportDetailInternal(storage, importId);
  });
}

export function discardBankImportInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  importId: string,
  nowIso: string = new Date().toISOString(),
): {
  readonly bankImport: BookkeepingBankImportSummary;
  readonly lines: BookkeepingBankImportLine[];
} {
  assertOrganizationIdentity(storage, actor.organizationId);
  ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);

  return storage.transactionSync(() => {
    const importRow = readImportRow(storage, importId);
    assertDraftImport(importRow);

    storage.sql.exec(
      "DELETE FROM bank_import_lines WHERE import_id = ? AND review_status IN ('pending', 'skipped')",
      importId,
    );
    storage.sql.exec(
      "UPDATE bank_imports SET status = 'discarded', completed_at = ? WHERE id = ?",
      nowIso,
      importId,
    );
    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.import.discarded",
      "bank_import",
      importId,
      {},
      nowIso,
    );

    return loadImportDetailInternal(storage, importId);
  });
}
