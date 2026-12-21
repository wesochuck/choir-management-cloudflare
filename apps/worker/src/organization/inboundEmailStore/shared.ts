import {
  inboundEmailAliasSchema,
  inboundEmailEventSchema,
  type InboundEmailAlias,
  type InboundEmailEvent,
  type InboundEmailEventStatus,
} from "@choir/contracts";
import { formatInboundEmailAddress, resolveModuleEnabled } from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import { z } from "zod";

export const INBOUND_HOURLY_RATE_LIMIT = 10;
export const INBOUND_DAILY_RATE_LIMIT = 30;
export const INBOUND_MAX_ALIASES_PER_ORG = 200;
export const INBOUND_ATTACHMENT_RETENTION_DAYS = 7;

export interface InboundEmailStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ): { readonly toArray: () => T[] };
  };
  transactionSync<T>(fn: () => T): T;
}

export const inboundRelayStoredMetadataSchema = z.object({
  aliasId: z.uuid().nullable(),
  aliasLabel: z.string().max(120),
  attachmentCount: z.number().int().nonnegative().default(0),
  hasAttachments: z.boolean().default(false),
  replyToEmail: z.email().max(320),
  replyToName: z.string().max(200),
  sanitizedHtml: z.string().max(120_000).nullable().default(null),
  senderEmail: z.string().max(320),
  senderName: z.string().max(200),
  sourceMessageId: z.string().max(512).nullable().default(null),
});

export type InboundRelayStoredMetadata = z.infer<typeof inboundRelayStoredMetadataSchema>;

export interface AliasRow extends Record<string, SqlStorageValue> {
  readonly contactListId: string | null;
  readonly contactListName: string | null;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly enabled: number;
  readonly eventArchived: number | null;
  readonly eventCanceled: number | null;
  readonly eventId: string | null;
  readonly eventStartsAt: string | null;
  readonly eventTitle: string | null;
  readonly eventType: "Performance" | "Rehearsal" | "Other" | null;
  readonly globalStatusesJson: string;
  readonly id: string;
  readonly kind: "event_rsvp" | "roster_group" | "contact_list";
  readonly label: string;
  readonly lastUsedAt: string | null;
  readonly routingTag: string;
  readonly rsvpFilter: "All" | "Yes" | "No" | "Pending";
  readonly updatedAt: string;
  readonly voicePartsJson: string;
}

export interface EventRow extends Record<string, SqlStorageValue> {
  readonly aliasId: string | null;
  readonly aliasLabel: string;
  readonly attachmentCount: number;
  readonly id: string;
  readonly messageId: string | null;
  readonly receivedAt: string;
  readonly recipientCount: number;
  readonly rejectionReason: string;
  readonly routingTag: string;
  readonly senderEmail: string;
  readonly senderName: string;
  readonly status: InboundEmailEventStatus;
  readonly subject: string;
}

export const ALIAS_SELECT = `
  SELECT a.id, a.label, a.routing_tag AS routingTag, a.kind,
         a.event_id AS eventId, a.contact_list_id AS contactListId,
         a.rsvp_filter AS rsvpFilter,
         a.global_statuses_json AS globalStatusesJson,
         a.voice_parts_json AS voicePartsJson,
         a.enabled, a.created_by AS createdBy,
         a.created_at AS createdAt, a.updated_at AS updatedAt,
         a.last_used_at AS lastUsedAt,
         e.title AS eventTitle, e.type AS eventType, e.starts_at AS eventStartsAt,
         e.is_archived AS eventArchived, e.is_canceled AS eventCanceled,
         cl.name AS contactListName
  FROM inbound_email_aliases a
  LEFT JOIN events e ON e.id = a.event_id
  LEFT JOIN contact_lists cl ON cl.id = a.contact_list_id
`;

function parseStringArray(json: string, fallback: readonly string[]): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [...fallback];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [...fallback];
  }
}

export function mapAliasRow(row: AliasRow, baseAddress: string | null): InboundEmailAlias {
  const globalStatuses = parseStringArray(row.globalStatusesJson, ["Active"]).filter(
    (status): status is "Active" | "Idle" | "Inactive" =>
      status === "Active" || status === "Idle" || status === "Inactive",
  );
  const voiceParts = parseStringArray(row.voicePartsJson, []);
  const eventUnavailable =
    row.kind === "event_rsvp" &&
    (row.eventId === null ||
      row.eventTitle === null ||
      row.eventArchived === 1 ||
      row.eventCanceled === 1);
  const contactListUnavailable =
    row.kind === "contact_list" && (row.contactListId === null || row.contactListName === null);

  return inboundEmailAliasSchema.parse({
    contactListId: row.contactListId,
    contactListName: row.contactListName,
    contactListUnavailable,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    emailAddress: formatInboundEmailAddress(baseAddress, row.routingTag),
    enabled: row.enabled === 1,
    eventId: row.eventId,
    eventStartsAt: row.eventStartsAt,
    eventTitle: row.eventTitle,
    eventType: row.eventType,
    eventUnavailable,
    globalStatuses: globalStatuses.length > 0 ? globalStatuses : ["Active"],
    id: row.id,
    kind: row.kind,
    label: row.label,
    lastUsedAt: row.lastUsedAt,
    routingTag: row.routingTag,
    rsvpFilter: row.rsvpFilter,
    updatedAt: row.updatedAt,
    voiceParts,
  });
}

export function mapEventRow(row: EventRow): InboundEmailEvent {
  return inboundEmailEventSchema.parse({
    aliasId: row.aliasId,
    aliasLabel: row.aliasLabel,
    attachmentCount: row.attachmentCount,
    id: row.id,
    messageId: row.messageId,
    receivedAt: row.receivedAt,
    recipientCount: row.recipientCount,
    rejectionReason: row.rejectionReason,
    routingTag: row.routingTag,
    senderEmail: row.senderEmail,
    senderName: row.senderName,
    status: row.status,
    subject: row.subject,
  });
}

export function recordInboundAudit(
  storage: InboundEmailStorage,
  input: {
    readonly action: string;
    readonly actorType?: "organization_member" | "organization_system";
    readonly actorUserId: string;
    readonly changeSummary: Record<string, unknown>;
    readonly now: string;
    readonly requestId: string;
    readonly targetId: string;
  },
): void {
  storage.sql.exec(
    `INSERT INTO audit_events
      (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at)
     VALUES (?, ?, ?, ?, 'inbound_email_alias', ?, ?, ?, ?)`,
    crypto.randomUUID(),
    input.actorType ?? "organization_member",
    input.actorUserId,
    input.action,
    input.targetId,
    input.requestId,
    JSON.stringify(input.changeSummary),
    input.now,
  );
}

export function isCommunicationsModuleEnabled(storage: InboundEmailStorage): boolean {
  const row = storage.sql
    .exec<{ readonly moduleConfig: string | null }>(
      "SELECT module_config AS moduleConfig FROM setup_state LIMIT 1",
    )
    .toArray()
    .at(0);
  let modules: Record<string, boolean> = {};
  if (row?.moduleConfig) {
    try {
      const parsed = z.record(z.string(), z.boolean()).safeParse(JSON.parse(row.moduleConfig));
      if (parsed.success) {
        modules = parsed.data;
      }
    } catch {
      modules = {};
    }
  }
  return resolveModuleEnabled("communications", modules);
}
