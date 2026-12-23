import { z } from "zod";
import { identityMatches } from "./communicationStore/shared";

export const emailActivitySourceKindSchema = z.enum([
  "communication_delivery",
  "ticket_notification",
  "ticket_gift",
  "ticket_lookup",
  "payment_notification",
  "audition_notification",
  "checkout_reminder",
  "compliance_reminder",
  "inbound_relay_receipt",
  "organization_invitation",
  "test_email",
]);

export const emailActivityCategorySchema = z.enum([
  "campaign",
  "reminder",
  "commerce",
  "audition",
  "alert",
  "portal",
  "system",
  "test",
]);

export const emailActivityStatusSchema = z.enum(["sent", "failed", "suppressed"]);

export const emailActivityProviderStatusSchema = z.enum([
  "accepted",
  "delivered",
  "deferred",
  "bounced",
  "failed",
  "rejected",
  "complained",
]);

export const upsertEmailActivitySchema = z.object({
  actorId: z.string().max(200).default(""),
  actorType: z.string().max(64).default("system"),
  automatic: z.boolean().default(true),
  category: emailActivityCategorySchema,
  contactId: z.string().uuid().nullable().optional(),
  failureDetail: z.string().max(4_000).default(""),
  href: z.string().max(1_000).default(""),
  occurredAt: z.string().min(1).max(100).optional(),
  organizationId: z.string().min(1).max(128).optional(),
  profileId: z.string().uuid().nullable().optional(),
  providerMessageId: z.string().max(512).nullable().optional(),
  recipientEmail: z.string().min(1).max(320),
  recipientName: z.string().max(200).default(""),
  sourceId: z.string().min(1).max(256),
  sourceKind: emailActivitySourceKindSchema,
  status: emailActivityStatusSchema,
  subject: z.string().max(500),
});

export type UpsertEmailActivityInput = z.input<typeof upsertEmailActivitySchema>;

export interface EmailActivitySqlStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ): {
      toArray(): T[];
    };
  };
}

export interface EmailActivityRow {
  readonly [column: string]: SqlStorageValue;
  readonly actorId: string;
  readonly actorType: string;
  readonly automatic: number;
  readonly category: z.infer<typeof emailActivityCategorySchema>;
  readonly contactId: string | null;
  readonly failureDetail: string;
  readonly href: string;
  readonly id: string;
  readonly occurredAt: string;
  readonly profileId: string | null;
  readonly providerEventAt: string | null;
  readonly providerMessageId: string | null;
  readonly providerReason: string;
  readonly providerStatus: z.infer<typeof emailActivityProviderStatusSchema> | null;
  readonly recipientEmail: string;
  readonly recipientName: string;
  readonly sourceId: string;
  readonly sourceKind: z.infer<typeof emailActivitySourceKindSchema>;
  readonly status: z.infer<typeof emailActivityStatusSchema>;
  readonly subject: string;
}

export interface EmailActivityEntry {
  readonly actorType: "administrator" | "member" | "system" | null;
  readonly automatic: boolean;
  readonly category: z.infer<typeof emailActivityCategorySchema>;
  readonly failureDetail: string;
  readonly href: string;
  readonly id: string;
  readonly occurredAt: string;
  readonly providerReason: string;
  readonly providerStatus: z.infer<typeof emailActivityProviderStatusSchema> | null;
  readonly recipientEmail: string;
  readonly sourceId: string;
  readonly sourceKind: z.infer<typeof emailActivitySourceKindSchema>;
  readonly status: z.infer<typeof emailActivityStatusSchema>;
  readonly subject: string;
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeIsoTimestamp(value: string | null | undefined): string {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function normalizeActorType(
  actorType: string,
  automatic: boolean,
): "administrator" | "member" | "system" | null {
  if (automatic || actorType === "system") return "system";
  if (actorType === "administrator" || actorType === "organization_member") {
    return "administrator";
  }
  if (actorType === "member") return "member";
  return null;
}

export function resolveEmailRecipientAttribution(
  storage: EmailActivitySqlStorage,
  input: {
    readonly contactId: string | null;
    readonly profileId: string | null;
    readonly recipientEmailNormalized: string;
  },
): { readonly contactId: string | null; readonly profileId: string | null } {
  let profileId = input.profileId;
  let contactId = input.contactId;

  if (profileId) {
    const exists = storage.sql
      .exec<{ readonly id: string }>("SELECT id FROM profiles WHERE id = ? LIMIT 1", profileId)
      .toArray()
      .at(0);
    if (!exists) profileId = null;
  }

  if (contactId) {
    const exists = storage.sql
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
    const primaryContact = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM contacts WHERE profile_id = ? ORDER BY created_at, id LIMIT 1",
        profileId,
      )
      .toArray()
      .at(0);
    if (primaryContact) contactId = primaryContact.id;
  }

  if (!contactId && input.recipientEmailNormalized) {
    const matched = storage.sql
      .exec<{ readonly id: string; readonly profileId: string | null }>(
        "SELECT id, profile_id AS profileId FROM contacts WHERE normalized_email = ? LIMIT 1",
        input.recipientEmailNormalized,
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

export function upsertEmailActivityInStore(
  storage: EmailActivitySqlStorage,
  input: UpsertEmailActivityInput,
): { readonly recorded: boolean } {
  const parsed = upsertEmailActivitySchema.parse(input);
  const now = new Date().toISOString();
  const occurredAt = normalizeIsoTimestamp(parsed.occurredAt ?? now);
  const recipientEmail = parsed.recipientEmail.trim();
  const recipientEmailNormalized = normalizeEmail(recipientEmail);
  const subject = (parsed.subject.trim() || "(no subject)").slice(0, 500);
  const attribution = resolveEmailRecipientAttribution(storage, {
    contactId: parsed.contactId ?? null,
    profileId: parsed.profileId ?? null,
    recipientEmailNormalized,
  });
  const providerMessageId = parsed.providerMessageId ?? null;
  const initialProviderStatus = parsed.status === "sent" && providerMessageId ? "accepted" : null;

  storage.sql.exec(
    `INSERT INTO email_activity
       (id, source_kind, source_id, category, profile_id, contact_id,
        recipient_email, recipient_email_normalized, recipient_name, subject,
        status, automatic, actor_type, actor_id, href, failure_detail,
        provider_message_id, provider_status, occurred_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source_kind, source_id) DO UPDATE SET
       category = excluded.category,
       profile_id = COALESCE(excluded.profile_id, email_activity.profile_id),
       contact_id = COALESCE(excluded.contact_id, email_activity.contact_id),
       recipient_email = excluded.recipient_email,
       recipient_email_normalized = excluded.recipient_email_normalized,
       recipient_name = CASE
         WHEN excluded.recipient_name <> '' THEN excluded.recipient_name
         ELSE email_activity.recipient_name
       END,
       subject = CASE
         WHEN excluded.subject <> '(no subject)' THEN excluded.subject
         ELSE email_activity.subject
       END,
       status = excluded.status,
       automatic = excluded.automatic,
       actor_type = excluded.actor_type,
       actor_id = CASE WHEN excluded.actor_id <> '' THEN excluded.actor_id ELSE email_activity.actor_id END,
       href = CASE WHEN excluded.href <> '' THEN excluded.href ELSE email_activity.href END,
       failure_detail = excluded.failure_detail,
       provider_message_id = COALESCE(excluded.provider_message_id, email_activity.provider_message_id),
       provider_status = CASE
         WHEN email_activity.provider_status IS NOT NULL THEN email_activity.provider_status
         ELSE excluded.provider_status
       END,
       occurred_at = CASE
         WHEN excluded.status = 'sent' THEN excluded.occurred_at
         ELSE email_activity.occurred_at
       END,
       updated_at = excluded.updated_at`,
    crypto.randomUUID(),
    parsed.sourceKind,
    parsed.sourceId,
    parsed.category,
    attribution.profileId,
    attribution.contactId,
    recipientEmail,
    recipientEmailNormalized,
    parsed.recipientName,
    subject,
    parsed.status,
    parsed.automatic ? 1 : 0,
    parsed.actorType,
    parsed.actorId,
    parsed.href,
    parsed.failureDetail,
    providerMessageId,
    initialProviderStatus,
    occurredAt,
    now,
    now,
  );
  return { recorded: true };
}

export function recordEmailActivityRpc(
  storage: DurableObjectStorage,
  input: UpsertEmailActivityInput & { readonly organizationId: string },
): { readonly recorded: boolean } {
  if (!identityMatches(storage, input.organizationId)) {
    return { recorded: false };
  }
  return upsertEmailActivityInStore(storage, input);
}

function rowToEntry(row: EmailActivityRow): EmailActivityEntry {
  const automatic = row.automatic === 1;
  return {
    actorType: normalizeActorType(row.actorType, automatic),
    automatic,
    category: row.category,
    failureDetail: row.failureDetail,
    href: row.href,
    id: row.id,
    occurredAt: normalizeIsoTimestamp(row.occurredAt),
    providerReason: row.providerReason,
    providerStatus: row.providerStatus,
    recipientEmail: row.recipientEmail,
    sourceId: row.sourceId,
    sourceKind: row.sourceKind,
    status: row.status,
    subject: row.subject,
  };
}

export interface ListEmailActivityInput {
  readonly category?: z.infer<typeof emailActivityCategorySchema> | undefined;
  readonly cursor?: string | null | undefined;
  readonly includeSuppressed?: boolean | undefined;
  readonly limit?: number | undefined;
}

export interface ListEmailActivityPage {
  readonly hasMore: boolean;
  readonly items: readonly EmailActivityEntry[];
  readonly nextCursor: string | null;
}

function parseCursor(cursor: string | null | undefined): number {
  if (!cursor || cursor.trim() === "") return 0;
  const parsed = Number.parseInt(cursor.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000) return 0;
  return parsed;
}

function listEmailActivityByColumn(
  storage: EmailActivitySqlStorage,
  column: "profile_id" | "contact_id",
  entityId: string,
  options: ListEmailActivityInput,
): ListEmailActivityPage {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = parseCursor(options.cursor);
  const conditions: string[] = [`${column} = ?`];
  const params: unknown[] = [entityId];
  if (options.category) {
    conditions.push("category = ?");
    params.push(options.category);
  }
  if (!options.includeSuppressed) {
    conditions.push("status IN ('sent', 'failed')");
  }
  const index =
    column === "profile_id" ? "idx_email_activity_profile" : "idx_email_activity_contact";
  const rows = storage.sql
    .exec<EmailActivityRow>(
      `SELECT id, source_kind AS sourceKind, source_id AS sourceId, category,
         profile_id AS profileId, contact_id AS contactId,
         recipient_email AS recipientEmail, recipient_name AS recipientName,
         subject, status, automatic, actor_type AS actorType, actor_id AS actorId,
         href, failure_detail AS failureDetail,
         provider_message_id AS providerMessageId, provider_status AS providerStatus,
         provider_event_at AS providerEventAt, provider_reason AS providerReason,
         occurred_at AS occurredAt
       FROM email_activity INDEXED BY ${index}
       WHERE ${conditions.join(" AND ")}
       ORDER BY occurred_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit + 1,
      offset,
    )
    .toArray();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    hasMore,
    items: page.map(rowToEntry),
    nextCursor: hasMore ? String(offset + limit) : null,
  };
}

export function listProfileEmailActivity(
  storage: EmailActivitySqlStorage,
  profileId: string,
  options: ListEmailActivityInput = {},
): ListEmailActivityPage {
  return listEmailActivityByColumn(storage, "profile_id", profileId, options);
}

export function listContactEmailActivity(
  storage: EmailActivitySqlStorage,
  contactId: string,
  options: ListEmailActivityInput = {},
): ListEmailActivityPage {
  return listEmailActivityByColumn(storage, "contact_id", contactId, options);
}

export function readProfileLastDeliveredAt(
  storage: EmailActivitySqlStorage,
  profileId: string,
): string | null {
  const row = storage.sql
    .exec<{ readonly deliveredAt: string | null }>(
      `SELECT COALESCE(provider_event_at, occurred_at) AS deliveredAt
       FROM email_activity INDEXED BY idx_email_activity_profile
       WHERE profile_id = ?
         AND status = 'sent'
         AND source_kind <> 'test_email'
         AND (provider_status IS NULL OR provider_status IN ('accepted', 'delivered'))
       ORDER BY occurred_at DESC, id DESC
       LIMIT 1`,
      profileId,
    )
    .toArray()
    .at(0);
  return row?.deliveredAt ? normalizeIsoTimestamp(row.deliveredAt) : null;
}

export function readContactLastEmailAt(
  storage: EmailActivitySqlStorage,
  contactId: string,
): string | null {
  const row = storage.sql
    .exec<{ readonly lastEmailAt: string | null }>(
      `SELECT occurred_at AS lastEmailAt
       FROM email_activity INDEXED BY idx_email_activity_contact
       WHERE contact_id = ?
         AND status = 'sent'
         AND source_kind <> 'test_email'
       ORDER BY occurred_at DESC, id DESC
       LIMIT 1`,
      contactId,
    )
    .toArray()
    .at(0);
  return row?.lastEmailAt ? normalizeIsoTimestamp(row.lastEmailAt) : null;
}

/**
 * Late-link historical email_activity rows when a Contact is created or linked to a Profile.
 * Uses the partial index `idx_email_activity_email` so already-linked rows are never scanned.
 */
export function linkEmailActivityForContact(
  storage: EmailActivitySqlStorage,
  input: {
    readonly contactId: string;
    readonly normalizedEmail: string | null;
    readonly profileId: string | null;
  },
): void {
  const now = new Date().toISOString();
  if (input.normalizedEmail) {
    storage.sql.exec(
      `UPDATE email_activity
       SET contact_id = COALESCE(contact_id, ?),
           profile_id = COALESCE(profile_id, ?),
           updated_at = ?
       WHERE recipient_email_normalized = ?
         AND (contact_id IS NULL OR profile_id IS NULL)`,
      input.contactId,
      input.profileId,
      now,
      input.normalizedEmail,
    );
  }
  if (input.profileId) {
    storage.sql.exec(
      `UPDATE email_activity
       SET profile_id = ?, updated_at = ?
       WHERE contact_id = ? AND profile_id IS NULL`,
      input.profileId,
      now,
      input.contactId,
    );
  }
}

export function mergeProfileEmailActivity(
  storage: EmailActivitySqlStorage,
  sourceProfileId: string,
  targetProfileId: string,
  now = new Date().toISOString(),
): void {
  storage.sql.exec(
    `UPDATE email_activity
     SET profile_id = ?, updated_at = ?
     WHERE profile_id = ?`,
    targetProfileId,
    now,
    sourceProfileId,
  );
}
