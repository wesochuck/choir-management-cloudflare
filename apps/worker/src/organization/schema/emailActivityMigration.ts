import { z } from "zod";

const communicationSubjectKindSchema = z.object({
  contactId: z.string().optional(),
  kind: z.string(),
  profileId: z.string().optional(),
});

function safeLowerEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function resolveProfileAndContact(
  sql: SqlStorage,
  input: {
    readonly contactId: string | null;
    readonly emailNormalized: string;
    readonly profileId: string | null;
  },
): { readonly contactId: string | null; readonly profileId: string | null } {
  let profileId = input.profileId;
  let contactId = input.contactId;

  if (profileId) {
    const exists = sql
      .exec<{ readonly id: string }>("SELECT id FROM profiles WHERE id = ? LIMIT 1", profileId)
      .toArray()
      .at(0);
    if (!exists) profileId = null;
  }
  if (contactId) {
    const exists = sql
      .exec<{ readonly id: string; readonly profileId: string | null }>(
        "SELECT id, profile_id AS profileId FROM contacts WHERE id = ? LIMIT 1",
        contactId,
      )
      .toArray()
      .at(0);
    if (!exists) {
      contactId = null;
    } else if (!profileId && exists.profileId) {
      profileId = exists.profileId;
    }
  }
  if (profileId && !contactId) {
    const primaryContact = sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM contacts WHERE profile_id = ? ORDER BY created_at, id LIMIT 1",
        profileId,
      )
      .toArray()
      .at(0);
    if (primaryContact) contactId = primaryContact.id;
  }
  if (!contactId && input.emailNormalized) {
    const matched = sql
      .exec<{ readonly id: string; readonly profileId: string | null }>(
        "SELECT id, profile_id AS profileId FROM contacts WHERE normalized_email = ? LIMIT 1",
        input.emailNormalized,
      )
      .toArray()
      .at(0);
    if (matched) {
      contactId = matched.id;
      if (!profileId && matched.profileId) profileId = matched.profileId;
    }
  }
  return { contactId, profileId };
}

function parseCommunicationSubjectIdentity(
  sql: SqlStorage,
  carrier: string,
  subjectJson: string | null,
): { readonly contactId: string | null; readonly profileId: string | null } {
  if (subjectJson) {
    try {
      const parsed = communicationSubjectKindSchema.safeParse(JSON.parse(subjectJson));
      if (parsed.success) {
        if (parsed.data.kind === "contact" && parsed.data.contactId) {
          return { contactId: parsed.data.contactId, profileId: null };
        }
        if (parsed.data.kind === "profile" && parsed.data.profileId) {
          return { contactId: null, profileId: parsed.data.profileId };
        }
        return { contactId: null, profileId: null };
      }
    } catch {
      // Fall through to carrier lookup below.
    }
  }
  const contact = sql
    .exec<{ readonly id: string }>("SELECT id FROM contacts WHERE id = ? LIMIT 1", carrier)
    .toArray()
    .at(0);
  if (contact) return { contactId: contact.id, profileId: null };
  return { contactId: null, profileId: carrier };
}

function backfillCommunicationDeliveries(sql: SqlStorage): void {
  const rows = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly createdAt: string;
      readonly createdBy: string | null;
      readonly destination: string;
      readonly failureDetail: string;
      readonly id: string;
      readonly isAutomatic: number;
      readonly messageId: string;
      readonly occurredAt: string;
      readonly profileId: string;
      readonly providerEventAt: string | null;
      readonly providerEventId: string | null;
      readonly providerMessageId: string | null;
      readonly providerReason: string;
      readonly providerSmtpEnhancedStatusCode: string | null;
      readonly providerSmtpStatusCode: string | null;
      readonly providerStatus: string | null;
      readonly recipientName: string;
      readonly recipientSubjectJson: string | null;
      readonly renderedSubject: string | null;
      readonly status: "failed" | "sent" | "suppressed";
      readonly subject: string | null;
      readonly updatedAt: string;
    }>(
      `SELECT d.id, d.message_id AS messageId, d.profile_id AS profileId,
         d.recipient_name AS recipientName, d.destination, d.status,
         d.failure_detail AS failureDetail, d.provider_message_id AS providerMessageId,
         d.provider_status AS providerStatus, d.provider_event_id AS providerEventId,
         d.provider_event_at AS providerEventAt, d.provider_reason AS providerReason,
         d.provider_smtp_status_code AS providerSmtpStatusCode,
         d.provider_smtp_enhanced_status_code AS providerSmtpEnhancedStatusCode,
         d.rendered_subject AS renderedSubject,
         d.recipient_subject_json AS recipientSubjectJson,
         COALESCE(d.last_attempt_at, d.updated_at) AS occurredAt,
         d.created_at AS createdAt, d.updated_at AS updatedAt,
         m.subject, m.created_by AS createdBy,
         CASE WHEN m.automation_json IS NOT NULL OR m.created_by = 'system:scheduler' THEN 1 ELSE 0 END AS isAutomatic
       FROM communication_deliveries d
       LEFT JOIN communication_messages m ON m.id = d.message_id
       WHERE d.channel = 'email' AND d.status IN ('sent', 'failed', 'suppressed')`,
    )
    .toArray();

  for (const row of rows) {
    const emailNormalized = safeLowerEmail(row.destination);
    const identity = parseCommunicationSubjectIdentity(
      sql,
      row.profileId,
      row.recipientSubjectJson,
    );
    const resolved = resolveProfileAndContact(sql, {
      contactId: identity.contactId,
      emailNormalized,
      profileId: identity.profileId,
    });
    const trimmedRendered = row.renderedSubject?.trim();
    const trimmedSubject = row.subject?.trim();
    const subject = (
      trimmedRendered && trimmedRendered.length > 0
        ? trimmedRendered
        : trimmedSubject && trimmedSubject.length > 0
          ? trimmedSubject
          : "(no subject)"
    ).slice(0, 500);
    const automatic = row.isAutomatic === 1;
    sql.exec(
      `INSERT OR IGNORE INTO email_activity
         (id, source_kind, source_id, category, profile_id, contact_id,
          recipient_email, recipient_email_normalized, recipient_name, subject,
          status, automatic, actor_type, actor_id, href, failure_detail,
          provider_message_id, provider_status, provider_event_id, provider_event_at,
          provider_reason, provider_smtp_status_code, provider_smtp_enhanced_status_code,
          occurred_at, created_at, updated_at)
       VALUES (?, 'communication_delivery', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `backfill:comm:${row.id}`,
      row.id,
      automatic ? "reminder" : "campaign",
      resolved.profileId,
      resolved.contactId,
      row.destination,
      emailNormalized,
      row.recipientName,
      subject,
      row.status,
      automatic ? 1 : 0,
      automatic ? "system" : "administrator",
      row.createdBy ?? "",
      `/admin/communications?tab=messages&messageId=${encodeURIComponent(row.messageId)}`,
      row.failureDetail,
      row.providerMessageId,
      row.providerStatus,
      row.providerEventId,
      row.providerEventAt,
      row.providerReason,
      row.providerSmtpStatusCode,
      row.providerSmtpEnhancedStatusCode,
      row.occurredAt,
      row.createdAt,
      row.updatedAt,
    );
  }
}

function backfillAuditionNotifications(sql: SqlStorage): void {
  const rows = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly createdAt: string;
      readonly destination: string;
      readonly failureDetail: string;
      readonly id: string;
      readonly kind: string;
      readonly occurredAt: string;
      readonly profileId: string | null;
      readonly providerEventAt: string | null;
      readonly providerEventId: string | null;
      readonly providerMessageId: string | null;
      readonly providerReason: string;
      readonly providerSmtpEnhancedStatusCode: string | null;
      readonly providerSmtpStatusCode: string | null;
      readonly providerStatus: string | null;
      readonly recipientName: string;
      readonly status: "failed" | "sent" | "suppressed";
      readonly subject: string;
      readonly updatedAt: string;
    }>(
      `SELECT id, kind, destination, recipient_name AS recipientName, subject, status,
         failure_detail AS failureDetail, provider_message_id AS providerMessageId,
         provider_status AS providerStatus, provider_event_id AS providerEventId,
         provider_event_at AS providerEventAt, provider_reason AS providerReason,
         provider_smtp_status_code AS providerSmtpStatusCode,
         provider_smtp_enhanced_status_code AS providerSmtpEnhancedStatusCode,
         profile_id AS profileId,
         COALESCE(sent_at, updated_at) AS occurredAt,
         created_at AS createdAt, updated_at AS updatedAt
       FROM audition_notifications
       WHERE status IN ('sent', 'failed', 'suppressed')`,
    )
    .toArray();

  for (const row of rows) {
    const emailNormalized = safeLowerEmail(row.destination);
    const resolved = resolveProfileAndContact(sql, {
      contactId: null,
      emailNormalized,
      profileId: row.profileId,
    });
    const automatic = row.kind !== "direct_message";
    sql.exec(
      `INSERT OR IGNORE INTO email_activity
         (id, source_kind, source_id, category, profile_id, contact_id,
          recipient_email, recipient_email_normalized, recipient_name, subject,
          status, automatic, actor_type, actor_id, href, failure_detail,
          provider_message_id, provider_status, provider_event_id, provider_event_at,
          provider_reason, provider_smtp_status_code, provider_smtp_enhanced_status_code,
          occurred_at, created_at, updated_at)
       VALUES (?, 'audition_notification', ?, 'audition', ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '/admin/auditions', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `backfill:audition:${row.id}`,
      row.id,
      resolved.profileId,
      resolved.contactId,
      row.destination,
      emailNormalized,
      row.recipientName,
      (row.subject.trim() || "(no subject)").slice(0, 500),
      row.status,
      automatic ? 1 : 0,
      automatic ? "system" : "administrator",
      row.failureDetail,
      row.providerMessageId,
      row.providerStatus,
      row.providerEventId,
      row.providerEventAt,
      row.providerReason,
      row.providerSmtpStatusCode,
      row.providerSmtpEnhancedStatusCode,
      row.occurredAt,
      row.createdAt,
      row.updatedAt,
    );
  }
}

function backfillTicketNotifications(sql: SqlStorage): void {
  const rows = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly buyerName: string | null;
      readonly contactId: string | null;
      readonly createdAt: string;
      readonly destination: string;
      readonly eventId: string | null;
      readonly failureDetail: string;
      readonly id: string;
      readonly occurredAt: string;
      readonly providerEventAt: string | null;
      readonly providerEventId: string | null;
      readonly providerMessageId: string | null;
      readonly providerReason: string;
      readonly providerSmtpEnhancedStatusCode: string | null;
      readonly providerSmtpStatusCode: string | null;
      readonly providerStatus: string | null;
      readonly renderedSubject: string | null;
      readonly status: "failed" | "sent" | "suppressed";
      readonly subject: string;
      readonly updatedAt: string;
    }>(
      `SELECT n.id, n.event_id AS eventId, n.destination, n.subject,
         n.rendered_subject AS renderedSubject, n.status,
         n.failure_detail AS failureDetail, n.provider_message_id AS providerMessageId,
         n.provider_status AS providerStatus, n.provider_event_id AS providerEventId,
         n.provider_event_at AS providerEventAt, n.provider_reason AS providerReason,
         n.provider_smtp_status_code AS providerSmtpStatusCode,
         n.provider_smtp_enhanced_status_code AS providerSmtpEnhancedStatusCode,
         COALESCE(n.sent_at, n.updated_at) AS occurredAt,
         n.created_at AS createdAt, n.updated_at AS updatedAt,
         p.contact_id AS contactId, p.buyer_name AS buyerName
       FROM ticket_notifications n
       LEFT JOIN ticket_purchases p ON p.id = n.purchase_id
       WHERE n.status IN ('sent', 'failed', 'suppressed')`,
    )
    .toArray();

  for (const row of rows) {
    const emailNormalized = safeLowerEmail(row.destination);
    const resolved = resolveProfileAndContact(sql, {
      contactId: row.contactId,
      emailNormalized,
      profileId: null,
    });
    const href = row.eventId
      ? `/admin/tickets?eventId=${encodeURIComponent(row.eventId)}`
      : "/admin/tickets";
    sql.exec(
      `INSERT OR IGNORE INTO email_activity
         (id, source_kind, source_id, category, profile_id, contact_id,
          recipient_email, recipient_email_normalized, recipient_name, subject,
          status, automatic, actor_type, actor_id, href, failure_detail,
          provider_message_id, provider_status, provider_event_id, provider_event_at,
          provider_reason, provider_smtp_status_code, provider_smtp_enhanced_status_code,
          occurred_at, created_at, updated_at)
       VALUES (?, 'ticket_notification', ?, 'commerce', ?, ?, ?, ?, ?, ?, ?, 1, 'system', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `backfill:ticket:${row.id}`,
      row.id,
      resolved.profileId,
      resolved.contactId,
      row.destination,
      emailNormalized,
      row.buyerName ?? "",
      (() => {
        const rendered = row.renderedSubject?.trim();
        if (rendered) return rendered.slice(0, 500);
        const fallback = row.subject.trim();
        return (fallback || "(no subject)").slice(0, 500);
      })(),
      row.status,
      href,
      row.failureDetail,
      row.providerMessageId,
      row.providerStatus,
      row.providerEventId,
      row.providerEventAt,
      row.providerReason,
      row.providerSmtpStatusCode,
      row.providerSmtpEnhancedStatusCode,
      row.occurredAt,
      row.createdAt,
      row.updatedAt,
    );
  }
}

function backfillPaymentNotifications(sql: SqlStorage): void {
  const rows = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly contactId: string | null;
      readonly createdAt: string;
      readonly dedupeKey: string;
      readonly destination: string;
      readonly failureDetail: string;
      readonly id: string;
      readonly occurredAt: string;
      readonly paymentType: "donation" | "dues";
      readonly profileId: string | null;
      readonly providerEventAt: string | null;
      readonly providerEventId: string | null;
      readonly providerMessageId: string | null;
      readonly providerReason: string;
      readonly providerSmtpEnhancedStatusCode: string | null;
      readonly providerSmtpStatusCode: string | null;
      readonly providerStatus: string | null;
      readonly recipientName: string;
      readonly status: "failed" | "sent" | "suppressed";
      readonly subject: string;
      readonly updatedAt: string;
    }>(
      `SELECT n.id, n.payment_type AS paymentType, n.dedupe_key AS dedupeKey,
         n.destination, n.recipient_name AS recipientName, n.subject, n.status,
         n.failure_detail AS failureDetail, n.provider_message_id AS providerMessageId,
         n.provider_status AS providerStatus, n.provider_event_id AS providerEventId,
         n.provider_event_at AS providerEventAt, n.provider_reason AS providerReason,
         n.provider_smtp_status_code AS providerSmtpStatusCode,
         n.provider_smtp_enhanced_status_code AS providerSmtpEnhancedStatusCode,
         COALESCE(n.sent_at, n.updated_at) AS occurredAt,
         n.created_at AS createdAt, n.updated_at AS updatedAt,
         don.contact_id AS contactId,
         du.profile_id AS profileId
       FROM payment_notifications n
       LEFT JOIN donations don ON n.payment_type = 'donation' AND don.id = n.resource_id
       LEFT JOIN dues du ON n.payment_type = 'dues' AND du.id = n.resource_id
       WHERE n.status IN ('sent', 'failed', 'suppressed')`,
    )
    .toArray();

  for (const row of rows) {
    const emailNormalized = safeLowerEmail(row.destination);
    const resolved = resolveProfileAndContact(sql, {
      contactId: row.contactId,
      emailNormalized,
      profileId: row.profileId,
    });
    const automatic = !row.dedupeKey.startsWith("donation-thank-you");
    const href = row.paymentType === "dues" ? "/admin/seasons" : "/admin/donations";
    sql.exec(
      `INSERT OR IGNORE INTO email_activity
         (id, source_kind, source_id, category, profile_id, contact_id,
          recipient_email, recipient_email_normalized, recipient_name, subject,
          status, automatic, actor_type, actor_id, href, failure_detail,
          provider_message_id, provider_status, provider_event_id, provider_event_at,
          provider_reason, provider_smtp_status_code, provider_smtp_enhanced_status_code,
          occurred_at, created_at, updated_at)
       VALUES (?, 'payment_notification', ?, 'commerce', ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `backfill:payment:${row.id}`,
      row.id,
      resolved.profileId,
      resolved.contactId,
      row.destination,
      emailNormalized,
      row.recipientName,
      (row.subject.trim() || "(no subject)").slice(0, 500),
      row.status,
      automatic ? 1 : 0,
      automatic ? "system" : "administrator",
      href,
      row.failureDetail,
      row.providerMessageId,
      row.providerStatus,
      row.providerEventId,
      row.providerEventAt,
      row.providerReason,
      row.providerSmtpStatusCode,
      row.providerSmtpEnhancedStatusCode,
      row.occurredAt,
      row.createdAt,
      row.updatedAt,
    );
  }
}

function backfillCheckoutReminders(sql: SqlStorage): void {
  const rows = sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly email: string;
      readonly id: string;
      readonly occurredAt: string;
      readonly providerMessageId: string | null;
      readonly skipReason: string | null;
      readonly startedAt: string;
      readonly state: string;
    }>(
      `SELECT r.id, p.email, r.state,
         r.skip_reason AS skipReason, r.provider_message_id AS providerMessageId,
         r.started_at AS startedAt,
         COALESCE(r.sent_at, r.terminal_at, r.due_at) AS occurredAt
       FROM checkout_reminders r
       JOIN checkout_reminder_recipients p ON p.id = r.recipient_id
       WHERE r.state IN ('sent', 'failed', 'skipped')`,
    )
    .toArray();

  for (const row of rows) {
    const emailNormalized = safeLowerEmail(row.email);
    const resolved = resolveProfileAndContact(sql, {
      contactId: null,
      emailNormalized,
      profileId: null,
    });
    const status = row.state === "skipped" ? "suppressed" : row.state;
    sql.exec(
      `INSERT OR IGNORE INTO email_activity
         (id, source_kind, source_id, category, profile_id, contact_id,
          recipient_email, recipient_email_normalized, recipient_name, subject,
          status, automatic, actor_type, actor_id, href, failure_detail,
          provider_message_id, occurred_at, created_at, updated_at)
       VALUES (?, 'checkout_reminder', ?, 'commerce', ?, ?, ?, ?, ?, 'Incomplete checkout reminder', ?, 1, 'system', '', '/admin/settings?tab=payments', ?, ?, ?, ?, ?)`,
      `backfill:checkout_reminder:${row.id}`,
      row.id,
      resolved.profileId,
      resolved.contactId,
      row.email,
      emailNormalized,
      "",
      status,
      row.skipReason ?? "",
      row.providerMessageId,
      row.occurredAt,
      row.startedAt,
      row.occurredAt,
    );
  }
}

export function backfillEmailActivityInMigration(sql: SqlStorage): void {
  backfillCommunicationDeliveries(sql);
  backfillAuditionNotifications(sql);
  backfillTicketNotifications(sql);
  backfillPaymentNotifications(sql);
  backfillCheckoutReminders(sql);
}
