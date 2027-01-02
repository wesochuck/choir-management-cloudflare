import { readTicketSlug } from "../ticketSlugs";
import { otherEventAudienceSchema, type OtherEventAudience } from "@choir/contracts";
import { isEmergencyRsvpCancelOpen } from "@choir/domain";
import { z } from "zod";

import {
  decorateEventWithRsvpDeadline,
  readRosterAutomationConfiguration,
} from "../statusAutomationStore";
import { type DashboardEventRow, type EventRow, type VenueRow } from "./contracts";
import { identityMatches, parseSetList, rosterConfigurationFromStore } from "./shared";

function parseOtherEventAudience(value: string | null | undefined): OtherEventAudience {
  if (!value) return { profileIds: [], type: "everyone", voiceParts: [] };
  try {
    const parsed = otherEventAudienceSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : { profileIds: [], type: "everyone", voiceParts: [] };
  } catch {
    return { profileIds: [], type: "everyone", voiceParts: [] };
  }
}

export function listOrganizationVenuesFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!identityMatches(storage, organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const venues = storage.sql
    .exec<VenueRow>(
      `SELECT id, name, address, created_at AS createdAt, updated_at AS updatedAt
       FROM venues ORDER BY name COLLATE NOCASE ASC, id ASC LIMIT 500`,
    )
    .toArray();
  return Response.json({ venues });
}

export function listOrganizationEventsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!identityMatches(storage, organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const now = new Date();
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const events = storage.sql
    .exec<EventRow>(
      `SELECT e.id, e.title, e.type, e.starts_at AS startsAt, e.duration_minutes AS durationMinutes,
         e.advance_price_cents AS advancePriceCents, e.day_of_price_cents AS dayOfPriceCents,
         e.doors_open_time AS doorsOpenTime, e.is_ticketing_enabled AS isTicketingEnabled,
         e.ticket_sales_open_at AS ticketSalesOpenAt, e.ticket_capacity AS ticketCapacity,
         e.call_time AS callTime, e.location, e.venue_id AS venueId,
         e.parent_performance_id AS parentPerformanceId,
         e.series_id AS seriesId, ps.name AS seriesName,
         e.linked_series_id AS linkedSeriesId, lps.name AS linkedSeriesName,
         e.details,
         e.public_details AS publicDetails, e.public_graphic_file_id AS publicGraphicFileId,
         e.publish_on_website AS publishOnWebsite,
         e.rsvp_follow_up_lead_hours AS rsvpFollowUpLeadHours,
         e.rsvp_follow_up_mode AS rsvpFollowUpMode, e.rsvp_deadline_date AS rsvpDeadlineDate,
         e.exempt_from_donations_processing AS exemptFromDonationsProcessing,
         e.exempt_from_rsvp_processing AS exemptFromRsvpProcessing,
         e.set_list_json AS setListJson, e.set_list_approved AS setListApproved,
         e.set_list_default_transition_seconds AS setListDefaultTransitionSeconds,
         e.other_event_rsvp_mode AS otherEventRsvpMode,
         e.other_event_staffing_goal AS otherEventStaffingGoal,
         e.other_event_audience_json AS otherEventAudienceJson,
         e.created_at AS createdAt, e.updated_at AS updatedAt,
         e.is_canceled AS isCanceled
       FROM events e
       LEFT JOIN performance_series ps ON ps.id = e.series_id
       LEFT JOIN performance_series lps ON lps.id = e.linked_series_id
       WHERE e.is_archived = 0 ORDER BY e.starts_at DESC, e.id DESC LIMIT 500`,
    )
    .toArray()
    .map((event) => ({
      ...decorateEventWithRsvpDeadline(event, timezone, now),
      advancePriceCents: event.advancePriceCents,
      callTime: event.callTime,
      createdAt: event.createdAt,
      details: event.details,
      dayOfPriceCents: event.dayOfPriceCents,
      doorsOpenTime: event.doorsOpenTime,
      durationMinutes: event.durationMinutes,
      exemptFromDonationsProcessing: event.exemptFromDonationsProcessing === 1,
      exemptFromRsvpProcessing: event.exemptFromRsvpProcessing === 1,
      id: event.id,
      ticketSlug: readTicketSlug(storage.sql, "performance", event.id),
      isCanceled: event.isCanceled === 1,
      isTicketingEnabled: event.isTicketingEnabled === 1,
      linkedSeriesId: event.linkedSeriesId ?? null,
      linkedSeriesName: event.linkedSeriesName ?? null,
      location: event.location,
      otherEventAudience: parseOtherEventAudience(event.otherEventAudienceJson),
      otherEventRsvpMode: event.otherEventRsvpMode,
      otherEventStaffingGoal: event.otherEventStaffingGoal,
      parentPerformanceId: event.parentPerformanceId,
      publicDetails: event.publicDetails,
      publicGraphicFileId: event.publicGraphicFileId,
      publishOnWebsite: event.publishOnWebsite === 1,
      rsvpFollowUpLeadHours: event.rsvpFollowUpLeadHours,
      rsvpFollowUpMode: event.rsvpFollowUpMode,
      seriesId: event.seriesId ?? null,
      seriesName: event.seriesName ?? null,
      setList: parseSetList(event.setListJson),
      setListApproved: event.setListApproved === 1,
      setListDefaultTransitionSeconds: event.setListDefaultTransitionSeconds,
      startsAt: event.startsAt,
      ticketSalesOpenAt: event.ticketSalesOpenAt,
      ticketCapacity: event.ticketCapacity,
      title: event.title,
      type: event.type,
      updatedAt: event.updatedAt,
      venueId: event.venueId,
    }));
  return Response.json({ events });
}

export interface OrganizationDashboardSummaryData {
  readonly activeProfileCount: number;
  readonly doNotEmailCount: number;
  readonly nextEvents: readonly {
    readonly id: string;
    readonly startsAt: string;
    readonly title: string;
    readonly type: "Other" | "Performance" | "Rehearsal";
  }[];
  readonly pendingAuditionCount: number;
  readonly recentBounceCount: number;
  readonly upcomingEventCount: number;
}

export function readOrganizationDashboardSummaryDataFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  now = new Date().toISOString(),
): OrganizationDashboardSummaryData | null {
  if (!identityMatches(storage, organizationId)) {
    return null;
  }
  const thirtyDaysAgo = new Date(Date.parse(now) - 30 * 24 * 60 * 60 * 1000).toISOString();
  const profileCounts = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly activeProfileCount: number;
      readonly doNotEmailCount: number;
      readonly recentBounceCount: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE WHEN global_status = 'Active' THEN 1 ELSE 0 END), 0) AS activeProfileCount,
        COALESCE(SUM(CASE WHEN do_not_email = 1 THEN 1 ELSE 0 END), 0) AS doNotEmailCount,
        COALESCE(SUM(CASE WHEN last_bounce_at >= ? THEN 1 ELSE 0 END), 0) AS recentBounceCount
       FROM profiles`,
      thirtyDaysAgo,
    )
    .one();
  const upcomingEventCount = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
      "SELECT COUNT(*) AS count FROM events WHERE is_archived = 0 AND is_canceled = 0 AND starts_at >= ?",
      now,
    )
    .one().count;
  const pendingAuditionCount = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
      "SELECT COUNT(*) AS count FROM auditions WHERE status = 'pending'",
    )
    .one().count;
  const nextEvents = storage.sql
    .exec<DashboardEventRow>(
      `SELECT id, title, type, starts_at AS startsAt
       FROM events
       WHERE is_archived = 0 AND is_canceled = 0 AND starts_at >= ?
       ORDER BY starts_at ASC, id ASC LIMIT 5`,
      now,
    )
    .toArray()
    .map((event) => ({
      id: event.id,
      startsAt: event.startsAt,
      title: event.title,
      type: event.type,
    }));
  return {
    activeProfileCount: profileCounts.activeProfileCount,
    doNotEmailCount: profileCounts.doNotEmailCount,
    nextEvents,
    pendingAuditionCount,
    recentBounceCount: profileCounts.recentBounceCount,
    upcomingEventCount,
  };
}

export function readOrganizationDashboardSummaryFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  now = new Date().toISOString(),
): Response {
  const summary = readOrganizationDashboardSummaryDataFromStore(storage, organizationId, now);
  if (!summary) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json(summary);
}

export function readOrganizationCalendarSettingsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!identityMatches(storage, organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  return Response.json({ timezone });
}

export function readRosterConfigurationFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (!identityMatches(storage, organizationId)) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json(rosterConfigurationFromStore(storage));
}

interface EventProfileRsvpRow {
  readonly [column: string]: SqlStorageValue;
  readonly attendance: "Absent" | "Pending" | "Present";
  readonly callTime: string;
  readonly details: string;
  readonly displayName: string;
  readonly durationMinutes: number | null;
  readonly exemptFromRsvpProcessing: number;
  readonly id: string;
  readonly isCanceled: number;
  readonly location: string;
  readonly otherEventRsvpMode: "off" | "optional" | "response_requested" | null;
  readonly rsvpDeadlineDate: string;
  readonly rsvp: "No" | "Pending" | "Yes";
  readonly rsvpNote: string;
  readonly startsAt: string;
  readonly title: string;
  readonly type: "Performance" | "Rehearsal" | "Other";
  readonly venueAddress: string;
  readonly venueName: string;
}

export function readProfileEventRsvpFromStore(
  storage: DurableObjectStorage,
  input: {
    readonly eventId: string | null;
    readonly organizationId: string | null;
    readonly profileId: string | null;
  },
): Response {
  const eventId = z.uuid().safeParse(input.eventId);
  const profileId = z.uuid().safeParse(input.profileId);
  if (!identityMatches(storage, input.organizationId) || !eventId.success || !profileId.success) {
    return Response.json({ code: "profile_event_rsvp_not_found" }, { status: 404 });
  }
  const row = storage.sql
    .exec<EventProfileRsvpRow>(
      `SELECT e.id, e.title, e.type, e.starts_at AS startsAt,
         e.duration_minutes AS durationMinutes, e.call_time AS callTime,
         e.is_canceled AS isCanceled, e.location, e.details,
         e.exempt_from_rsvp_processing AS exemptFromRsvpProcessing,
         e.other_event_rsvp_mode AS otherEventRsvpMode,
         COALESCE(e.rsvp_deadline_date, '') AS rsvpDeadlineDate,
         COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress,
         COALESCE(r.attendance, 'Pending') AS attendance,
         COALESCE(r.rsvp, 'Pending') AS rsvp,
         COALESCE(r.rsvp_note, '') AS rsvpNote,
         p.display_name AS displayName
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN event_rosters r ON r.event_id = e.id AND r.profile_id = ?
       CROSS JOIN profiles p ON p.id = ?
       WHERE e.id = ? AND e.is_archived = 0 AND e.is_canceled = 0 LIMIT 1`,
      profileId.data,
      profileId.data,
      eventId.data,
    )
    .toArray()
    .at(0);
  if (!row) {
    return Response.json({ code: "profile_event_rsvp_not_found" }, { status: 404 });
  }
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const now = new Date();
  const configuration = readRosterAutomationConfiguration(storage);
  const rsvpDeadline = decorateEventWithRsvpDeadline(
    {
      durationMinutes: row.durationMinutes,
      exemptFromRsvpProcessing: row.exemptFromRsvpProcessing,
      isCanceled: row.isCanceled,
      otherEventRsvpMode: row.otherEventRsvpMode,
      rsvpDeadlineDate: row.rsvpDeadlineDate === "" ? null : row.rsvpDeadlineDate,
      startsAt: row.startsAt,
      type: row.type,
    },
    timezone,
    now,
  );
  const canEmergencyCancel = isEmergencyRsvpCancelOpen({
    attendance: row.attendance,
    currentRsvp: row.rsvp,
    eventType: row.type,
    isCanceled: row.isCanceled === 1,
    now,
    rsvpDeadlinePassed: rsvpDeadline.rsvpDeadlinePassed,
    rsvpEmergencyCancelEnabled: configuration.rsvpEmergencyCancelEnabled,
    rsvpSelfServiceOpen: rsvpDeadline.rsvpSelfServiceOpen,
    startsAt: row.startsAt,
    timezone,
  });
  return Response.json({
    callTime: row.callTime,
    canEmergencyCancel,
    details: row.details,
    displayName: row.displayName,
    durationMinutes: row.durationMinutes,
    id: row.id,
    location: row.location,
    profileId: profileId.data,
    rsvp: row.rsvp,
    rsvpNote: row.rsvpNote,
    rsvpSelfServiceOpen: rsvpDeadline.rsvpSelfServiceOpen,
    startsAt: row.startsAt,
    timezone,
    title: row.title,
    type: row.type,
    venueAddress: row.venueAddress,
    venueName: row.venueName,
  });
}

export function readEventRsvpExportFromStore(
  storage: DurableObjectStorage,
  input: { readonly eventId: string | null; readonly organizationId: string | null },
): Response {
  const eventId = z.uuid().safeParse(input.eventId);
  if (!identityMatches(storage, input.organizationId) || !eventId.success) {
    return Response.json({ code: "event_not_found" }, { status: 404 });
  }
  const event = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly eventTitle: string;
      readonly eventType: "Performance" | "Rehearsal";
    }>(
      "SELECT title AS eventTitle, type AS eventType FROM events WHERE id = ? LIMIT 1",
      eventId.data,
    )
    .toArray()
    .at(0);
  if (!event) return Response.json({ code: "event_not_found" }, { status: 404 });
  const singers = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly displayName: string;
      readonly isSectionLeader: number;
      readonly rsvp: "No" | "Pending" | "Yes";
      readonly voicePart: string;
    }>(
      `SELECT p.display_name AS displayName, p.voice_part AS voicePart,
         p.is_section_leader AS isSectionLeader,
         CASE
           WHEN e.type = 'Rehearsal'
             AND COALESCE(r.rsvp, 'Pending') = 'Pending'
             AND parent.rsvp IN ('Yes', 'No')
           THEN parent.rsvp
           WHEN e.type = 'Rehearsal'
             AND COALESCE(r.rsvp, 'Pending') = 'Pending'
             AND e.linked_series_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM events night
               JOIN event_rosters nr ON nr.event_id = night.id AND nr.profile_id = p.id
               WHERE night.series_id = e.linked_series_id AND night.type = 'Performance'
                 AND night.is_archived = 0 AND night.is_canceled = 0 AND nr.rsvp = 'Yes'
             )
           THEN 'Yes'
           WHEN e.type = 'Rehearsal'
             AND COALESCE(r.rsvp, 'Pending') = 'Pending'
             AND e.linked_series_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM events night
               JOIN event_rosters nr ON nr.event_id = night.id AND nr.profile_id = p.id
               WHERE night.series_id = e.linked_series_id AND night.type = 'Performance'
                 AND night.is_archived = 0 AND night.is_canceled = 0 AND nr.rsvp = 'No'
             )
             AND NOT EXISTS (
               SELECT 1 FROM events night
               LEFT JOIN event_rosters nr ON nr.event_id = night.id AND nr.profile_id = p.id
               WHERE night.series_id = e.linked_series_id AND night.type = 'Performance'
                 AND night.is_archived = 0 AND night.is_canceled = 0
                 AND COALESCE(nr.rsvp, 'Pending') <> 'No'
             )
           THEN 'No'
           ELSE COALESCE(r.rsvp, 'Pending')
         END AS rsvp
       FROM profiles p
       JOIN events e ON e.id = ?
       LEFT JOIN event_rosters r ON r.profile_id = p.id AND r.event_id = ?
       LEFT JOIN event_rosters parent
         ON parent.profile_id = p.id AND parent.event_id = e.parent_performance_id
       WHERE p.hidden = 0`,
      eventId.data,
      eventId.data,
    )
    .toArray()
    .map((singer) => ({ ...singer, isSectionLeader: singer.isSectionLeader === 1 }));
  return Response.json({ ...event, ...rosterConfigurationFromStore(storage), singers });
}
