import {
  datePartInTimeZone,
  endOfLocalDate,
  isRsvpDeadlinePassed,
  performanceHasEnded,
  rsvpDeadlineFromDate,
} from "@choir/domain";

import { insertAudit } from "./audit";
import { profileHasVoicePart, readProfiles, readTimezone } from "./store";
import type {
  EventRsvpChange,
  RawEventRow,
  StatusAutomationActor,
  StoredEventRow,
  StoredPerformanceRow,
  StoredProfileRow,
} from "./types";

interface RawActiveEventRow {
  readonly rsvpDeadlineDate: string | null;
  readonly [column: string]: SqlStorageValue;
  readonly id: string;
  readonly title: string;
  readonly startsAt: string;
  readonly durationMinutes: number | null;
  readonly isArchived: number;
  readonly isCanceled: number;
}

function toAttendance(value: string | undefined): "Absent" | "Pending" | "Present" {
  if (value === "Absent" || value === "Present") {
    return value;
  }
  return "Pending";
}

function toRsvp(value: string | undefined): "No" | "Pending" | "Yes" {
  if (value === "No" || value === "Yes") {
    return value;
  }
  return "Pending";
}

const activeEventColumns = `id, title, rsvp_deadline_date AS rsvpDeadlineDate, starts_at AS startsAt, duration_minutes AS durationMinutes,
  is_archived AS isArchived, is_canceled AS isCanceled`;

function readEndedPerformances(
  storage: DurableObjectStorage,
  now: Date,
  timezone: string,
  limit: number,
): readonly RawActiveEventRow[] {
  const ended: RawActiveEventRow[] = [];
  let cursor: RawActiveEventRow | undefined;
  while (ended.length < limit) {
    const page: RawActiveEventRow[] = storage.sql
      .exec<RawActiveEventRow>(
        `SELECT ${activeEventColumns} FROM events
       WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
         AND exempt_from_rsvp_processing = 0
         AND starts_at <= ?
         ${cursor ? "AND (starts_at < ? OR (starts_at = ? AND id < ?))" : ""}
       ORDER BY starts_at DESC, id DESC LIMIT 100`,
        now.toISOString(),
        ...(cursor ? [cursor.startsAt, cursor.startsAt, cursor.id] : []),
      )
      .toArray();
    for (const event of page) {
      if (performanceHasEnded(event, now, timezone)) ended.push(event);
      if (ended.length === limit) break;
    }
    if (page.length < 100) break;
    cursor = page.at(-1);
  }
  return ended;
}

function readFutureRecoveryPerformance(
  storage: DurableObjectStorage,
  profile: StoredProfileRow,
  now: Date,
): RawActiveEventRow | undefined {
  if (
    profile.globalStatus === "Active" ||
    profile.statusIsManual === 1 ||
    !profile.voicePart.trim()
  ) {
    return undefined;
  }
  return storage.sql
    .exec<RawActiveEventRow>(
      `SELECT e.id, e.title, e.rsvp_deadline_date AS rsvpDeadlineDate, e.starts_at AS startsAt, e.duration_minutes AS durationMinutes,
       e.is_archived AS isArchived, e.is_canceled AS isCanceled
       FROM event_rosters r JOIN events e ON e.id = r.event_id
       WHERE r.profile_id = ? AND r.rsvp = 'Yes'
         AND e.type = 'Performance' AND e.is_archived = 0 AND e.is_canceled = 0
         AND e.exempt_from_rsvp_processing = 0
         AND e.starts_at > ?
       ORDER BY e.starts_at, e.id LIMIT 1`,
      profile.id,
      now.toISOString(),
    )
    .toArray()
    .at(0);
}

// Both dates are YYYY-MM-DD in the Organization timezone. The entire deadline day is open.
export function pastRsvpDate(deadline: string | null, today: string): boolean {
  return Boolean(deadline && deadline < today);
}

/** Domain decisions need at most ten ended events and the earliest future Yes RSVP.
 * Preview also needs the latest ten events. Never materialize the full roster × history.
 */
export function readPerformances(
  storage: DurableObjectStorage,
  profileIds?: readonly string[],
  options: {
    readonly now?: Date;
    readonly timezone?: string;
    readonly endedLimit?: number;
    readonly includeRecent?: boolean;
  } = {},
): readonly StoredPerformanceRow[] {
  const now = options.now ?? new Date();
  const timezone = options.timezone ?? readTimezone(storage);
  const targetProfiles = readProfiles(storage, profileIds);
  if (targetProfiles.length === 0) return [];
  const events = new Map<string, RawActiveEventRow>();
  for (const event of readEndedPerformances(storage, now, timezone, options.endedLimit ?? 10)) {
    events.set(event.id, event);
  }
  if (options.includeRecent !== false) {
    for (const event of storage.sql.exec<RawActiveEventRow>(
      `SELECT ${activeEventColumns} FROM events
       WHERE type = 'Performance' AND is_archived = 0 AND is_canceled = 0
         AND exempt_from_rsvp_processing = 0
       ORDER BY starts_at DESC, id DESC LIMIT 10`,
    ))
      events.set(event.id, event);
  }

  const today = datePartInTimeZone(now, timezone);
  const result: StoredPerformanceRow[] = [];
  for (const profile of targetProfiles) {
    const profileEvents = new Map(events);
    const future = readFutureRecoveryPerformance(storage, profile, now);
    if (future) profileEvents.set(future.id, future);
    if (profileEvents.size === 0) continue;
    const rosterMap = new Map(
      storage.sql
        .exec<{
          readonly eventId: string;
          readonly attendance: string;
          readonly rsvp: string;
        }>(
          `SELECT event_id AS eventId, attendance, rsvp FROM event_rosters
       WHERE profile_id = ? AND event_id IN (SELECT value FROM json_each(?))`,
          profile.id,
          JSON.stringify([...profileEvents.keys()]),
        )
        .toArray()
        .map((row) => [row.eventId, row]),
    );
    for (const event of profileEvents.values()) {
      const roster = rosterMap.get(event.id);
      result.push({
        attendance: toAttendance(roster?.attendance),
        durationMinutes: event.durationMinutes,
        id: event.id,
        isArchived: event.isArchived === 1,
        isCanceled: event.isCanceled === 1,
        profileId: profile.id,
        rsvp: toRsvp(roster?.rsvp),
        rsvpDeadlinePassed: pastRsvpDate(event.rsvpDeadlineDate, today),
        startsAt: event.startsAt,
        title: event.title,
      });
    }
  }
  return result;
}

export function performancesByProfile(
  performances: readonly StoredPerformanceRow[],
): ReadonlyMap<string, readonly StoredPerformanceRow[]> {
  const map = new Map<string, StoredPerformanceRow[]>();
  for (const performance of performances) {
    const records = map.get(performance.profileId);
    if (records) records.push(performance);
    else map.set(performance.profileId, [performance]);
  }
  return map;
}

export function recordEventRsvpChange(
  storage: DurableObjectStorage,
  change: EventRsvpChange,
): boolean {
  const event = storage.sql
    .exec<{ readonly type: "Performance" | "Rehearsal" | "Other" }>(
      "SELECT type FROM events WHERE id = ? LIMIT 1",
      change.eventId,
    )
    .toArray()
    .at(0);
  if (event?.type !== "Other" && !profileHasVoicePart(storage, change.profileId)) return false;
  const existing = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly rsvp: "No" | "Pending" | "Yes";
      readonly rsvpNote: string;
    }>(
      "SELECT rsvp, rsvp_note AS rsvpNote FROM event_rosters WHERE event_id = ? AND profile_id = ? LIMIT 1",
      change.eventId,
      change.profileId,
    )
    .toArray()
    .at(0);
  const previous = existing?.rsvp ?? "Pending";
  const requestedNote = change.newRsvp === "No" ? change.rsvpNote : "";
  if (existing && previous === change.newRsvp) {
    if (existing.rsvpNote === requestedNote) return false;
    storage.sql.exec(
      `UPDATE event_rosters SET rsvp_note = ?, updated_at = ?
       WHERE event_id = ? AND profile_id = ?`,
      requestedNote,
      change.occurredAt,
      change.eventId,
      change.profileId,
    );
    insertAudit(
      storage,
      change.actor,
      "event.rsvp.note_updated",
      "event_roster",
      `${change.eventId}:${change.profileId}`,
      {
        automatic: change.automatic,
        rsvp: change.newRsvp,
        reason: change.reason,
      },
      change.occurredAt,
    );
    return true;
  }
  storage.sql.exec(
    `INSERT INTO event_rosters (event_id, profile_id, rsvp, rsvp_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(event_id, profile_id) DO UPDATE SET
       rsvp = excluded.rsvp, rsvp_note = excluded.rsvp_note, updated_at = excluded.updated_at`,
    change.eventId,
    change.profileId,
    change.newRsvp,
    requestedNote,
    change.occurredAt,
    change.occurredAt,
  );
  if (!existing && change.newRsvp === "Pending") {
    insertAudit(
      storage,
      change.actor,
      "event.rsvp.updated",
      "event_roster",
      `${change.eventId}:${change.profileId}`,
      {
        automatic: change.automatic,
        newRsvp: change.newRsvp,
        previousRsvp: null,
        reason: change.reason,
      },
      change.occurredAt,
    );
    return false;
  }
  storage.sql.exec(
    `INSERT INTO event_rsvp_history
      (id, event_id, profile_id, previous_rsvp, new_rsvp, reason, automatic,
       actor_type, actor_id, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    change.eventId,
    change.profileId,
    previous,
    change.newRsvp,
    change.reason,
    change.automatic ? 1 : 0,
    change.actor.actorType,
    change.actor.actorId,
    change.occurredAt,
  );
  insertAudit(
    storage,
    change.actor,
    change.automatic ? "event.rsvp.automated" : "event.rsvp.updated",
    "event_roster",
    `${change.eventId}:${change.profileId}`,
    {
      automatic: change.automatic,
      newRsvp: change.newRsvp,
      previousRsvp: previous,
      reason: change.reason,
    },
    change.occurredAt,
  );
  return true;
}

function linkedEventIdsForPresentRehearsal(
  storage: DurableObjectStorage,
  eventId: string,
  profileId: string,
): readonly string[] {
  const linkInfo = storage.sql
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
  if (linkInfo?.linkedSeriesId) {
    const seriesNights = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly id: string;
        readonly rsvp: string;
      }>(
        `SELECT e.id, COALESCE(r.rsvp, 'Pending') AS rsvp
         FROM events e
         LEFT JOIN event_rosters r ON r.event_id = e.id AND r.profile_id = ?
         WHERE e.series_id = ? AND e.type = 'Performance'
           AND e.is_archived = 0 AND e.is_canceled = 0`,
        profileId,
        linkInfo.linkedSeriesId,
      )
      .toArray();
    if (seriesNights.some((night) => night.rsvp === "Yes")) return [];
    // Reconcile Pending nights only; preserve explicit per-night No responses.
    return seriesNights.filter((night) => night.rsvp === "Pending").map((night) => night.id);
  }
  if (!linkInfo?.parentPerformanceId) return [];
  const parent = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      "SELECT id FROM events WHERE id = ? AND type = 'Performance' AND is_archived = 0 AND is_canceled = 0 LIMIT 1",
      linkInfo.parentPerformanceId,
    )
    .toArray()
    .at(0);
  return parent ? [parent.id] : [];
}

export function reconcilePresentAttendance(
  storage: DurableObjectStorage,
  input: {
    readonly actor: StatusAutomationActor;
    readonly eventId: string;
    readonly profileId: string;
    readonly occurredAt: string;
  },
): number {
  const event = storage.sql
    .exec<RawEventRow>(
      "SELECT type, starts_at AS startsAt, duration_minutes AS durationMinutes, is_canceled AS isCanceled FROM events WHERE id = ? LIMIT 1",
      input.eventId,
    )
    .toArray()
    .at(0);
  if (!event || event.isCanceled === true || event.isCanceled === 1) return 0;
  const events =
    event.type === "Rehearsal"
      ? [
          input.eventId,
          ...linkedEventIdsForPresentRehearsal(storage, input.eventId, input.profileId),
        ]
      : [input.eventId];
  let changes = 0;
  for (const eventId of events) {
    if (
      recordEventRsvpChange(storage, {
        actor: input.actor,
        automatic: true,
        eventId,
        newRsvp: "Yes",
        occurredAt: input.occurredAt,
        profileId: input.profileId,
        reason:
          eventId === input.eventId
            ? "Present attendance reconciled the RSVP to Yes."
            : "Linked rehearsal attendance reconciled the parent Performance RSVP to Yes.",
        rsvpNote: "",
      })
    ) {
      changes += 1;
    }
  }
  return changes;
}

function isEventCanceled(isCanceled: boolean | number | undefined): boolean {
  return isCanceled === true || isCanceled === 1;
}

function isSelfServiceRsvpOpen(
  event: StoredEventRow & {
    readonly otherEventRsvpMode?: "off" | "optional" | "response_requested" | null | undefined;
  },
  isCanceled: boolean,
  beforeStart: boolean,
  deadlinePassed: boolean,
  rehearsalCutoffPassed: boolean,
): boolean {
  if (isCanceled) return false;
  if (event.type === "Rehearsal") return !rehearsalCutoffPassed;
  if (!beforeStart) return false;
  if (event.type === "Other") return event.otherEventRsvpMode !== "off";
  return !deadlinePassed;
}

export function decorateEventWithRsvpDeadline(
  event: StoredEventRow & {
    readonly otherEventRsvpMode?: "off" | "optional" | "response_requested" | null | undefined;
  },
  timezone: string,
  now = new Date(),
): {
  readonly rsvpDeadlineAt: string | null;
  readonly rsvpDeadlineDate: string | null;
  readonly rsvpDeadlinePassed: boolean;
  readonly rsvpSelfServiceOpen: boolean;
} {
  const isCanceled = isEventCanceled(event.isCanceled);
  const isRsvpExempt =
    event.exemptFromRsvpProcessing === true || event.exemptFromRsvpProcessing === 1;
  const deadline =
    event.type === "Performance" && !isCanceled && !isRsvpExempt
      ? rsvpDeadlineFromDate(event.rsvpDeadlineDate ?? "", timezone)
      : null;
  const startsAt = new Date(event.startsAt);
  const beforeStart = Number.isFinite(startsAt.getTime()) && startsAt.getTime() > now.getTime();
  const deadlinePassed = isRsvpDeadlinePassed(deadline, now);
  const rehearsalEndOfDay =
    event.type === "Rehearsal" && Number.isFinite(startsAt.getTime())
      ? endOfLocalDate(datePartInTimeZone(startsAt, timezone), timezone)
      : null;
  const rehearsalCutoffPassed =
    rehearsalEndOfDay !== null ? now.getTime() > rehearsalEndOfDay.getTime() : !beforeStart;
  return {
    rsvpDeadlineAt: deadline?.deadlineAt ?? null,
    rsvpDeadlineDate: deadline?.deadlineDate ?? null,
    rsvpDeadlinePassed: deadlinePassed,
    rsvpSelfServiceOpen: isSelfServiceRsvpOpen(
      event,
      isCanceled,
      beforeStart,
      deadlinePassed,
      rehearsalCutoffPassed,
    ),
  };
}
