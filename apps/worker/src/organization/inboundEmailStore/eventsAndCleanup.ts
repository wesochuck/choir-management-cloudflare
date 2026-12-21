import type { InboundEmailEvent } from "@choir/contracts";

import { identityMatches } from "../communicationStore/shared";
import {
  INBOUND_ATTACHMENT_RETENTION_DAYS,
  mapEventRow,
  type EventRow,
  type InboundEmailStorage,
} from "./shared";

export function listInboundEmailEventsFromStore(
  storage: InboundEmailStorage,
  input: {
    readonly cursor?: string | null | undefined;
    readonly limit?: number | undefined;
    readonly organizationId: string;
  },
): { readonly events: readonly InboundEmailEvent[]; readonly nextCursor: string | null } {
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  const limit = Math.min(Math.max(input.limit ?? 25, 1), 100);
  let cursorDate: string | null = null;
  let cursorId: string | null = null;
  if (input.cursor) {
    const separator = input.cursor.lastIndexOf("|");
    if (separator > 0) {
      cursorDate = input.cursor.slice(0, separator);
      cursorId = input.cursor.slice(separator + 1);
    }
  }
  const rows =
    cursorDate && cursorId
      ? storage.sql
          .exec<EventRow>(
            `SELECT id, alias_id AS aliasId, alias_label AS aliasLabel, routing_tag AS routingTag,
                    sender_email AS senderEmail, sender_name AS senderName, subject, status,
                    rejection_reason AS rejectionReason, message_id AS messageId,
                    recipient_count AS recipientCount, attachment_count AS attachmentCount,
                    received_at AS receivedAt
             FROM inbound_email_events
             WHERE (received_at < ?) OR (received_at = ? AND id < ?)
             ORDER BY received_at DESC, id DESC
             LIMIT ?`,
            cursorDate,
            cursorDate,
            cursorId,
            limit + 1,
          )
          .toArray()
      : storage.sql
          .exec<EventRow>(
            `SELECT id, alias_id AS aliasId, alias_label AS aliasLabel, routing_tag AS routingTag,
                    sender_email AS senderEmail, sender_name AS senderName, subject, status,
                    rejection_reason AS rejectionReason, message_id AS messageId,
                    recipient_count AS recipientCount, attachment_count AS attachmentCount,
                    received_at AS receivedAt
             FROM inbound_email_events
             ORDER BY received_at DESC, id DESC
             LIMIT ?`,
            limit + 1,
          )
          .toArray();

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    events: page.map(mapEventRow),
    nextCursor: hasMore && last ? `${last.receivedAt}|${last.id}` : null,
  };
}

export function claimInboundAttachmentCleanupBatchFromStore(
  storage: InboundEmailStorage,
  input: {
    readonly now?: string | undefined;
    readonly organizationId: string;
  },
): readonly { readonly id: string; readonly r2Key: string }[] {
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  const nowMs = Date.parse(input.now ?? new Date().toISOString());
  const cutoffIso = new Date(
    nowMs - INBOUND_ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1_000,
  ).toISOString();
  return storage.sql
    .exec<{ readonly id: string; readonly r2Key: string }>(
      `SELECT a.id, a.r2_key AS r2Key
       FROM communication_message_attachments a
       JOIN communication_messages m ON m.id = a.message_id
       WHERE a.cleaned_up_at IS NULL
         AND a.created_at <= ?
         AND (m.status != 'Queued' OR m.canceled_at IS NOT NULL)
       ORDER BY a.created_at, a.id
       LIMIT 25`,
      cutoffIso,
    )
    .toArray();
}

export function markInboundAttachmentsCleanedInStore(
  storage: InboundEmailStorage,
  input: {
    readonly attachmentIds: readonly string[];
    readonly now?: string | undefined;
    readonly organizationId: string;
  },
): { readonly cleaned: number } {
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  if (input.attachmentIds.length === 0) return { cleaned: 0 };
  const now = input.now ?? new Date().toISOString();
  let cleaned = 0;
  storage.transactionSync(() => {
    for (const id of input.attachmentIds) {
      storage.sql.exec(
        "UPDATE communication_message_attachments SET cleaned_up_at = ? WHERE id = ? AND cleaned_up_at IS NULL",
        now,
        id,
      );
      cleaned += 1;
    }
  });
  return { cleaned };
}

export function scheduleInboundAttachmentCleanupIfDue(
  storage: DurableObjectStorage,
  now: Date,
): boolean {
  const cutoffIso = new Date(
    now.getTime() - INBOUND_ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1_000,
  ).toISOString();
  const due = storage.sql
    .exec<{ readonly id: string }>(
      `SELECT a.id
       FROM communication_message_attachments a
       JOIN communication_messages m ON m.id = a.message_id
       WHERE a.cleaned_up_at IS NULL
         AND a.created_at <= ?
         AND (m.status != 'Queued' OR m.canceled_at IS NOT NULL)
       ORDER BY a.created_at, a.id
       LIMIT 1`,
      cutoffIso,
    )
    .toArray()
    .at(0);
  if (!due) return false;

  const dayBucket = now.toISOString().slice(0, 10);
  const nowIso = now.toISOString();
  const inserted = storage.sql.exec(
    `INSERT OR IGNORE INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
     VALUES (?, 'inbound_attachment_cleanup', ?, ?, ?)`,
    crypto.randomUUID(),
    `inbound-attachment-cleanup:${dayBucket}:${due.id}`,
    nowIso,
    nowIso,
  );
  return inserted.rowsWritten > 0;
}
