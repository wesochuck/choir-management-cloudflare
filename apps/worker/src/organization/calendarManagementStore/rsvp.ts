import { isEmergencyRsvpCancelOpen } from "@choir/domain";
import {
  decorateEventWithRsvpDeadline,
  profileHasVoicePart,
  readRosterAutomationConfiguration,
  recalculateProfileStatuses,
  recordEventRsvpChange,
} from "../statusAutomationStore";
import type { ManagementRequest } from "./contracts";
import { insertAudit, recordExists } from "./shared";
import { listEventAttendanceFromStore } from "./attendance";

type RsvpOperation = Extract<ManagementRequest, { readonly action: "set_rsvp" }>;
type BulkRsvpOperation = Extract<ManagementRequest, { readonly action: "bulk_set_rsvp" }>;

interface StoredRsvpEvent {
  readonly [column: string]: SqlStorageValue;
  readonly durationMinutes: number | null;
  readonly exemptFromRsvpProcessing: number;
  readonly isCanceled: number;
  readonly startsAt: string;
  readonly type: "Performance" | "Rehearsal" | "Other";
  readonly rsvpDeadlineDate: string | null;
  readonly otherEventRsvpMode: "off" | "optional" | "response_requested" | null;
}

function validateClosedSelfServiceRsvp(
  storage: DurableObjectStorage,
  rsvpOperation: RsvpOperation,
  event: StoredRsvpEvent,
  deadlineFields: ReturnType<typeof decorateEventWithRsvpDeadline>,
  timezone: string,
  now: Date,
): { readonly errorResponse: Response } | { readonly emergencyCancel: true } {
  if (rsvpOperation.rsvp.emergencyCancel !== true || rsvpOperation.rsvp.rsvp !== "No") {
    return { errorResponse: Response.json({ code: "rsvp_closed" }, { status: 409 }) };
  }
  const configuration = readRosterAutomationConfiguration(storage);
  const currentRoster = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly attendance: "Absent" | "Pending" | "Present";
      readonly rsvp: "No" | "Pending" | "Yes";
    }>(
      "SELECT COALESCE(rsvp, 'Pending') AS rsvp, COALESCE(attendance, 'Pending') AS attendance FROM event_rosters WHERE event_id = ? AND profile_id = ? LIMIT 1",
      rsvpOperation.eventId,
      rsvpOperation.rsvp.profileId,
    )
    .toArray()
    .at(0);
  const emergencyOpen = isEmergencyRsvpCancelOpen({
    attendance: currentRoster?.attendance ?? "Pending",
    currentRsvp: currentRoster?.rsvp ?? "Pending",
    eventType: event.type,
    isCanceled: event.isCanceled === 1,
    now,
    rsvpDeadlinePassed: deadlineFields.rsvpDeadlinePassed,
    rsvpEmergencyCancelEnabled: configuration.rsvpEmergencyCancelEnabled,
    rsvpSelfServiceOpen: deadlineFields.rsvpSelfServiceOpen,
    startsAt: event.startsAt,
    timezone,
  });
  if (!emergencyOpen) {
    return { errorResponse: Response.json({ code: "rsvp_closed" }, { status: 409 }) };
  }
  if (rsvpOperation.rsvp.rsvpNote.trim() === "") {
    return {
      errorResponse: Response.json({ code: "rsvp_emergency_note_required" }, { status: 400 }),
    };
  }
  return { emergencyCancel: true };
}

function validateSelfServiceRsvp(
  storage: DurableObjectStorage,
  rsvpOperation: RsvpOperation,
  event: StoredRsvpEvent,
  occurredAt: string,
): { readonly errorResponse: Response } | { readonly emergencyCancel: boolean } {
  if (
    event.type === "Rehearsal" &&
    rsvpOperation.rsvp.rsvp === "No" &&
    rsvpOperation.rsvp.rsvpNote.trim() === ""
  ) {
    return {
      errorResponse: Response.json({ code: "rsvp_decline_note_required" }, { status: 400 }),
    };
  }
  const timezone = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly timezone: string }>(
      "SELECT timezone FROM organization_metadata LIMIT 1",
    )
    .one().timezone;
  const now = new Date(occurredAt);
  const deadlineFields = decorateEventWithRsvpDeadline(event, timezone, now);
  if (deadlineFields.rsvpSelfServiceOpen) {
    return { emergencyCancel: false };
  }
  return validateClosedSelfServiceRsvp(
    storage,
    rsvpOperation,
    event,
    deadlineFields,
    timezone,
    now,
  );
}

function validateRsvpOperation(
  storage: DurableObjectStorage,
  rsvpOperation: RsvpOperation,
  occurredAt: string,
):
  | { readonly errorResponse: Response }
  | { readonly emergencyCancel: boolean; readonly event: StoredRsvpEvent } {
  if (!recordExists(storage, "events", rsvpOperation.eventId)) {
    return { errorResponse: Response.json({ code: "event_not_found" }, { status: 404 }) };
  }
  if (!recordExists(storage, "profiles", rsvpOperation.rsvp.profileId)) {
    return { errorResponse: Response.json({ code: "profile_not_found" }, { status: 404 }) };
  }
  const event = storage.sql
    .exec<StoredRsvpEvent>(
      "SELECT type, starts_at AS startsAt, duration_minutes AS durationMinutes, exempt_from_rsvp_processing AS exemptFromRsvpProcessing, is_canceled AS isCanceled, rsvp_deadline_date AS rsvpDeadlineDate, other_event_rsvp_mode AS otherEventRsvpMode FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
      rsvpOperation.eventId,
    )
    .toArray()
    .at(0);
  if (!event) {
    return { errorResponse: Response.json({ code: "event_not_found" }, { status: 404 }) };
  }
  if (event.type !== "Other" && !profileHasVoicePart(storage, rsvpOperation.rsvp.profileId)) {
    return { errorResponse: Response.json({ code: "rsvp_voice_part_required" }, { status: 422 }) };
  }
  if (event.isCanceled === 1) {
    return { errorResponse: Response.json({ code: "event_canceled" }, { status: 409 }) };
  }
  if (event.type === "Other" && event.otherEventRsvpMode === "off") {
    return { errorResponse: Response.json({ code: "rsvp_closed" }, { status: 409 }) };
  }
  if (!rsvpOperation.selfService) {
    return { emergencyCancel: false, event };
  }
  const selfService = validateSelfServiceRsvp(storage, rsvpOperation, event, occurredAt);
  if ("errorResponse" in selfService) {
    return selfService;
  }
  return { emergencyCancel: selfService.emergencyCancel, event };
}

export function updateEventRsvp(
  storage: DurableObjectStorage,
  rsvpOperation: RsvpOperation,
  occurredAt: string,
): Response {
  const validation = validateRsvpOperation(storage, rsvpOperation, occurredAt);
  if ("errorResponse" in validation) {
    return validation.errorResponse;
  }
  const { emergencyCancel } = validation;
  storage.transactionSync(() => {
    const rsvpNote = rsvpOperation.rsvp.rsvp === "No" ? rsvpOperation.rsvp.rsvpNote : "";
    recordEventRsvpChange(storage, {
      actor: {
        actorId: rsvpOperation.actorUserId,
        actorType: "organization_member",
        requestId: rsvpOperation.requestId,
      },
      automatic: false,
      eventId: rsvpOperation.eventId,
      newRsvp: rsvpOperation.rsvp.rsvp,
      occurredAt,
      profileId: rsvpOperation.rsvp.profileId,
      reason: emergencyCancel
        ? "Member submitted emergency cancellation after RSVP deadline."
        : rsvpOperation.selfService
          ? "Member updated RSVP."
          : "Administrator updated RSVP.",
      rsvpNote,
    });
  });
  recalculateProfileStatuses(
    storage,
    rsvpOperation.organizationId,
    new Date(occurredAt),
    rsvpOperation.requestId,
    [rsvpOperation.rsvp.profileId],
  );
  return Response.json({
    emergencyCancel,
    eventId: rsvpOperation.eventId,
    profileId: rsvpOperation.rsvp.profileId,
    rsvp: rsvpOperation.rsvp.rsvp,
    rsvpNote: rsvpOperation.rsvp.rsvp === "No" ? rsvpOperation.rsvp.rsvpNote : "",
    updatedAt: occurredAt,
  });
}

export function bulkUpdateEventRsvp(
  storage: DurableObjectStorage,
  bulkRsvpOperation: BulkRsvpOperation,
  occurredAt: string,
): Response {
  if (!recordExists(storage, "events", bulkRsvpOperation.eventId)) {
    return Response.json({ code: "event_not_found" }, { status: 404 });
  }
  const event = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly isCanceled: number;
      readonly otherEventRsvpMode: "off" | "optional" | "response_requested" | null;
      readonly type: "Performance" | "Rehearsal" | "Other";
    }>(
      "SELECT type, is_canceled AS isCanceled, other_event_rsvp_mode AS otherEventRsvpMode FROM events WHERE id = ? AND is_archived = 0 LIMIT 1",
      bulkRsvpOperation.eventId,
    )
    .toArray()
    .at(0);
  if (!event) return Response.json({ code: "event_not_found" }, { status: 404 });
  if (event.isCanceled === 1) {
    return Response.json({ code: "event_canceled" }, { status: 409 });
  }
  if (event.type === "Other" && event.otherEventRsvpMode === "off") {
    return Response.json({ code: "rsvp_closed" }, { status: 409 });
  }
  const profileIds = new Set(bulkRsvpOperation.updates.map(({ profileId }) => profileId));
  if (profileIds.size !== bulkRsvpOperation.updates.length) {
    return Response.json({ code: "duplicate_profile" }, { status: 400 });
  }
  if ([...profileIds].some((profileId) => !recordExists(storage, "profiles", profileId))) {
    return Response.json({ code: "profile_not_found" }, { status: 404 });
  }
  if (
    event.type !== "Other" &&
    [...profileIds].some((profileId) => !profileHasVoicePart(storage, profileId))
  ) {
    return Response.json({ code: "rsvp_voice_part_required" }, { status: 422 });
  }
  let changedCount = 0;
  storage.transactionSync(() => {
    for (const update of bulkRsvpOperation.updates) {
      if (
        recordEventRsvpChange(storage, {
          actor: {
            actorId: bulkRsvpOperation.actorUserId,
            actorType: "organization_member",
            requestId: bulkRsvpOperation.requestId,
          },
          automatic: false,
          eventId: bulkRsvpOperation.eventId,
          newRsvp: update.rsvp,
          occurredAt,
          profileId: update.profileId,
          reason: "Administrator updated RSVP.",
          rsvpNote: update.rsvp === "No" ? update.rsvpNote : "",
        })
      ) {
        changedCount += 1;
      }
    }
    insertAudit(
      storage,
      bulkRsvpOperation,
      "event.rsvp.bulk_updated",
      "event",
      bulkRsvpOperation.eventId,
      {
        changedCount,
        profileCount: bulkRsvpOperation.updates.length,
      },
      occurredAt,
    );
  });
  const affectedProfileIds = [
    ...new Set(bulkRsvpOperation.updates.map((update) => update.profileId)),
  ];
  recalculateProfileStatuses(
    storage,
    bulkRsvpOperation.organizationId,
    new Date(occurredAt),
    bulkRsvpOperation.requestId,
    affectedProfileIds,
  );
  return listEventAttendanceFromStore(storage, {
    eventId: bulkRsvpOperation.eventId,
    organizationId: bulkRsvpOperation.organizationId,
  });
}
