import { z } from "zod";
import { identityMatches } from "./communicationStore/shared";

const recordTransactionalEmailLogSchema = z.object({
  automatic: z.boolean().optional(),
  href: z.string().startsWith("/admin/").max(1000),
  id: z.string().min(1).max(256),
  kind: z.enum(["ticket_gift", "compliance_reminder", "ticket_lookup"]),
  organizationId: z.string().min(1).max(128),
  recipientCount: z.number().int().min(1).max(100_000).optional(),
  sentAt: z.iso.datetime().optional(),
  status: z.enum(["sent", "failed"]),
  subject: z.string().min(1).max(500),
});

export type RecordTransactionalEmailLogInput = z.infer<typeof recordTransactionalEmailLogSchema>;

export function recordTransactionalEmailLog(
  storage: DurableObjectStorage,
  input: RecordTransactionalEmailLogInput,
): { readonly recorded: boolean } {
  const parsed = recordTransactionalEmailLogSchema.parse(input);
  if (!identityMatches(storage, parsed.organizationId)) {
    return { recorded: false };
  }
  const now = new Date().toISOString();
  const sentAt = parsed.sentAt ?? now;
  const recipientCount = parsed.recipientCount ?? 1;
  const automatic = parsed.automatic === false ? 0 : 1;
  storage.sql.exec(
    `INSERT INTO transactional_email_logs
      (id, kind, subject, status, recipient_count, href, automatic, sent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
      subject = excluded.subject,
      status = excluded.status,
      recipient_count = excluded.recipient_count,
      href = excluded.href,
      automatic = excluded.automatic,
      sent_at = CASE WHEN excluded.status = 'sent' THEN excluded.sent_at ELSE transactional_email_logs.sent_at END,
      updated_at = excluded.updated_at`,
    parsed.id,
    parsed.kind,
    parsed.subject,
    parsed.status,
    recipientCount,
    parsed.href,
    automatic,
    sentAt,
    now,
    now,
  );
  return { recorded: true };
}
