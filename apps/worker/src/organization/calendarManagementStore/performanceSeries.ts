import type {
  ApplyToSeriesFields,
  CreatePerformanceSeriesRequest,
  PublicRsvpSeries,
} from "@choir/contracts";
import { isEmergencyRsvpCancelOpen } from "@choir/domain";
import { z } from "zod";

import {
  decorateEventWithRsvpDeadline,
  readRosterAutomationConfiguration,
} from "../statusAutomationStore";
import { updateEventRsvp } from "./rsvp";
import { identityMatches, insertAudit, recordExists } from "./shared";

export interface SeriesActorInput {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export interface SeriesStoreError {
  readonly code: string;
  readonly ok: false;
  readonly status: 400 | 403 | 404 | 409 | 422;
}

interface StoredSeriesEventRow {
  readonly [column: string]: SqlStorageValue;
  readonly id: string;
  readonly isArchived: number;
  readonly isCanceled: number;
  readonly seriesId: string | null;
  readonly type: string;
}

interface SeriesNightDetailRow {
  readonly [column: string]: SqlStorageValue;
  readonly attendance: "Absent" | "Pending" | "Present";
  readonly callTime: string;
  readonly details: string;
  readonly durationMinutes: number | null;
  readonly exemptFromRsvpProcessing: number;
  readonly id: string;
  readonly isCanceled: number;
  readonly location: string;
  readonly rsvp: "No" | "Pending" | "Yes";
  readonly rsvpDeadlineDate: string | null;
  readonly rsvpNote: string;
  readonly startsAt: string;
  readonly title: string;
  readonly venueAddress: string;
  readonly venueName: string;
}

export function createPerformanceSeriesInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  input: CreatePerformanceSeriesRequest,
  occurredAt = new Date().toISOString(),
):
  | {
      readonly eventIds: readonly string[];
      readonly ok: true;
      readonly series: {
        readonly createdAt: string;
        readonly eventIds: readonly string[];
        readonly id: string;
        readonly name: string;
        readonly updatedAt: string;
      };
    }
  | SeriesStoreError {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  if (!recordExists(storage, "venues", input.venueId)) {
    return { code: "venue_not_found", ok: false, status: 404 };
  }
  if (input.performances.length < 2) {
    return { code: "series_requires_two_performances", ok: false, status: 400 };
  }
  const seriesId = crypto.randomUUID();
  const eventIds = input.performances.map(() => crypto.randomUUID());

  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO performance_series (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      seriesId,
      input.seriesName,
      occurredAt,
      occurredAt,
    );
    for (let index = 0; index < input.performances.length; index++) {
      const night = input.performances[index];
      const eventId = eventIds[index];
      if (!night || !eventId) continue;
      storage.sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, duration_minutes, call_time, location, venue_id,
           parent_performance_id, series_id, linked_series_id, details, public_details,
           public_graphic_file_id, publish_on_website, rsvp_follow_up_lead_hours,
           rsvp_follow_up_mode, rsvp_deadline_date, exempt_from_donations_processing,
           exempt_from_rsvp_processing, advance_price_cents, day_of_price_cents,
           doors_open_time, is_ticketing_enabled, ticket_sales_open_at, ticket_capacity,
           set_list_json, set_list_approved, set_list_default_transition_seconds,
           other_event_rsvp_mode, other_event_staffing_goal, other_event_audience_json,
           is_archived, is_canceled, created_at, updated_at)
         VALUES (?, ?, 'Performance', ?, ?, ?, ?, ?, NULL, ?, NULL, ?, '', NULL, 0, ?, ?, ?, ?, ?, 0, 0, '', 0, NULL, NULL, '[]', 0, 0, 'off', NULL, '{"type":"everyone","profileIds":[],"voiceParts":[]}', 0, 0, ?, ?)`,
        eventId,
        night.title,
        night.startsAt,
        input.durationMinutes,
        night.callTime,
        input.location,
        input.venueId,
        seriesId,
        input.details,
        input.rsvpFollowUpLeadHours,
        input.rsvpFollowUpMode,
        input.rsvpDeadlineDate,
        input.exemptFromDonationsProcessing ? 1 : 0,
        input.exemptFromRsvpProcessing ? 1 : 0,
        occurredAt,
        occurredAt,
      );
    }
    insertAudit(
      storage,
      actor,
      "performance_series.created",
      "performance_series",
      seriesId,
      { eventIds, name: input.seriesName },
      occurredAt,
    );
  });

  return {
    eventIds,
    ok: true,
    series: {
      createdAt: occurredAt,
      eventIds,
      id: seriesId,
      name: input.seriesName,
      updatedAt: occurredAt,
    },
  };
}

export function groupPerformanceSeriesInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  input: { readonly eventIds: readonly string[]; readonly name: string },
  occurredAt = new Date().toISOString(),
):
  | {
      readonly ok: true;
      readonly series: {
        readonly createdAt: string;
        readonly eventIds: readonly string[];
        readonly id: string;
        readonly name: string;
        readonly updatedAt: string;
      };
    }
  | SeriesStoreError {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const uniqueIds = [...new Set(input.eventIds)];
  if (uniqueIds.length < 2 || uniqueIds.length !== input.eventIds.length) {
    return { code: "series_requires_two_performances", ok: false, status: 400 };
  }
  const rows = storage.sql
    .exec<StoredSeriesEventRow>(
      `SELECT id, type, is_archived AS isArchived, is_canceled AS isCanceled, series_id AS seriesId
       FROM events
       WHERE id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(uniqueIds),
    )
    .toArray();
  if (rows.length !== uniqueIds.length) {
    return { code: "event_not_found", ok: false, status: 404 };
  }
  for (const row of rows) {
    if (row.isArchived === 1) {
      return { code: "event_not_found", ok: false, status: 404 };
    }
    if (row.type !== "Performance") {
      return { code: "series_requires_performances_only", ok: false, status: 409 };
    }
    if (row.seriesId !== null) {
      return { code: "event_already_in_series", ok: false, status: 409 };
    }
  }
  const seriesId = crypto.randomUUID();
  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO performance_series (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      seriesId,
      input.name,
      occurredAt,
      occurredAt,
    );
    storage.sql.exec(
      `UPDATE events SET series_id = ?, updated_at = ?
       WHERE id IN (SELECT value FROM json_each(?))`,
      seriesId,
      occurredAt,
      JSON.stringify(uniqueIds),
    );
    insertAudit(
      storage,
      actor,
      "performance_series.grouped",
      "performance_series",
      seriesId,
      { eventIds: uniqueIds, name: input.name },
      occurredAt,
    );
  });
  return {
    ok: true,
    series: {
      createdAt: occurredAt,
      eventIds: uniqueIds,
      id: seriesId,
      name: input.name,
      updatedAt: occurredAt,
    },
  };
}

export function renamePerformanceSeriesInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  input: { readonly name: string; readonly seriesId: string },
  occurredAt = new Date().toISOString(),
): { readonly name: string; readonly ok: true; readonly seriesId: string } | SeriesStoreError {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const exists = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM performance_series WHERE id = ? LIMIT 1",
      input.seriesId,
    )
    .toArray()
    .at(0);
  if (!exists) {
    return { code: "series_not_found", ok: false, status: 404 };
  }
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE performance_series SET name = ?, updated_at = ? WHERE id = ?",
      input.name,
      occurredAt,
      input.seriesId,
    );
    insertAudit(
      storage,
      actor,
      "performance_series.renamed",
      "performance_series",
      input.seriesId,
      { name: input.name },
      occurredAt,
    );
  });
  return { name: input.name, ok: true, seriesId: input.seriesId };
}

export function dissolveSeriesIfBelowMinimum(
  storage: DurableObjectStorage,
  seriesId: string,
  occurredAt: string,
): { readonly dissolved: boolean; readonly remainingEventId: string | null } {
  const remaining = storage.sql
    .exec<{ readonly id: string }>(
      `SELECT id FROM events
       WHERE series_id = ? AND is_archived = 0
       ORDER BY starts_at ASC, id ASC`,
      seriesId,
    )
    .toArray();
  if (remaining.length >= 2) {
    return { dissolved: false, remainingEventId: null };
  }
  const remainingEventId = remaining[0]?.id ?? null;
  if (remainingEventId) {
    storage.sql.exec(
      "UPDATE events SET series_id = NULL, updated_at = ? WHERE id = ?",
      occurredAt,
      remainingEventId,
    );
    // Re-link any series-attached rehearsals to the sole remaining Performance.
    storage.sql.exec(
      `UPDATE events
       SET parent_performance_id = ?, linked_series_id = NULL, updated_at = ?
       WHERE linked_series_id = ? AND is_archived = 0`,
      remainingEventId,
      occurredAt,
      seriesId,
    );
  } else {
    storage.sql.exec(
      `UPDATE events
       SET linked_series_id = NULL, updated_at = ?
       WHERE linked_series_id = ? AND is_archived = 0`,
      occurredAt,
      seriesId,
    );
  }
  storage.sql.exec("DELETE FROM performance_series WHERE id = ?", seriesId);
  return { dissolved: true, remainingEventId };
}

export function ungroupPerformanceSeriesInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  seriesId: string,
  occurredAt = new Date().toISOString(),
):
  | { readonly detachedRehearsalCount: number; readonly ok: true; readonly seriesId: string }
  | SeriesStoreError {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const exists = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM performance_series WHERE id = ? LIMIT 1",
      seriesId,
    )
    .toArray()
    .at(0);
  if (!exists) {
    return { code: "series_not_found", ok: false, status: 404 };
  }
  let detachedRehearsalCount = 0;
  storage.transactionSync(() => {
    detachedRehearsalCount = storage.sql
      .exec<{ readonly count: number }>(
        "SELECT COUNT(*) AS count FROM events WHERE linked_series_id = ? AND is_archived = 0",
        seriesId,
      )
      .one().count;
    storage.sql.exec(
      "UPDATE events SET series_id = NULL, updated_at = ? WHERE series_id = ?",
      occurredAt,
      seriesId,
    );
    storage.sql.exec(
      "UPDATE events SET linked_series_id = NULL, updated_at = ? WHERE linked_series_id = ?",
      occurredAt,
      seriesId,
    );
    storage.sql.exec("DELETE FROM performance_series WHERE id = ?", seriesId);
    insertAudit(
      storage,
      actor,
      "performance_series.ungrouped",
      "performance_series",
      seriesId,
      { detachedRehearsalCount },
      occurredAt,
    );
  });
  return { detachedRehearsalCount, ok: true, seriesId };
}

export function detachEventFromSeriesInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  input: { readonly eventId: string; readonly seriesId: string },
  occurredAt = new Date().toISOString(),
):
  | {
      readonly dissolved: boolean;
      readonly eventId: string;
      readonly ok: true;
      readonly seriesId: string;
    }
  | SeriesStoreError {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const row = storage.sql
    .exec<{ readonly id: string; readonly seriesId: string | null }>(
      "SELECT id, series_id AS seriesId FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
      input.eventId,
    )
    .toArray()
    .at(0);
  if (row?.seriesId !== input.seriesId) {
    return { code: "series_event_mismatch", ok: false, status: 404 };
  }
  let dissolved = false;
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE events SET series_id = NULL, updated_at = ? WHERE id = ?",
      occurredAt,
      input.eventId,
    );
    const result = dissolveSeriesIfBelowMinimum(storage, input.seriesId, occurredAt);
    dissolved = result.dissolved;
    insertAudit(
      storage,
      actor,
      "performance_series.event_detached",
      "performance_series",
      input.seriesId,
      { dissolved, eventId: input.eventId },
      occurredAt,
    );
  });
  return { dissolved, eventId: input.eventId, ok: true, seriesId: input.seriesId };
}

export function propagateSeriesFieldsToSiblings(
  storage: DurableObjectStorage,
  input: {
    readonly applyToSeriesFields: NonNullable<ApplyToSeriesFields>;
    readonly callTime: string;
    readonly details: string;
    readonly durationMinutes: number | null;
    readonly eventId: string;
    readonly location: string;
    readonly occurredAt: string;
    readonly rsvpDeadlineDate: string | null;
    readonly venueId: string | null;
  },
): number {
  if (input.applyToSeriesFields.length === 0) return 0;
  const source = storage.sql
    .exec<{ readonly seriesId: string | null; readonly type: string }>(
      "SELECT series_id AS seriesId, type FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
      input.eventId,
    )
    .toArray()
    .at(0);
  if (source?.type !== "Performance" || !source.seriesId) return 0;

  const setClauses: string[] = ["updated_at = ?"];
  const params: SqlStorageValue[] = [input.occurredAt];
  for (const field of new Set(input.applyToSeriesFields)) {
    if (field === "venue") {
      setClauses.push("venue_id = ?", "location = ?");
      params.push(input.venueId, input.location);
    } else if (field === "durationMinutes") {
      setClauses.push("duration_minutes = ?");
      params.push(input.durationMinutes);
    } else if (field === "rsvpDeadline") {
      setClauses.push("rsvp_deadline_date = ?");
      params.push(input.rsvpDeadlineDate);
    } else if (field === "callTime") {
      setClauses.push("call_time = ?");
      params.push(input.callTime);
    } else {
      setClauses.push("details = ?");
      params.push(input.details);
    }
  }
  const siblingIds = storage.sql
    .exec<{ readonly id: string }>(
      `SELECT id FROM events
       WHERE series_id = ? AND id <> ? AND is_archived = 0 AND is_canceled = 0`,
      source.seriesId,
      input.eventId,
    )
    .toArray()
    .map((row) => row.id);
  if (siblingIds.length === 0) return 0;
  storage.sql.exec(
    `UPDATE events SET ${setClauses.join(", ")}
     WHERE series_id = ? AND id <> ? AND is_archived = 0 AND is_canceled = 0`,
    ...params,
    source.seriesId,
    input.eventId,
  );
  return siblingIds.length;
}

export function readPublicSeriesRsvpDetailsFromStore(
  storage: DurableObjectStorage,
  input: {
    readonly eventId: string;
    readonly organizationId: string;
    readonly profileId: string;
    readonly readAt: string;
  },
): PublicRsvpSeries | null {
  if (!identityMatches(storage, input.organizationId)) return null;
  const origin = storage.sql
    .exec<{ readonly seriesId: string | null; readonly type: string }>(
      "SELECT series_id AS seriesId, type FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
      input.eventId,
    )
    .toArray()
    .at(0);
  if (origin?.type !== "Performance" || !origin.seriesId) return null;

  const seriesRow = storage.sql
    .exec<{ readonly id: string; readonly name: string }>(
      "SELECT id, name FROM performance_series WHERE id = ? LIMIT 1",
      origin.seriesId,
    )
    .toArray()
    .at(0);
  if (!seriesRow) return null;

  const timezone = storage.sql
    .exec<{ readonly timezone: string }>("SELECT timezone FROM organization_metadata LIMIT 1")
    .one().timezone;
  const configuration = readRosterAutomationConfiguration(storage);
  const now = new Date(input.readAt);

  const rows = storage.sql
    .exec<SeriesNightDetailRow>(
      `SELECT e.id, e.title, e.starts_at AS startsAt, e.call_time AS callTime,
         e.duration_minutes AS durationMinutes, e.location, e.details,
         e.rsvp_deadline_date AS rsvpDeadlineDate,
         e.exempt_from_rsvp_processing AS exemptFromRsvpProcessing,
         e.is_canceled AS isCanceled,
         COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress,
         COALESCE(r.rsvp, 'Pending') AS rsvp,
         COALESCE(r.attendance, 'Pending') AS attendance,
         COALESCE(r.rsvp_note, '') AS rsvpNote
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN event_rosters r ON r.event_id = e.id AND r.profile_id = ?
       WHERE e.series_id = ? AND e.type = 'Performance' AND e.is_archived = 0
       ORDER BY e.starts_at ASC, e.id ASC
       LIMIT 20`,
      input.profileId,
      seriesRow.id,
    )
    .toArray();
  if (rows.length < 2) return null;

  return {
    id: seriesRow.id,
    name: seriesRow.name,
    nights: rows.map((row) => {
      const deadlineFields = decorateEventWithRsvpDeadline(
        {
          durationMinutes: row.durationMinutes,
          exemptFromRsvpProcessing: row.exemptFromRsvpProcessing,
          isCanceled: row.isCanceled,
          otherEventRsvpMode: null,
          rsvpDeadlineDate: row.rsvpDeadlineDate,
          startsAt: row.startsAt,
          type: "Performance",
        },
        timezone,
        now,
      );
      const canEmergencyCancel = isEmergencyRsvpCancelOpen({
        attendance: row.attendance,
        currentRsvp: row.rsvp,
        eventType: "Performance",
        isCanceled: row.isCanceled === 1,
        now,
        rsvpDeadlinePassed: deadlineFields.rsvpDeadlinePassed,
        rsvpEmergencyCancelEnabled: configuration.rsvpEmergencyCancelEnabled,
        rsvpSelfServiceOpen: deadlineFields.rsvpSelfServiceOpen,
        startsAt: row.startsAt,
        timezone,
      });
      return {
        canEmergencyCancel,
        canSubmit: deadlineFields.rsvpSelfServiceOpen,
        event: {
          callTime: row.callTime,
          details: row.details,
          durationMinutes: row.durationMinutes,
          id: row.id,
          isCanceled: row.isCanceled === 1,
          location: row.location,
          rsvpDeadlineDate: row.rsvpDeadlineDate,
          startsAt: row.startsAt,
          timezone,
          title: row.title,
          venueAddress: row.venueAddress,
          venueName: row.venueName,
        },
        rsvp: row.rsvp,
        rsvpNote: row.rsvpNote,
      };
    }),
    originEventId: input.eventId,
  };
}

export interface BatchSeriesRsvpResultItem {
  readonly code?: string | undefined;
  readonly emergencyCancel?: boolean | undefined;
  readonly eventId: string;
  readonly rsvp?: "No" | "Pending" | "Yes" | undefined;
  readonly rsvpNote?: string | undefined;
  readonly status: "skipped" | "updated";
  readonly updatedAt?: string | undefined;
}

const rsvpUpdateErrorSchema = z.object({ code: z.string().optional() });
const rsvpUpdateSuccessSchema = z.object({
  emergencyCancel: z.boolean().optional(),
  rsvp: z.enum(["No", "Pending", "Yes"]),
  rsvpNote: z.string(),
  updatedAt: z.iso.datetime(),
});

function resolveTargetSeriesId(
  storage: DurableObjectStorage,
  input: { readonly originEventId?: string | undefined; readonly seriesId?: string | undefined },
): { readonly ok: true; readonly seriesId: string } | SeriesStoreError {
  let targetSeriesId = input.seriesId ?? null;
  if (input.originEventId) {
    const originRow = storage.sql
      .exec<{ readonly seriesId: string | null; readonly type: string }>(
        "SELECT series_id AS seriesId, type FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
        input.originEventId,
      )
      .toArray()
      .at(0);
    if (originRow?.type !== "Performance" || !originRow.seriesId) {
      return { code: "series_not_found", ok: false, status: 404 };
    }
    if (targetSeriesId && targetSeriesId !== originRow.seriesId) {
      return { code: "series_event_mismatch", ok: false, status: 403 };
    }
    targetSeriesId = originRow.seriesId;
  }
  if (!targetSeriesId) {
    return { code: "series_not_found", ok: false, status: 404 };
  }
  const seriesExists = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM performance_series WHERE id = ? LIMIT 1",
      targetSeriesId,
    )
    .toArray()
    .at(0);
  return seriesExists
    ? { ok: true, seriesId: targetSeriesId }
    : { code: "series_not_found", ok: false, status: 404 };
}

export async function batchUpdateSeriesRsvpInStore(
  storage: DurableObjectStorage,
  actor: SeriesActorInput,
  input: {
    readonly originEventId?: string | undefined;
    readonly profileId: string;
    readonly seriesId?: string | undefined;
    readonly updates: readonly {
      readonly emergencyCancel?: boolean | undefined;
      readonly eventId: string;
      readonly rsvp: "No" | "Pending" | "Yes";
      readonly rsvpNote: string;
    }[];
  },
  occurredAt = new Date().toISOString(),
): Promise<
  | {
      readonly ok: true;
      readonly results: readonly BatchSeriesRsvpResultItem[];
      readonly seriesId: string;
    }
  | SeriesStoreError
> {
  if (!identityMatches(storage, actor.organizationId)) {
    return { code: "organization_not_found", ok: false, status: 404 };
  }
  const resolvedSeries = resolveTargetSeriesId(storage, input);
  if (!resolvedSeries.ok) return resolvedSeries;
  const targetSeriesId = resolvedSeries.seriesId;

  // Authorize every target eventId against the resolved seriesId BEFORE mutating anything.
  const memberEventRows = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM events WHERE series_id = ? AND type = 'Performance' AND is_archived = 0",
      targetSeriesId,
    )
    .toArray();
  const memberEventIds = new Set(memberEventRows.map((row) => row.id));
  for (const update of input.updates) {
    if (!memberEventIds.has(update.eventId)) {
      return { code: "series_event_mismatch", ok: false, status: 403 };
    }
  }

  const results: BatchSeriesRsvpResultItem[] = [];
  for (const update of input.updates) {
    const response = updateEventRsvp(
      storage,
      {
        action: "set_rsvp",
        actorUserId: actor.actorUserId,
        eventId: update.eventId,
        organizationId: actor.organizationId,
        requestId: actor.requestId,
        rsvp: {
          emergencyCancel: update.emergencyCancel,
          profileId: input.profileId,
          rsvp: update.rsvp,
          rsvpNote: update.rsvpNote,
        },
        selfService: true,
      },
      occurredAt,
    );
    if (!response.ok) {
      const errorParsed = rsvpUpdateErrorSchema.safeParse(await response.json().catch(() => null));
      results.push({
        code: errorParsed.success
          ? (errorParsed.data.code ?? "rsvp_update_failed")
          : "rsvp_update_failed",
        eventId: update.eventId,
        status: "skipped",
      });
      continue;
    }
    const payload = rsvpUpdateSuccessSchema.parse(await response.json());
    results.push({
      emergencyCancel: payload.emergencyCancel,
      eventId: update.eventId,
      rsvp: payload.rsvp,
      rsvpNote: payload.rsvpNote,
      status: "updated",
      updatedAt: payload.updatedAt,
    });
  }

  return { ok: true, results, seriesId: targetSeriesId };
}
