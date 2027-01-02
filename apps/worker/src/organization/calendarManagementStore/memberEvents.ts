import { pastRsvpDate } from "../statusAutomation/attendance";
import { organizationSetListItemSchema, otherEventAudienceSchema } from "@choir/contracts";
import {
  hasAttendanceWarning,
  datePartInTimeZone,
  isEmergencyRsvpCancelOpen,
  zonedLocalDateTimeToUtc,
} from "@choir/domain";
import { z } from "zod";

import { type MemberEventRow, type ProfilePerformanceRow } from "./contracts";
import {
  decorateEventWithRsvpDeadline,
  readRosterAutomationConfiguration,
  readTimezone,
} from "../statusAutomationStore";
import {
  featuredAssignmentsForProfile,
  identityMatches,
  parseSetList,
  recordExists,
} from "./shared";

import { withMemberScoreAvailability } from "./memberScoreAvailability";

type MemberEventConfiguration = ReturnType<typeof readRosterAutomationConfiguration>;

function attendanceWarningForMemberEvent(
  event: MemberEventRow,
  inherits: boolean,
  directRsvp: MemberEventRow["directRsvp"],
  configuration: MemberEventConfiguration,
) {
  const resolvedRsvp = inherits ? event.parentRsvp : directRsvp;
  if (event.type !== "Performance" || resolvedRsvp !== "Yes" || event.attendanceTotal === 0) {
    return null;
  }
  return {
    missedRehearsals: event.attendanceMissed,
    status: hasAttendanceWarning(
      event.attendanceMissed,
      configuration.attendanceReportWarningThreshold,
    )
      ? ("warning" as const)
      : ("clear" as const),
    threshold: configuration.attendanceReportWarningThreshold,
    totalRehearsals: event.attendanceTotal,
  };
}

function practiceStateForMemberEvent(event: MemberEventRow): {
  readonly sourceEventId: string | null;
  readonly status: "available" | "not_available" | "not_published";
  readonly trackCount: number;
} {
  let status: "available" | "not_available" | "not_published" = "not_published";
  if (event.practiceTrackCount > 0) status = "available";
  else if (event.practiceEventId) status = "not_available";
  return {
    sourceEventId: event.practiceEventId,
    status,
    trackCount: event.practiceTrackCount,
  };
}

function seatingStateForMemberEvent(
  event: MemberEventRow,
  inherits: boolean,
  directRsvp: MemberEventRow["directRsvp"],
): { readonly status: "available" | "declined" | "not_assigned" | "not_published" } {
  if (event.type !== "Performance") return { status: "not_published" };
  const resolvedRsvp = inherits ? event.parentRsvp : directRsvp;
  if (resolvedRsvp === "No") return { status: "declined" };
  if (event.seatingChartExists === 0) return { status: "not_published" };
  if (event.seatingAssigned === 0) return { status: "not_assigned" };
  return { status: "available" };
}

function isProfileInvitedToOtherEvent(
  audienceJson: string | null,
  profileId: string,
  profileVoicePart: string,
): boolean {
  if (!audienceJson) return true;
  try {
    const parsed: unknown = JSON.parse(audienceJson);
    const result = otherEventAudienceSchema.safeParse(parsed);
    if (!result.success) return true;
    const audience = result.data;
    if (audience.type === "everyone") return true;
    if (
      Array.isArray(audience.voiceParts) &&
      profileVoicePart.length > 0 &&
      audience.voiceParts.includes(profileVoicePart)
    ) {
      return true;
    }
    if (Array.isArray(audience.profileIds) && audience.profileIds.includes(profileId)) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function resolveOtherEventMetadata(
  event: MemberEventRow,
  profileId: string,
  profileVoicePart: string,
) {
  if (event.type !== "Other") {
    return {
      isInvited: false,
      otherEventRsvpMode: null,
      volunteerCount: 0,
      volunteerGoal: null,
    };
  }
  const otherEventRsvpMode = event.otherEventRsvpMode ?? "off";
  const isInvited =
    otherEventRsvpMode === "response_requested" &&
    isProfileInvitedToOtherEvent(event.otherEventAudienceJson, profileId, profileVoicePart);
  return {
    isInvited,
    otherEventRsvpMode,
    volunteerCount: event.volunteerCount,
    volunteerGoal: event.otherEventStaffingGoal,
  };
}

function resolvePublicGraphicFileId(event: MemberEventRow, inherits: boolean): string | null {
  if (event.publicGraphicFileId !== null) return event.publicGraphicFileId;
  return inherits ? event.parentPublicGraphicFileId : null;
}

function resolveMemberEventSetList(
  event: MemberEventRow,
  resolvedRsvp: string,
  includePublishedSetList: boolean,
  sourceSetListJson: string,
  effectivePracticeEventId: string | null = event.practiceEventId,
) {
  if (effectivePracticeEventId === null) return [];
  if (!includePublishedSetList && resolvedRsvp !== "Yes") return [];
  return parseSetList(includePublishedSetList ? sourceSetListJson : event.setListJson).map((item) =>
    organizationSetListItemSchema.parse(item),
  );
}

interface SeriesRsvpSummary {
  readonly activeCount: number;
  readonly noCount: number;
  readonly publicGraphicFileId: string | null;
  readonly setListEventId: string | null;
  readonly setListJson: string | null;
  readonly setListTrackCount: number;
  readonly yesCount: number;
}

function loadSeriesSummariesForProfile(
  storage: DurableObjectStorage,
  seriesIds: readonly string[],
  profileId: string,
): ReadonlyMap<string, SeriesRsvpSummary> {
  const summaries = new Map<string, SeriesRsvpSummary>();
  if (seriesIds.length === 0) return summaries;
  const rows = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly id: string;
      readonly publicGraphicFileId: string | null;
      readonly rsvp: "No" | "Pending" | "Yes";
      readonly seriesId: string;
      readonly setListApproved: number;
      readonly setListJson: string;
      readonly trackCount: number;
    }>(
      `SELECT e.id, e.series_id AS seriesId, e.set_list_approved AS setListApproved,
         e.set_list_json AS setListJson, e.public_graphic_file_id AS publicGraphicFileId,
         COALESCE(r.rsvp, 'Pending') AS rsvp,
         CASE
           WHEN e.set_list_approved = 1 THEN (
             SELECT COUNT(*) FROM json_each(e.set_list_json) setItem
             JOIN music_pieces piece ON piece.id = json_extract(setItem.value, '$.pieceId')
             WHERE EXISTS (SELECT 1 FROM json_each(piece.track_file_ids_json))
           )
           ELSE 0
         END AS trackCount
       FROM events e
       LEFT JOIN event_rosters r ON r.event_id = e.id AND r.profile_id = ?
       WHERE e.series_id IN (SELECT value FROM json_each(?))
         AND e.type = 'Performance' AND e.is_archived = 0 AND e.is_canceled = 0
       ORDER BY e.starts_at ASC, e.id ASC`,
      profileId,
      JSON.stringify(seriesIds),
    )
    .toArray();

  for (const row of rows) {
    const existing = summaries.get(row.seriesId) ?? {
      activeCount: 0,
      noCount: 0,
      publicGraphicFileId: null,
      setListEventId: null,
      setListJson: null,
      setListTrackCount: 0,
      yesCount: 0,
    };
    summaries.set(row.seriesId, {
      activeCount: existing.activeCount + 1,
      noCount: existing.noCount + (row.rsvp === "No" ? 1 : 0),
      publicGraphicFileId: existing.publicGraphicFileId ?? row.publicGraphicFileId,
      setListEventId: existing.setListEventId ?? (row.setListApproved === 1 ? row.id : null),
      setListJson: existing.setListJson ?? (row.setListApproved === 1 ? row.setListJson : null),
      setListTrackCount:
        existing.setListEventId !== null
          ? existing.setListTrackCount
          : row.setListApproved === 1
            ? row.trackCount
            : 0,
      yesCount: existing.yesCount + (row.rsvp === "Yes" ? 1 : 0),
    });
  }
  return summaries;
}

function resolveMemberEventPractice(
  event: MemberEventRow,
  isSeriesRehearsal: boolean,
  seriesSummary?: SeriesRsvpSummary,
) {
  if (event.practiceEventId !== null) {
    return {
      effectivePracticeEventId: event.practiceEventId,
      practice: practiceStateForMemberEvent(event),
    };
  }
  const sourceEventId = isSeriesRehearsal ? (seriesSummary?.setListEventId ?? null) : null;
  const trackCount = isSeriesRehearsal ? (seriesSummary?.setListTrackCount ?? 0) : 0;
  let status: "available" | "not_available" | "not_published" = "not_published";
  if (trackCount > 0) status = "available";
  else if (sourceEventId) status = "not_available";
  return {
    effectivePracticeEventId: sourceEventId,
    practice: { sourceEventId, status, trackCount },
  };
}

function resolveMemberEventInheritance(
  event: MemberEventRow,
  directRsvp: NonNullable<MemberEventRow["directRsvp"]>,
  isSeriesRehearsal: boolean,
  seriesSummary?: SeriesRsvpSummary,
) {
  if (event.type !== "Rehearsal" || directRsvp !== "Pending") {
    return { inherits: false, resolvedRsvp: directRsvp };
  }
  if (isSeriesRehearsal && (seriesSummary?.yesCount ?? 0) > 0) {
    return { inherits: true, resolvedRsvp: "Yes" as const };
  }
  if (!isSeriesRehearsal && event.parentRsvp !== null && event.parentRsvp !== "Pending") {
    return { inherits: true, resolvedRsvp: event.parentRsvp };
  }
  return { inherits: false, resolvedRsvp: directRsvp };
}

function resolveSourceSetListJson(
  event: MemberEventRow,
  isSeriesRehearsal: boolean,
  seriesSummary?: SeriesRsvpSummary,
): string {
  if (event.type !== "Rehearsal" || event.setListApproved !== 0) return event.setListJson;
  return isSeriesRehearsal ? (seriesSummary?.setListJson ?? "") : (event.parentSetListJson ?? "");
}

function resolveMemberEventPracticeAndInheritance(
  event: MemberEventRow,
  directRsvp: NonNullable<MemberEventRow["directRsvp"]>,
  seriesSummary?: SeriesRsvpSummary,
) {
  const isSeriesRehearsal = event.type === "Rehearsal" && event.linkedSeriesId !== null;
  const { inherits, resolvedRsvp } = resolveMemberEventInheritance(
    event,
    directRsvp,
    isSeriesRehearsal,
    seriesSummary,
  );
  const { effectivePracticeEventId, practice } = resolveMemberEventPractice(
    event,
    isSeriesRehearsal,
    seriesSummary,
  );
  const publicGraphicFileId =
    resolvePublicGraphicFileId(event, inherits) ??
    (isSeriesRehearsal ? (seriesSummary?.publicGraphicFileId ?? null) : null);
  return {
    effectivePracticeEventId,
    inherits,
    practice,
    publicGraphicFileId,
    resolvedRsvp,
    sourceSetListJson: resolveSourceSetListJson(event, isSeriesRehearsal, seriesSummary),
  };
}

function mapMemberEvent(
  event: MemberEventRow,
  profileId: string,
  profileVoicePart: string,
  configuration: MemberEventConfiguration,
  timezone: string,
  now: Date,
  includePublishedSetList: boolean,
  seriesSummary?: SeriesRsvpSummary,
) {
  const directRsvp = event.directRsvp ?? "Pending";
  const resolved = resolveMemberEventPracticeAndInheritance(event, directRsvp, seriesSummary);
  const otherMeta = resolveOtherEventMetadata(event, profileId, profileVoicePart);
  const deadlineFields = decorateEventWithRsvpDeadline(event, timezone, now);
  const rsvpEmergencyCancelOpen = isEmergencyRsvpCancelOpen({
    attendance: event.directAttendance ?? "Pending",
    currentRsvp: directRsvp,
    eventType: event.type,
    isCanceled: event.isCanceled === 1,
    now,
    rsvpDeadlinePassed: deadlineFields.rsvpDeadlinePassed,
    rsvpEmergencyCancelEnabled: configuration.rsvpEmergencyCancelEnabled,
    rsvpSelfServiceOpen: deadlineFields.rsvpSelfServiceOpen,
    startsAt: event.startsAt,
    timezone,
  });
  return {
    ...deadlineFields,
    attendanceWarning: attendanceWarningForMemberEvent(
      event,
      resolved.inherits,
      directRsvp,
      configuration,
    ),
    callTime: event.callTime,
    details: event.details,
    directRsvp,
    durationMinutes: event.durationMinutes,
    exemptFromRsvpProcessing: event.exemptFromRsvpProcessing === 1,
    id: event.id,
    isCanceled: event.isCanceled === 1,
    isInvited: otherMeta.isInvited,
    inheritedFromParent: resolved.inherits,
    linkedSeriesId: event.linkedSeriesId ?? null,
    linkedSeriesName: event.linkedSeriesName ?? null,
    location: event.location,
    otherEventRsvpMode: otherMeta.otherEventRsvpMode,
    featuredAssignments: featuredAssignmentsForProfile(resolved.sourceSetListJson, profileId),
    practice: resolved.practice,
    publicGraphicFileId: resolved.publicGraphicFileId,
    resolvedRsvp: resolved.resolvedRsvp,
    rsvpEmergencyCancelOpen,
    rsvpNote: event.rsvpNote,
    seating: seatingStateForMemberEvent(event, resolved.inherits, directRsvp),
    seriesId: event.seriesId ?? null,
    seriesName: event.seriesName ?? null,
    setList: resolveMemberEventSetList(
      event,
      resolved.resolvedRsvp,
      includePublishedSetList,
      resolved.sourceSetListJson,
      resolved.effectivePracticeEventId,
    ),
    startsAt: event.startsAt,
    title: event.title,
    type: event.type,
    venueAddress: event.venueAddress,
    venueName: event.venueName,
    volunteerCount: otherMeta.volunteerCount,
    volunteerGoal: otherMeta.volunteerGoal,
  };
}

export function listMemberEventsFromStore(
  storage: DurableObjectStorage,
  input: {
    readonly includePast?: boolean;
    readonly includePublishedSetList?: boolean;
    readonly organizationId: string | null;
    readonly profileId: string | null;
    readonly readAt: string | null;
  },
): Response {
  const profileId = z.uuid().safeParse(input.profileId);
  const readAt = z.iso.datetime().safeParse(input.readAt);
  if (!identityMatches(storage, input.organizationId) || !profileId.success || !readAt.success) {
    return Response.json({ code: "member_schedule_not_found" }, { status: 404 });
  }
  if (!recordExists(storage, "profiles", profileId.data)) {
    return Response.json({ code: "profile_not_found" }, { status: 404 });
  }
  const now = new Date(readAt.data);
  const configuration = readRosterAutomationConfiguration(storage);
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const profileVoicePart =
    storage.sql
      .exec<{ readonly voicePart: string }>(
        "SELECT voice_part AS voicePart FROM profiles WHERE id = ? LIMIT 1",
        profileId.data,
      )
      .toArray()
      .at(0)?.voicePart ?? "";
  // The member dashboard is organized by the Organization's calendar day, not by the
  // event's exact start time. Keep today's events available through 11:59 PM locally so a
  // performance that has already started does not appear as a stale past event in the
  // "Upcoming events" section until the day is over.
  const today = datePartInTimeZone(now, timezone);
  const earliest = input.includePast
    ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1_000).toISOString()
    : (zonedLocalDateTimeToUtc(`${today}T00:00`, timezone) ?? now.toISOString());
  const latest = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1_000).toISOString();
  const rawEvents = storage.sql
    .exec<MemberEventRow>(
      `SELECT e.id, e.title, e.type, e.starts_at AS startsAt,
         e.duration_minutes AS durationMinutes, e.call_time AS callTime,
         e.location, e.details, e.set_list_json AS setListJson,
         e.set_list_approved AS setListApproved,
         e.series_id AS seriesId, ps.name AS seriesName,
         e.linked_series_id AS linkedSeriesId, lps.name AS linkedSeriesName,
         e.is_canceled AS isCanceled, e.rsvp_deadline_date AS rsvpDeadlineDate,
         e.exempt_from_rsvp_processing AS exemptFromRsvpProcessing,
         e.public_graphic_file_id AS publicGraphicFileId,
         parentEvent.public_graphic_file_id AS parentPublicGraphicFileId,
         e.other_event_rsvp_mode AS otherEventRsvpMode,
         e.other_event_staffing_goal AS otherEventStaffingGoal,
         e.other_event_audience_json AS otherEventAudienceJson,
         (SELECT COUNT(*) FROM event_rosters r WHERE r.event_id = e.id AND r.rsvp = 'Yes') AS volunteerCount,
         COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress,
         direct.attendance AS directAttendance,
         direct.rsvp AS directRsvp, COALESCE(direct.rsvp_note, '') AS rsvpNote,
         parent.rsvp AS parentRsvp,
         parentEvent.set_list_json AS parentSetListJson,
         CASE
           WHEN e.set_list_approved = 1 THEN e.id
           WHEN e.type = 'Rehearsal' AND parentEvent.set_list_approved = 1
             AND parentEvent.is_archived = 0 AND parentEvent.is_canceled = 0
           THEN parentEvent.id
           ELSE NULL
         END AS practiceEventId,
         CASE
           WHEN e.set_list_approved = 1 THEN (
             SELECT COUNT(*) FROM json_each(e.set_list_json) setItem
             JOIN music_pieces piece ON piece.id = json_extract(setItem.value, '$.pieceId')
             WHERE EXISTS (SELECT 1 FROM json_each(piece.track_file_ids_json))
           )
           WHEN e.type = 'Rehearsal' AND parentEvent.set_list_approved = 1
             AND parentEvent.is_archived = 0 AND parentEvent.is_canceled = 0
           THEN (
             SELECT COUNT(*) FROM json_each(parentEvent.set_list_json) setItem
             JOIN music_pieces piece ON piece.id = json_extract(setItem.value, '$.pieceId')
             WHERE EXISTS (SELECT 1 FROM json_each(piece.track_file_ids_json))
           )
           ELSE 0
         END AS practiceTrackCount,
         CASE WHEN e.type = 'Performance' THEN EXISTS (
           SELECT 1 FROM seating_charts chart WHERE chart.event_id = e.id
         ) ELSE 0 END AS seatingChartExists,
         CASE WHEN e.type = 'Performance' THEN EXISTS (
           SELECT 1 FROM seating_charts chart, json_each(chart.assignments_json) assignment
           WHERE chart.event_id = e.id AND assignment.value = ?
         ) ELSE 0 END AS seatingAssigned,
         CASE WHEN e.type = 'Performance' THEN (
           SELECT COUNT(*) FROM events rehearsal
           JOIN event_rosters attendance ON attendance.event_id = rehearsal.id
             AND attendance.profile_id = ?
           WHERE (rehearsal.parent_performance_id = e.id
               OR (e.series_id IS NOT NULL AND rehearsal.linked_series_id = e.series_id))
             AND rehearsal.type = 'Rehearsal'
             AND rehearsal.is_archived = 0 AND rehearsal.is_canceled = 0
         ) ELSE 0 END AS attendanceTotal,
         CASE WHEN e.type = 'Performance' THEN (
           SELECT COUNT(*) FROM events rehearsal
           JOIN event_rosters attendance ON attendance.event_id = rehearsal.id
             AND attendance.profile_id = ?
           WHERE (rehearsal.parent_performance_id = e.id
               OR (e.series_id IS NOT NULL AND rehearsal.linked_series_id = e.series_id))
             AND rehearsal.type = 'Rehearsal'
             AND rehearsal.is_archived = 0 AND rehearsal.is_canceled = 0
             AND (attendance.attendance = 'Absent'
               OR (attendance.attendance = 'Pending' AND attendance.rsvp = 'No'))
         ) ELSE 0 END AS attendanceMissed
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN performance_series ps ON ps.id = e.series_id
       LEFT JOIN performance_series lps ON lps.id = e.linked_series_id
       LEFT JOIN events parentEvent ON parentEvent.id = e.parent_performance_id
       LEFT JOIN event_rosters direct
         ON direct.event_id = e.id AND direct.profile_id = ?
       LEFT JOIN event_rosters parent
         ON parent.event_id = e.parent_performance_id AND parent.profile_id = ?
       WHERE e.is_archived = 0 AND e.is_canceled = 0 AND e.starts_at >= ? AND e.starts_at <= ?
         AND (e.type <> 'Rehearsal' OR parent.rsvp IS NULL OR parent.rsvp <> 'No')
       ORDER BY e.starts_at ASC, e.id ASC LIMIT 500`,
      profileId.data,
      profileId.data,
      profileId.data,
      profileId.data,
      profileId.data,
      earliest,
      latest,
    )
    .toArray();
  const linkedSeriesIds = [
    ...new Set(
      rawEvents
        .map((event) => (event.type === "Rehearsal" ? event.linkedSeriesId : null))
        .filter((id): id is string => id !== null),
    ),
  ];
  const seriesSummaries = loadSeriesSummariesForProfile(storage, linkedSeriesIds, profileId.data);
  const events = rawEvents
    .filter((event) => {
      if (event.type !== "Rehearsal" || !event.linkedSeriesId) return true;
      const summary = seriesSummaries.get(event.linkedSeriesId);
      if (!summary || summary.activeCount === 0) return true;
      // Hide series-linked rehearsal only when the member explicitly declined ALL active nights.
      return summary.noCount < summary.activeCount;
    })
    .map((event) =>
      mapMemberEvent(
        event,
        profileId.data,
        profileVoicePart,
        configuration,
        timezone,
        now,
        input.includePublishedSetList === true,
        event.linkedSeriesId ? seriesSummaries.get(event.linkedSeriesId) : undefined,
      ),
    );
  return Response.json({ events: withMemberScoreAvailability(storage, events, profileVoicePart) });
}

export function listProfilePerformanceHistoryFromStore(
  storage: DurableObjectStorage,
  input: {
    readonly organizationId: string | null;
    readonly profileId: string | null;
    readonly readAt: string | null;
  },
): Response {
  const profileId = z.uuid().safeParse(input.profileId);
  const readAt = z.iso.datetime().safeParse(input.readAt);
  if (!identityMatches(storage, input.organizationId) || !profileId.success || !readAt.success) {
    return Response.json({ code: "profile_performance_history_not_found" }, { status: 404 });
  }
  if (!recordExists(storage, "profiles", profileId.data)) {
    return Response.json({ code: "profile_not_found" }, { status: 404 });
  }
  const today = datePartInTimeZone(new Date(readAt.data), readTimezone(storage));
  const events = storage.sql
    .exec<ProfilePerformanceRow>(
      `SELECT e.id, e.title, e.starts_at AS startsAt, e.location,
         COALESCE(v.name, '') AS venueName,
         CASE WHEN e.exempt_from_rsvp_processing = 0 THEN e.rsvp_deadline_date END AS rsvpDeadlineDate,
         COALESCE(r.rsvp, 'Pending') AS rsvp,
         COALESCE(r.attendance, 'Pending') AS attendance
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN event_rosters r ON r.event_id = e.id AND r.profile_id = ?
       WHERE e.type = 'Performance' AND e.is_canceled = 0
       ORDER BY e.starts_at DESC, e.id DESC LIMIT 500`,
      profileId.data,
    )
    .toArray()
    .map((event) => ({
      attendance: event.attendance,
      id: event.id,
      location: event.location,
      rsvp: event.rsvp,
      rsvpDeadlinePassed: pastRsvpDate(event.rsvpDeadlineDate, today),
      startsAt: event.startsAt,
      title: event.title,
      venueName: event.venueName,
    }));
  const readAtDate = new Date(readAt.data).getTime();
  return Response.json({
    past: events.filter((event) => new Date(event.startsAt).getTime() < readAtDate),
    profileId: profileId.data,
    upcoming: events.filter((event) => new Date(event.startsAt).getTime() >= readAtDate).reverse(),
  });
}
