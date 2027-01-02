import type { BookkeepingBackfillStatus } from "@choir/contracts";
import type { SqlStorageValue } from "@cloudflare/workers-types";

import {
  isBookkeepingModuleEnabledInStore,
  recordDerivedDisputeInStore,
  recordDerivedDonationPaidInStore,
  recordDerivedDonationRefundInStore,
  recordDerivedDuesPaidInStore,
  recordDerivedDuesRefundInStore,
  recordDerivedProcessorFeeInStore,
  recordDerivedTicketPaidInStore,
  recordDerivedTicketRefundInStore,
} from "./derivedEntries";
import { ensureBookkeepingInitialized, type BookkeepingStorage } from "./settingsStore";

const BACKFILL_SOURCES = ["tickets", "donations", "dues", "fees", "disputes"] as const;
type BackfillSource = (typeof BACKFILL_SOURCES)[number];

interface BackfillCursor {
  readonly cursorDate: string;
  readonly cursorId: string;
  readonly runId: string;
  readonly sourceIndex: number;
}

interface BackfillStateRow {
  readonly [column: string]: SqlStorageValue;
  readonly source_cursor_json: string | null;
  readonly status: string;
  readonly target_start_date: string;
  readonly updated_at: string;
}

export const BOOKKEEPING_BACKFILL_BATCH_SIZE = 100;

export function readBackfillStatusFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): BookkeepingBackfillStatus {
  ensureBookkeepingInitialized(storage, organizationId);
  const row = storage.sql
    .exec<BackfillStateRow>("SELECT * FROM bookkeeping_backfill_state WHERE singleton = 1 LIMIT 1")
    .toArray()
    .at(0);
  if (!row) {
    return { status: "idle", targetStartDate: null, updatedAt: null };
  }
  const status =
    row.status === "queued" ||
    row.status === "running" ||
    row.status === "completed" ||
    row.status === "failed"
      ? row.status
      : "idle";
  return {
    status,
    targetStartDate: row.target_start_date,
    updatedAt: row.updated_at,
  };
}

function parseCursor(json: string | null): BackfillCursor {
  if (!json) return { cursorDate: "", cursorId: "", runId: "legacy", sourceIndex: 0 };
  try {
    const raw: unknown = JSON.parse(json);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const entries = Object.entries(raw);
      const map = new Map<string, unknown>(entries);
      const cursorDate = map.get("cursorDate");
      const cursorId = map.get("cursorId");
      const runId = map.get("runId");
      const sourceIndex = map.get("sourceIndex");
      return {
        cursorDate: typeof cursorDate === "string" ? cursorDate : "",
        cursorId: typeof cursorId === "string" ? cursorId : "",
        runId: typeof runId === "string" && runId.length > 0 ? runId : "legacy",
        sourceIndex: typeof sourceIndex === "number" ? sourceIndex : 0,
      };
    }
  } catch {
    // Fall back to fresh cursor if stored JSON is malformed.
  }
  return { cursorDate: "", cursorId: "", runId: "legacy", sourceIndex: 0 };
}

export function queueBookkeepingBackfillInStore(
  storage: BookkeepingStorage,
  organizationId: string,
  targetStartDate?: string,
  nowIso: string = new Date().toISOString(),
): void {
  const settings = ensureBookkeepingInitialized(storage, organizationId, nowIso);
  const startDate = targetStartDate ?? settings.books_start_date;
  const runId = crypto.randomUUID();
  const cursorJson = JSON.stringify({ cursorDate: "", cursorId: "", runId, sourceIndex: 0 });
  const jobId = crypto.randomUUID();
  const idempotencyKey = `bookkeeping_backfill:${organizationId}:${runId}:${startDate}:${nowIso}`;

  storage.sql.exec(
    `INSERT INTO bookkeeping_backfill_state
      (singleton, target_start_date, source_cursor_json, status, updated_at)
     VALUES (1, ?, ?, 'queued', ?)
     ON CONFLICT(singleton) DO UPDATE SET
       target_start_date = excluded.target_start_date,
       source_cursor_json = excluded.source_cursor_json,
       status = 'queued',
       updated_at = excluded.updated_at`,
    startDate,
    cursorJson,
    nowIso,
  );

  storage.sql.exec(
    `INSERT OR IGNORE INTO scheduled_job_outbox
      (job_id, idempotency_key, kind, due_at, enqueued_at, created_at)
     VALUES (?, ?, 'bookkeeping_backfill', ?, NULL, ?)`,
    jobId,
    idempotencyKey,
    nowIso,
    nowIso,
  );
}

function processBackfillTickets(
  storage: BookkeepingStorage,
  cursor: BackfillCursor,
  limit: number,
): { readonly nextCursor: BackfillCursor | null; readonly processed: number } {
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly amount_paid_cents: number;
      readonly bundle_id: string | null;
      readonly bundle_title: string | null;
      readonly buyer_name: string;
      readonly created_at: string;
      readonly donation_amount_cents: number | null;
      readonly donation_fee_cents: number | null;
      readonly event_title: string;
      readonly fee_cents: number;
      readonly id: string;
      readonly refunded_at: string | null;
      readonly status: string;
    }>(
      `SELECT id, created_at, refunded_at, status, buyer_name, event_title, bundle_id, bundle_title,
              amount_paid_cents, fee_cents, donation_amount_cents, donation_fee_cents
       FROM ticket_purchases
       WHERE status IN ('paid', 'refunded')
         AND (created_at, id) > (?, ?)
       ORDER BY created_at ASC, id ASC
       LIMIT ?`,
      cursor.cursorDate,
      cursor.cursorId,
      limit,
    )
    .toArray();

  for (const row of rows) {
    const donationAmountCents = row.donation_amount_cents ?? 0;
    const donationFeeCents = row.donation_fee_cents ?? 0;
    const netTicketAmountCents = Math.max(
      0,
      row.amount_paid_cents - donationAmountCents - donationFeeCents,
    );
    const netTicketFeeCents = Math.max(0, row.fee_cents - donationFeeCents);
    if (netTicketAmountCents > 0) {
      recordDerivedTicketPaidInStore(storage, {
        amountPaidCents: netTicketAmountCents,
        buyerName: row.buyer_name,
        feeCents: netTicketFeeCents,
        isBundle: row.bundle_id !== null,
        label: row.bundle_title ?? row.event_title,
        occurredAt: row.created_at,
        purchaseId: row.id,
      });
      if (row.status === "refunded") {
        recordDerivedTicketRefundInStore(storage, {
          amountPaidCents: netTicketAmountCents,
          buyerName: row.buyer_name,
          feeCents: netTicketFeeCents,
          isBundle: row.bundle_id !== null,
          label: row.bundle_title ?? row.event_title,
          occurredAt: row.refunded_at ?? row.created_at,
          purchaseId: row.id,
        });
      }
    }
  }

  const last = rows.at(-1);
  return {
    nextCursor:
      rows.length === limit && last
        ? {
            cursorDate: last.created_at,
            cursorId: last.id,
            runId: cursor.runId,
            sourceIndex: cursor.sourceIndex,
          }
        : null,
    processed: rows.length,
  };
}

function processBackfillDonations(
  storage: BookkeepingStorage,
  cursor: BackfillCursor,
  limit: number,
): { readonly nextCursor: BackfillCursor | null; readonly processed: number } {
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly amount_cents: number;
      readonly buyer_name: string;
      readonly created_at: string;
      readonly fee_cents: number;
      readonly id: string;
      readonly payment_method: string | null;
      readonly status: string;
      readonly updated_at: string;
    }>(
      `SELECT id, created_at, updated_at, status, buyer_name, amount_cents, fee_cents, payment_method
       FROM donations
       WHERE status IN ('paid', 'refunded')
         AND (created_at, id) > (?, ?)
       ORDER BY created_at ASC, id ASC
       LIMIT ?`,
      cursor.cursorDate,
      cursor.cursorId,
      limit,
    )
    .toArray();

  for (const row of rows) {
    recordDerivedDonationPaidInStore(storage, {
      amountCents: row.amount_cents,
      buyerName: row.buyer_name,
      donationId: row.id,
      feeCents: row.fee_cents,
      occurredAt: row.created_at,
      paymentMethod: row.payment_method,
    });
    if (row.status === "refunded") {
      recordDerivedDonationRefundInStore(storage, {
        amountCents: row.amount_cents,
        buyerName: row.buyer_name,
        donationId: row.id,
        feeCents: row.fee_cents,
        occurredAt: row.updated_at,
        paymentMethod: row.payment_method,
      });
    }
  }

  const last = rows.at(-1);
  return {
    nextCursor:
      rows.length === limit && last
        ? {
            cursorDate: last.created_at,
            cursorId: last.id,
            runId: cursor.runId,
            sourceIndex: cursor.sourceIndex,
          }
        : null,
    processed: rows.length,
  };
}

function processBackfillDues(
  storage: BookkeepingStorage,
  cursor: BackfillCursor,
  limit: number,
): { readonly nextCursor: BackfillCursor | null; readonly processed: number } {
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly amount_cents: number;
      readonly fee_cents: number;
      readonly id: string;
      readonly paid_at: string | null;
      readonly payer_name: string | null;
      readonly payment_method: string | null;
      readonly status: string;
      readonly updated_at: string;
    }>(
      `SELECT d.id, d.paid_at, d.updated_at, d.status, d.amount_cents, d.fee_cents,
              d.payment_method, COALESCE(p.display_name, d.payer_email, 'Member') AS payer_name
       FROM dues d
       LEFT JOIN profiles p ON p.id = d.profile_id
       WHERE d.status IN ('paid', 'refunded')
         AND d.paid_at IS NOT NULL
         AND (d.paid_at, d.id) > (?, ?)
       ORDER BY d.paid_at ASC, d.id ASC
       LIMIT ?`,
      cursor.cursorDate,
      cursor.cursorId,
      limit,
    )
    .toArray();

  for (const row of rows) {
    const paidAt = row.paid_at ?? row.updated_at;
    recordDerivedDuesPaidInStore(storage, {
      amountCents: row.amount_cents,
      duesId: row.id,
      feeCents: row.fee_cents,
      occurredAt: paidAt,
      payerName: row.payer_name ?? "Member",
      paymentMethod: row.payment_method,
    });
    if (row.status === "refunded") {
      recordDerivedDuesRefundInStore(storage, {
        amountCents: row.amount_cents,
        duesId: row.id,
        feeCents: row.fee_cents,
        occurredAt: row.updated_at,
        payerName: row.payer_name ?? "Member",
        paymentMethod: row.payment_method,
      });
    }
  }

  const last = rows.at(-1);
  return {
    nextCursor:
      rows.length === limit && last
        ? {
            cursorDate: last.paid_at ?? last.updated_at,
            cursorId: last.id,
            runId: cursor.runId,
            sourceIndex: cursor.sourceIndex,
          }
        : null,
    processed: rows.length,
  };
}

function processBackfillFees(
  storage: BookkeepingStorage,
  cursor: BackfillCursor,
  limit: number,
): { readonly nextCursor: BackfillCursor | null; readonly processed: number } {
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly created_at: string;
      readonly id: string;
      readonly processor_fee_cents: number;
      readonly provider_payment_id: string;
    }>(
      `SELECT id, created_at, processor_fee_cents, provider_payment_id
       FROM payment_attempts
       WHERE processor_fee_cents IS NOT NULL
         AND processor_fee_cents > 0
         AND provider_payment_id != ''
         AND (created_at, id) > (?, ?)
       ORDER BY created_at ASC, id ASC
       LIMIT ?`,
      cursor.cursorDate,
      cursor.cursorId,
      limit,
    )
    .toArray();

  for (const row of rows) {
    recordDerivedProcessorFeeInStore(storage, {
      occurredAt: row.created_at,
      processorFeeCents: row.processor_fee_cents,
      providerPaymentId: row.provider_payment_id,
    });
  }

  const last = rows.at(-1);
  return {
    nextCursor:
      rows.length === limit && last
        ? {
            cursorDate: last.created_at,
            cursorId: last.id,
            runId: cursor.runId,
            sourceIndex: cursor.sourceIndex,
          }
        : null,
    processed: rows.length,
  };
}

function processBackfillDisputes(
  storage: BookkeepingStorage,
  cursor: BackfillCursor,
  limit: number,
): { readonly nextCursor: BackfillCursor | null; readonly processed: number } {
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly amount_cents: number;
      readonly created_at: string;
      readonly id: string;
      readonly provider_dispute_id: string;
      readonly reason: string;
      readonly status: string;
      readonly updated_at: string;
    }>(
      `SELECT id, provider_dispute_id, status, reason, amount_cents, created_at, updated_at
       FROM payment_disputes
       WHERE (created_at, id) > (?, ?)
       ORDER BY created_at ASC, id ASC
       LIMIT ?`,
      cursor.cursorDate,
      cursor.cursorId,
      limit,
    )
    .toArray();

  for (const row of rows) {
    recordDerivedDisputeInStore(storage, {
      amountCents: row.amount_cents,
      disputeId: row.provider_dispute_id,
      disputeStatus: "needs_response",
      occurredAt: row.created_at,
      reason: row.reason,
    });
    if (row.status.toLowerCase() === "won" || row.status.toLowerCase() === "warning_closed") {
      recordDerivedDisputeInStore(storage, {
        amountCents: row.amount_cents,
        disputeId: row.provider_dispute_id,
        disputeStatus: row.status,
        occurredAt: row.updated_at,
        reason: row.reason,
      });
    }
  }

  const last = rows.at(-1);
  return {
    nextCursor:
      rows.length === limit && last
        ? {
            cursorDate: last.created_at,
            cursorId: last.id,
            runId: cursor.runId,
            sourceIndex: cursor.sourceIndex,
          }
        : null,
    processed: rows.length,
  };
}

export function runBookkeepingBackfillBatchInStore(
  storage: BookkeepingStorage,
  organizationId: string,
  options?: { readonly batchSize?: number; readonly nowIso?: string },
): {
  readonly done: boolean;
  readonly processedCount: number;
  readonly source: BackfillSource | null;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const limit = options?.batchSize ?? BOOKKEEPING_BACKFILL_BATCH_SIZE;

  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, organizationId, nowIso);
    if (!isBookkeepingModuleEnabledInStore(storage)) {
      storage.sql.exec(
        `UPDATE bookkeeping_backfill_state SET status = 'idle', updated_at = ? WHERE singleton = 1`,
        nowIso,
      );
      return { done: true, processedCount: 0, source: null };
    }

    const state = storage.sql
      .exec<BackfillStateRow>(
        "SELECT * FROM bookkeeping_backfill_state WHERE singleton = 1 LIMIT 1",
      )
      .toArray()
      .at(0);
    if (!state || (state.status !== "queued" && state.status !== "running")) {
      return { done: true, processedCount: 0, source: null };
    }

    const cursor = parseCursor(state.source_cursor_json);
    const source = BACKFILL_SOURCES[cursor.sourceIndex];
    if (!source) {
      storage.sql.exec(
        `UPDATE bookkeeping_backfill_state
         SET status = 'completed', source_cursor_json = NULL, updated_at = ?
         WHERE singleton = 1`,
        nowIso,
      );
      return { done: true, processedCount: 0, source: null };
    }

    let step: { readonly nextCursor: BackfillCursor | null; readonly processed: number };
    if (source === "tickets") {
      step = processBackfillTickets(storage, cursor, limit);
    } else if (source === "donations") {
      step = processBackfillDonations(storage, cursor, limit);
    } else if (source === "dues") {
      step = processBackfillDues(storage, cursor, limit);
    } else if (source === "fees") {
      step = processBackfillFees(storage, cursor, limit);
    } else {
      step = processBackfillDisputes(storage, cursor, limit);
    }

    if (step.nextCursor) {
      storage.sql.exec(
        `UPDATE bookkeeping_backfill_state
         SET status = 'running', source_cursor_json = ?, updated_at = ?
         WHERE singleton = 1`,
        JSON.stringify(step.nextCursor),
        nowIso,
      );
      storage.sql.exec(
        `INSERT OR IGNORE INTO scheduled_job_outbox
          (job_id, idempotency_key, kind, due_at, enqueued_at, created_at)
         VALUES (?, ?, 'bookkeeping_backfill', ?, NULL, ?)`,
        crypto.randomUUID(),
        `bookkeeping_backfill:${organizationId}:${cursor.runId}:${String(cursor.sourceIndex)}:${step.nextCursor.cursorId}`,
        nowIso,
        nowIso,
      );
      return { done: false, processedCount: step.processed, source };
    }

    const nextSourceIndex = cursor.sourceIndex + 1;
    if (nextSourceIndex >= BACKFILL_SOURCES.length) {
      storage.sql.exec(
        `UPDATE bookkeeping_backfill_state
         SET status = 'completed', source_cursor_json = NULL, updated_at = ?
         WHERE singleton = 1`,
        nowIso,
      );
      return { done: true, processedCount: step.processed, source };
    }

    const nextCursor: BackfillCursor = {
      cursorDate: "",
      cursorId: "",
      runId: cursor.runId,
      sourceIndex: nextSourceIndex,
    };
    storage.sql.exec(
      `UPDATE bookkeeping_backfill_state
       SET status = 'running', source_cursor_json = ?, updated_at = ?
       WHERE singleton = 1`,
      JSON.stringify(nextCursor),
      nowIso,
    );
    storage.sql.exec(
      `INSERT OR IGNORE INTO scheduled_job_outbox
        (job_id, idempotency_key, kind, due_at, enqueued_at, created_at)
       VALUES (?, ?, 'bookkeeping_backfill', ?, NULL, ?)`,
      crypto.randomUUID(),
      `bookkeeping_backfill:${organizationId}:${cursor.runId}:${String(nextSourceIndex)}:start`,
      nowIso,
      nowIso,
    );
    return { done: false, processedCount: step.processed, source };
  });
}
