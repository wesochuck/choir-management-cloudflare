import {
  COMMUNICATION_RECIPIENTS_MAX,
  inboundEmailAliasCreateRequestSchema,
  inboundEmailAliasSchema,
  inboundEmailAliasUpdateRequestSchema,
  inboundEmailEventSchema,
  inboundEmailEventStatusSchema,
  inboundEmailRoutingTagSchema,
  type InboundEmailAlias,
  type InboundEmailAliasCreateRequest,
  type InboundEmailAliasUpdateRequest,
  type InboundEmailEvent,
  type InboundEmailEventStatus,
} from "@choir/contracts";
import {
  audienceFromInboundEmailAlias,
  buildInboundRoutingTag,
  communicationReach,
  formatInboundEmailAddress,
  resolveModuleEnabled,
} from "@choir/domain";
import type { SqlStorageValue } from "@cloudflare/workers-types";
import { z } from "zod";

import { recipientSchema } from "./communicationStore/contracts";
import { identityMatches } from "./communicationStore/shared";
import { wakeOrganizationAlarm } from "./scheduler";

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

interface AliasRow extends Record<string, SqlStorageValue> {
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

interface EventRow extends Record<string, SqlStorageValue> {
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

const ALIAS_SELECT = `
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

function mapAliasRow(row: AliasRow, baseAddress: string | null): InboundEmailAlias {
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

function mapEventRow(row: EventRow): InboundEmailEvent {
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

function recordInboundAudit(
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

function isCommunicationsModuleEnabled(storage: InboundEmailStorage): boolean {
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

export function listInboundEmailAliasesFromStore(
  storage: InboundEmailStorage,
  input: {
    readonly baseAddress: string | null;
    readonly eventId?: string | null | undefined;
    readonly organizationId: string;
  },
): {
  readonly aliases: readonly InboundEmailAlias[];
  readonly recentEvents: readonly InboundEmailEvent[];
} {
  if (!identityMatches(storage, input.organizationId)) {
    throw new Error("organization_not_found");
  }
  const rows = input.eventId
    ? storage.sql
        .exec<AliasRow>(
          `${ALIAS_SELECT} WHERE a.event_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT ${String(INBOUND_MAX_ALIASES_PER_ORG)}`,
          input.eventId,
        )
        .toArray()
    : storage.sql
        .exec<AliasRow>(
          `${ALIAS_SELECT} ORDER BY a.enabled DESC, a.updated_at DESC, a.id DESC LIMIT ${String(INBOUND_MAX_ALIASES_PER_ORG)}`,
        )
        .toArray();

  const recentEventRows = storage.sql
    .exec<EventRow>(
      `SELECT id, alias_id AS aliasId, alias_label AS aliasLabel, routing_tag AS routingTag,
              sender_email AS senderEmail, sender_name AS senderName, subject, status,
              rejection_reason AS rejectionReason, message_id AS messageId,
              recipient_count AS recipientCount, attachment_count AS attachmentCount,
              received_at AS receivedAt
       FROM inbound_email_events
       ORDER BY received_at DESC, id DESC
       LIMIT 25`,
    )
    .toArray();

  return {
    aliases: rows.map((row) => mapAliasRow(row, input.baseAddress)),
    recentEvents: recentEventRows.map(mapEventRow),
  };
}

function validateAliasTargetOnCreate(
  storage: InboundEmailStorage,
  req: InboundEmailAliasCreateRequest,
): { readonly code: string; readonly ok: false; readonly status: 404 | 409 } | null {
  if (req.kind === "event_rsvp" && req.eventId) {
    const event = storage.sql
      .exec<{ readonly isArchived: number; readonly isCanceled: number }>(
        "SELECT is_archived AS isArchived, is_canceled AS isCanceled FROM events WHERE id = ? LIMIT 1",
        req.eventId,
      )
      .toArray()
      .at(0);
    if (!event) {
      return { code: "event_not_found", ok: false, status: 404 };
    }
    if (event.isArchived === 1 || event.isCanceled === 1) {
      return { code: "event_unavailable", ok: false, status: 409 };
    }
  }
  if (req.kind === "contact_list" && req.contactListId) {
    const list = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM contact_lists WHERE id = ? LIMIT 1",
        req.contactListId,
      )
      .toArray()
      .at(0);
    if (!list) {
      return { code: "contact_list_not_found", ok: false, status: 404 };
    }
  }
  return null;
}

function validateContactListOnUpdate(
  storage: InboundEmailStorage,
  existing: AliasRow,
  req: InboundEmailAliasUpdateRequest,
):
  | { readonly nextContactListId: string | null; readonly ok: true }
  | { readonly code: string; readonly ok: false; readonly status: 400 | 404 } {
  if (
    existing.kind !== "contact_list" &&
    req.contactListId !== undefined &&
    req.contactListId !== null
  ) {
    return { code: "validation_failed", ok: false, status: 400 };
  }
  if (existing.kind !== "contact_list" || req.contactListId === undefined) {
    return { nextContactListId: existing.contactListId, ok: true };
  }
  if (req.contactListId === null) {
    return { code: "validation_failed", ok: false, status: 400 };
  }
  const list = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM contact_lists WHERE id = ? LIMIT 1",
      req.contactListId,
    )
    .toArray()
    .at(0);
  if (!list) {
    return { code: "contact_list_not_found", ok: false, status: 404 };
  }
  return { nextContactListId: req.contactListId, ok: true };
}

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

export function createInboundEmailAliasInStore(
  storage: InboundEmailStorage,
  input: {
    readonly actorUserId: string;
    readonly baseAddress: string | null;
    readonly organizationId: string;
    readonly organizationSlug?: string | null | undefined;
    readonly request: InboundEmailAliasCreateRequest;
    readonly requestId: string;
    readonly routingTag?: string | undefined;
  },
):
  | { readonly alias: InboundEmailAlias; readonly ok: true }
  | { readonly code: string; readonly ok: false; readonly status: 400 | 404 | 409 } {
  if (!identityMatches(storage, input.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const parsed = inboundEmailAliasCreateRequestSchema.safeParse(input.request);
  if (!parsed.success) {
    return { code: "validation_failed", ok: false, status: 400 };
  }
  const req = parsed.data;
  const now = new Date().toISOString();
  const aliasId = crypto.randomUUID();
  const routingTag = input.routingTag
    ? inboundEmailRoutingTagSchema.parse(input.routingTag)
    : buildInboundRoutingTag(req.label, undefined, input.organizationSlug);

  return storage.transactionSync(() => {
    const countRow = storage.sql
      .exec<{ readonly count: number }>("SELECT COUNT(*) AS count FROM inbound_email_aliases")
      .toArray()
      .at(0);
    if ((countRow?.count ?? 0) >= INBOUND_MAX_ALIASES_PER_ORG) {
      return { code: "inbound_alias_limit_reached", ok: false, status: 409 } as const;
    }

    const targetError = validateAliasTargetOnCreate(storage, req);
    if (targetError) return targetError;

    storage.sql.exec(
      `INSERT INTO inbound_email_aliases
        (id, label, routing_tag, kind, event_id, contact_list_id, rsvp_filter,
         global_statuses_json, voice_parts_json, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      aliasId,
      req.label,
      routingTag,
      req.kind,
      req.kind === "event_rsvp" ? req.eventId : null,
      req.kind === "contact_list" ? req.contactListId : null,
      req.kind === "event_rsvp" ? req.rsvpFilter : "All",
      JSON.stringify(req.globalStatuses),
      JSON.stringify(req.voiceParts),
      req.enabled ? 1 : 0,
      input.actorUserId,
      now,
      now,
    );

    recordInboundAudit(storage, {
      action: "inbound_email_alias.created",
      actorUserId: input.actorUserId,
      changeSummary: {
        contactListId: req.contactListId,
        enabled: req.enabled,
        eventId: req.eventId,
        kind: req.kind,
        label: req.label,
        routingTag,
        rsvpFilter: req.rsvpFilter,
      },
      now,
      requestId: input.requestId,
      targetId: aliasId,
    });

    const row = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, aliasId)
      .toArray()
      .at(0);
    if (!row) throw new Error("Created inbound email alias could not be read.");
    return { alias: mapAliasRow(row, input.baseAddress), ok: true } as const;
  });
}

export function updateInboundEmailAliasInStore(
  storage: InboundEmailStorage,
  input: {
    readonly actorUserId: string;
    readonly aliasId: string;
    readonly baseAddress: string | null;
    readonly organizationId: string;
    readonly request: InboundEmailAliasUpdateRequest;
    readonly requestId: string;
  },
):
  | { readonly alias: InboundEmailAlias; readonly ok: true }
  | { readonly code: string; readonly ok: false; readonly status: 400 | 404 } {
  if (!identityMatches(storage, input.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const parsed = inboundEmailAliasUpdateRequestSchema.safeParse(input.request);
  if (!parsed.success) {
    return { code: "validation_failed", ok: false, status: 400 };
  }
  const req = parsed.data;
  const now = new Date().toISOString();

  return storage.transactionSync(() => {
    const existing = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
      .toArray()
      .at(0);
    if (!existing) {
      return { code: "inbound_alias_not_found", ok: false, status: 404 } as const;
    }
    if (existing.kind !== "event_rsvp" && req.rsvpFilter && req.rsvpFilter !== "All") {
      return { code: "validation_failed", ok: false, status: 400 } as const;
    }
    const listCheck = validateContactListOnUpdate(storage, existing, req);
    if (!listCheck.ok) return listCheck;
    const { nextContactListId } = listCheck;

    const nextLabel = req.label ?? existing.label;
    const nextEnabled = req.enabled !== undefined ? (req.enabled ? 1 : 0) : existing.enabled;
    const nextRsvp =
      existing.kind === "event_rsvp" ? (req.rsvpFilter ?? existing.rsvpFilter) : "All";
    const nextStatuses = req.globalStatuses
      ? JSON.stringify(req.globalStatuses)
      : existing.globalStatusesJson;
    const nextVoiceParts = req.voiceParts
      ? JSON.stringify(req.voiceParts)
      : existing.voicePartsJson;

    storage.sql.exec(
      `UPDATE inbound_email_aliases
       SET label = ?, enabled = ?, contact_list_id = ?, rsvp_filter = ?,
           global_statuses_json = ?, voice_parts_json = ?, updated_at = ?
       WHERE id = ?`,
      nextLabel,
      nextEnabled,
      nextContactListId,
      nextRsvp,
      nextStatuses,
      nextVoiceParts,
      now,
      input.aliasId,
    );

    recordInboundAudit(storage, {
      action: "inbound_email_alias.updated",
      actorUserId: input.actorUserId,
      changeSummary: {
        enabled: nextEnabled === 1,
        label: nextLabel,
        rsvpFilter: nextRsvp,
      },
      now,
      requestId: input.requestId,
      targetId: input.aliasId,
    });

    const updated = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
      .toArray()
      .at(0);
    if (!updated) throw new Error("Updated inbound email alias could not be read.");
    return { alias: mapAliasRow(updated, input.baseAddress), ok: true } as const;
  });
}

export function rotateInboundEmailAliasInStore(
  storage: InboundEmailStorage,
  input: {
    readonly actorUserId: string;
    readonly aliasId: string;
    readonly baseAddress: string | null;
    readonly nextRoutingTag?: string | undefined;
    readonly organizationId: string;
    readonly organizationSlug?: string | null | undefined;
    readonly requestId: string;
  },
):
  | { readonly alias: InboundEmailAlias; readonly ok: true; readonly previousRoutingTag: string }
  | { readonly code: string; readonly ok: false; readonly status: 404 } {
  if (!identityMatches(storage, input.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const now = new Date().toISOString();

  return storage.transactionSync(() => {
    const existing = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
      .toArray()
      .at(0);
    if (!existing) {
      return { code: "inbound_alias_not_found", ok: false, status: 404 } as const;
    }

    const nextTag = input.nextRoutingTag
      ? inboundEmailRoutingTagSchema.parse(input.nextRoutingTag)
      : buildInboundRoutingTag(existing.label, undefined, input.organizationSlug);

    storage.sql.exec(
      "UPDATE inbound_email_aliases SET routing_tag = ?, updated_at = ? WHERE id = ?",
      nextTag,
      now,
      input.aliasId,
    );

    recordInboundAudit(storage, {
      action: "inbound_email_alias.rotated",
      actorUserId: input.actorUserId,
      changeSummary: {
        label: existing.label,
        newRoutingTag: nextTag,
        previousRoutingTag: existing.routingTag,
      },
      now,
      requestId: input.requestId,
      targetId: input.aliasId,
    });

    const updated = storage.sql
      .exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ? LIMIT 1`, input.aliasId)
      .toArray()
      .at(0);
    if (!updated) throw new Error("Rotated inbound email alias could not be read.");
    return {
      alias: mapAliasRow(updated, input.baseAddress),
      ok: true,
      previousRoutingTag: existing.routingTag,
    } as const;
  });
}

export function deleteInboundEmailAliasInStore(
  storage: InboundEmailStorage,
  input: {
    readonly actorUserId: string;
    readonly aliasId: string;
    readonly organizationId: string;
    readonly requestId: string;
  },
):
  | { readonly ok: true; readonly routingTag: string }
  | { readonly code: string; readonly ok: false; readonly status: 404 } {
  if (!identityMatches(storage, input.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const now = new Date().toISOString();

  return storage.transactionSync(() => {
    const existing = storage.sql
      .exec<{ readonly id: string; readonly label: string; readonly routingTag: string }>(
        "SELECT id, label, routing_tag AS routingTag FROM inbound_email_aliases WHERE id = ? LIMIT 1",
        input.aliasId,
      )
      .toArray()
      .at(0);
    if (!existing) {
      return { code: "inbound_alias_not_found", ok: false, status: 404 } as const;
    }

    storage.sql.exec("DELETE FROM inbound_email_aliases WHERE id = ?", input.aliasId);
    recordInboundAudit(storage, {
      action: "inbound_email_alias.deleted",
      actorUserId: input.actorUserId,
      changeSummary: { label: existing.label, routingTag: existing.routingTag },
      now,
      requestId: input.requestId,
      targetId: input.aliasId,
    });
    return { ok: true, routingTag: existing.routingTag } as const;
  });
}

export type EvaluateInboundIntakeResult =
  | { readonly decision: "duplicate" }
  | { readonly alias: InboundEmailAlias; readonly decision: "allow" }
  | {
      readonly alias: InboundEmailAlias | null;
      readonly decision: "reject";
      readonly reason: string;
      readonly status: Exclude<InboundEmailEventStatus, "queued">;
    };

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
