import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "./contactTestkit";
import { readProfileActivityFromStore } from "./profileActivityStore";
import { organizationSchemaMigrations } from "./schema/migrations";

function createMigratedStore() {
  const db = new DatabaseSync(":memory:");
  const adapter = createContactTestAdapter(db);
  adapter.storage.transactionSync(() => {
    for (const migration of organizationSchemaMigrations) {
      for (const statement of migration.statements) {
        adapter.storage.sql.exec(statement);
      }
    }
  });
  adapter.storage.sql.exec(
    `INSERT INTO organization_metadata
      (organization_id, name, slug, timezone, created_at, updated_at)
     VALUES (?, 'Test Choir', 'test-choir', 'America/New_York', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
  );
  return { adapter, db };
}

function readExplainPlanDetails(db: DatabaseSync, query: string, param: string): string[] {
  const rows: unknown = db.prepare(query).all(param);
  if (!Array.isArray(rows)) return [];
  const details: string[] = [];
  for (const row of rows as readonly unknown[]) {
    if (
      typeof row === "object" &&
      row !== null &&
      "detail" in row &&
      typeof row.detail === "string"
    ) {
      details.push(row.detail);
    }
  }
  return details;
}

describe("readProfileActivityFromStore", () => {
  const profileId = "11111111-1111-4111-8111-111111111111";
  const rehearsal1Id = "22222222-2222-4222-8222-222222222221";
  const rehearsal2Id = "22222222-2222-4222-8222-222222222222";
  const performanceId = "22222222-2222-4222-8222-222222222223";
  const pollId = "33333333-3333-4333-8333-333333333331";
  const seasonId = "44444444-4444-4444-8444-444444444441";
  const duesId = "55555555-5555-4555-8555-555555555551";

  it("rejects mismatched organization IDs and missing profiles", () => {
    const { adapter, db } = createMigratedStore();
    try {
      expect(
        readProfileActivityFromStore(adapter.storage, {
          organizationId: "other-org",
          profileId,
        }),
      ).toEqual({ code: "organization_not_found", ok: false });

      expect(
        readProfileActivityFromStore(adapter.storage, {
          organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
          profileId,
        }),
      ).toEqual({ code: "profile_not_found", ok: false });
    } finally {
      db.close();
    }
  });

  it("aggregates attendance, RSVPs, status changes, polls, dues, and email health", () => {
    const { adapter, db } = createMigratedStore();
    try {
      const storage = adapter.storage;
      storage.sql.exec(
        `INSERT INTO profiles
          (id, display_name, created_at, updated_at, last_bounce_at, bounce_reason, provider_email_suppressed, do_not_email)
         VALUES (?, 'John Long', '2026-01-10T10:00:00.000Z', '2026-06-10T10:00:00.000Z', '', '', 0, 0)`,
        profileId,
      );
      storage.sql.exec(
        `INSERT INTO contacts
          (id, profile_id, first_name, last_name, display_name, email, normalized_email, phone, created_at, updated_at)
         VALUES ('c-1', ?, 'John', 'Long', 'John Long', 'john@example.test', 'john@example.test', '', '2026-01-10T10:00:00.000Z', '2026-01-10T10:00:00.000Z')`,
        profileId,
      );

      storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
         VALUES
           (?, 'Tuesday Rehearsal', 'Rehearsal', '2026-06-02T23:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
           (?, 'Dress Rehearsal', 'Rehearsal', '2026-06-09T23:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
           (?, 'Spring Concert', 'Performance', '2026-06-20T23:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        rehearsal1Id,
        rehearsal2Id,
        performanceId,
      );

      storage.sql.exec(
        `INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
         VALUES
           (?, ?, 'Yes', 'Absent', '2026-06-01T00:00:00.000Z', '2026-06-03T00:00:00.000Z'),
           (?, ?, 'Yes', 'Present', '2026-06-01T00:00:00.000Z', '2026-06-10T00:00:00.000Z'),
           (?, ?, 'Yes', 'Pending', '2026-06-01T00:00:00.000Z', '2026-06-05T00:00:00.000Z')`,
        rehearsal1Id,
        profileId,
        rehearsal2Id,
        profileId,
        performanceId,
        profileId,
      );

      storage.sql.exec(
        `INSERT INTO event_rsvp_history
          (id, event_id, profile_id, previous_rsvp, new_rsvp, reason, automatic, actor_type, actor_id, occurred_at)
         VALUES ('rsvp-1', ?, ?, 'Pending', 'Yes', 'Confirmed attendance', 0, 'organization_member', 'user-john', '2026-06-05T14:00:00.000Z')`,
        performanceId,
        profileId,
      );

      storage.sql.exec(
        `INSERT INTO profile_status_history
          (id, profile_id, previous_status, new_status, trigger_type, trigger_id, reason, actor_type, actor_id, occurred_at)
         VALUES ('st-1', ?, 'Idle', 'Active', 'attendance', ?, 'Returned to rehearsal', 'system', '', '2026-06-10T01:00:00.000Z')`,
        profileId,
        rehearsal2Id,
      );

      storage.sql.exec(
        `INSERT INTO polls (id, title, created_by, created_at, updated_at)
         VALUES (?, 'Concert Attire Vote', 'user-admin', '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z')`,
        pollId,
      );
      storage.sql.exec(
        `INSERT INTO poll_responses (poll_id, profile_id, option_ids, profile_name, responded_at)
         VALUES (?, ?, '["opt-1"]', 'John Long', '2026-06-07T16:30:00.000Z')`,
        pollId,
        profileId,
      );

      storage.sql.exec(
        `INSERT INTO seasons (id, name, starts_at, ends_at, dues_amount_cents, created_at, updated_at)
         VALUES (?, 'Spring 2026', '2026-01-01T00:00:00.000Z', '2026-06-30T00:00:00.000Z', 7500, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        seasonId,
      );
      storage.sql.exec(
        `INSERT INTO dues (id, season_id, profile_id, amount_cents, status, payment_method, paid_at, created_at, updated_at)
         VALUES (?, ?, ?, 7500, 'paid', 'online', '2026-02-01T18:00:00.000Z', '2026-02-01T18:00:00.000Z', '2026-02-01T18:00:00.000Z')`,
        duesId,
        seasonId,
        profileId,
      );

      storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at, sent_at)
         VALUES
           ('msg-1', 'Email', 'Sent', 'Weekly Rehearsal Update', 'See you Tuesday.', '{}', '{}', 'user-admin', '2026-06-11T14:58:00.000Z', '2026-06-11T15:00:00.000Z', '2026-06-11T15:00:00.000Z'),
           ('msg-2', 'Email', 'Sent', 'Reminder: Spring Concert', 'Reminder body.', '{}', '{}', 'system:scheduler', '2026-06-11T16:00:00.000Z', '2026-06-11T16:01:00.000Z', '2026-06-11T16:01:00.000Z')`,
      );
      storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status, attempts, provider_status, provider_event_at, last_attempt_at, created_at, updated_at)
         VALUES
           ('del-1', 'msg-1', ?, 'John Long', 'email', 'john@example.test', 'sent', 1, 'delivered', '2026-06-11T15:00:00.000Z', '2026-06-11T14:59:00.000Z', '2026-06-11T14:59:00.000Z', '2026-06-11T15:00:00.000Z'),
           ('del-2', 'msg-2', ?, 'John Long', 'email', 'john@example.test', 'sent', 1, 'accepted', NULL, '2026-06-11T16:01:00.000Z', '2026-06-11T16:00:00.000Z', '2026-06-11T16:01:00.000Z')`,
        profileId,
        profileId,
      );
      storage.sql.exec(
        `INSERT INTO email_activity
          (id, source_kind, source_id, category, profile_id, contact_id, recipient_email, recipient_email_normalized, recipient_name, subject, status, automatic, actor_type, provider_status, provider_event_at, occurred_at, created_at, updated_at)
         VALUES
           ('act-1', 'communication_delivery', 'del-1', 'campaign', ?, NULL, 'john@example.test', 'john@example.test', 'John Long', 'Weekly Rehearsal Update', 'sent', 0, 'administrator', 'delivered', '2026-06-11T15:00:00.000Z', '2026-06-11T14:59:00.000Z', '2026-06-11T14:59:00.000Z', '2026-06-11T15:00:00.000Z'),
           ('act-2', 'communication_delivery', 'del-2', 'reminder', ?, NULL, 'john@example.test', 'john@example.test', 'John Long', 'Reminder: Spring Concert', 'sent', 1, 'system', 'accepted', NULL, '2026-06-11T16:01:00.000Z', '2026-06-11T16:00:00.000Z', '2026-06-11T16:01:00.000Z')`,
        profileId,
        profileId,
      );

      const result = readProfileActivityFromStore(storage, {
        nowIso: "2026-06-12T12:00:00.000Z",
        organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
        profileId,
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.data.primaryContactEmail).toBe("john@example.test");
      expect(result.data.attendance.lastAttendedEvent).toEqual({
        eventId: rehearsal2Id,
        eventTitle: "Dress Rehearsal",
        eventType: "Rehearsal",
        startsAt: "2026-06-09T23:00:00.000Z",
      });
      expect(result.data.attendance.recentRehearsals).toEqual({
        absentCount: 1,
        pendingCount: 0,
        presentCount: 1,
        totalCount: 2,
      });
      expect(result.data.emailHealth).toEqual({
        bounceReason: "",
        doNotEmail: false,
        lastBounceAt: null,
        lastDeliveredAt: "2026-06-11T16:01:00.000Z",
        providerEmailSuppressed: false,
      });
      expect(result.data.lastPollResponseAt).toBe("2026-06-07T16:30:00.000Z");
      expect(result.data.lastRsvpResponseAt).toBe("2026-06-05T14:00:00.000Z");
      expect(result.data.timeline.map((item) => item.kind).sort()).toEqual([
        "attendance",
        "attendance",
        "dues_payment",
        "email_delivery",
        "email_delivery",
        "poll_response",
        "rsvp_change",
        "status_change",
      ]);

      const emailEntries = result.data.timeline.filter((item) => item.kind === "email_delivery");
      expect(emailEntries).toEqual([
        {
          actorId: "",
          actorType: "system",
          automatic: true,
          detail: "Sent to john@example.test",
          id: "email:act-2",
          kind: "email_delivery",
          occurredAt: "2026-06-11T16:01:00.000Z",
          title: "Reminder: Spring Concert",
        },
        {
          actorId: "",
          actorType: "administrator",
          automatic: false,
          detail: "Delivered to john@example.test",
          id: "email:act-1",
          kind: "email_delivery",
          occurredAt: "2026-06-11T14:59:00.000Z",
          title: "Weekly Rehearsal Update",
        },
      ]);

      // Verify idx_communication_deliveries_profile backs per-profile email lookups.
      const emailPlanDetails = readExplainPlanDetails(
        db,
        `EXPLAIN QUERY PLAN
         SELECT d.id, d.status, d.destination
         FROM communication_deliveries d
         LEFT JOIN communication_messages m ON m.id = d.message_id
         WHERE d.profile_id = ?
           AND d.channel = 'email'
           AND d.status IN ('sent', 'failed')
         ORDER BY COALESCE(d.provider_event_at, d.last_attempt_at, d.updated_at) DESC, d.id DESC
         LIMIT 20`,
        profileId,
      );
      expect(
        emailPlanDetails.some((detail) => detail.includes("idx_communication_deliveries_profile")),
      ).toBe(true);

      // Verify idx_poll_responses_profile backs per-profile poll lookups without full table scan.
      const planDetails = readExplainPlanDetails(
        db,
        `EXPLAIN QUERY PLAN
         SELECT pr.poll_id, pr.responded_at, p.title
         FROM poll_responses pr
         LEFT JOIN polls p ON p.id = pr.poll_id
         WHERE pr.profile_id = ?
         ORDER BY pr.responded_at DESC, pr.poll_id DESC
         LIMIT 15`,
        profileId,
      );
      expect(planDetails.some((detail) => detail.includes("idx_poll_responses_profile"))).toBe(
        true,
      );
    } finally {
      db.close();
    }
  });

  it("includes copied audition admin alerts in profile email activity and lastDeliveredAt", () => {
    const { adapter, db } = createMigratedStore();
    try {
      const storage = adapter.storage;
      const adminProfileId = "99999999-9999-4999-8999-999999999991";
      const auditionId = "99999999-9999-4999-8999-999999999992";
      const notificationId = "99999999-9999-4999-8999-999999999993";

      storage.sql.exec(
        `INSERT INTO profiles (id, display_name, global_status, receive_audition_notifications, created_at, updated_at)
         VALUES (?, 'Wes Osborn', 'Active', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        adminProfileId,
      );
      storage.sql.exec(
        `INSERT INTO contacts (id, profile_id, first_name, last_name, display_name, email, normalized_email, created_at, updated_at)
         VALUES ('c-admin', ?, 'Wes', 'Osborn', 'Wes Osborn', 'wes@example.test', 'wes@example.test', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        adminProfileId,
      );
      storage.sql.exec(
        `INSERT INTO auditions (id, name, email, status, created_at, updated_at)
         VALUES (?, 'Carter Mitchell', 'carter@example.test', 'pending', '2026-12-22T11:00:00.000Z', '2026-12-22T11:00:00.000Z')`,
        auditionId,
      );
      storage.sql.exec(
        `INSERT INTO audition_notifications
          (id, audition_id, dedupe_key, kind, destination, recipient_name, subject, content_markdown,
           status, scheduled_for, created_at, updated_at, sent_at, provider_status, provider_event_at, profile_id)
         VALUES
          (?, ?, 'alert-1', 'admin_alert', 'wes@example.test', 'Wes Osborn', 'New inquiry: Carter Mitchell',
           'Review in Auditions & Inquiries', 'sent', '2026-12-22T11:00:00.000Z', '2026-12-22T11:00:00.000Z',
           '2026-12-22T11:00:05.000Z', '2026-12-22T11:00:05.000Z', 'delivered', '2026-12-22T11:00:06.000Z', ?)`,
        notificationId,
        auditionId,
        adminProfileId,
      );
      storage.sql.exec(
        `INSERT INTO email_activity
          (id, source_kind, source_id, category, profile_id, recipient_email, recipient_email_normalized, recipient_name, subject,
           status, automatic, actor_type, provider_status, provider_event_at, occurred_at, created_at, updated_at)
         VALUES
          (?, 'audition_notification', ?, 'audition', ?, 'wes@example.test', 'wes@example.test', 'Wes Osborn', 'New inquiry: Carter Mitchell',
           'sent', 1, 'system', 'delivered', '2026-12-22T11:00:06.000Z', '2026-12-22T11:00:06.000Z', '2026-12-22T11:00:00.000Z', '2026-12-22T11:00:06.000Z')`,
        notificationId,
        notificationId,
        adminProfileId,
      );

      const result = readProfileActivityFromStore(storage, {
        organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
        profileId: adminProfileId,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.data.emailHealth.lastDeliveredAt).toBe("2026-12-22T11:00:06.000Z");
      const entry = result.data.timeline.find((item) => item.id === `email:${notificationId}`);
      expect(entry).toEqual({
        actorId: "",
        actorType: "system",
        automatic: true,
        detail: "Delivered to wes@example.test",
        id: `email:${notificationId}`,
        kind: "email_delivery",
        occurredAt: "2026-12-22T11:00:06.000Z",
        title: "New inquiry: Carter Mitchell",
      });

      const auditionEmailPlan = readExplainPlanDetails(
        db,
        `EXPLAIN QUERY PLAN
         SELECT id, status, destination, subject, kind, failure_detail, provider_status, provider_reason,
                COALESCE(provider_event_at, sent_at, updated_at) AS occurredAt
         FROM audition_notifications
         WHERE profile_id = ?
           AND status IN ('sent', 'failed')
         ORDER BY COALESCE(provider_event_at, sent_at, updated_at) DESC, id DESC
         LIMIT 20`,
        adminProfileId,
      );
      expect(
        auditionEmailPlan.some((detail) =>
          detail.includes("idx_audition_notifications_profile_activity"),
        ),
      ).toBe(true);
    } finally {
      db.close();
    }
  });

  it("renders email activity titles from persisted rendered_subject or resolves legacy placeholders", () => {
    const { adapter, db } = createMigratedStore();
    const storage = adapter.storage;
    try {
      const profileId = "22222222-2222-4222-8222-222222222201";
      const contactId = "22222222-2222-4222-8222-222222222202";
      const activeEventId = "22222222-2222-4222-8222-222222222203";
      const archivedEventId = "22222222-2222-4222-8222-222222222204";

      storage.sql.exec(
        `INSERT INTO setup_state (organization_id, organization_name, completed_steps, current_step, created_at, updated_at)
         VALUES (?, 'Lancaster Men''s Chorus', '[]', 'welcome', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
         ON CONFLICT(organization_id) DO UPDATE SET organization_name = excluded.organization_name`,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      storage.sql.exec(
        `INSERT INTO profiles (id, display_name, global_status, receive_all_communications, created_at, updated_at)
         VALUES (?, 'Debbie Henderly', 'Active', 1, '2026-10-22T09:48:00.000Z', '2026-10-22T09:48:00.000Z')`,
        profileId,
      );
      storage.sql.exec(
        `INSERT INTO contacts (id, profile_id, first_name, last_name, display_name, email, created_at, updated_at)
         VALUES (?, ?, 'Debbie', 'Henderly', 'Debbie Henderly', 'debbie@example.test', '2026-10-22T09:48:00.000Z', '2026-10-22T09:48:00.000Z')`,
        contactId,
        profileId,
      );
      storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, duration_minutes, is_archived, is_canceled, created_at, updated_at)
         VALUES
           (?, 'Advent Window Lighting (Renamed)', 'Performance', '2026-12-06T23:00:00.000Z', 60, 0, 0, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z'),
           (?, 'Winterfest Tree Lighting', 'Performance', '2026-12-03T23:00:00.000Z', 60, 1, 0, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`,
        activeEventId,
        archivedEventId,
      );
      storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at, sent_at)
         VALUES
           ('msg-rendered', 'Email', 'Sent', 'Performance details for: {eventTitle}', 'Body', ?, '{}', 'user-admin', '2026-12-06T22:25:00.000Z', '2026-12-06T22:27:00.000Z', '2026-12-06T22:27:00.000Z'),
           ('msg-legacy', 'Email', 'Sent', 'Performance details for: {eventTitle} ({organizationName}) - {recipientName}', 'Body', ?, '{}', 'user-admin', '2026-12-04T22:45:00.000Z', '2026-12-04T22:48:00.000Z', '2026-12-04T22:48:00.000Z')`,
        JSON.stringify({ eventId: activeEventId }),
        JSON.stringify({ eventId: archivedEventId }),
      );
      storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status, attempts, provider_status, provider_event_at, last_attempt_at, rendered_subject, created_at, updated_at)
         VALUES
           ('del-rendered', 'msg-rendered', ?, 'Debbie Henderly', 'email', 'debbie@example.test', 'sent', 1, 'delivered', '2026-12-06T22:27:00.000Z', '2026-12-06T22:26:00.000Z', 'Performance details for: Advent Window Lighting', '2026-12-06T22:26:00.000Z', '2026-12-06T22:27:00.000Z'),
           ('del-legacy', 'msg-legacy', ?, 'Debbie Henderly', 'email', 'debbie@example.test', 'sent', 1, 'delivered', '2026-12-04T22:48:00.000Z', '2026-12-04T22:47:00.000Z', NULL, '2026-12-04T22:47:00.000Z', '2026-12-04T22:48:00.000Z')`,
        profileId,
        profileId,
      );
      storage.sql.exec(
        `INSERT INTO email_activity
          (id, source_kind, source_id, category, profile_id, recipient_email, recipient_email_normalized, recipient_name, subject,
           status, automatic, actor_type, provider_status, provider_event_at, occurred_at, created_at, updated_at)
         VALUES
           ('del-rendered', 'communication_delivery', 'del-rendered', 'campaign', ?, 'debbie@example.test', 'debbie@example.test', 'Debbie Henderly', 'Performance details for: Advent Window Lighting',
            'sent', 0, 'administrator', 'delivered', '2026-12-06T22:27:00.000Z', '2026-12-06T22:27:00.000Z', '2026-12-06T22:26:00.000Z', '2026-12-06T22:27:00.000Z'),
           ('del-legacy', 'communication_delivery', 'del-legacy', 'campaign', ?, 'debbie@example.test', 'debbie@example.test', 'Debbie Henderly', 'Performance details for: Winterfest Tree Lighting (Lancaster Men''s Chorus) - Debbie Henderly',
            'sent', 0, 'administrator', 'delivered', '2026-12-04T22:48:00.000Z', '2026-12-04T22:48:00.000Z', '2026-12-04T22:47:00.000Z', '2026-12-04T22:48:00.000Z')`,
        profileId,
        profileId,
      );

      const result = readProfileActivityFromStore(storage, {
        nowIso: "2026-12-08T00:00:00.000Z",
        organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
        profileId,
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const emailEntries = result.data.timeline.filter((item) => item.kind === "email_delivery");
      expect(emailEntries.map((entry) => ({ id: entry.id, title: entry.title }))).toEqual([
        {
          id: "email:del-rendered",
          title: "Performance details for: Advent Window Lighting",
        },
        {
          id: "email:del-legacy",
          title:
            "Performance details for: Winterfest Tree Lighting (Lancaster Men's Chorus) - Debbie Henderly",
        },
      ]);
    } finally {
      db.close();
    }
  });
});
