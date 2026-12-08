import {
  CommunicationRenderLimitError,
  DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT,
  formatClockTime12Hour,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  renderCommunicationTemplate,
} from "@choir/domain";

export interface DeliverySubjectSqlStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: unknown[]
    ): {
      toArray(): T[];
    };
  };
}

export const COMMUNICATION_MESSAGE_EVENT_ID_SQL = `COALESCE(
  NULLIF(json_extract(m.event_promotion_json, '$.eventId'), ''),
  NULLIF(json_extract(m.audience_json, '$.eventId'), ''),
  NULLIF(json_extract(m.automation_json, '$.eventId'), ''),
  (SELECT ecl.event_id FROM event_communication_links ecl WHERE ecl.message_id = m.id LIMIT 1)
)`;

export interface DeliverySubjectRow {
  readonly eventId: string | null;
  readonly recipientName: string | null;
  readonly renderedSubject: string | null;
  readonly subject: string | null;
}

interface OrganizationSubjectDefaults {
  readonly organizationName: string | null;
  readonly timezone: string;
}

function readOrganizationSubjectDefaults(
  storage: DeliverySubjectSqlStorage,
): OrganizationSubjectDefaults {
  const metadata = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly name: string | null;
      readonly timezone: string;
    }>("SELECT name, timezone FROM organization_metadata LIMIT 1")
    .toArray()
    .at(0);
  const timezone = metadata?.timezone ?? "UTC";
  const setupName = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly organizationName: string }>(
      "SELECT organization_name AS organizationName FROM setup_state LIMIT 1",
    )
    .toArray()
    .at(0)
    ?.organizationName.trim();
  if (setupName && setupName.length > 0) {
    return { organizationName: setupName, timezone };
  }
  const fromName = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly fromName: string | null }>(
      "SELECT from_name AS fromName FROM organization_email_settings LIMIT 1",
    )
    .toArray()
    .at(0)
    ?.fromName?.trim();
  if (fromName && fromName.length > 0) {
    return { organizationName: fromName, timezone };
  }
  const metadataName = metadata?.name?.trim();
  return {
    organizationName: metadataName && metadataName.length > 0 ? metadataName : null,
    timezone,
  };
}

function readEventSubjectContext(
  storage: DeliverySubjectSqlStorage,
  eventId: string,
  timezone: string,
): Record<string, string> | null {
  const event = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly callTime: string;
      readonly details: string;
      readonly eventDate: string;
      readonly eventTitle: string;
      readonly eventType: string;
      readonly location: string;
      readonly venueAddress: string;
      readonly venueName: string;
    }>(
      `SELECT e.title AS eventTitle, e.type AS eventType, e.starts_at AS eventDate,
        e.call_time AS callTime, e.details,
        COALESCE(e.location, '') AS location,
        COALESCE(v.name, '') AS venueName,
        COALESCE(v.address, '') AS venueAddress
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.id = ?
       LIMIT 1`,
      eventId,
    )
    .toArray()
    .at(0);
  if (!event) return null;
  const eventLocation = formatCommunicationEventLocation(
    {
      location: event.location,
      venueAddress: event.venueAddress,
      venueName: event.venueName,
    },
    { includeMapLink: false },
  );
  return {
    eventCallTime: formatClockTime12Hour(event.callTime),
    eventDate: formatCommunicationEventDate(event.eventDate, timezone),
    eventDetails: event.details,
    eventLocation,
    eventTitle: event.eventTitle,
    eventType: event.eventType,
  };
}

function resolveCachedEventContext(
  storage: DeliverySubjectSqlStorage,
  cache: Map<string, Record<string, string> | null>,
  eventId: string | null,
  timezone: string,
): Record<string, string> | null {
  if (!eventId) return null;
  if (cache.has(eventId)) return cache.get(eventId) ?? null;
  const context = readEventSubjectContext(storage, eventId, timezone);
  cache.set(eventId, context);
  return context;
}

/**
 * Resolves the subject shown in per-delivery logs and timelines.
 *
 * Uses the persisted `rendered_subject` snapshot whenever available. For
 * historical deliveries sent before `rendered_subject` was stored, renders
 * placeholders from the delivery's recipient, organization, and linked event
 * (including archived or canceled events) with per-call memoization.
 */
export function createDeliverySubjectResolver(
  storage: DeliverySubjectSqlStorage,
): (row: DeliverySubjectRow) => string {
  let orgDefaults: OrganizationSubjectDefaults | null = null;
  const eventContextById = new Map<string, Record<string, string> | null>();

  return (row: DeliverySubjectRow): string => {
    const persisted = row.renderedSubject?.trim();
    if (persisted) return persisted;
    const rawSubject = row.subject?.trim();
    if (!rawSubject) return "";
    if (!rawSubject.includes("{")) return rawSubject;

    orgDefaults ??= readOrganizationSubjectDefaults(storage);
    const eventContext = resolveCachedEventContext(
      storage,
      eventContextById,
      row.eventId,
      orgDefaults.timezone,
    );
    const values: Record<string, string> = {
      ...(orgDefaults.organizationName ? { organizationName: orgDefaults.organizationName } : {}),
      ...(eventContext ?? {}),
    };
    try {
      return renderCommunicationTemplate(rawSubject, row.recipientName ?? "", values, {
        field: "subject",
      }).trim();
    } catch (error: unknown) {
      if (!(error instanceof CommunicationRenderLimitError)) throw error;
      return rawSubject.slice(0, DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT);
    }
  };
}
