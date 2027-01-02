import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  bookkeepingSourceRoleSchema,
  bookkeepingSourceTypeSchema,
  type BookkeepingLedgerEntry,
  type BookkeepingOpenReceipt,
  type BookkeepingRecordDepositRequest,
  type BookkeepingRecordStripePayoutRequest,
  type BookkeepingStatusSummary,
} from "@choir/contracts";
import { datePartInTimeZone } from "@choir/domain";

import {
  readDepositEntriesFromStore,
  readLedgerEntryFromStore,
  readReconciledThroughDate,
} from "./ledgerStore";
import {
  assertOrganizationIdentity,
  BookkeepingStoreError,
  ensureBookkeepingInitialized,
  writeBookkeepingAudit,
  type BookkeepingActor,
  type BookkeepingStorage,
} from "./settingsStore";

interface BalanceRow {
  readonly [column: string]: SqlStorageValue;
  readonly account: string;
  readonly net_cents: number;
}

interface ReceiptRow {
  readonly [column: string]: SqlStorageValue;
  readonly account: string;
  readonly amount_cents: number;
  readonly deposit_id: string | null;
  readonly entry_date: string;
  readonly entry_kind: string;
  readonly id: string;
  readonly memo: string;
  readonly payee: string;
  readonly source_id: string | null;
  readonly source_role: string | null;
  readonly source_type: string;
  readonly status: string;
}

interface TransferLegRow {
  readonly [column: string]: SqlStorageValue;
  readonly id: string;
  readonly reconciliation_id: string | null;
  readonly status: string;
}

const STALE_RECEIPT_DAYS = 60;

function dateOnlyToUtcDay(dateStr: string): number {
  const parts = dateStr.split("-");
  const year = Number(parts[0] ?? 0);
  const month = Number(parts[1] ?? 1);
  const day = Number(parts[2] ?? 1);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function daysBetweenDateOnly(earlier: string, later: string): number {
  const diff = dateOnlyToUtcDay(later) - dateOnlyToUtcDay(earlier);
  return diff > 0 ? diff : 0;
}

export function listOpenUndepositedReceiptsFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  nowIso: string = new Date().toISOString(),
): {
  readonly openingBalanceCents: number;
  readonly receipts: BookkeepingOpenReceipt[];
  readonly totalOpenCents: number;
} {
  const { timezone } = assertOrganizationIdentity(storage, organizationId);
  const settings = ensureBookkeepingInitialized(storage, organizationId, nowIso);
  const today = datePartInTimeZone(new Date(nowIso), timezone);

  // Access path: idx_ledger_entries_open_undeposited (account, deposit_id, entry_date).
  const rows = storage.sql
    .exec<ReceiptRow>(
      `SELECT id, account, entry_date, amount_cents, entry_kind, payee, memo,
              source_type, source_id, source_role, deposit_id, status
       FROM ledger_entries
       WHERE account = 'undeposited_funds'
         AND deposit_id IS NULL
         AND status = 'active'
         AND entry_kind = 'income'
         AND amount_cents > 0
       ORDER BY entry_date ASC, created_at ASC, id ASC`,
    )
    .toArray();

  let totalOpenCents = 0;
  const receipts: BookkeepingOpenReceipt[] = rows.map((row) => {
    totalOpenCents += row.amount_cents;
    const ageDays = daysBetweenDateOnly(row.entry_date, today);
    const sourceTypeParsed = bookkeepingSourceTypeSchema.safeParse(row.source_type);
    const sourceRoleParsed =
      row.source_role !== null ? bookkeepingSourceRoleSchema.safeParse(row.source_role) : null;
    return {
      ageDays,
      amountCents: row.amount_cents,
      entryDate: row.entry_date,
      id: row.id,
      isStaleOver60Days: ageDays > STALE_RECEIPT_DAYS,
      memo: row.memo,
      payee: row.payee,
      sourceId: row.source_id,
      sourceRole: sourceRoleParsed?.success ? sourceRoleParsed.data : null,
      sourceType: sourceTypeParsed.success ? sourceTypeParsed.data : "manual",
    };
  });

  return {
    openingBalanceCents: settings.undeposited_opening_balance_cents,
    receipts,
    totalOpenCents,
  };
}

export function readBookkeepingStatusFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  nowIso: string = new Date().toISOString(),
): BookkeepingStatusSummary {
  const settings = ensureBookkeepingInitialized(storage, organizationId, nowIso);
  const balanceRows = storage.sql
    .exec<BalanceRow>(
      `SELECT account, COALESCE(SUM(amount_cents), 0) AS net_cents
       FROM ledger_entries
       WHERE status = 'active'
       GROUP BY account`,
    )
    .toArray();

  const netByAccount = new Map<string, number>();
  for (const row of balanceRows) {
    netByAccount.set(row.account, row.net_cents);
  }

  const unmatchedRow = storage.sql
    .exec<{ readonly count: number }>(
      `SELECT COUNT(*) AS count
       FROM bank_import_lines l
       JOIN bank_imports i ON i.id = l.import_id
       WHERE l.review_status = 'pending' AND i.status = 'draft'`,
    )
    .toArray()
    .at(0);

  const openData = listOpenUndepositedReceiptsFromStore(storage, organizationId, nowIso);
  let staleReceiptCount = 0;
  let staleReceiptTotalCents = 0;
  for (const receipt of openData.receipts) {
    if (receipt.isStaleOver60Days) {
      staleReceiptCount += 1;
      staleReceiptTotalCents += receipt.amountCents;
    }
  }

  return {
    bankBalanceCents: settings.bank_opening_balance_cents + (netByAccount.get("bank") ?? 0),
    expectedStripeBalanceCents:
      settings.stripe_opening_balance_cents + (netByAccount.get("stripe_balance") ?? 0),
    openReceiptCount: openData.receipts.length,
    reconciledThroughDate: readReconciledThroughDate(storage),
    staleReceiptCount,
    staleReceiptTotalCents,
    undepositedFundsBalanceCents:
      settings.undeposited_opening_balance_cents + (netByAccount.get("undeposited_funds") ?? 0),
    unmatchedImportLineCount: unmatchedRow?.count ?? 0,
  };
}

function loadAndValidateReceiptsForDeposit(
  storage: BookkeepingStorage,
  receiptIds: readonly string[],
): { readonly totalCents: number; readonly uniqueIds: string[] } {
  const uniqueIds = [...new Set(receiptIds)];
  if (uniqueIds.length === 0) {
    throw new BookkeepingStoreError(
      "receipt_invalid",
      "Select at least one check or cash receipt to deposit.",
      400,
    );
  }

  let totalCents = 0;
  for (const id of uniqueIds) {
    const row = storage.sql
      .exec<ReceiptRow>(
        `SELECT id, account, entry_date, amount_cents, entry_kind, payee, memo,
                source_type, source_id, source_role, deposit_id, status
         FROM ledger_entries
         WHERE id = ? LIMIT 1`,
        id,
      )
      .toArray()
      .at(0);
    if (!row) {
      throw new BookkeepingStoreError(
        "receipt_not_found",
        "One or more selected receipts could not be found.",
        404,
      );
    }
    if (
      row.account !== "undeposited_funds" ||
      row.entry_kind !== "income" ||
      row.amount_cents <= 0
    ) {
      throw new BookkeepingStoreError(
        "receipt_invalid",
        "Only positive Checks & cash to deposit receipts can be included in a deposit.",
        400,
      );
    }
    if (row.status !== "active") {
      throw new BookkeepingStoreError(
        "receipt_invalid",
        "Voided receipts cannot be included in a deposit.",
        400,
      );
    }
    if (row.deposit_id !== null) {
      throw new BookkeepingStoreError(
        "receipt_already_deposited",
        "One or more selected receipts are already included in another deposit.",
        409,
      );
    }
    totalCents += row.amount_cents;
  }

  return { totalCents, uniqueIds };
}

export function recordDepositInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingRecordDepositRequest,
): {
  readonly bankEntry: BookkeepingLedgerEntry;
  readonly sourceEntry: BookkeepingLedgerEntry;
  readonly transferGroupId: string;
} {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const transferGroupId = crypto.randomUUID();
    const payee = input.payee.trim() || "Bank deposit";
    const memo = input.memo.trim();
    const outEntryId = crypto.randomUUID();
    const inEntryId = crypto.randomUUID();

    if (input.priorPeriodDeposit) {
      const amountCents = input.amountCents;
      if (amountCents === undefined || amountCents <= 0) {
        throw new BookkeepingStoreError(
          "receipt_invalid",
          "Enter a positive dollar amount for a prior-period deposit.",
          400,
        );
      }

      storage.sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
           payee, normalized_payee, memo, source_type, source_id, source_role,
           transfer_group_id, deposit_id, import_line_id, reconciliation_id,
           prior_period_transfer, provider_payout_id, status, created_by, updated_by,
           created_at, updated_at)
         VALUES (?, 'undeposited_funds', ?, ?, 'deposit', NULL, 0,
                 ?, '', ?, 'deposit', ?, 'deposit_out',
                 ?, ?, NULL, NULL,
                 1, NULL, 'active', ?, ?,
                 ?, ?)`,
        outEntryId,
        input.entryDate,
        -amountCents,
        payee,
        memo,
        transferGroupId,
        transferGroupId,
        transferGroupId,
        actor.actorUserId,
        actor.actorUserId,
        nowIso,
        nowIso,
      );

      storage.sql.exec(
        `INSERT INTO ledger_entries
          (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
           payee, normalized_payee, memo, source_type, source_id, source_role,
           transfer_group_id, deposit_id, import_line_id, reconciliation_id,
           prior_period_transfer, provider_payout_id, status, created_by, updated_by,
           created_at, updated_at)
         VALUES (?, 'bank', ?, ?, 'deposit', NULL, 0,
                 ?, '', ?, 'deposit', ?, 'deposit_in',
                 ?, ?, NULL, NULL,
                 1, NULL, 'active', ?, ?,
                 ?, ?)`,
        inEntryId,
        input.entryDate,
        amountCents,
        payee,
        memo,
        transferGroupId,
        transferGroupId,
        transferGroupId,
        actor.actorUserId,
        actor.actorUserId,
        nowIso,
        nowIso,
      );

      writeBookkeepingAudit(
        storage,
        actor,
        "bookkeeping.deposit.recorded",
        "ledger_entry",
        inEntryId,
        {
          amountCents,
          entryDate: input.entryDate,
          priorPeriodDeposit: true,
          receiptCount: 0,
          transferGroupId,
        },
        nowIso,
      );

      return {
        bankEntry: readLedgerEntryFromStore(storage, actor.organizationId, inEntryId),
        sourceEntry: readLedgerEntryFromStore(storage, actor.organizationId, outEntryId),
        transferGroupId,
      };
    }

    const { totalCents, uniqueIds } = loadAndValidateReceiptsForDeposit(storage, input.receiptIds);
    if (input.amountCents !== undefined && input.amountCents !== totalCents) {
      throw new BookkeepingStoreError(
        "deposit_amount_mismatch",
        "The deposit amount must equal the exact total of the selected receipts.",
        400,
      );
    }

    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status, created_by, updated_by,
         created_at, updated_at)
       VALUES (?, 'undeposited_funds', ?, ?, 'deposit', NULL, 0,
               ?, '', ?, 'deposit', ?, 'deposit_out',
               ?, ?, NULL, NULL,
               0, NULL, 'active', ?, ?,
               ?, ?)`,
      outEntryId,
      input.entryDate,
      -totalCents,
      payee,
      memo,
      transferGroupId,
      transferGroupId,
      transferGroupId,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );

    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status, created_by, updated_by,
         created_at, updated_at)
       VALUES (?, 'bank', ?, ?, 'deposit', NULL, 0,
               ?, '', ?, 'deposit', ?, 'deposit_in',
               ?, ?, NULL, NULL,
               0, NULL, 'active', ?, ?,
               ?, ?)`,
      inEntryId,
      input.entryDate,
      totalCents,
      payee,
      memo,
      transferGroupId,
      transferGroupId,
      transferGroupId,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );

    for (const receiptId of uniqueIds) {
      storage.sql.exec(
        `UPDATE ledger_entries
         SET deposit_id = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
        transferGroupId,
        actor.actorUserId,
        nowIso,
        receiptId,
      );
    }

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.deposit.recorded",
      "ledger_entry",
      inEntryId,
      {
        amountCents: totalCents,
        entryDate: input.entryDate,
        priorPeriodDeposit: false,
        receiptCount: uniqueIds.length,
        receiptIds: uniqueIds,
        transferGroupId,
      },
      nowIso,
    );

    return {
      bankEntry: readLedgerEntryFromStore(storage, actor.organizationId, inEntryId),
      sourceEntry: readLedgerEntryFromStore(storage, actor.organizationId, outEntryId),
      transferGroupId,
    };
  });
}

export function readDepositDetailFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
  transferGroupId: string,
): {
  readonly bankEntry: BookkeepingLedgerEntry | null;
  readonly receipts: BookkeepingLedgerEntry[];
  readonly sourceEntry: BookkeepingLedgerEntry | null;
  readonly transferGroupId: string;
} {
  return readDepositEntriesFromStore(storage, organizationId, transferGroupId);
}

export function undoDepositInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  transferGroupId: string,
): {
  readonly restoredReceiptIds: string[];
  readonly transferGroupId: string;
  readonly voidedEntryIds: string[];
} {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const legs = storage.sql
      .exec<TransferLegRow>(
        `SELECT id, reconciliation_id, status
         FROM ledger_entries
         WHERE transfer_group_id = ? AND source_type = 'deposit'`,
        transferGroupId,
      )
      .toArray();
    if (legs.length === 0) {
      throw new BookkeepingStoreError("deposit_not_found", "The Deposit was not found.", 404);
    }
    if (legs.some((leg) => leg.reconciliation_id !== null)) {
      throw new BookkeepingStoreError(
        "entry_reconciled_locked",
        "Reconciled deposits cannot be undone.",
        409,
      );
    }

    const voidedEntryIds: string[] = [];
    for (const leg of legs) {
      if (leg.status !== "voided") {
        storage.sql.exec(
          `UPDATE ledger_entries
           SET status = 'voided', updated_by = ?, updated_at = ?
           WHERE id = ?`,
          actor.actorUserId,
          nowIso,
          leg.id,
        );
        voidedEntryIds.push(leg.id);
      }
    }

    // Access path: idx_ledger_entries_deposit (deposit_id WHERE deposit_id IS NOT NULL).
    const linkedReceipts = storage.sql
      .exec<{ readonly id: string }>(
        `SELECT id FROM ledger_entries
         WHERE deposit_id = ?
           AND account = 'undeposited_funds'
           AND entry_kind = 'income'`,
        transferGroupId,
      )
      .toArray();

    const restoredReceiptIds = linkedReceipts.map((row) => row.id);
    if (restoredReceiptIds.length > 0) {
      storage.sql.exec(
        `UPDATE ledger_entries
         SET deposit_id = NULL, updated_by = ?, updated_at = ?
         WHERE deposit_id = ?
           AND account = 'undeposited_funds'
           AND entry_kind = 'income'`,
        actor.actorUserId,
        nowIso,
        transferGroupId,
      );
    }

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.deposit.undone",
      "ledger_entry",
      transferGroupId,
      {
        restoredReceiptIds,
        transferGroupId,
        voidedEntryIds,
      },
      nowIso,
    );

    return {
      restoredReceiptIds,
      transferGroupId,
      voidedEntryIds,
    };
  });
}

export function recordStripePayoutInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingRecordStripePayoutRequest,
): {
  readonly bankEntry: BookkeepingLedgerEntry;
  readonly sourceEntry: BookkeepingLedgerEntry;
  readonly transferGroupId: string;
} {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const transferGroupId = crypto.randomUUID();
    const payee = input.payee.trim() || "Stripe payout";
    const memo = input.memo.trim();
    const priorFlag = input.priorPeriodTransfer ? 1 : 0;
    const outEntryId = crypto.randomUUID();
    const inEntryId = crypto.randomUUID();

    // provider_payout_id stays NULL in v1 (reserved for Phase 7 automatic Stripe payout sync).
    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status, created_by, updated_by,
         created_at, updated_at)
       VALUES (?, 'stripe_balance', ?, ?, 'transfer', NULL, 0,
               ?, '', ?, 'transfer', ?, 'transfer_out',
               ?, NULL, NULL, NULL,
               ?, NULL, 'active', ?, ?,
               ?, ?)`,
      outEntryId,
      input.entryDate,
      -input.amountCents,
      payee,
      memo,
      transferGroupId,
      transferGroupId,
      priorFlag,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );

    storage.sql.exec(
      `INSERT INTO ledger_entries
        (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
         payee, normalized_payee, memo, source_type, source_id, source_role,
         transfer_group_id, deposit_id, import_line_id, reconciliation_id,
         prior_period_transfer, provider_payout_id, status, created_by, updated_by,
         created_at, updated_at)
       VALUES (?, 'bank', ?, ?, 'transfer', NULL, 0,
               ?, '', ?, 'transfer', ?, 'transfer_in',
               ?, NULL, NULL, NULL,
               ?, NULL, 'active', ?, ?,
               ?, ?)`,
      inEntryId,
      input.entryDate,
      input.amountCents,
      payee,
      memo,
      transferGroupId,
      transferGroupId,
      priorFlag,
      actor.actorUserId,
      actor.actorUserId,
      nowIso,
      nowIso,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.stripe_payout.recorded",
      "ledger_entry",
      inEntryId,
      {
        amountCents: input.amountCents,
        entryDate: input.entryDate,
        priorPeriodTransfer: input.priorPeriodTransfer,
        transferGroupId,
      },
      nowIso,
    );

    return {
      bankEntry: readLedgerEntryFromStore(storage, actor.organizationId, inEntryId),
      sourceEntry: readLedgerEntryFromStore(storage, actor.organizationId, outEntryId),
      transferGroupId,
    };
  });
}
