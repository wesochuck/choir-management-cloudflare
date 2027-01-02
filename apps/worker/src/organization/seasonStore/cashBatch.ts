import {
  cashDuesBatchRequestSchema,
  type CashDuesBatchRequest,
  type CashDuesRow,
} from "@choir/contracts";
import { identity } from "./shared";
import { recordDerivedDuesRefundInStore } from "../bookkeeping/derivedEntries";
import { markDuesCashPaid } from "./payments";

interface Context {
  organizationId: string;
  actorUserId: string;
  requestId: string;
}
type Result = { rows: CashDuesRow[] } | { error: string; status: 400 | 404 | 409 };
const conflict = (error: string): Result => ({ error, status: 409 });
const selectRows = `SELECT d.id, d.profile_id AS profileId, d.amount_cents AS amountCents,
  CASE WHEN e.dues_id IS NOT NULL AND d.status = 'pending' THEN 'expired' ELSE d.status END AS status,
  d.payment_method AS paymentMethod, EXISTS(SELECT 1 FROM audit_events WHERE id = 'dues-batch-paid:' || d.id) AS fromBatch
  FROM dues d LEFT JOIN dues_expirations e ON e.dues_id = d.id WHERE d.season_id = ?`;

function readRows(
  storage: DurableObjectStorage,
  seasonId: string,
  profileIds: readonly string[],
): CashDuesRow[] {
  return storage.sql
    .exec<Omit<CashDuesRow, "correctable"> & { fromBatch: number }>(
      selectRows + " AND d.profile_id IN (" + profileIds.map(() => "?").join(",") + ")",
      seasonId,
      ...profileIds,
    )
    .toArray()
    .map(({ fromBatch, ...row }) => ({
      ...row,
      correctable: fromBatch === 1 && row.status === "paid" && row.paymentMethod === "cash",
    }));
}

export function manageCashBatch(
  storage: DurableObjectStorage,
  actor: Context,
  request: CashDuesBatchRequest,
): Result {
  if (identity(storage)?.organizationId !== actor.organizationId)
    return { error: "Organization unavailable.", status: 404 };
  const input = cashDuesBatchRequestSchema.parse(request);
  if (input.action === "lookup")
    return { rows: readRows(storage, input.seasonId, input.profileIds) };
  const row = readRows(storage, input.seasonId, [input.profileId])[0];
  if (input.action === "correct") return correctEntry(storage, actor, input, row);
  return recordEntry(storage, actor, input, row);
}

function recordEntry(
  storage: DurableObjectStorage,
  actor: Context,
  input: Extract<CashDuesBatchRequest, { action: "record" }>,
  row: CashDuesRow | undefined,
): Result {
  const audit = storage.sql
    .exec<{ actor: string; batch: string }>(
      "SELECT actor_id AS actor, json_extract(change_summary,'$.batchId') AS batch FROM audit_events WHERE id = ?",
      "dues-batch-paid:" + input.entryId,
    )
    .toArray()[0];
  if (audit) {
    if (
      row?.correctable &&
      row.id === input.entryId &&
      audit.actor === actor.actorUserId &&
      audit.batch === input.batchId &&
      row.amountCents === input.amountCents
    )
      return { rows: [row] };
    return conflict("This entry has already been used or corrected.");
  }
  if (row) return conflict("This member has an existing dues record. Check their current status.");
  const season = storage.sql
    .exec<{ amount: number }>(
      "SELECT dues_amount_cents AS amount FROM seasons WHERE id = ?",
      input.seasonId,
    )
    .toArray()[0];
  if (season?.amount !== input.amountCents)
    return conflict("The season or its dues amount changed. Review the payment again.");
  const response = markDuesCashPaid(
    storage,
    {
      ...actor,
      action: "mark_dues_cash_paid",
      cashPayment: { profileId: input.profileId, seasonId: input.seasonId },
    },
    input,
  );
  if (!response.ok) return conflict("The member or dues record changed. Review the payment again.");
  return { rows: readRows(storage, input.seasonId, [input.profileId]) };
}

function correctEntry(
  storage: DurableObjectStorage,
  actor: Context,
  input: Extract<CashDuesBatchRequest, { action: "correct" }>,
  row: CashDuesRow | undefined,
): Result {
  const prior = storage.sql
    .exec<{ profile: string; season: string; actor: string }>(
      "SELECT json_extract(change_summary,'$.profileId') AS profile,json_extract(change_summary,'$.seasonId') AS season,actor_id AS actor FROM audit_events WHERE id = ?",
      "dues-batch-corrected:" + input.entryId,
    )
    .toArray()[0];
  if (
    prior?.profile === input.profileId &&
    prior.season === input.seasonId &&
    prior.actor === actor.actorUserId
  )
    return { rows: [] };
  if (!row?.correctable || row.id !== input.entryId)
    return conflict("The cash entry has changed. Refresh the roster.");
  storage.transactionSync(() => {
    const nowIso = new Date().toISOString();
    storage.sql.exec(
      "DELETE FROM dues WHERE id = ? AND payment_method = 'cash' AND status = 'paid'",
      row.id,
    );
    recordDerivedDuesRefundInStore(storage, {
      amountCents: row.amountCents,
      duesId: row.id,
      feeCents: 0,
      occurredAt: nowIso,
      payerName: "Member",
      paymentMethod: "cash",
    });
    storage.sql.exec(
      `INSERT INTO audit_events (id,actor_type,actor_id,action,target_type,target_id,request_id,change_summary,occurred_at)
        VALUES (?, 'organization_member', ?, 'dues.cash_entry_corrected', 'dues', ?, ?, ?, ?)`,
      "dues-batch-corrected:" + row.id,
      actor.actorUserId,
      row.id,
      actor.requestId,
      JSON.stringify({
        profileId: input.profileId,
        seasonId: input.seasonId,
        amountCents: row.amountCents,
        reason: input.reason,
      }),
      nowIso,
    );
  });
  return { rows: [] };
}
