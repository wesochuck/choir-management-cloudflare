import { otherEventAudienceSchema, type OtherEventAudience } from "@choir/contracts";
import { eventReminderPreferenceKind, type EventReminderPreferenceKind } from "@choir/domain";
import { z } from "zod";

import { readRosterAutomationConfiguration } from "./statusAutomationStore";

function identity(storage: DurableObjectStorage):
  | {
      readonly organizationId: string;
      readonly name: string;
      readonly slug: string;
      readonly timezone: string;
    }
  | undefined {
  return storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly name: string;
      readonly organizationId: string;
      readonly slug: string;
      readonly timezone: string;
    }>(
      "SELECT organization_id AS organizationId, name, slug, timezone FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
}

interface RecipientRow {
  readonly [column: string]: SqlStorageValue;
  readonly phone: string;
  readonly profileId: string;
  readonly recipientName: string;
}

function reminderPreferenceColumn(kind: EventReminderPreferenceKind): string {
  if (kind === "rehearsal") return "receive_rehearsal_reminders";
  if (kind === "performance") return "receive_performance_reminders";
  return "receive_other_event_reminders";
}

function readRsvpYesRecipients(
  storage: DurableObjectStorage,
  eventId: string,
  rsvp: "Pending" | "Yes",
  reminderPreference: EventReminderPreferenceKind | null,
): readonly RecipientRow[] {
  const linkRow = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly linkedSeriesId: string | null;
      readonly parentPerformanceId: string | null;
    }>(
      "SELECT parent_performance_id AS parentPerformanceId, linked_series_id AS linkedSeriesId FROM events WHERE id = ? LIMIT 1",
      eventId,
    )
    .toArray()
    .at(0);
  // Singer-owned reminder preferences apply only to automatic event reminders.
  // RSVP follow-ups never filter on these preferences.
  const preferenceClause =
    reminderPreference === null ? "" : `AND ${reminderPreferenceColumn(reminderPreference)} = 1`;
  if (linkRow?.linkedSeriesId) {
    if (rsvp === "Yes") {
      return storage.sql
        .exec<RecipientRow>(
          `SELECT DISTINCT p.id AS profileId, p.display_name AS recipientName,
             p.phone AS phone
           FROM profiles p
           WHERE p.global_status = 'Active'
             AND p.do_not_email = 0 ${preferenceClause}
             AND (
               (p.voice_part <> '' AND EXISTS (
                 SELECT 1 FROM events se
                 JOIN event_rosters sr ON sr.event_id = se.id AND sr.profile_id = p.id
                 WHERE se.series_id = ? AND se.type = 'Performance'
                   AND se.is_archived = 0 AND se.is_canceled = 0
                   AND sr.rsvp = 'Yes'
               ))
               OR p.receive_all_communications = 1
             )
             AND NOT EXISTS (
               SELECT 1 FROM communication_suppressions s
               WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
             )
           ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
           LIMIT 500`,
          linkRow.linkedSeriesId,
        )
        .toArray();
    }
    return storage.sql
      .exec<RecipientRow>(
        `SELECT DISTINCT p.id AS profileId, p.display_name AS recipientName,
           p.phone AS phone
         FROM profiles p
         WHERE p.global_status = 'Active'
           AND p.voice_part <> '' AND p.do_not_email = 0 ${preferenceClause}
           AND EXISTS (
             SELECT 1 FROM events se
             JOIN event_rosters sr ON sr.event_id = se.id AND sr.profile_id = p.id
             WHERE se.series_id = ? AND se.type = 'Performance'
               AND se.is_archived = 0 AND se.is_canceled = 0
               AND sr.rsvp = ?
           )
           AND NOT EXISTS (
             SELECT 1 FROM communication_suppressions s
             WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
           )
         ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
         LIMIT 500`,
        linkRow.linkedSeriesId,
        rsvp,
      )
      .toArray();
  }
  const targetEventId = linkRow?.parentPerformanceId ?? eventId;
  if (rsvp === "Yes") {
    return storage.sql
      .exec<RecipientRow>(
        `SELECT p.id AS profileId, p.display_name AS recipientName,
           p.phone AS phone
         FROM profiles p
         LEFT JOIN event_rosters r ON r.profile_id = p.id AND r.event_id = ?
         WHERE p.global_status = 'Active'
           AND p.do_not_email = 0 ${preferenceClause}
           AND ((r.rsvp = 'Yes' AND p.voice_part <> '') OR p.receive_all_communications = 1)
           AND NOT EXISTS (
             SELECT 1 FROM communication_suppressions s
             WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
           )
         ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
         LIMIT 500`,
        targetEventId,
      )
      .toArray();
  }
  return storage.sql
    .exec<RecipientRow>(
      `SELECT p.id AS profileId, p.display_name AS recipientName,
         p.phone AS phone
       FROM event_rosters r
       JOIN profiles p ON p.id = r.profile_id
       WHERE r.event_id = ? AND r.rsvp = ? AND p.global_status = 'Active'
         AND p.voice_part <> '' AND p.do_not_email = 0 ${preferenceClause}
         AND NOT EXISTS (
           SELECT 1 FROM communication_suppressions s
           WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
         )
       ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
       LIMIT 500`,
      targetEventId,
      rsvp,
    )
    .toArray();
}

function readOtherEventRecipients(
  storage: DurableObjectStorage,
  eventId: string,
  kind: "event_reminder" | "rsvp_follow_up",
): readonly RecipientRow[] {
  if (kind === "event_reminder") {
    return storage.sql
      .exec<RecipientRow>(
        `SELECT p.id AS profileId, p.display_name AS recipientName,
           p.phone AS phone
         FROM profiles p
         LEFT JOIN event_rosters r ON r.profile_id = p.id AND r.event_id = ?
         WHERE p.global_status = 'Active'
           AND p.do_not_email = 0
           AND p.receive_other_event_reminders = 1
           AND (r.rsvp = 'Yes' OR p.receive_all_communications = 1)
           AND NOT EXISTS (
             SELECT 1 FROM communication_suppressions s
             WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
           )
         ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
         LIMIT 500`,
        eventId,
      )
      .toArray();
  }

  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly other_event_audience_json: string;
    }>("SELECT other_event_audience_json FROM events WHERE id = ? LIMIT 1", eventId)
    .toArray()
    .at(0);
  if (!row) return [];

  let audience: OtherEventAudience = {
    type: "everyone",
  };
  if (row.other_event_audience_json) {
    try {
      const parsed: unknown = JSON.parse(row.other_event_audience_json);
      const result = otherEventAudienceSchema.safeParse(parsed);
      if (result.success) {
        audience = result.data;
      }
    } catch {
      // default everyone
    }
  }

  const params: unknown[] = [];
  let audienceClause = "";
  if (audience.type === "targeted") {
    const voiceParts = audience.voiceParts ?? [];
    const profileIds = audience.profileIds ?? [];
    if (voiceParts.length === 0 && profileIds.length === 0) {
      return [];
    }
    const conditions: string[] = [];
    if (voiceParts.length > 0) {
      conditions.push("p.voice_part IN (SELECT value FROM json_each(?))");
      params.push(JSON.stringify(voiceParts));
    }
    if (profileIds.length > 0) {
      conditions.push("p.id IN (SELECT value FROM json_each(?))");
      params.push(JSON.stringify(profileIds));
    }
    audienceClause = `AND (${conditions.join(" OR ")})`;
  }
  params.push(eventId);

  return storage.sql
    .exec<RecipientRow>(
      `SELECT p.id AS profileId, p.display_name AS recipientName,
         p.phone AS phone
       FROM profiles p
       WHERE p.global_status = 'Active'
         AND p.do_not_email = 0
         AND p.receive_other_event_reminders = 1
         ${audienceClause}
         AND NOT EXISTS (
           SELECT 1 FROM event_rosters r
           WHERE r.event_id = ? AND r.profile_id = p.id AND r.rsvp IN ('Yes', 'No')
         )
         AND NOT EXISTS (
           SELECT 1 FROM communication_suppressions s
           WHERE s.profile_id = p.id AND s.channel = 'email' AND s.active = 1
         )
       ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
       LIMIT 500`,
      ...params,
    )
    .toArray();
}

interface EventSummaryRow {
  readonly [column: string]: SqlStorageValue;
  readonly callTime: string;
  readonly details: string;
  readonly durationMinutes: number | null;
  readonly exemptFromRsvpProcessing: number;
  readonly id: string;
  readonly location: string;
  readonly parentPerformanceId: string | null;
  readonly startsAt: string;
  readonly title: string;
  readonly type: string;
  readonly venueAddress: string;
  readonly venueName: string;
}

function readEventSummary(storage: DurableObjectStorage, eventId: string): EventSummaryRow | null {
  return (
    storage.sql
      .exec<EventSummaryRow>(
        `SELECT e.id, e.title, e.type, e.starts_at AS startsAt,
         e.duration_minutes AS durationMinutes, e.call_time AS callTime,
         e.exempt_from_rsvp_processing AS exemptFromRsvpProcessing,
         e.location, e.details, e.parent_performance_id AS parentPerformanceId,
         COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.id = ? AND e.is_archived = 0 AND e.is_canceled = 0 LIMIT 1`,
        eventId,
      )
      .toArray()
      .at(0) ?? null
  );
}

function eventIdFromCommunicationJobKey(idempotencyKey: string): string | null {
  const parts = idempotencyKey.split(":");
  return parts.at(-2) === "retry" ? (parts.at(-3) ?? null) : (parts.at(-1) ?? null);
}

function readEventCommunicationJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
  kind: "event_reminder" | "rsvp_follow_up",
  rsvp: "Pending" | "Yes",
): Response {
  const org = identity(storage);
  if (org?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const parsedJobId = z.uuid().safeParse(jobId);
  if (!parsedJobId.success) {
    return Response.json({ code: `${kind}_job_not_found` }, { status: 404 });
  }
  const job = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey FROM scheduled_job_outbox
       WHERE job_id = ? AND kind = ? LIMIT 1`,
      parsedJobId.data,
      kind,
    )
    .toArray()
    .at(0);
  const eventId = job ? eventIdFromCommunicationJobKey(job.idempotencyKey) : null;
  if (!eventId) {
    return Response.json({ code: `${kind}_job_not_found` }, { status: 404 });
  }
  const event = readEventSummary(storage, eventId);
  if (!event) {
    return Response.json({ code: `${kind}_job_not_found` }, { status: 404 });
  }
  // The applicable preference follows the reminder's own event type: a linked
  // Rehearsal honors the rehearsal preference even though its roster
  // eligibility is inherited from the parent Performance.
  const recipients =
    kind === "rsvp_follow_up" &&
    event.type === "Performance" &&
    event.exemptFromRsvpProcessing === 1
      ? []
      : event.type === "Other"
        ? readOtherEventRecipients(storage, eventId, kind)
        : readRsvpYesRecipients(
            storage,
            eventId,
            rsvp,
            kind === "event_reminder" ? eventReminderPreferenceKind(event.type) : null,
          );
  return Response.json({
    event: {
      callTime: event.callTime,
      details: event.details,
      durationMinutes: event.durationMinutes,
      id: event.id,
      location: event.location,
      parentPerformanceId: event.parentPerformanceId,
      startsAt: event.startsAt,
      title: event.title,
      type: event.type,
      timezone: org.timezone,
      venueAddress: event.venueAddress,
      venueName: event.venueName,
    },
    eventId,
    recipients,
  });
}

export function readEventReminderJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  return readEventCommunicationJobFromStore(
    storage,
    organizationId,
    jobId,
    "event_reminder",
    "Yes",
  );
}

export function readRsvpFollowUpJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  return readEventCommunicationJobFromStore(
    storage,
    organizationId,
    jobId,
    "rsvp_follow_up",
    "Pending",
  );
}

interface AttendanceRosterRow {
  readonly [column: string]: SqlStorageValue;
  readonly attendance: string;
  readonly displayName: string;
  readonly profileId: string;
  readonly rsvp: string;
  readonly voicePart: string;
}

interface ReportProfileRow {
  readonly [column: string]: SqlStorageValue;
  readonly displayName: string;
  readonly doNotEmail: number;
  readonly emailSuppressed: number;
  readonly globalStatus: string;
  readonly id: string;
  readonly receiveAttendanceReports: number;
}

interface LinkedRehearsalRosterRow {
  readonly [column: string]: SqlStorageValue;
  readonly attendance: string;
  readonly displayName: string | null;
  readonly eventId: string;
  readonly eventStartsAt: string;
  readonly eventTitle: string;
  readonly profileId: string | null;
  readonly rsvp: string | null;
}

function isAllowedAttendanceReportEvent(event: EventSummaryRow | null): boolean {
  if (!event) {
    return false;
  }
  return event.type === "Performance" || event.type === "Rehearsal";
}

function resolvePerformanceEventId(event: EventSummaryRow): string | null {
  if (event.type === "Performance") {
    return event.id;
  }
  if (event.parentPerformanceId && event.parentPerformanceId.length > 0) {
    return event.parentPerformanceId;
  }
  return null;
}

function readPerformerProfileIds(
  storage: DurableObjectStorage,
  eventId: string,
): readonly string[] {
  return storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly profileId: string }>(
      `SELECT r.profile_id AS profileId FROM event_rosters r
       JOIN profiles p ON p.id = r.profile_id
       WHERE r.event_id = ? AND r.rsvp = 'Yes' AND p.global_status = 'Active'
         AND p.voice_part <> ''`,
      eventId,
    )
    .toArray()
    .map(({ profileId }) => profileId);
}

function readLinkedRehearsalRows(
  storage: DurableObjectStorage,
  performanceEventId: string | null,
  maxStartsAt: string,
): readonly LinkedRehearsalRosterRow[] {
  if (!performanceEventId) {
    return [];
  }
  return storage.sql
    .exec<LinkedRehearsalRosterRow>(
      `SELECT e.id AS eventId, e.title AS eventTitle, e.starts_at AS eventStartsAt,
         r.profile_id AS profileId, p.display_name AS displayName,
         r.rsvp, r.attendance
       FROM events e
       LEFT JOIN event_rosters r ON r.event_id = e.id
       LEFT JOIN profiles p ON p.id = r.profile_id
       WHERE e.parent_performance_id = ? AND e.type = 'Rehearsal'
         AND e.is_archived = 0 AND e.is_canceled = 0
         AND e.starts_at <= ?
       ORDER BY e.starts_at, e.id, p.display_name COLLATE NOCASE, p.id
       LIMIT 500`,
      performanceEventId,
      maxStartsAt,
    )
    .toArray();
}

function readAttendanceReportJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  const org = identity(storage);
  if (org?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const parsedJobId = z.uuid().safeParse(jobId);
  if (!parsedJobId.success) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const job = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey FROM scheduled_job_outbox
       WHERE job_id = ? AND kind = 'attendance_report' LIMIT 1`,
      parsedJobId.data,
    )
    .toArray()
    .at(0);
  const eventId = job?.idempotencyKey.split(":")[2];
  if (!eventId) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const event = readEventSummary(storage, eventId);
  if (!isAllowedAttendanceReportEvent(event) || !event) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const configuration = readRosterAutomationConfiguration(storage);
  const roster = storage.sql
    .exec<AttendanceRosterRow>(
      `SELECT p.id AS profileId, p.display_name AS displayName,
         p.voice_part AS voicePart, r.rsvp, r.attendance
       FROM event_rosters r
       JOIN profiles p ON p.id = r.profile_id
       WHERE r.event_id = ?
       ORDER BY p.display_name COLLATE NOCASE ASC, p.id ASC
       LIMIT 500`,
      eventId,
    )
    .toArray();
  const reportProfiles = storage.sql
    .exec<ReportProfileRow>(
      `SELECT id, display_name AS displayName, global_status AS globalStatus,
         do_not_email AS doNotEmail, receive_attendance_reports AS receiveAttendanceReports,
         EXISTS (
           SELECT 1 FROM communication_suppressions s
           WHERE s.profile_id = profiles.id AND s.channel = 'email' AND s.active = 1
         ) AS emailSuppressed
       FROM profiles WHERE global_status = 'Active' LIMIT 500`,
    )
    .toArray();
  const warningThreshold = configuration.attendanceReportWarningThreshold;
  const performanceEventId = resolvePerformanceEventId(event);
  const performerProfileIds = readPerformerProfileIds(storage, performanceEventId ?? event.id);
  const linkedRehearsalRows = readLinkedRehearsalRows(storage, performanceEventId, event.startsAt);
  return Response.json({
    event: {
      callTime: event.callTime,
      details: event.details,
      durationMinutes: event.durationMinutes,
      id: event.id,
      location: event.location,
      parentPerformanceId: event.parentPerformanceId ?? null,
      startsAt: event.startsAt,
      title: event.title,
      type: event.type,
      timezone: org.timezone,
      venueAddress: event.venueAddress,
      venueName: event.venueName,
    },
    eventId,
    performerProfileIds,
    reportProfiles,
    linkedRehearsalRows,
    recipients: [],
    roster,
    warningThreshold,
  });
}

export function prepareAttendanceReportJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  const org = identity(storage);
  if (org?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const parsedJobId = z.uuid().safeParse(jobId);
  if (!parsedJobId.success) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const eventId = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey FROM scheduled_job_outbox
       WHERE job_id = ? AND kind = 'attendance_report' LIMIT 1`,
      parsedJobId.data,
    )
    .toArray()
    .at(0)
    ?.idempotencyKey.split(":")
    .at(-1);
  if (!eventId) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const event = readEventSummary(storage, eventId);
  if (!isAllowedAttendanceReportEvent(event) || !event) {
    return Response.json({ code: "attendance_report_job_not_found" }, { status: 404 });
  }
  const finalizedAt = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE event_rosters SET attendance = 'Absent' WHERE event_id = ? AND attendance = 'Pending'",
      eventId,
    );
    const finalizedCount = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
        "SELECT changes() AS count",
      )
      .one().count;
    if (finalizedCount > 0) {
      storage.sql.exec(
        `INSERT OR IGNORE INTO audit_events
          (id, actor_type, actor_id, action, target_type, target_id,
           request_id, change_summary, occurred_at)
         VALUES (?, 'organization_system', 'system:scheduler',
           'organization.attendance.finalized', 'event', ?, ?, ?, ?)`,
        `attendance-finalize:${parsedJobId.data}`,
        eventId,
        parsedJobId.data,
        JSON.stringify({ markedAbsent: finalizedCount }),
        finalizedAt,
      );
    }
  });
  return readAttendanceReportJobFromStore(storage, organizationId, jobId);
}

const eventReminderResultSchema = z.object({
  attempt: z.number().int().min(1).max(10),
  idempotencyKey: z.string().min(1).max(256),
  jobId: z.uuid(),
  organizationId: z.string().min(1).max(128),
  status: z.enum(["failed", "sent", "terminal"]),
});

export function clearUnsuccessfulEventReminderMarkers(storage: DurableObjectStorage): void {
  storage.sql.exec(
    `UPDATE events
     SET reminder_sent_at = NULL
     WHERE reminder_sent_at IS NOT NULL
       AND EXISTS (
         SELECT 1
         FROM scheduled_job_outbox o
         LEFT JOIN job_ledger l ON l.job_id = o.job_id
         WHERE o.kind = 'event_reminder'
           AND o.idempotency_key =
             'event-reminder:' ||
             (SELECT organization_id FROM organization_metadata LIMIT 1) || ':' || events.id
           AND COALESCE(l.status, '') != 'completed'
       )`,
  );
}

export function recordEventReminderResult(storage: DurableObjectStorage, input: unknown): Response {
  const parsed = eventReminderResultSchema.safeParse(input);
  if (!parsed.success) {
    return Response.json({ code: "invalid_event_reminder_result" }, { status: 400 });
  }
  const identity = storage.sql
    .exec<{ readonly organizationId: string }>(
      "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0)?.organizationId;
  if (identity !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const job = storage.sql
    .exec<{ readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey
       FROM scheduled_job_outbox WHERE job_id = ? AND kind = 'event_reminder' LIMIT 1`,
      parsed.data.jobId,
    )
    .toArray()
    .at(0);
  const prefix = `event-reminder:${parsed.data.organizationId}:`;
  if (
    job?.idempotencyKey !== parsed.data.idempotencyKey ||
    !job.idempotencyKey.startsWith(prefix)
  ) {
    return Response.json({ code: "event_reminder_not_found" }, { status: 404 });
  }
  const ledger = storage.sql
    .exec<{ status: string; attempt: number; jobId: string }>(
      "SELECT status,attempt,job_id AS jobId FROM job_ledger WHERE idempotency_key=?",
      job.idempotencyKey,
    )
    .toArray()
    .at(0);
  if (
    ledger &&
    (ledger.jobId !== parsed.data.jobId ||
      ledger.status === "completed" ||
      (parsed.data.status !== "terminal" && ledger.attempt > parsed.data.attempt))
  )
    return Response.json({ recorded: true });
  const eventId = job.idempotencyKey.slice(prefix.length).split(":retry:", 1)[0];
  const event = storage.sql
    .exec<{ readonly id: string }>("SELECT id FROM events WHERE id = ? LIMIT 1", eventId)
    .toArray()
    .at(0);
  if (!event) return Response.json({ code: "event_reminder_not_found" }, { status: 404 });
  const now = new Date().toISOString();
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE events SET reminder_sent_at = ? WHERE id = ?",
      parsed.data.status === "sent" ? now : null,
      eventId,
    );
    if (parsed.data.status === "terminal") {
      storage.sql.exec(
        `INSERT INTO job_ledger
          (idempotency_key, job_id, kind, status, attempt, claimed_at, failed_at)
         VALUES (?, ?, 'event_reminder', 'failed', ?, ?, ?)
         ON CONFLICT(idempotency_key) DO UPDATE SET
           status = 'failed', attempt = MAX(job_ledger.attempt, excluded.attempt),
           completed_at = NULL, failed_at = excluded.failed_at`,
        parsed.data.idempotencyKey,
        parsed.data.jobId,
        parsed.data.attempt,
        now,
        now,
      );
    }
  });
  return Response.json({ recorded: true });
}
