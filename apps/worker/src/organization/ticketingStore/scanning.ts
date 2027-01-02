import { ticketScanRequestSchema, ticketScanResultSchema } from "@choir/contracts";
import type { z } from "zod";

import { type issueScanCredentialOperationSchema, validateScanOperationSchema } from "./contracts";
import { purchaseSelect, type TicketPurchaseRow } from "./contracts";
import { purchaseResult } from "./readModel";

export function issueTicketScanCredential(
  storage: DurableObjectStorage,
  operation: z.infer<typeof issueScanCredentialOperationSchema>,
): Response {
  const row = storage.sql
    .exec<TicketPurchaseRow>(`${purchaseSelect} WHERE id = ? LIMIT 1`, operation.purchaseId)
    .toArray()
    .at(0);
  if (row?.status !== "paid") {
    return Response.json({ code: "ticket_scan_unavailable" }, { status: 404 });
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    row.scanCredentialNonce &&
    row.scanCredentialIssuedAt !== null &&
    row.scanCredentialExpiresAt !== null
  ) {
    return Response.json({
      expiresAt: row.scanCredentialExpiresAt,
      issuedAt: row.scanCredentialIssuedAt,
      nonce: row.scanCredentialNonce,
    });
  }
  if (row.scanCredentialIssuedAt !== null && now - row.scanCredentialIssuedAt < 60) {
    return Response.json({ code: "ticket_scan_rate_limited" }, { status: 429 });
  }

  const nonce = crypto.randomUUID();
  // Zero explicitly denotes a non-expiring ticket credential.
  const expiresAt = 0;
  const occurredAt = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE ticket_purchases
       SET scan_credential_nonce = ?, scan_credential_issued_at = ?,
           scan_credential_expires_at = ?, updated_at = ?
       WHERE id = ? AND status = 'paid'`,
      nonce,
      now,
      expiresAt,
      occurredAt,
      operation.purchaseId,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'public_visitor', 'ticket-holder', 'ticket.scan_credential.issued',
         'ticket_purchase', ?, ?, ?, ?)`,
      `ticket-scan-credential:${operation.purchaseId}:${String(now)}`,
      operation.purchaseId,
      operation.requestId,
      JSON.stringify({ expiresAt }),
      occurredAt,
    );
  });
  return Response.json({ expiresAt, issuedAt: now, nonce });
}

const manualScanSchema = validateScanOperationSchema
  .pick({ actorUserId: true, organizationId: true, requestId: true })
  .extend(ticketScanRequestSchema.options[1].shape);

export function validateTicketNumber(
  storage: DurableObjectStorage,
  input: z.infer<typeof manualScanSchema>,
  actorType: "door_access" | "organization_member" = "organization_member",
) {
  const { ticketNumber, ...actor } = manualScanSchema.parse(input);
  // A displayed number must resolve uniquely, even across different performances.
  const matches = storage.sql
    .exec<{ id: string; nonce: string | null; status: string }>(
      "SELECT id, scan_credential_nonce AS nonce, status FROM ticket_purchases WHERE lower(substr(id,-12)) = ? LIMIT 2",
      ticketNumber,
    )
    .toArray();
  const row = matches[0];
  if (matches.length !== 1 || !row) return { valid: false, reason: "not_found" } as const;
  let scanNonce = row.nonce;
  if (!scanNonce) {
    if (row.status !== "paid") return { valid: false, reason: "not_paid" } as const;
    const now = Math.floor(Date.now() / 1000);
    const issuedNonce = crypto.randomUUID();
    const expiresAt = now + 30 * 24 * 60 * 60;
    const updated = storage.sql
      .exec<{ nonce: string }>(
        `UPDATE ticket_purchases
         SET scan_credential_nonce = COALESCE(scan_credential_nonce, ?),
             scan_credential_issued_at = COALESCE(scan_credential_issued_at, ?),
             scan_credential_expires_at = COALESCE(scan_credential_expires_at, ?),
             updated_at = ?
         WHERE id = ?
         RETURNING scan_credential_nonce AS nonce`,
        issuedNonce,
        now,
        expiresAt,
        new Date(now * 1000).toISOString(),
        row.id,
      )
      .toArray()
      .at(0);
    scanNonce = updated?.nonce ?? issuedNonce;
  }
  return recordScan(
    storage,
    { ...actor, action: "validate_ticket_scan", purchaseId: row.id, scanNonce },
    "manual",
    actorType,
  );
}

export function validateTicketScanResult(
  storage: DurableObjectStorage,
  operation: z.infer<typeof validateScanOperationSchema>,
  actorType: "door_access" | "organization_member" = "organization_member",
) {
  return recordScan(storage, operation, "qr", actorType);
}

export function validateTicketScan(
  storage: DurableObjectStorage,
  operation: z.infer<typeof validateScanOperationSchema>,
): Response {
  return Response.json(recordScan(storage, operation, "qr", "organization_member"));
}

function recordScan(
  storage: DurableObjectStorage,
  operation: z.infer<typeof validateScanOperationSchema>,
  method: "manual" | "qr",
  actorType: "door_access" | "organization_member",
) {
  const now = Math.floor(Date.now() / 1000);
  const row = storage.sql
    .exec<TicketPurchaseRow>(`${purchaseSelect} WHERE id = ? LIMIT 1`, operation.purchaseId)
    .toArray()
    .at(0);
  const credentialMatches =
    row?.scanCredentialNonce === operation.scanNonce &&
    row.scanCredentialIssuedAt !== null &&
    row.scanCredentialExpiresAt !== null &&
    row.scanCredentialIssuedAt <= now;
  const purchase = row && credentialMatches ? purchaseResult(row) : null;
  const scannedEvent = purchase?.includedEvents.find(({ id }) => id === operation.eventId);
  const result =
    !row || !credentialMatches
      ? ticketScanResultSchema.parse({ reason: "not_found", valid: false })
      : row.status !== "paid"
        ? ticketScanResultSchema.parse({ reason: "not_paid", valid: false })
        : !scannedEvent
          ? ticketScanResultSchema.parse({ reason: "wrong_event", valid: false })
          : ticketScanResultSchema.parse({
              buyerName: row.buyerName,
              eventId: scannedEvent.id,
              eventStartsAt: scannedEvent.startsAt,
              eventTitle: scannedEvent.title,
              purchaseId: row.id,
              quantity: row.quantity,
              valid: true,
            });
  const occurredAt = new Date().toISOString();
  storage.transactionSync(() => {
    const replayed =
      row !== undefined &&
      credentialMatches &&
      storage.sql
        .exec(
          "SELECT id FROM ticket_scan_events WHERE purchase_id = ? AND credential_nonce = ? AND event_id = ? AND result = 'valid' LIMIT 1",
          operation.purchaseId,
          operation.scanNonce,
          operation.eventId,
        )
        .toArray().length > 0;
    storage.sql.exec(
      `INSERT INTO ticket_scan_events
        (id, purchase_id, event_id, actor_user_id, result, request_id, occurred_at, credential_nonce)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      operation.purchaseId,
      operation.eventId,
      operation.actorUserId,
      result.valid ? "valid" : result.reason,
      operation.requestId,
      occurredAt,
      operation.scanNonce,
    );
    if (replayed) {
      storage.sql.exec(
        `INSERT INTO audit_events
          (id, actor_type, actor_id, action, target_type, target_id,
           request_id, change_summary, occurred_at)
         VALUES (?, ?, ?, 'ticket.scan.replayed',
           'ticket_purchase', ?, ?, ?, ?)`,
        `ticket-scan-replay:${operation.requestId}`,
        actorType,
        operation.actorUserId,
        operation.purchaseId,
        operation.requestId,
        JSON.stringify({ eventId: operation.eventId, valid: result.valid }),
        occurredAt,
      );
    }
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, ?, ?, 'ticket.scan.validated',
        'ticket_purchase', ?, ?, ?, ?)`,
      `ticket-scan:${operation.requestId}`,
      actorType,
      operation.actorUserId,
      operation.purchaseId,
      operation.requestId,
      JSON.stringify({
        eventId: operation.eventId,
        method,
        result: result.valid ? "valid" : result.reason,
      }),
      occurredAt,
    );
  });
  return result;
}
