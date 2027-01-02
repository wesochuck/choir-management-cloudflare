import type {
  BookkeepingAccount,
  BookkeepingEntryKind,
  BookkeepingSourceRole,
  BookkeepingSourceType,
} from "@choir/contracts";
import {
  entryDateInOrganizationTimeZone,
  normalizePayee,
  resolveModuleEnabled,
  routePaymentMethodToAccount,
} from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";

import { ensureBookkeepingInitialized, type BookkeepingStorage } from "./settingsStore";

interface BookkeepingGateContext {
  readonly booksStartDate: string;
  readonly organizationId: string;
  readonly timezone: string;
}

const SYSTEM_ACTOR = "system:bookkeeping";

export function isBookkeepingModuleEnabledInStore(storage: BookkeepingStorage): boolean {
  const row = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly moduleConfig: string }>(
      "SELECT module_config AS moduleConfig FROM setup_state LIMIT 1",
    )
    .toArray()
    .at(0);
  if (!row) return false;
  let parsed: Record<string, boolean> = {};
  try {
    const raw: unknown = JSON.parse(row.moduleConfig);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === "boolean") parsed[k] = v;
      }
    }
  } catch {
    parsed = {};
  }
  return resolveModuleEnabled("bookkeeping", parsed);
}

function readGateContext(
  storage: BookkeepingStorage,
  nowIso: string,
): BookkeepingGateContext | null {
  if (!isBookkeepingModuleEnabledInStore(storage)) {
    return null;
  }
  const meta = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly organization_id: string;
      readonly timezone: string;
    }>("SELECT organization_id, timezone FROM organization_metadata LIMIT 1")
    .toArray()
    .at(0);
  if (!meta) return null;
  const settings = ensureBookkeepingInitialized(storage, meta.organization_id, nowIso);
  return {
    booksStartDate: settings.books_start_date,
    organizationId: meta.organization_id,
    timezone: meta.timezone || "UTC",
  };
}

function resolveCategoryIdBySystemKey(
  storage: BookkeepingStorage,
  systemKey: string,
): string | null {
  const row = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      "SELECT id FROM bookkeeping_categories WHERE system_key = ? LIMIT 1",
      systemKey,
    )
    .toArray()
    .at(0);
  return row?.id ?? null;
}

interface InsertDerivedRowInput {
  readonly account: BookkeepingAccount;
  readonly amountCents: number;
  readonly categorySystemKey: string;
  readonly entryDate: string;
  readonly entryKind: Extract<BookkeepingEntryKind, "income" | "expense">;
  readonly eventId?: string | null;
  readonly memo: string;
  readonly nowIso: string;
  readonly payee: string;
  readonly sourceId: string;
  readonly sourceRole: BookkeepingSourceRole;
  readonly sourceType: BookkeepingSourceType;
}

function resolveSingleTicketEventId(
  storage: BookkeepingStorage,
  purchaseId: string,
): string | null {
  const row = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly event_id: string | null }>(
      "SELECT event_id FROM ticket_purchases WHERE id = ? AND bundle_id IS NULL LIMIT 1",
      purchaseId,
    )
    .toArray()
    .at(0);
  return row?.event_id ?? null;
}

function resolveLinkedDonationEventId(
  storage: BookkeepingStorage,
  donationId: string,
): string | null {
  const row = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly event_id: string | null }>(
      `SELECT tp.event_id
       FROM donations d
       JOIN ticket_purchases tp ON tp.id = d.ticket_purchase_id
       WHERE d.id = ? AND tp.bundle_id IS NULL
       LIMIT 1`,
      donationId,
    )
    .toArray()
    .at(0);
  return row?.event_id ?? null;
}

function insertDerivedRowIdempotent(
  storage: BookkeepingStorage,
  gate: BookkeepingGateContext,
  input: InsertDerivedRowInput,
): boolean {
  if (input.amountCents === 0) return false;
  if (input.entryDate < gate.booksStartDate) return false;
  const categoryId = resolveCategoryIdBySystemKey(storage, input.categorySystemKey);
  const payee = input.payee.trim();
  const changesBefore = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      `SELECT id FROM ledger_entries
       WHERE source_type = ? AND source_id = ? AND source_role = ?
       LIMIT 1`,
      input.sourceType,
      input.sourceId,
      input.sourceRole,
    )
    .toArray().length;
  if (changesBefore > 0) return false;

  storage.sql.exec(
    `INSERT OR IGNORE INTO ledger_entries
      (id, account, entry_date, amount_cents, entry_kind, category_id, is_split,
       payee, normalized_payee, memo, event_id, reference_number,
       source_type, source_id, source_role,
       transfer_group_id, deposit_id, import_line_id, reconciliation_id,
       prior_period_transfer, provider_payout_id, status, created_by, updated_by,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '', ?, ?, ?,
             NULL, NULL, NULL, NULL, 0, NULL, 'active', ?, ?, ?, ?)`,
    crypto.randomUUID(),
    input.account,
    input.entryDate,
    input.amountCents,
    input.entryKind,
    categoryId,
    payee,
    normalizePayee(payee),
    input.memo.trim(),
    input.eventId ?? null,
    input.sourceType,
    input.sourceId,
    input.sourceRole,
    SYSTEM_ACTOR,
    SYSTEM_ACTOR,
    input.nowIso,
    input.nowIso,
  );
  return true;
}

export function recordDerivedTicketPaidInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountPaidCents: number;
    readonly buyerName: string;
    readonly eventId?: string | null;
    readonly feeCents: number;
    readonly isBundle: boolean;
    readonly label: string;
    readonly occurredAt: string;
    readonly purchaseId: string;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const grossCents = input.amountPaidCents - input.feeCents;
  const sourceType: BookkeepingSourceType = input.isBundle ? "bundle" : "ticket";
  const memo = input.label || (input.isBundle ? "Ticket bundle" : "Ticket sale");
  const eventId = input.isBundle
    ? null
    : (input.eventId ?? resolveSingleTicketEventId(storage, input.purchaseId));

  if (grossCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account: "stripe_balance",
      amountCents: grossCents,
      categorySystemKey: "tickets",
      entryDate,
      entryKind: "income",
      eventId,
      memo,
      nowIso: input.occurredAt,
      payee: input.buyerName || "Ticket buyer",
      sourceId: input.purchaseId,
      sourceRole: "gross",
      sourceType,
    });
  }
  if (input.feeCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account: "stripe_balance",
      amountCents: input.feeCents,
      categorySystemKey: "tickets",
      entryDate,
      entryKind: "income",
      eventId,
      memo: `${memo} (buyer-paid fee)`,
      nowIso: input.occurredAt,
      payee: input.buyerName || "Ticket buyer",
      sourceId: input.purchaseId,
      sourceRole: "buyer_fee",
      sourceType,
    });
  }
}

export function recordDerivedTicketRefundInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountPaidCents: number;
    readonly buyerName: string;
    readonly eventId?: string | null;
    readonly feeCents: number;
    readonly isBundle: boolean;
    readonly label: string;
    readonly occurredAt: string;
    readonly purchaseId: string;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const sourceType: BookkeepingSourceType = input.isBundle ? "bundle" : "ticket";
  const totalRefundCents = -Math.abs(input.amountPaidCents);
  const memo = `Refund: ${input.label || (input.isBundle ? "Ticket bundle" : "Ticket sale")}`;
  const eventId = input.isBundle
    ? null
    : (input.eventId ?? resolveSingleTicketEventId(storage, input.purchaseId));

  insertDerivedRowIdempotent(storage, gate, {
    account: "stripe_balance",
    amountCents: totalRefundCents,
    categorySystemKey: "tickets",
    entryDate,
    entryKind: "income",
    eventId,
    memo,
    nowIso: input.occurredAt,
    payee: input.buyerName || "Ticket buyer",
    sourceId: input.purchaseId,
    sourceRole: "refund",
    sourceType,
  });
}

export function recordDerivedDonationPaidInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountCents: number;
    readonly buyerName: string;
    readonly donationId: string;
    readonly eventId?: string | null;
    readonly feeCents: number;
    readonly memo?: string;
    readonly occurredAt: string;
    readonly paymentMethod: string | null | undefined;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const account = routePaymentMethodToAccount(input.paymentMethod);
  if (!account) return; // `other` excluded from cash books by default per ADR 0091.

  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const memo = input.memo ?? "Donation";
  const eventId = input.eventId ?? resolveLinkedDonationEventId(storage, input.donationId);
  if (input.amountCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account,
      amountCents: input.amountCents,
      categorySystemKey: "donations",
      entryDate,
      entryKind: "income",
      eventId,
      memo,
      nowIso: input.occurredAt,
      payee: input.buyerName || "Donor",
      sourceId: input.donationId,
      sourceRole: "gross",
      sourceType: "donation",
    });
  }
  if (input.feeCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account,
      amountCents: input.feeCents,
      categorySystemKey: "donations",
      entryDate,
      entryKind: "income",
      eventId,
      memo: `${memo} (buyer-paid fee)`,
      nowIso: input.occurredAt,
      payee: input.buyerName || "Donor",
      sourceId: input.donationId,
      sourceRole: "buyer_fee",
      sourceType: "donation",
    });
  }
}

export function recordDerivedDonationRefundInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountCents: number;
    readonly buyerName: string;
    readonly donationId: string;
    readonly eventId?: string | null;
    readonly feeCents: number;
    readonly occurredAt: string;
    readonly paymentMethod: string | null | undefined;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const account = routePaymentMethodToAccount(input.paymentMethod);
  if (!account) return;

  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const totalRefundCents = -(Math.abs(input.amountCents) + Math.abs(input.feeCents));
  const eventId = input.eventId ?? resolveLinkedDonationEventId(storage, input.donationId);
  insertDerivedRowIdempotent(storage, gate, {
    account,
    amountCents: totalRefundCents,
    categorySystemKey: "donations",
    entryDate,
    entryKind: "income",
    eventId,
    memo: "Refund: Donation",
    nowIso: input.occurredAt,
    payee: input.buyerName || "Donor",
    sourceId: input.donationId,
    sourceRole: "refund",
    sourceType: "donation",
  });
}

export function recordDerivedDuesPaidInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountCents: number;
    readonly duesId: string;
    readonly feeCents: number;
    readonly occurredAt: string;
    readonly payerName: string;
    readonly paymentMethod: string | null | undefined;
    readonly seasonName?: string;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const account = routePaymentMethodToAccount(input.paymentMethod);
  if (!account) return;

  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const memo = input.seasonName ? `Dues: ${input.seasonName}` : "Member dues";
  if (input.amountCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account,
      amountCents: input.amountCents,
      categorySystemKey: "dues",
      entryDate,
      entryKind: "income",
      memo,
      nowIso: input.occurredAt,
      payee: input.payerName || "Member",
      sourceId: input.duesId,
      sourceRole: "gross",
      sourceType: "dues",
    });
  }
  if (input.feeCents > 0) {
    insertDerivedRowIdempotent(storage, gate, {
      account,
      amountCents: input.feeCents,
      categorySystemKey: "dues",
      entryDate,
      entryKind: "income",
      memo: `${memo} (buyer-paid fee)`,
      nowIso: input.occurredAt,
      payee: input.payerName || "Member",
      sourceId: input.duesId,
      sourceRole: "buyer_fee",
      sourceType: "dues",
    });
  }
}

export function recordDerivedDuesRefundInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountCents: number;
    readonly duesId: string;
    readonly feeCents: number;
    readonly occurredAt: string;
    readonly payerName: string;
    readonly paymentMethod: string | null | undefined;
  },
): void {
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;
  const account = routePaymentMethodToAccount(input.paymentMethod);
  if (!account) return;

  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const totalRefundCents = -(Math.abs(input.amountCents) + Math.abs(input.feeCents));
  insertDerivedRowIdempotent(storage, gate, {
    account,
    amountCents: totalRefundCents,
    categorySystemKey: "dues",
    entryDate,
    entryKind: "income",
    memo: "Refund: Member dues",
    nowIso: input.occurredAt,
    payee: input.payerName || "Member",
    sourceId: input.duesId,
    sourceRole: "refund",
    sourceType: "dues",
  });
}

export function recordDerivedProcessorFeeInStore(
  storage: BookkeepingStorage,
  input: {
    readonly occurredAt: string;
    readonly processorFeeCents: number;
    readonly providerPaymentId: string;
  },
): void {
  if (input.processorFeeCents <= 0) return;
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;

  const primaryAttempt = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly created_at: string;
      readonly payment_type: string;
      readonly resource_id: string;
    }>(
      `SELECT payment_type, resource_id, created_at
       FROM payment_attempts
       WHERE provider_payment_id = ?
       ORDER BY created_at ASC, id ASC
       LIMIT 1`,
      input.providerPaymentId,
    )
    .toArray()
    .at(0);
  if (!primaryAttempt) return;

  const sourceType: BookkeepingSourceType =
    primaryAttempt.payment_type === "bundle"
      ? "bundle"
      : primaryAttempt.payment_type === "donation"
        ? "donation"
        : primaryAttempt.payment_type === "dues"
          ? "dues"
          : "ticket";
  const entryDate = entryDateInOrganizationTimeZone(primaryAttempt.created_at, gate.timezone);
  const eventId =
    sourceType === "ticket"
      ? resolveSingleTicketEventId(storage, primaryAttempt.resource_id)
      : sourceType === "donation"
        ? resolveLinkedDonationEventId(storage, primaryAttempt.resource_id)
        : null;

  insertDerivedRowIdempotent(storage, gate, {
    account: "stripe_balance",
    amountCents: -Math.abs(input.processorFeeCents),
    categorySystemKey: "processing_fees",
    entryDate,
    entryKind: "expense",
    eventId,
    memo: "Stripe processing fee",
    nowIso: input.occurredAt,
    payee: "Stripe",
    sourceId: primaryAttempt.resource_id,
    sourceRole: "processor_fee",
    sourceType,
  });
}

export function recordDerivedDisputeInStore(
  storage: BookkeepingStorage,
  input: {
    readonly amountCents: number;
    readonly disputeId: string;
    readonly disputeStatus: string;
    readonly occurredAt: string;
    readonly reason: string;
  },
): void {
  if (input.amountCents <= 0) return;
  const gate = readGateContext(storage, input.occurredAt);
  if (!gate) return;

  const entryDate = entryDateInOrganizationTimeZone(input.occurredAt, gate.timezone);
  const normalizedStatus = input.disputeStatus.trim().toLowerCase();
  const isOpen =
    normalizedStatus === "needs_response" ||
    normalizedStatus === "warning_needs_response" ||
    normalizedStatus === "under_review";
  const isWon = normalizedStatus === "won" || normalizedStatus === "warning_closed";

  if (isOpen) {
    insertDerivedRowIdempotent(storage, gate, {
      account: "stripe_balance",
      amountCents: -Math.abs(input.amountCents),
      categorySystemKey: "processing_fees",
      entryDate,
      entryKind: "expense",
      memo: `Stripe dispute opened (${input.reason})`,
      nowIso: input.occurredAt,
      payee: "Stripe",
      sourceId: input.disputeId,
      sourceRole: "dispute_open",
      sourceType: "dispute",
    });
  } else if (isWon) {
    insertDerivedRowIdempotent(storage, gate, {
      account: "stripe_balance",
      amountCents: Math.abs(input.amountCents),
      categorySystemKey: "processing_fees",
      entryDate,
      entryKind: "expense",
      memo: `Stripe dispute won (${input.reason})`,
      nowIso: input.occurredAt,
      payee: "Stripe",
      sourceId: input.disputeId,
      sourceRole: "dispute_won",
      sourceType: "dispute",
    });
  }
}
