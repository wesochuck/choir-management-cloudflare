import { ensureTicketSlug, readTicketSlug } from "../ticketSlugs";
import {
  callTimeAfterStart,
  doorsOpenTimeAfterStart,
  eventWebsiteVisibility,
  isValidTimeZone,
  utcToZonedLocalDateTime,
} from "@choir/domain";

import { decorateEventWithRsvpDeadline } from "../statusAutomationStore";
import { type EventOperation, type ManagementRequest, type VenueOperation } from "./contracts";
import { dissolveSeriesIfBelowMinimum, propagateSeriesFieldsToSiblings } from "./performanceSeries";
import { existingRecordIds, insertAudit, recordExists } from "./shared";

function ticketConfigurationError(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
): Response | null {
  if (event.isTicketingEnabled && event.type !== "Performance") {
    return Response.json({ code: "ticketing_requires_performance" }, { status: 409 });
  }
  if (event.ticketCapacity !== null) {
    const committedQuantity = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly quantity: number }>(
        `SELECT COALESCE(SUM(quantity), 0) AS quantity FROM ticket_purchases
         WHERE event_id = ? AND status IN ('pending', 'paid')`,
        event.id,
      )
      .one().quantity;
    if (committedQuantity > event.ticketCapacity) {
      return Response.json({ code: "ticket_capacity_below_sales" }, { status: 409 });
    }
  }
  return null;
}

function isActivePerformanceReference(
  event:
    | {
        readonly isArchived: number;
        readonly isCanceled: number;
        readonly type: string;
      }
    | undefined,
): boolean {
  return event?.type === "Performance" && event.isArchived === 0 && event.isCanceled === 0;
}

function rehearsalLinkReferenceError(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
): Response | null {
  if (event.parentPerformanceId && event.type !== "Rehearsal") {
    return Response.json({ code: "parent_performance_requires_rehearsal" }, { status: 409 });
  }
  if (event.linkedSeriesId && event.type !== "Rehearsal") {
    return Response.json({ code: "linked_series_requires_rehearsal" }, { status: 409 });
  }
  if (event.parentPerformanceId && event.linkedSeriesId) {
    return Response.json({ code: "rehearsal_link_conflict" }, { status: 409 });
  }
  if (event.linkedSeriesId) {
    const series = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM performance_series WHERE id = ? LIMIT 1",
        event.linkedSeriesId,
      )
      .toArray()
      .at(0);
    if (!series) {
      return Response.json({ code: "series_not_found" }, { status: 404 });
    }
  }
  if (event.parentPerformanceId) {
    const parent = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly isArchived: number;
        readonly isCanceled: number;
        readonly type: string;
      }>(
        "SELECT type, is_archived AS isArchived, is_canceled AS isCanceled FROM events WHERE id = ? LIMIT 1",
        event.parentPerformanceId,
      )
      .toArray()
      .at(0);
    if (!isActivePerformanceReference(parent)) {
      return Response.json({ code: "parent_performance_not_found" }, { status: 404 });
    }
  }
  return null;
}

function eventReferenceError(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
): Response | null {
  const ticketError = ticketConfigurationError(storage, event);
  if (ticketError) return ticketError;
  if (!event.venueId) {
    return Response.json({ code: "venue_required" }, { status: 400 });
  }
  if (!recordExists(storage, "venues", event.venueId)) {
    return Response.json({ code: "venue_not_found" }, { status: 404 });
  }
  const linkError = rehearsalLinkReferenceError(storage, event);
  if (linkError) return linkError;
  if (event.publicGraphicFileId) {
    const graphic = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly contentType: string;
        readonly sizeBytes: number;
      }>(
        `SELECT content_type AS contentType, size_bytes AS sizeBytes
         FROM private_files WHERE id = ? AND status = 'ready' LIMIT 1`,
        event.publicGraphicFileId,
      )
      .toArray()
      .at(0);
    if (
      !graphic ||
      !["image/jpeg", "image/png", "image/webp"].includes(graphic.contentType) ||
      graphic.sizeBytes > 5 * 1024 * 1024
    ) {
      return Response.json({ code: "invalid_public_event_graphic" }, { status: 409 });
    }
  }

  const pieceIds = new Set(
    event.setList.flatMap(({ pieceId }) => (pieceId === undefined ? [] : [pieceId])),
  );
  const existingPieceIds = existingRecordIds(storage, "music_pieces", pieceIds);
  if ([...pieceIds].some((id) => !existingPieceIds.has(id))) {
    return Response.json({ code: "music_piece_not_found" }, { status: 409 });
  }

  const profileIds = new Set(
    event.setList.flatMap(({ performerCredits }) =>
      (performerCredits ?? []).flatMap((credit) =>
        credit.kind === "profile" ? [credit.profileId] : [],
      ),
    ),
  );
  const existingProfileIds = existingRecordIds(storage, "profiles", profileIds);
  return [...profileIds].some((id) => !existingProfileIds.has(id))
    ? Response.json({ code: "performer_profile_not_found" }, { status: 409 })
    : null;
}

function insertEventRow(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
  occurredAt: string,
): void {
  storage.sql.exec(
    `INSERT INTO events
      (id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
       parent_performance_id, linked_series_id, details, public_details, public_graphic_file_id,
       publish_on_website, rsvp_follow_up_lead_hours, rsvp_follow_up_mode,
       rsvp_deadline_date, exempt_from_donations_processing, exempt_from_rsvp_processing,
       advance_price_cents, day_of_price_cents, doors_open_time,
       is_ticketing_enabled, ticket_sales_open_at, ticket_capacity, set_list_json, set_list_approved,
       set_list_default_transition_seconds,
       other_event_rsvp_mode, other_event_staffing_goal, other_event_audience_json,
       is_archived, is_canceled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    event.id,
    event.title,
    event.type,
    event.startsAt,
    event.durationMinutes,
    event.callTime,
    event.location,
    event.venueId,
    event.parentPerformanceId,
    event.linkedSeriesId ?? null,
    event.details,
    event.publicDetails,
    event.publicGraphicFileId,
    event.publishOnWebsite ? 1 : 0,
    event.rsvpFollowUpLeadHours,
    event.rsvpFollowUpMode,
    event.rsvpDeadlineDate,
    event.exemptFromDonationsProcessing ? 1 : 0,
    event.exemptFromRsvpProcessing ? 1 : 0,
    event.advancePriceCents,
    event.dayOfPriceCents,
    event.doorsOpenTime,
    event.isTicketingEnabled ? 1 : 0,
    event.ticketSalesOpenAt ?? null,
    event.ticketCapacity,
    JSON.stringify(event.setList),
    event.setListApproved ? 1 : 0,
    event.setListDefaultTransitionSeconds,
    event.otherEventRsvpMode,
    event.otherEventStaffingGoal,
    JSON.stringify(event.otherEventAudience),
    occurredAt,
    occurredAt,
  );
}

function suppressRemindersIfRescheduled(
  storage: DurableObjectStorage,
  eventId: string,
  existingStartsAt: string | undefined,
  nextStartsAt: string,
  occurredAt: string,
): void {
  if (existingStartsAt === undefined || existingStartsAt === nextStartsAt) return;
  storage.sql.exec(
    `UPDATE ticket_notifications
     SET status = 'suppressed', failure_detail = 'Performance rescheduled', updated_at = ?
     WHERE event_id = ? AND kind = 'reminder' AND status = 'queued'`,
    occurredAt,
    eventId,
  );
}

function updateEventRow(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
  occurredAt: string,
): void {
  const existingEvent = storage.sql
    .exec<{ readonly seriesId: string | null; readonly startsAt: string }>(
      "SELECT series_id AS seriesId, starts_at AS startsAt FROM events WHERE id = ? LIMIT 1",
      event.id,
    )
    .toArray()
    .at(0);
  suppressRemindersIfRescheduled(
    storage,
    event.id,
    existingEvent?.startsAt,
    event.startsAt,
    occurredAt,
  );
  const detachFromSeries = Boolean(existingEvent?.seriesId && event.type !== "Performance");
  storage.sql.exec(
    `UPDATE events SET title = ?, type = ?, starts_at = ?, duration_minutes = ?,
       call_time = ?, location = ?, venue_id = ?, parent_performance_id = ?,
       linked_series_id = ?, details = ?,
       public_details = ?, public_graphic_file_id = ?, publish_on_website = ?,
       rsvp_follow_up_lead_hours = ?, rsvp_follow_up_mode = ?,
       rsvp_deadline_date = ?, exempt_from_donations_processing = ?,
       exempt_from_rsvp_processing = ?,
       advance_price_cents = ?, day_of_price_cents = ?, doors_open_time = ?,
       is_ticketing_enabled = ?, ticket_sales_open_at = ?, ticket_capacity = ?, set_list_json = ?,
       set_list_approved = ?, set_list_default_transition_seconds = ?,
       other_event_rsvp_mode = ?, other_event_staffing_goal = ?, other_event_audience_json = ?,
       updated_at = ?${detachFromSeries ? ", series_id = NULL" : ""}
     WHERE id = ?`,
    event.title,
    event.type,
    event.startsAt,
    event.durationMinutes,
    event.callTime,
    event.location,
    event.venueId,
    event.parentPerformanceId,
    event.linkedSeriesId ?? null,
    event.details,
    event.publicDetails,
    event.publicGraphicFileId,
    event.publishOnWebsite ? 1 : 0,
    event.rsvpFollowUpLeadHours,
    event.rsvpFollowUpMode,
    event.rsvpDeadlineDate,
    event.exemptFromDonationsProcessing ? 1 : 0,
    event.exemptFromRsvpProcessing ? 1 : 0,
    event.advancePriceCents,
    event.dayOfPriceCents,
    event.doorsOpenTime,
    event.isTicketingEnabled ? 1 : 0,
    event.ticketSalesOpenAt ?? null,
    event.ticketCapacity,
    JSON.stringify(event.setList),
    event.setListApproved ? 1 : 0,
    event.setListDefaultTransitionSeconds,
    event.otherEventRsvpMode,
    event.otherEventStaffingGoal,
    JSON.stringify(event.otherEventAudience),
    occurredAt,
    event.id,
  );
  if (detachFromSeries && existingEvent?.seriesId) {
    dissolveSeriesIfBelowMinimum(storage, existingEvent.seriesId, occurredAt);
  }
}

function eventForWrite(storage: DurableObjectStorage, operation: EventOperation) {
  const event = { ...operation.event, publishOnWebsite: eventWebsiteVisibility(operation.event) };
  // Older clients omit the opening when updating unrelated fields. Only explicit null clears it.
  if (
    operation.action === "update_event" &&
    event.isTicketingEnabled &&
    event.ticketSalesOpenAt === undefined
  ) {
    event.ticketSalesOpenAt =
      storage.sql
        .exec<{ opening: string | null }>(
          "SELECT ticket_sales_open_at AS opening FROM events WHERE id = ?",
          event.id,
        )
        .toArray()[0]?.opening ?? null;
  }
  return event;
}

function validateSeriesSiblingCallTimes(
  storage: DurableObjectStorage,
  event: EventOperation["event"],
  operation: EventOperation,
  timezone: string,
): Response | null {
  if (
    operation.action !== "update_event" ||
    !event.callTime ||
    !operation.applyToSeriesFields?.includes("callTime")
  ) {
    return null;
  }
  const sourceSeries = storage.sql
    .exec<{ readonly seriesId: string | null }>(
      "SELECT series_id AS seriesId FROM events WHERE id = ? LIMIT 1",
      event.id,
    )
    .toArray()
    .at(0)?.seriesId;
  if (!sourceSeries) return null;
  const siblings = storage.sql
    .exec<{ readonly startsAt: string }>(
      `SELECT starts_at AS startsAt FROM events
       WHERE series_id = ? AND id <> ? AND is_archived = 0 AND is_canceled = 0`,
      sourceSeries,
      event.id,
    )
    .toArray();
  for (const sibling of siblings) {
    const siblingLocalStart = utcToZonedLocalDateTime(sibling.startsAt, timezone) ?? "";
    if (callTimeAfterStart(event.callTime, siblingLocalStart)) {
      return Response.json({ code: "call_time_after_start" }, { status: 400 });
    }
  }
  return null;
}

export function writeEvent(
  storage: DurableObjectStorage,
  operation: EventOperation,
  occurredAt: string,
): Response {
  const event = eventForWrite(storage, operation);
  if (
    event.ticketSalesOpenAt &&
    Date.parse(event.ticketSalesOpenAt) >= Date.parse(event.startsAt)
  ) {
    return Response.json({ code: "invalid_ticket_opening" }, { status: 400 });
  }
  const referenceError = eventReferenceError(storage, event);
  if (referenceError) return referenceError;
  if (
    operation.action === "update_event" &&
    storage.sql
      .exec("SELECT 1 FROM events WHERE id = ? AND is_archived = 0 LIMIT 1", event.id)
      .toArray().length !== 1
  ) {
    return Response.json({ code: "event_not_found" }, { status: 404 });
  }
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const localStart = utcToZonedLocalDateTime(event.startsAt, timezone) ?? "";
  if (event.callTime && callTimeAfterStart(event.callTime, localStart)) {
    return Response.json({ code: "call_time_after_start" }, { status: 400 });
  }
  const seriesCallTimeError = validateSeriesSiblingCallTimes(storage, event, operation, timezone);
  if (seriesCallTimeError) return seriesCallTimeError;
  if (event.doorsOpenTime && doorsOpenTimeAfterStart(event.doorsOpenTime, localStart)) {
    return Response.json({ code: "doors_open_time_after_start" }, { status: 400 });
  }
  storage.transactionSync(() => {
    if (event.type === "Performance")
      ensureTicketSlug(storage.sql, "performance", event.id, event.title);
    if (operation.action === "create_event") {
      insertEventRow(storage, event, occurredAt);
    } else {
      updateEventRow(storage, event, occurredAt);
      if (operation.applyToSeriesFields && operation.applyToSeriesFields.length > 0) {
        propagateSeriesFieldsToSiblings(storage, {
          applyToSeriesFields: operation.applyToSeriesFields,
          callTime: event.callTime,
          details: event.details,
          durationMinutes: event.durationMinutes,
          eventId: event.id,
          location: event.location,
          occurredAt,
          rsvpDeadlineDate: event.rsvpDeadlineDate,
          venueId: event.venueId,
        });
      }
    }
    insertAudit(
      storage,
      operation,
      operation.action === "create_event" ? "event.created" : "event.updated",
      "event",
      event.id,
      {
        exemptFromDonationsProcessing: event.exemptFromDonationsProcessing,
        exemptFromRsvpProcessing: event.exemptFromRsvpProcessing,
        isTicketingEnabled: event.isTicketingEnabled,
        ticketSalesOpenAt: event.ticketSalesOpenAt ?? null,
        publishOnWebsite: event.publishOnWebsite,
        rsvpDeadlineDate: event.rsvpDeadlineDate,
        rsvpFollowUpLeadHours: event.rsvpFollowUpLeadHours,
        rsvpFollowUpMode: event.rsvpFollowUpMode,
        startsAt: event.startsAt,
        title: event.title,
        type: event.type,
      },
      occurredAt,
    );
  });
  const createdAt =
    operation.action === "create_event"
      ? occurredAt
      : storage.sql
          .exec<{ readonly [column: string]: SqlStorageValue; readonly createdAt: string }>(
            "SELECT created_at AS createdAt FROM events WHERE id = ?",
            event.id,
          )
          .one().createdAt;
  const isCanceled =
    operation.action === "create_event"
      ? 0
      : storage.sql
          .exec<{ readonly [column: string]: SqlStorageValue; readonly isCanceled: number }>(
            "SELECT is_canceled AS isCanceled FROM events WHERE id = ?",
            event.id,
          )
          .one().isCanceled;
  return Response.json({
    ...event,
    ticketSlug: readTicketSlug(storage.sql, "performance", event.id),
    isCanceled: isCanceled === 1,
    ...decorateEventWithRsvpDeadline(
      { ...event, isCanceled: isCanceled === 1 },
      timezone,
      new Date(occurredAt),
    ),
    createdAt,
    updatedAt: occurredAt,
  });
}

export function writeVenue(
  storage: DurableObjectStorage,
  operation: VenueOperation,
  occurredAt: string,
): Response {
  if (operation.action === "create_venue") {
    const venue = operation.venue;
    if (venue.name.trim().toLowerCase() === "tbd") {
      const existingTbd = storage.sql
        .exec<{
          readonly [column: string]: SqlStorageValue;
          readonly address: string;
          readonly createdAt: string;
          readonly id: string;
          readonly name: string;
          readonly updatedAt: string;
        }>(
          `SELECT id, name, address, created_at AS createdAt, updated_at AS updatedAt
           FROM venues WHERE lower(trim(name)) = 'tbd' ORDER BY created_at ASC, id ASC LIMIT 1`,
        )
        .toArray()
        .at(0);
      if (existingTbd) {
        return Response.json({
          address: existingTbd.address,
          createdAt: existingTbd.createdAt,
          id: existingTbd.id,
          name: existingTbd.name,
          updatedAt: existingTbd.updatedAt,
        });
      }
    }
    storage.transactionSync(() => {
      // Re-check inside the transaction so concurrent TBD creates in the same
      // Organization serialize to a single shared record.
      if (venue.name.trim().toLowerCase() === "tbd") {
        const raced = storage.sql
          .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
            `SELECT id FROM venues WHERE lower(trim(name)) = 'tbd' LIMIT 1`,
          )
          .toArray()
          .at(0);
        if (raced) return;
      }
      storage.sql.exec(
        "INSERT INTO venues (id, name, address, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        venue.id,
        venue.name,
        venue.address,
        occurredAt,
        occurredAt,
      );
      insertAudit(storage, operation, "venue.created", "venue", venue.id, venue, occurredAt);
    });
    const racedWinner = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly address: string;
        readonly createdAt: string;
        readonly id: string;
        readonly name: string;
        readonly updatedAt: string;
      }>(
        `SELECT id, name, address, created_at AS createdAt, updated_at AS updatedAt
         FROM venues WHERE lower(trim(name)) = 'tbd' AND id != ? ORDER BY created_at ASC LIMIT 1`,
        venue.id,
      )
      .toArray()
      .at(0);
    if (venue.name.trim().toLowerCase() === "tbd" && racedWinner) {
      return Response.json({
        address: racedWinner.address,
        createdAt: racedWinner.createdAt,
        id: racedWinner.id,
        name: racedWinner.name,
        updatedAt: racedWinner.updatedAt,
      });
    }
    return Response.json({ ...venue, createdAt: occurredAt, updatedAt: occurredAt });
  }
  if (operation.action === "update_venue") {
    const venue = operation.venue;
    const existing = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly createdAt: string }>(
        "SELECT created_at AS createdAt FROM venues WHERE id = ?",
        venue.id,
      )
      .toArray()[0];
    if (!existing) return Response.json({ code: "venue_not_found" }, { status: 404 });
    storage.transactionSync(() => {
      storage.sql.exec(
        "UPDATE venues SET name = ?, address = ?, updated_at = ? WHERE id = ?",
        venue.name,
        venue.address,
        occurredAt,
        venue.id,
      );
      insertAudit(storage, operation, "venue.updated", "venue", venue.id, venue, occurredAt);
    });
    return Response.json({ ...venue, createdAt: existing.createdAt, updatedAt: occurredAt });
  }
  if (!recordExists(storage, "venues", operation.venueId)) {
    return Response.json({ code: "venue_not_found" }, { status: 404 });
  }
  const referenceCount = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
      `SELECT
         (SELECT COUNT(*) FROM events WHERE venue_id = ?) +
         (SELECT COUNT(*) FROM seating_charts WHERE venue_id = ?) AS count`,
      operation.venueId,
      operation.venueId,
    )
    .one().count;
  if (referenceCount > 0) {
    return Response.json({ code: "venue_in_use" }, { status: 409 });
  }
  storage.transactionSync(() => {
    storage.sql.exec("DELETE FROM venues WHERE id = ?", operation.venueId);
    insertAudit(
      storage,
      operation,
      "venue.deleted",
      "venue",
      operation.venueId,
      { deleted: true },
      occurredAt,
    );
  });
  return Response.json({ status: "deleted", venueId: operation.venueId });
}

export function updateTimezone(
  storage: DurableObjectStorage,
  operation: Extract<ManagementRequest, { readonly action: "update_timezone" }>,
  occurredAt: string,
): Response {
  if (!isValidTimeZone(operation.settings.timezone)) {
    return Response.json({ code: "invalid_timezone" }, { status: 400 });
  }
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE organization_metadata SET timezone = ?, updated_at = ?",
      operation.settings.timezone,
      occurredAt,
    );
    insertAudit(
      storage,
      operation,
      "organization.timezone.updated",
      "organization",
      operation.organizationId,
      { timezone: operation.settings.timezone },
      occurredAt,
    );
  });
  return Response.json(operation.settings);
}
