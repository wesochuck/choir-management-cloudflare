import {
  COMMUNICATION_RECIPIENTS_MAX,
  inboundEmailEventStatusSchema,
  type InboundEmailAlias,
  type InboundEmailEventStatus,
} from "@choir/contracts";
import { audienceFromInboundEmailAlias, communicationReach } from "@choir/domain";
import { z } from "zod";

import { recipientSchema } from "../communicationStore/contracts";
import { identityMatches } from "../communicationStore/shared";
import { wakeOrganizationAlarm } from "../scheduler";
import {
  ALIAS_SELECT,
  INBOUND_DAILY_RATE_LIMIT,
  INBOUND_HOURLY_RATE_LIMIT,
  isCommunicationsModuleEnabled,
  mapAliasRow,
  recordInboundAudit,
  type AliasRow,
  type InboundEmailStorage,
  type InboundRelayStoredMetadata,
} from "./shared";

export type EvaluateInboundIntakeResult =
  | { readonly decision: "duplicate" }
  | { readonly alias: InboundEmailAlias; readonly decision: "allow" }
  | {
      readonly alias: InboundEmailAlias | null;
      readonly decision: "reject";
      readonly reason: string;
      readonly status: Exclude<InboundEmailEventStatus, "queued">;
    };

function checkAliasAvailability(alias: InboundEmailAlias): EvaluateInboundIntakeResult | null {
  if (!alias.enabled) {
    return {
      alias,
      decision: "reject",
      reason: `The email-in address "${alias.label}" is currently paused.`,
      status: "rejected_alias_disabled",
    };
  }
  if (alias.kind === "event_rsvp" && alias.eventUnavailable) {
    return {
      alias,
      decision: "reject",
      reason: `The linked event for "${alias.label}" is archived, canceled, or no longer available.`,
      status: "rejected_event_unavailable",
    };
  }
  if (alias.kind === "contact_list" && alias.contactListUnavailable) {
    return {
      alias,
      decision: "reject",
      reason: `The linked contact list for "${alias.label}" no longer exists.`,
      status: "rejected_event_unavailable",
    };
  }
  return null;
}

export function evaluateInboundEmailIntakeInStore(
  storage: InboundEmailStorage,
  input: {
    readonly aliasId: string;
    readonly baseAddress: string | null;
    readonly dedupeKey: string;
    readonly now?: string | undefined;
    readonly organizationId: string;
  },
): EvaluateInboundIntakeResult {
  if (!identityMatches(storage, input.organizationId)) {
    return {
      alias: null,
      decision: "reject",
      reason: "Organization not found.",
      status: "rejected_alias_disabled",
    };
  }
  const nowIso = input.now ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const duplicate = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM inbound_email_events WHERE dedupe_key = ? LIMIT 1",
      input.dedupeKey,
    )
    .toArray()
    .at(0);
  if (duplicate) {
    return { decision: "duplicate" };
  }

  const row = storage.sql
    .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
    .toArray()
    .at(0);
  if (!row) {
    return {
      alias: null,
      decision: "reject",
      reason: "This email-in address no longer exists.",
      status: "rejected_alias_disabled",
    };
  }
  const alias = mapAliasRow(row, input.baseAddress);

  if (!isCommunicationsModuleEnabled(storage)) {
    return {
      alias,
      decision: "reject",
      reason: "The Communications module is currently disabled for this organization.",
      status: "rejected_module_disabled",
    };
  }
  const availabilityRejection = checkAliasAvailability(alias);
  if (availabilityRejection) return availabilityRejection;

  const oneHourAgo = new Date(nowMs - 60 * 60 * 1_000).toISOString();
  const oneDayAgo = new Date(nowMs - 24 * 60 * 60 * 1_000).toISOString();
  const hourlyCount =
    storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM inbound_email_events WHERE received_at >= ? AND status = 'queued'",
        oneHourAgo,
      )
      .toArray()
      .at(0)?.count ?? 0;
  if (hourlyCount >= INBOUND_HOURLY_RATE_LIMIT) {
    return {
      alias,
      decision: "reject",
      reason: `Hourly email-in limit reached (${String(INBOUND_HOURLY_RATE_LIMIT)} broadcasts per hour). Please wait and try again.`,
      status: "rejected_rate_limited",
    };
  }
  const dailyCount =
    storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM inbound_email_events WHERE received_at >= ? AND status = 'queued'",
        oneDayAgo,
      )
      .toArray()
      .at(0)?.count ?? 0;
  if (dailyCount >= INBOUND_DAILY_RATE_LIMIT) {
    return {
      alias,
      decision: "reject",
      reason: `Daily email-in limit reached (${String(INBOUND_DAILY_RATE_LIMIT)} broadcasts per 24 hours).`,
      status: "rejected_rate_limited",
    };
  }

  return { alias, decision: "allow" };
}

export function recordInboundEmailRejectionInStore(
  storage: InboundEmailStorage,
  input: {
    readonly aliasId: string | null;
    readonly aliasLabel: string;
    readonly attachmentCount: number;
    readonly dedupeKey: string;
    readonly now?: string | undefined;
    readonly organizationId: string;
    readonly rejectionReason: string;
    readonly routingTag: string;
    readonly senderEmail: string;
    readonly senderName: string;
    readonly senderUserId: string | null;
    readonly status: Exclude<InboundEmailEventStatus, "queued">;
    readonly subject: string;
  },
): { readonly eventId: string } {
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  const eventId = crypto.randomUUID();
  const now = input.now ?? new Date().toISOString();
  const parsedStatus = inboundEmailEventStatusSchema.parse(input.status);
  storage.sql.exec(
    `INSERT OR IGNORE INTO inbound_email_events
      (id, alias_id, alias_label, routing_tag, dedupe_key, sender_user_id, sender_email,
       sender_name, subject, status, rejection_reason, message_id, recipient_count,
       attachment_count, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
    eventId,
    input.aliasId,
    input.aliasLabel.slice(0, 120),
    input.routingTag.slice(0, 64),
    input.dedupeKey.slice(0, 256),
    input.senderUserId,
    input.senderEmail.slice(0, 320),
    input.senderName.slice(0, 200),
    input.subject.slice(0, 300),
    parsedStatus,
    input.rejectionReason.slice(0, 500),
    input.attachmentCount,
    now,
  );
  return { eventId };
}

const commitInboundAttachmentSchema = z.object({
  contentType: z.string().min(1).max(128),
  filename: z.string().min(1).max(255),
  id: z.uuid(),
  r2Key: z.string().min(1).max(512),
  sizeBytes: z.number().int().positive(),
});

export const commitInboundCommunicationInputSchema = z.object({
  aliasId: z.uuid(),
  aliasLabel: z.string().min(1).max(120),
  attachments: z.array(commitInboundAttachmentSchema).max(10).default([]),
  contentMarkdown: z.string().max(100_000),
  dedupeKey: z.string().min(1).max(256),
  jobId: z.uuid(),
  messageId: z.uuid(),
  now: z.iso.datetime().optional(),
  organizationId: z.string().min(1).max(128),
  recipients: z.array(recipientSchema).min(1).max(COMMUNICATION_RECIPIENTS_MAX),
  requestId: z.uuid(),
  routingTag: z.string().min(1).max(64),
  sanitizedHtml: z.string().max(120_000).nullable(),
  senderEmail: z.email().max(320),
  senderName: z.string().min(1).max(200),
  senderUserId: z.string().min(1).max(128),
  sourceMessageId: z.string().max(512).nullable(),
  subject: z.string().min(1).max(300),
});

export type CommitInboundCommunicationInput = z.infer<typeof commitInboundCommunicationInputSchema>;

function enforceInboundEmailRateLimits(storage: DurableObjectStorage, now: string): void {
  const nowMs = Date.parse(now);
  const oneHourAgo = new Date(nowMs - 60 * 60 * 1_000).toISOString();
  const oneDayAgo = new Date(nowMs - 24 * 60 * 60 * 1_000).toISOString();
  const hourlyCount =
    storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM inbound_email_events WHERE received_at >= ? AND status = 'queued'",
        oneHourAgo,
      )
      .toArray()
      .at(0)?.count ?? 0;
  if (hourlyCount >= INBOUND_HOURLY_RATE_LIMIT) {
    throw new Error("inbound_rate_limited");
  }
  const dailyCount =
    storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM inbound_email_events WHERE received_at >= ? AND status = 'queued'",
        oneDayAgo,
      )
      .toArray()
      .at(0)?.count ?? 0;
  if (dailyCount >= INBOUND_DAILY_RATE_LIMIT) {
    throw new Error("inbound_rate_limited");
  }
}

export async function commitInboundEmailCommunicationInStore(
  storage: DurableObjectStorage,
  rawInput: CommitInboundCommunicationInput,
): Promise<
  | { readonly duplicate: true; readonly messageId: string | null }
  | { readonly duplicate: false; readonly messageId: string; readonly recipientCount: number }
> {
  const input = commitInboundCommunicationInputSchema.parse(rawInput);
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  const now = input.now ?? new Date().toISOString();

  const outcome = storage.transactionSync(() => {
    const existingEvent = storage.sql
      .exec<{ readonly messageId: string | null }>(
        "SELECT message_id AS messageId FROM inbound_email_events WHERE dedupe_key = ? LIMIT 1",
        input.dedupeKey,
      )
      .toArray()
      .at(0);
    if (existingEvent) {
      return { duplicate: true as const, messageId: existingEvent.messageId };
    }

    const aliasRow = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
      .toArray()
      .at(0);
    if (!aliasRow) {
      throw new Error("inbound_alias_not_found");
    }
    const alias = mapAliasRow(aliasRow, null);
    if (!isCommunicationsModuleEnabled(storage)) {
      throw new Error("communications_module_disabled");
    }
    const availabilityRejection = checkAliasAvailability(alias);
    if (availabilityRejection?.decision === "reject") {
      throw new Error(availabilityRejection.reason);
    }
    enforceInboundEmailRateLimits(storage, now);
    const audience = audienceFromInboundEmailAlias(alias);

    const deliverable = input.recipients.filter((recipient) => recipient.email.trim().length > 0);
    const reach = communicationReach(deliverable, "Email");
    if (reach.total === 0) {
      throw new Error("communication_has_no_recipients");
    }

    const inboundRelayMetadata: InboundRelayStoredMetadata = {
      aliasId: input.aliasId,
      aliasLabel: input.aliasLabel,
      attachmentCount: input.attachments.length,
      hasAttachments: input.attachments.length > 0,
      replyToEmail: input.senderEmail,
      replyToName: input.senderName,
      sanitizedHtml: input.sanitizedHtml,
      senderEmail: input.senderEmail,
      senderName: input.senderName,
      sourceMessageId: input.sourceMessageId,
    };

    storage.sql.exec(
      `INSERT INTO communication_messages
        (id, channel, status, subject, content_markdown, audience_json, reach_json,
         event_promotion_json, created_by, created_at, updated_at, queued_at,
         dedupe_key, automation_json, queued_by_user_id, queued_by_name, inbound_relay_json)
       VALUES (?, 'Email', 'Queued', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      input.messageId,
      input.subject,
      input.contentMarkdown,
      JSON.stringify(audience),
      JSON.stringify(reach),
      input.senderUserId,
      now,
      now,
      now,
      input.dedupeKey,
      input.senderUserId,
      input.senderName,
      JSON.stringify(inboundRelayMetadata),
    );

    const seen = new Set<string>();
    let insertedDeliveries = 0;
    for (const recipient of deliverable) {
      const destination = recipient.email.trim();
      const key = destination.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const subject = recipient.subject ?? {
        kind: "profile" as const,
        profileId: recipient.profileId,
      };
      storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status,
           created_at, updated_at, unsubscribe_url, recipient_subject_json)
         VALUES (?, ?, ?, ?, 'email', ?, 'queued', ?, ?, ?, ?)`,
        crypto.randomUUID(),
        input.messageId,
        recipient.profileId,
        recipient.name,
        destination,
        now,
        now,
        recipient.unsubscribeUrl,
        JSON.stringify(subject),
      );
      insertedDeliveries += 1;
    }

    for (const attachment of input.attachments) {
      storage.sql.exec(
        `INSERT INTO communication_message_attachments
          (id, message_id, filename, content_type, size_bytes, r2_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        attachment.id,
        input.messageId,
        attachment.filename,
        attachment.contentType,
        attachment.sizeBytes,
        attachment.r2Key,
        now,
      );
    }

    storage.sql.exec(
      `INSERT INTO inbound_email_events
        (id, alias_id, alias_label, routing_tag, dedupe_key, sender_user_id, sender_email,
         sender_name, subject, status, rejection_reason, message_id, recipient_count,
         attachment_count, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', '', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      input.aliasId,
      input.aliasLabel,
      input.routingTag,
      input.dedupeKey,
      input.senderUserId,
      input.senderEmail,
      input.senderName,
      input.subject,
      input.messageId,
      insertedDeliveries,
      input.attachments.length,
      now,
    );

    storage.sql.exec(
      "UPDATE inbound_email_aliases SET last_used_at = ?, updated_at = ? WHERE id = ?",
      now,
      now,
      input.aliasId,
    );

    storage.sql.exec(
      `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
       VALUES (?, 'communication_delivery', ?, ?, ?)`,
      input.jobId,
      `communication:${input.messageId}:initial`,
      now,
      now,
    );

    recordInboundAudit(storage, {
      action: "inbound_email_alias.broadcast_queued",
      actorUserId: input.senderUserId,
      changeSummary: {
        aliasLabel: input.aliasLabel,
        attachmentCount: input.attachments.length,
        messageId: input.messageId,
        recipientCount: insertedDeliveries,
        subject: input.subject,
      },
      now,
      requestId: input.requestId,
      targetId: input.aliasId,
    });

    return {
      duplicate: false as const,
      messageId: input.messageId,
      recipientCount: insertedDeliveries,
    };
  });

  if (!outcome.duplicate) {
    await wakeOrganizationAlarm(storage);
  }
  return outcome;
}
