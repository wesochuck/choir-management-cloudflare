import {
  inboundEmailAliasCreateRequestSchema,
  inboundEmailAliasUpdateRequestSchema,
  inboundEmailRoutingTagSchema,
  type InboundEmailAlias,
  type InboundEmailAliasCreateRequest,
  type InboundEmailAliasUpdateRequest,
  type InboundEmailEvent,
} from "@choir/contracts";
import { buildInboundRoutingTag } from "@choir/domain";

import { identityMatches } from "../communicationStore/shared";
import {
  ALIAS_SELECT,
  INBOUND_MAX_ALIASES_PER_ORG,
  mapAliasRow,
  mapEventRow,
  recordInboundAudit,
  type AliasRow,
  type EventRow,
  type InboundEmailStorage,
} from "./shared";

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
