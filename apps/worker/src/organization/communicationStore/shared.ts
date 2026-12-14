import {
  communicationInboundRelaySummarySchema,
  communicationMessageSchema,
  communicationRecipientSubjectFromLegacy,
  communicationRecipientSubjectSchema,
  organizationRosterConfigurationRequestSchema,
  type CommunicationRecipientSubject,
} from "@choir/contracts";

import {
  messageColumns,
  type CommunicationAudienceStorage,
  type ConfigurationRow,
  type IdentityRow,
  type MessageRow,
} from "./contracts";
import {
  filterUpcomingPerformances,
  formatClockTime12Hour,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  formatCommunicationSetList,
  resolveCommunicationSetList,
  ticketSalesPath,
  type UpcomingPerformanceListItem,
} from "@choir/domain";

export function identityMatches(
  storage: CommunicationAudienceStorage,
  organizationId: string,
): boolean {
  return (
    storage.sql
      .exec<IdentityRow>(
        "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
      )
      .toArray()
      .at(0)?.organizationId === organizationId
  );
}

export function eventPromotionIsEligible(
  storage: DurableObjectStorage,
  eventId: string,
  now: string,
): boolean {
  return (
    storage.sql
      .exec<{ readonly id: string }>(
        `SELECT id FROM events
         WHERE id = ? AND type = 'Performance' AND is_archived = 0 AND is_canceled = 0
           AND publish_on_website = 1 AND is_ticketing_enabled = 1 AND starts_at > ?
         LIMIT 1`,
        eventId,
        now,
      )
      .toArray().length === 1
  );
}

function parseInboundRelaySummary(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const parsed = communicationInboundRelaySummarySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function parseMessage(row: MessageRow) {
  return communicationMessageSchema.parse({
    ...row,
    audience: JSON.parse(row.audienceJson) as unknown,
    eventPromotion: row.eventPromotionJson ? (JSON.parse(row.eventPromotionJson) as unknown) : null,
    inboundRelay: parseInboundRelaySummary(row.inboundRelayJson),
    reach: JSON.parse(row.reachJson) as unknown,
    status: row.canceledAt ? "Canceled" : row.status,
  });
}

export function parseDeliverySubject(
  value: unknown,
  profileId: string,
): CommunicationRecipientSubject {
  if (typeof value === "string" && value !== "") {
    try {
      const parsed = communicationRecipientSubjectSchema.safeParse(JSON.parse(value));
      if (parsed.success) return parsed.data;
    } catch {
      // Preserve the carrier fallback for malformed stored JSON.
    }
  }
  return communicationRecipientSubjectFromLegacy(profileId);
}

export function readMessage(storage: DurableObjectStorage, messageId: string) {
  const row = storage.sql
    .exec<MessageRow>(
      `SELECT ${messageColumns} FROM communication_messages WHERE id = ? LIMIT 1`,
      messageId,
    )
    .toArray()
    .at(0);
  return row ? parseMessage(row) : null;
}

function parseSetListItems(
  value: string | null,
): readonly { readonly title?: unknown; readonly type?: unknown }[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is { readonly title?: unknown; readonly type?: unknown } =>
        typeof item === "object" && item !== null,
    );
  } catch {
    return [];
  }
}

function toUpcomingSetList(
  value: string | null,
): readonly { readonly title: string; readonly type?: string }[] {
  const items: { readonly title: string; readonly type?: string }[] = [];
  for (const item of parseSetListItems(value)) {
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    const type = typeof item.type === "string" ? item.type : undefined;
    items.push(type ? { title, type } : { title });
  }
  return items;
}

export function queryUpcomingPerformancesForCommunication(
  storage: DurableObjectStorage,
  includeUnpublished: boolean,
  nowMs = Date.now(),
): {
  readonly includeInternalNotes: boolean;
  readonly performances: readonly UpcomingPerformanceListItem[];
  readonly timezone: string;
} {
  const timezone = storage.sql
    .exec<{ readonly timezone: string }>("SELECT timezone FROM organization_metadata LIMIT 1")
    .one().timezone;
  const searchFloorIso = new Date(nowMs - 60_000).toISOString();
  const visibilityFilter = includeUnpublished
    ? ""
    : "AND (e.publish_on_website = 1 OR e.is_ticketing_enabled = 1)";
  const practiceSelect = includeUnpublished
    ? `e.set_list_json AS setListJson,
         e.set_list_approved AS setListApproved,
         CASE WHEN e.set_list_approved = 1 AND EXISTS (
           SELECT 1 FROM json_each(e.set_list_json) setItem
           JOIN music_pieces piece ON piece.id = json_extract(setItem.value, '$.pieceId')
             OR piece.parent_id = json_extract(setItem.value, '$.pieceId')
           WHERE EXISTS (SELECT 1 FROM json_each(piece.track_file_ids_json))
         ) THEN 1 ELSE 0 END AS hasPracticeTracks`
    : `NULL AS setListJson,
         0 AS setListApproved,
         0 AS hasPracticeTracks`;
  const rows = storage.sql
    .exec<{
      readonly callTime: string;
      readonly details: string;
      readonly doorsOpenTime: string;
      readonly hasPracticeTracks: number;
      readonly id: string;
      readonly isTicketingEnabled: number;
      readonly location: string;
      readonly publicDetails: string;
      readonly publishOnWebsite: number;
      readonly rsvpDeadlineDate: string | null;
      readonly setListApproved: number;
      readonly setListJson: string | null;
      readonly startsAt: string;
      readonly ticketSlug: string | null;
      readonly title: string;
      readonly venueAddress: string;
      readonly venueName: string;
    }>(
      `SELECT e.id, e.title, e.starts_at AS startsAt, e.location,
         COALESCE(e.call_time, '') AS callTime,
         COALESCE(e.doors_open_time, '') AS doorsOpenTime,
         COALESCE(e.details, '') AS details,
         COALESCE(e.public_details, '') AS publicDetails,
         e.rsvp_deadline_date AS rsvpDeadlineDate,
         e.publish_on_website AS publishOnWebsite,
         e.is_ticketing_enabled AS isTicketingEnabled,
         COALESCE(v.name, '') AS venueName,
         COALESCE(v.address, '') AS venueAddress,
         ${practiceSelect},
         (SELECT slug FROM ticket_url_names WHERE kind = 'performance' AND resource_id = e.id) AS ticketSlug
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.is_archived = 0
         AND e.is_canceled = 0
         AND e.starts_at >= ?
         AND e.type = 'Performance'
         ${visibilityFilter}
       ORDER BY e.starts_at ASC, e.title ASC, e.id ASC
       LIMIT 200`,
      searchFloorIso,
    )
    .toArray();

  const performances = filterUpcomingPerformances(
    rows.map((row): UpcomingPerformanceListItem => ({
      callTime: includeUnpublished ? row.callTime : "",
      details: includeUnpublished ? row.details : "",
      doorsOpenTime: row.doorsOpenTime,
      hasPracticeTracks: includeUnpublished && row.hasPracticeTracks === 1,
      id: row.id,
      isArchived: false,
      isCanceled: false,
      isTicketingEnabled: row.isTicketingEnabled === 1,
      location: row.location,
      publicDetails: row.publicDetails,
      publishOnWebsite: row.publishOnWebsite === 1,
      rsvpDeadlineDate: includeUnpublished ? row.rsvpDeadlineDate : null,
      setList:
        includeUnpublished && row.setListApproved === 1 ? toUpcomingSetList(row.setListJson) : [],
      setListApproved: includeUnpublished && row.setListApproved === 1,
      startsAt: row.startsAt,
      ticketSlug: row.ticketSlug,
      title: row.title,
      type: "Performance",
      venueAddress: row.venueAddress,
      venueName: row.venueName,
    })),
    { includeUnpublished, nowMs },
  );

  return { includeInternalNotes: includeUnpublished, performances, timezone };
}

export function eventCommunicationContext(
  storage: DurableObjectStorage,
  eventId: string | null,
  includeCanceled = false,
) {
  if (!eventId) return null;
  const canceledFilter = includeCanceled ? "" : "AND e.is_canceled = 0";
  const event = storage.sql
    .exec<{
      readonly callTime: string;
      readonly details: string;
      readonly eventDate: string;
      readonly location: string;
      readonly venueAddress: string;
      readonly venueName: string;
      readonly eventTitle: string;
      readonly eventType: string;
      readonly parentIsCanceled: number | null;
      readonly parentPerformanceId: string | null;
      readonly parentSetListApproved: number | null;
      readonly parentSetListJson: string | null;
      readonly ticketSlug: string | null;
      readonly setListApproved: number;
      readonly setListJson: string;
    }>(
      `SELECT e.title AS eventTitle, e.type AS eventType, e.starts_at AS eventDate,
        e.call_time AS callTime, e.details,
        COALESCE(e.location, '') AS location,
        COALESCE(v.name, '') AS venueName,
        COALESCE(v.address, '') AS venueAddress,
        e.parent_performance_id AS parentPerformanceId,
        e.set_list_json AS setListJson,
        e.set_list_approved AS setListApproved,
        parentEvent.set_list_json AS parentSetListJson,
        parentEvent.set_list_approved AS parentSetListApproved,
        parentEvent.is_canceled AS parentIsCanceled,
        (SELECT slug FROM ticket_url_names WHERE kind = 'performance' AND resource_id = e.id) AS ticketSlug
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN events parentEvent ON parentEvent.id = e.parent_performance_id AND parentEvent.is_archived = 0
       WHERE e.id = ? AND e.is_archived = 0 ${canceledFilter} LIMIT 1`,
      eventId,
    )
    .toArray()
    .at(0);
  if (!event) return null;
  const timezone = storage.sql
    .exec<{ readonly timezone: string }>("SELECT timezone FROM organization_metadata LIMIT 1")
    .one().timezone;
  const locationInput = {
    location: event.location,
    venueAddress: event.venueAddress,
    venueName: event.venueName,
  };
  const effectiveSetList = resolveCommunicationSetList(
    {
      parentPerformanceId: event.parentPerformanceId,
      setList: parseSetListItems(event.setListJson),
      setListApproved: event.setListApproved === 1,
      type: event.eventType,
    },
    event.parentPerformanceId && event.parentSetListJson !== null
      ? {
          isCanceled: event.parentIsCanceled === 1,
          setList: parseSetListItems(event.parentSetListJson),
          setListApproved: event.parentSetListApproved === 1,
          type: "Performance",
        }
      : null,
  );
  return {
    eventId,
    eventCallTime: formatClockTime12Hour(event.callTime),
    eventDate: formatCommunicationEventDate(event.eventDate, timezone),
    eventDetails: event.details,
    eventLocation: formatCommunicationEventLocation(locationInput),
    eventLocationText: formatCommunicationEventLocation(locationInput, { includeMapLink: false }),
    eventTitle: event.eventTitle,
    eventType: event.eventType,
    eventTicketPath: ticketSalesPath({ id: eventId, ticketSlug: event.ticketSlug }),
    setlist: formatCommunicationSetList(effectiveSetList),
  };
}

export function audit(
  storage: DurableObjectStorage,
  actorUserId: string,
  requestId: string,
  action: string,
  targetId: string,
  summary: unknown,
  occurredAt: string,
  targetType = "communication_message",
  actorType: "organization_member" | "organization_system" = "organization_member",
): void {
  storage.sql.exec(
    `INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id,
      request_id, change_summary, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    `communication:${action}:${requestId}`,
    actorType,
    actorUserId,
    action,
    targetType,
    targetId,
    requestId,
    JSON.stringify(summary),
    occurredAt,
  );
}

export function allowedVoiceParts(
  storage: CommunicationAudienceStorage,
  requested: readonly string[],
): Set<string> | null {
  if (requested.length === 0) return null;
  const row = storage.sql
    .exec<ConfigurationRow>(
      "SELECT roster_configuration_json AS rosterConfigurationJson FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  const configuration = organizationRosterConfigurationRequestSchema.parse(
    JSON.parse(row?.rosterConfigurationJson ?? "null") as unknown,
  );
  const sections = new Map(configuration.sections.map((section) => [section.code, section]));
  const result = new Set<string>();
  for (const token of requested) {
    if (sections.has(token)) {
      for (const part of configuration.voiceParts) {
        if (part.sectionCode === token) result.add(part.label);
      }
    } else {
      result.add(token);
    }
  }
  return result;
}

export function trackOnlyVoiceParts(storage: CommunicationAudienceStorage): Set<string> {
  const row = storage.sql
    .exec<ConfigurationRow>(
      "SELECT roster_configuration_json AS rosterConfigurationJson FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  const configuration = organizationRosterConfigurationRequestSchema.parse(
    JSON.parse(row?.rosterConfigurationJson ?? "null") as unknown,
  );
  const trackOnlySections = new Set(
    configuration.sections.filter(({ trackOnly }) => trackOnly).map(({ code }) => code),
  );
  return new Set(
    configuration.voiceParts
      .filter(({ sectionCode }) => trackOnlySections.has(sectionCode))
      .map(({ label }) => label),
  );
}
