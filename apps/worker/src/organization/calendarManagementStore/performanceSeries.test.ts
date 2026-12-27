import { DatabaseSync } from "node:sqlite";
import { futureDateString, futureIsoDate } from "@choir/testkit";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import { reconcilePresentAttendance } from "../statusAutomation/attendance";
import { listMemberEventsFromStore } from "./memberEvents";
import {
  batchUpdateSeriesRsvpInStore,
  createPerformanceSeriesInStore,
  detachEventFromSeriesInStore,
  groupPerformanceSeriesInStore,
  propagateSeriesFieldsToSiblings,
  readPublicSeriesRsvpDetailsFromStore,
  renamePerformanceSeriesInStore,
  ungroupPerformanceSeriesInStore,
} from "./performanceSeries";

function setupStore() {
  const db = new DatabaseSync(":memory:");
  const adapter = createContactTestAdapter(db);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  const storage = adapter.storage as unknown as DurableObjectStorage;
  adapter.storage.transactionSync(() => {
    for (const migration of organizationSchemaMigrations) {
      if ("apply" in migration && typeof migration.apply === "function") {
        migration.apply(storage.sql);
      }
      for (const statement of migration.statements) {
        storage.sql.exec(statement);
      }
    }
  });
  storage.sql.exec(
    `INSERT INTO organization_metadata
      (organization_id, name, slug, timezone, created_at, updated_at)
     VALUES (?, 'Test Choir', 'test-choir', 'America/New_York', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
  );
  const venueId = crypto.randomUUID();
  storage.sql.exec(
    `INSERT INTO venues (id, name, address, created_at, updated_at)
     VALUES (?, 'Main Hall', '123 Music Way', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    venueId,
  );
  const profileId = crypto.randomUUID();
  storage.sql.exec(
    `INSERT INTO profiles (id, display_name, voice_part, global_status, created_at, updated_at)
     VALUES (?, 'Jane Singer', 'S1', 'Active', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    profileId,
  );
  return { adapter, profileId, storage, venueId };
}

const actor = {
  actorUserId: "user-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "11111111-1111-4111-8111-111111111111",
};

describe("Performance Series DO store", () => {
  it("creates a 3-night series, renames it, propagates shared fields, and dissolves cleanly on detach", () => {
    const { adapter, storage, venueId } = setupStore();
    const deadline = futureDateString({ days: 14 });
    const created = createPerformanceSeriesInStore(storage, actor, {
      details: "Dress formal",
      durationMinutes: 90,
      exemptFromDonationsProcessing: false,
      exemptFromRsvpProcessing: false,
      location: "Main Hall",
      performances: [
        { callTime: "18:30", startsAt: futureIsoDate({ days: 30 }), title: "Ham & Eggs (Thu)" },
        { callTime: "18:30", startsAt: futureIsoDate({ days: 31 }), title: "Ham & Eggs (Fri)" },
        { callTime: "18:30", startsAt: futureIsoDate({ days: 32 }), title: "Ham & Eggs (Sat)" },
      ],
      rsvpDeadlineDate: deadline,
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      seriesName: "Ham & Eggs 2027",
      venueId,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.eventIds).toHaveLength(3);

    const renamed = renamePerformanceSeriesInStore(storage, actor, {
      name: "Spring Run 2027",
      seriesId: created.series.id,
    });
    expect(renamed).toEqual({ name: "Spring Run 2027", ok: true, seriesId: created.series.id });

    // Propagate callTime and details only to sibling nights.
    const updatedCount = propagateSeriesFieldsToSiblings(storage, {
      applyToSeriesFields: ["callTime", "details"],
      callTime: "18:00",
      details: "Updated call time",
      durationMinutes: 120,
      eventId: created.eventIds[0] ?? "",
      location: "Other Hall",
      occurredAt: new Date().toISOString(),
      rsvpDeadlineDate: deadline,
      venueId,
    });
    expect(updatedCount).toBe(2);

    const sibling = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly callTime: string;
        readonly details: string;
        readonly durationMinutes: number | null;
      }>(
        "SELECT call_time AS callTime, details, duration_minutes AS durationMinutes FROM events WHERE id = ?",
        created.eventIds[1] ?? "",
      )
      .one();
    expect(sibling).toEqual({
      callTime: "18:00",
      details: "Updated call time",
      durationMinutes: 90,
    });

    // Attach a rehearsal to the series.
    const rehearsalId = crypto.randomUUID();
    storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, linked_series_id, venue_id, created_at, updated_at)
       VALUES (?, 'Dress Rehearsal', 'Rehearsal', ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      rehearsalId,
      futureIsoDate({ days: 28 }),
      created.series.id,
      venueId,
    );

    // Detaching 1 of 3 leaves 2 -> series remains intact.
    const detach1 = detachEventFromSeriesInStore(storage, actor, {
      eventId: created.eventIds[0] ?? "",
      seriesId: created.series.id,
    });
    expect(detach1.ok && detach1.dissolved).toBe(false);

    // Detaching 2nd of 3 leaves 1 -> series auto-dissolves and rehearsal re-links to remaining single Performance.
    const detach2 = detachEventFromSeriesInStore(
      storage,
      { ...actor, requestId: "22222222-2222-4222-8222-222222222222" },
      {
        eventId: created.eventIds[1] ?? "",
        seriesId: created.series.id,
      },
    );
    expect(detach2.ok && detach2.dissolved).toBe(true);

    const rehearsalRow = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly linkedSeriesId: string | null;
        readonly parentPerformanceId: string | null;
      }>(
        "SELECT linked_series_id AS linkedSeriesId, parent_performance_id AS parentPerformanceId FROM events WHERE id = ?",
        rehearsalId,
      )
      .one();
    expect(rehearsalRow).toEqual({
      linkedSeriesId: null,
      parentPerformanceId: created.eventIds[2],
    });
    adapter.db.close();
  });

  it("enforces grouping invariants and supports non-destructive ungroup", () => {
    const { adapter, storage, venueId } = setupStore();
    const p1 = crypto.randomUUID();
    const p2 = crypto.randomUUID();
    const r1 = crypto.randomUUID();
    for (const [id, title, type] of [
      [p1, "Night 1", "Performance"],
      [p2, "Night 2", "Performance"],
      [r1, "Rehearsal", "Rehearsal"],
    ] as const) {
      storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, venue_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        id,
        title,
        type,
        futureIsoDate({ days: 20 }),
        venueId,
      );
    }

    const rejectRehearsal = groupPerformanceSeriesInStore(storage, actor, {
      eventIds: [p1, r1],
      name: "Invalid Mix",
    });
    expect(rejectRehearsal).toEqual({
      code: "series_requires_performances_only",
      ok: false,
      status: 409,
    });

    const grouped = groupPerformanceSeriesInStore(storage, actor, {
      eventIds: [p1, p2],
      name: "Holiday Weekend",
    });
    expect(grouped.ok).toBe(true);
    if (!grouped.ok) return;

    const ungrouped = ungroupPerformanceSeriesInStore(storage, actor, grouped.series.id);
    expect(ungrouped).toEqual({
      detachedRehearsalCount: 0,
      ok: true,
      seriesId: grouped.series.id,
    });

    const remainingEvents = storage.sql
      .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
        "SELECT COUNT(*) AS count FROM events WHERE id IN (?, ?) AND series_id IS NULL",
        p1,
        p2,
      )
      .one().count;
    expect(remainingEvents).toBe(2);
    adapter.db.close();
  });

  it("rejects resource substitution and cross-org replay in batchUpdateSeriesRsvpInStore, and skips closed nights", async () => {
    const { adapter, profileId, storage, venueId } = setupStore();
    const deadline = futureDateString({ days: 14 });
    const created = createPerformanceSeriesInStore(storage, actor, {
      details: "",
      durationMinutes: 90,
      exemptFromDonationsProcessing: false,
      exemptFromRsvpProcessing: false,
      location: "Main Hall",
      performances: [
        { callTime: "18:30", startsAt: futureIsoDate({ days: 30 }), title: "Night 1" },
        { callTime: "18:30", startsAt: futureIsoDate({ days: 31 }), title: "Night 2" },
      ],
      rsvpDeadlineDate: deadline,
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      seriesName: "Two-Night Run",
      venueId,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const [night1Id = "", night2Id = ""] = created.eventIds;

    const outsideEventId = crypto.randomUUID();
    storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, venue_id, rsvp_deadline_date, created_at, updated_at)
       VALUES (?, 'Unrelated Concert', 'Performance', ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      outsideEventId,
      futureIsoDate({ days: 40 }),
      venueId,
      deadline,
    );

    // Cross-Organization mismatch rejected.
    const crossOrg = await batchUpdateSeriesRsvpInStore(
      storage,
      { ...actor, organizationId: "00000000-0000-4000-8000-000000000000" },
      {
        originEventId: night1Id,
        profileId,
        updates: [{ eventId: night1Id, rsvp: "Yes", rsvpNote: "" }],
      },
    );
    expect(crossOrg).toEqual({ code: "organization_not_found", ok: false, status: 404 });

    // Resource substitution rejected before any mutations.
    const substitution = await batchUpdateSeriesRsvpInStore(storage, actor, {
      originEventId: night1Id,
      profileId,
      updates: [
        { eventId: night1Id, rsvp: "Yes", rsvpNote: "" },
        { eventId: outsideEventId, rsvp: "Yes", rsvpNote: "" },
      ],
    });
    expect(substitution).toEqual({ code: "series_event_mismatch", ok: false, status: 403 });

    // Cancel Night 2 and verify batch RSVP updates Night 1 while skipping Night 2.
    storage.sql.exec("UPDATE events SET is_canceled = 1 WHERE id = ?", night2Id);
    const partial = await batchUpdateSeriesRsvpInStore(storage, actor, {
      originEventId: night1Id,
      profileId,
      updates: [
        { eventId: night1Id, rsvp: "Yes", rsvpNote: "" },
        { eventId: night2Id, rsvp: "Yes", rsvpNote: "" },
      ],
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.results.find((item) => item.eventId === night1Id)?.status).toBe("updated");
    expect(partial.results.find((item) => item.eventId === night2Id)).toMatchObject({
      code: "event_canceled",
      status: "skipped",
    });

    const publicDetails = readPublicSeriesRsvpDetailsFromStore(storage, {
      eventId: night1Id,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      profileId,
      readAt: new Date().toISOString(),
    });
    expect(publicDetails?.originEventId).toBe(night1Id);
    expect(publicDetails?.nights).toHaveLength(2);
    expect(publicDetails?.nights.find((night) => night.event.id === night1Id)?.rsvp).toBe("Yes");
    expect(publicDetails?.nights.find((night) => night.event.id === night2Id)?.canSubmit).toBe(
      false,
    );
    adapter.db.close();
  });

  it("controls series-linked rehearsal visibility and preserves explicit No during attendance reconciliation", () => {
    const { adapter, profileId, storage, venueId } = setupStore();
    const deadline = futureDateString({ days: 14 });
    const created = createPerformanceSeriesInStore(storage, actor, {
      details: "",
      durationMinutes: 90,
      exemptFromDonationsProcessing: false,
      exemptFromRsvpProcessing: false,
      location: "Main Hall",
      performances: [
        { callTime: "18:30", startsAt: futureIsoDate({ days: 30 }), title: "Night 1" },
        { callTime: "18:30", startsAt: futureIsoDate({ days: 31 }), title: "Night 2" },
      ],
      rsvpDeadlineDate: deadline,
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      seriesName: "Autumn Run",
      venueId,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const [night1Id = "", night2Id = ""] = created.eventIds;

    const rehearsalId = crypto.randomUUID();
    storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, linked_series_id, venue_id, created_at, updated_at)
       VALUES (?, 'Combined Rehearsal', 'Rehearsal', ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      rehearsalId,
      futureIsoDate({ days: 28 }),
      created.series.id,
      venueId,
    );

    const readEvents = async () => {
      const response = listMemberEventsFromStore(storage, {
        organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
        profileId,
        readAt: new Date().toISOString(),
      });
      return (await response.json()) as {
        readonly events: readonly {
          readonly id: string;
          readonly inheritedFromParent: boolean;
          readonly resolvedRsvp: string;
        }[];
      };
    };

    // Decline Night 1 only -> rehearsal stays visible (Night 2 is still Pending).
    storage.sql.exec(
      `INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
       VALUES (?, ?, 'No', 'Pending', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      night1Id,
      profileId,
    );

    // Reconcile Present attendance at rehearsal -> Night 2 (Pending) becomes Yes, Night 1 (explicit No) stays No.
    reconcilePresentAttendance(storage, {
      actor: { actorId: "admin", actorType: "system", requestId: actor.requestId },
      eventId: rehearsalId,
      occurredAt: new Date().toISOString(),
      profileId,
    });
    const rsvps = storage.sql
      .exec<{
        readonly [column: string]: SqlStorageValue;
        readonly eventId: string;
        readonly rsvp: string;
      }>(
        "SELECT event_id AS eventId, rsvp FROM event_rosters WHERE event_id IN (?, ?) AND profile_id = ?",
        night1Id,
        night2Id,
        profileId,
      )
      .toArray();
    expect(rsvps.find((row) => row.eventId === night1Id)?.rsvp).toBe("No");
    expect(rsvps.find((row) => row.eventId === night2Id)?.rsvp).toBe("Yes");

    // Verify readEvents sees the rehearsal (and let's test hiding when ALL nights are No).
    return readEvents().then(async (data) => {
      expect(data.events.some((event) => event.id === rehearsalId)).toBe(true);

      storage.sql.exec(
        "UPDATE event_rosters SET rsvp = 'No' WHERE event_id = ? AND profile_id = ?",
        night2Id,
        profileId,
      );
      const afterAllDeclined = await readEvents();
      expect(afterAllDeclined.events.some((event) => event.id === rehearsalId)).toBe(false);
      adapter.db.close();
    });
  });
});
