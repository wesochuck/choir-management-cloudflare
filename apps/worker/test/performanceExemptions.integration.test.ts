import { futureDateString, futureIsoDate } from "@choir/testkit";
import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import {
  listMemberEventsFromStore,
  listOrganizationEventsFromStore,
  manageOrganizationCalendarInStore,
} from "../src/organization/calendarManagementStore";
import { upcomingCommunications } from "../src/organization/communicationStore/upcoming";
import { readDonorListNoticeFromStore } from "../src/organization/donation/listNotice";
import { createDueJobs } from "../src/organization/schedulerDueJobs";
import { readRsvpFollowUpJobFromStore } from "../src/organization/schedulingStore";
import {
  previewRosterAutomation,
  readRosterAutomationConfiguration,
  runRosterAutomations,
} from "../src/organization/statusAutomationStore";
import { provisionScheduler } from "./helpers/schedulerTestHarness";

const organizationId = "organization-scheduler";

afterEach(async () => {
  await reset();
});

describe("Performance processing exemptions", () => {
  it("skips donor-list reminders and delivery for donations-exempt Performances", async () => {
    const stub = await provisionScheduler();
    await runInDurableObject(stub, (_instance, state) => {
      const now = new Date();
      const nowIso = now.toISOString();
      const startsInFiveDays = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString();
      const exemptEventId = crypto.randomUUID();
      const standardEventId = crypto.randomUUID();

      state.storage.sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, fee_cents, tribute_type,
           tribute_name, tribute_notify_email, anonymous, marketing_consent,
           buyer_name, buyer_email, provider_session_id, provider_payment_id,
           created_at, updated_at)
         VALUES (?, ?, 'paid', 5000, 0, 'none', '', '', 0, 0,
           'Generous Donor', 'donor@example.test', 'cs_exempt_test', 'pi_exempt_test', ?, ?)`,
        crypto.randomUUID(),
        crypto.randomUUID(),
        nowIso,
        nowIso,
      );

      state.storage.sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, exempt_from_donations_processing, created_at, updated_at)
         VALUES (?, 'Optional Community Sing', 'Performance', ?, 1, ?, ?),
                (?, 'Main Season Concert', 'Performance', ?, 0, ?, ?)`,
        exemptEventId,
        startsInFiveDays,
        nowIso,
        nowIso,
        standardEventId,
        startsInFiveDays,
        nowIso,
        nowIso,
      );

      const projected = upcomingCommunications(state.storage, organizationId, now, 30);
      const donorListEventIds = projected
        .filter((message) => message.kind === "donor_list_reminder")
        .map((message) => message.eventId);
      expect(donorListEventIds).not.toContain(exemptEventId);

      createDueJobs(state.storage, organizationId, now, true);
      const queuedJobs = state.storage.sql
        .exec<{ readonly jobId: string; readonly idempotencyKey: string }>(
          `SELECT job_id AS jobId, idempotency_key AS idempotencyKey
           FROM scheduled_job_outbox
           WHERE kind = 'donor_list_reminder'`,
        )
        .toArray();
      expect(queuedJobs).toHaveLength(1);
      expect(queuedJobs[0]?.idempotencyKey).toBe(
        `donor-list:${organizationId}:${standardEventId}:${startsInFiveDays}`,
      );

      const standardNotice = readDonorListNoticeFromStore(
        state.storage,
        organizationId,
        queuedJobs[0]?.jobId ?? null,
      );
      expect(standardNotice.status).toBe(200);

      // Marking the standard event donations-exempt after queueing suppresses delivery.
      state.storage.sql.exec(
        "UPDATE events SET exempt_from_donations_processing = 1 WHERE id = ?",
        standardEventId,
      );
      const suppressedNotice = readDonorListNoticeFromStore(
        state.storage,
        organizationId,
        queuedJobs[0]?.jobId ?? null,
      );
      expect(suppressedNotice.status).toBe(404);
    });
  });

  it("allows optional self-service RSVPs while skipping deadlines, follow-ups, expiry, and status penalties", async () => {
    const stub = await provisionScheduler();
    await runInDurableObject(stub, async (_instance, state) => {
      const now = new Date();
      const nowIso = now.toISOString();
      const venueId = crypto.randomUUID();
      const profileId = crypto.randomUUID();
      const futureEventId = crypto.randomUUID();

      state.storage.sql.exec(
        "INSERT INTO venues (id, name, address, created_at, updated_at) VALUES (?, 'Community Park', '100 Park Ave', ?, ?)",
        venueId,
        nowIso,
        nowIso,
      );
      state.storage.sql.exec(
        `INSERT INTO profiles
          (id, display_name, voice_part, global_status, status_is_manual,
           status_changed_at, created_at, updated_at)
         VALUES (?, 'Alex Singer', 'Soprano 1', 'Active', 0, ?, ?, ?)`,
        profileId,
        nowIso,
        nowIso,
        nowIso,
      );

      // Create an RSVP-exempt Performance without a deadline via the calendar management store.
      const createResponse = await manageOrganizationCalendarInStore(
        state.storage,
        new Request("https://internal.test/calendar", {
          body: JSON.stringify({
            action: "create_event",
            actorUserId: "admin-1",
            event: {
              advancePriceCents: 0,
              callTime: "",
              dayOfPriceCents: 0,
              details: "",
              doorsOpenTime: "",
              durationMinutes: 90,
              exemptFromDonationsProcessing: true,
              exemptFromRsvpProcessing: true,
              id: futureEventId,
              isTicketingEnabled: false,
              location: "",
              otherEventAudience: { profileIds: [], type: "everyone", voiceParts: [] },
              otherEventRsvpMode: "off",
              otherEventStaffingGoal: null,
              parentPerformanceId: null,
              publicDetails: "",
              publicGraphicFileId: null,
              publishOnWebsite: false,
              rsvpDeadlineDate: null,
              rsvpFollowUpLeadHours: null,
              rsvpFollowUpMode: "inherit",
              setList: [],
              setListApproved: false,
              setListDefaultTransitionSeconds: 0,
              startsAt: futureIsoDate({ days: 5 }),
              ticketCapacity: null,
              title: "Optional Summer Sing",
              type: "Performance",
              venueId,
            },
            organizationId,
            requestId: crypto.randomUUID(),
          }),
          method: "POST",
        }),
      );
      expect(createResponse.status).toBe(200);

      const listed = await listOrganizationEventsFromStore(state.storage, organizationId).json<{
        readonly events: readonly {
          readonly id: string;
          readonly exemptFromDonationsProcessing: boolean;
          readonly exemptFromRsvpProcessing: boolean;
          readonly rsvpDeadlineDate: string | null;
          readonly rsvpSelfServiceOpen: boolean;
        }[];
      }>();
      expect(listed.events).toContainEqual(
        expect.objectContaining({
          exemptFromDonationsProcessing: true,
          exemptFromRsvpProcessing: true,
          id: futureEventId,
          rsvpDeadlineDate: null,
          rsvpSelfServiceOpen: true,
        }),
      );

      // Singer can still optionally RSVP Yes via self-service.
      const rsvpResponse = await manageOrganizationCalendarInStore(
        state.storage,
        new Request("https://internal.test/calendar", {
          body: JSON.stringify({
            action: "set_rsvp",
            actorUserId: "member-1",
            eventId: futureEventId,
            organizationId,
            requestId: crypto.randomUUID(),
            rsvp: { profileId, rsvp: "Yes", rsvpNote: "" },
            selfService: true,
          }),
          method: "POST",
        }),
      );
      expect(rsvpResponse.status).toBe(200);

      const memberEvents = await listMemberEventsFromStore(state.storage, {
        organizationId,
        profileId,
        readAt: nowIso,
      }).json<{
        readonly events: readonly {
          readonly id: string;
          readonly exemptFromRsvpProcessing: boolean;
          readonly directRsvp: string;
          readonly rsvpSelfServiceOpen: boolean;
        }[];
      }>();
      expect(memberEvents.events).toContainEqual(
        expect.objectContaining({
          directRsvp: "Yes",
          exemptFromRsvpProcessing: true,
          id: futureEventId,
          rsvpSelfServiceOpen: true,
        }),
      );

      // Even if a stale deadline or queued RSVP follow-up exists on an exempt event, it is skipped.
      const staleDeadlineEventId = crypto.randomUUID();
      const staleStartsAt = futureIsoDate({ days: 4 });
      state.storage.sql.exec(
        `INSERT INTO events
          (id, title, type, starts_at, rsvp_deadline_date, exempt_from_rsvp_processing,
           created_at, updated_at)
         VALUES (?, 'Exempt With Stale Deadline', 'Performance', ?, ?, 1, ?, ?)`,
        staleDeadlineEventId,
        staleStartsAt,
        futureDateString({ days: -1 }),
        nowIso,
        nowIso,
      );

      const projectedAll = upcomingCommunications(state.storage, organizationId, now, 30);
      const projectedBounded = upcomingCommunications(state.storage, organizationId, now, 30, 50);
      for (const list of [projectedAll, projectedBounded]) {
        expect(
          list.filter(
            (message) =>
              message.kind === "rsvp_follow_up" &&
              (message.eventId === futureEventId || message.eventId === staleDeadlineEventId),
          ),
        ).toHaveLength(0);
      }

      createDueJobs(state.storage, organizationId, now, true);
      const queuedFollowUps = state.storage.sql
        .exec<{ readonly count: number }>(
          "SELECT COUNT(*) AS count FROM scheduled_job_outbox WHERE kind = 'rsvp_follow_up'",
        )
        .one().count;
      expect(queuedFollowUps).toBe(0);

      const staleJobId = crypto.randomUUID();
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES (?, 'rsvp_follow_up', ?, ?, ?)`,
        staleJobId,
        `rsvp-follow-up:${organizationId}:${staleDeadlineEventId}`,
        nowIso,
        nowIso,
      );
      const followUpJobPayload = await readRsvpFollowUpJobFromStore(
        state.storage,
        organizationId,
        staleJobId,
      ).json<{ readonly recipients: readonly unknown[] }>();
      expect(followUpJobPayload.recipients).toEqual([]);

      // Missed ended exempt performances never penalize member status automation.
      for (let i = 1; i <= 3; i += 1) {
        const pastExemptId = crypto.randomUUID();
        const pastStart = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000).toISOString();
        state.storage.sql.exec(
          `INSERT INTO events
            (id, title, type, starts_at, duration_minutes, exempt_from_rsvp_processing,
             created_at, updated_at)
           VALUES (?, ?, 'Performance', ?, 90, 1, ?, ?)`,
          pastExemptId,
          `Past Exempt ${String(i)}`,
          pastStart,
          nowIso,
          nowIso,
        );
        state.storage.sql.exec(
          `INSERT INTO event_rosters
            (event_id, profile_id, rsvp, attendance, created_at, updated_at)
           VALUES (?, ?, 'No', 'Absent', ?, ?)`,
          pastExemptId,
          profileId,
          nowIso,
          nowIso,
        );
      }

      const config = readRosterAutomationConfiguration(state.storage);
      const preview = await previewRosterAutomation(
        state.storage,
        organizationId,
        { configuration: config, profileId },
        now,
      ).json<{
        readonly rsvpExpiryCount: number;
        readonly statusChangeCount: number;
      }>();
      expect(preview.rsvpExpiryCount).toBe(0);
      expect(preview.statusChangeCount).toBe(0);

      const automationResult = runRosterAutomations(state.storage, organizationId, now);
      expect(automationResult.rsvpExpirations).toBe(0);
      expect(automationResult.profileStatusChanges).toBe(0);

      const profileStatus = state.storage.sql
        .exec<{ readonly globalStatus: string }>(
          "SELECT global_status AS globalStatus FROM profiles WHERE id = ?",
          profileId,
        )
        .one().globalStatus;
      expect(profileStatus).toBe("Active");
    });
  });
});
