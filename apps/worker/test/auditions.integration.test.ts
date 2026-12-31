import {
  organizationAuditionListResponseSchema,
  organizationAuditionMessageResponseSchema,
  organizationAuditionResponseSchema,
  organizationAuditionSettingsResponseSchema,
  organizationAuditionSettingsSchema,
  organizationEventSchema,
  organizationVenueSchema,
  publicAuditionInquiryResponseSchema,
  publicAuditionSettingsSchema,
} from "@choir/contracts";
import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import {
  organizationRequest,
  readEmailOneTimeCode,
  signInWithOtp,
  writeJson,
} from "@choir/testkit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readCapturedPlatformEmailsForTest } from "../src/auth/platformEmail";
import {
  requireIntegrationBinding,
  setupOrganizationIntegration,
  teardownOrganizationIntegration,
} from "./organization.integration.fixture";

const USER_EMAIL = "calendar.manager@example.test";

const database = requireIntegrationBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireIntegrationBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");

const api = organizationRequest;

const signIn = () =>
  signInWithOtp(exports.default, "alpha.localhost", USER_EMAIL, (email) =>
    readEmailOneTimeCode(readCapturedPlatformEmailsForTest(), email),
  );

const post = (host: string, path: string, cookie: string, body: unknown) =>
  writeJson(exports.default, host, path, cookie, body);

beforeEach(async () => {
  await setupOrganizationIntegration(database, stores, {
    displayName: "Calendar Manager",
    email: USER_EMAIL,
    organizations: [
      { id: "organization-alpha", name: "Organization Alpha", slug: "alpha" },
      { id: "organization-bravo", name: "Organization Bravo", slug: "bravo" },
    ],
    userId: "calendar-manager",
  });
});

afterEach(async () => {
  await teardownOrganizationIntegration();
});

describe("Auditions integration", () => {
  it("resolves configured migration recipients and dismisses obsolete warnings within one Organization", async () => {
    const cookie = await signIn();
    const reviewId = "6028cf95-320e-4b60-b6a1-f9d4e301742e";
    const obsoleteId = "f645a890-07f7-4ff8-a2bb-91dcccba816a";
    const email = "audition.reviewer@example.test";
    const obsoleteEmail = "obsolete.reviewer@example.test";
    const settingsPath = "/api/organization/audition-settings";
    const dismissPath = `${settingsPath}/dismiss-migration-review`;
    const stub = stores.getByName("organization-alpha");
    await runInDurableObject(stub, (_instance, { storage }) => {
      storage.sql.exec(
        `INSERT INTO audition_migration_reviews (id, email, reason, created_at)
         VALUES (?, ?, 'unmatched', '2026-01-01'), (?, ?, 'ambiguous', '2026-01-01')`,
        reviewId,
        email,
        obsoleteId,
        obsoleteEmail,
      );
      storage.sql.exec(
        `INSERT INTO profiles (id, display_name, global_status, created_at, updated_at)
         VALUES ('reviewer', 'Audition Reviewer', 'Active', '2026-01-01', '2026-01-01')`,
      );
      storage.sql.exec(
        `INSERT INTO contacts (id, email, normalized_email, created_at, updated_at)
         VALUES ('reviewer-contact', ?, ?, '2026-01-01', '2026-01-01')`,
        email,
        email,
      );
    });

    const dismiss = (host: string, input: unknown = { reviewId: obsoleteId }) =>
      post(host, dismissPath, cookie, input);
    expect((await post("alpha.localhost", dismissPath, "", { reviewId: obsoleteId })).status).toBe(
      401,
    );
    await database
      .prepare("UPDATE member SET role = 'member' WHERE userId = ?")
      .bind("calendar-manager")
      .run();
    expect((await dismiss("alpha.localhost")).status).toBe(403);
    await database
      .prepare("UPDATE member SET role = 'owner' WHERE userId = ?")
      .bind("calendar-manager")
      .run();
    expect((await dismiss("alpha.localhost", {})).status).toBe(400);
    expect((await dismiss("bravo.localhost")).status).toBe(404);

    const pending = async () =>
      organizationAuditionSettingsResponseSchema.parse(
        await (await exports.default.fetch(api("alpha.localhost", settingsPath, cookie))).json(),
      ).migrationReviews;
    expect(await pending()).toEqual([
      { id: reviewId, email, reason: "unmatched" },
      { id: obsoleteId, email: obsoleteEmail, reason: "ambiguous" },
    ]);

    await runInDurableObject(stub, (_instance, { storage }) => {
      storage.sql.exec("UPDATE contacts SET profile_id = 'reviewer' WHERE id = 'reviewer-contact'");
    });
    expect(await pending()).toHaveLength(2);
    await runInDurableObject(stub, (_instance, { storage }) => {
      storage.sql.exec(
        "UPDATE profiles SET receive_audition_notifications = 1, do_not_email = 1 WHERE id = 'reviewer'",
      );
    });
    expect(await pending()).toHaveLength(2);
    await runInDurableObject(stub, (_instance, { storage }) => {
      storage.sql.exec("UPDATE profiles SET do_not_email = 0 WHERE id = 'reviewer'");
    });
    expect(await pending()).toEqual([
      { id: obsoleteId, email: obsoleteEmail, reason: "ambiguous" },
    ]);

    expect((await dismiss("alpha.localhost")).status).toBe(204);
    expect((await dismiss("alpha.localhost")).status).toBe(204);
    expect(await pending()).toEqual([]);
    await runInDurableObject(stub, (_instance, { storage }) => {
      expect(
        storage.sql
          .exec(
            "SELECT target_id FROM audit_events WHERE action = 'audition.migration_review_dismissed'",
          )
          .toArray(),
      ).toEqual([{ target_id: obsoleteId }]);
      expect(
        storage.sql
          .exec("SELECT receive_audition_notifications FROM profiles WHERE id = 'reviewer'")
          .one().receive_audition_notifications,
      ).toBe(1);
    });
  });

  it("covers the authorized audition settings and lifecycle routes with tenant isolation", async () => {
    const cookie = await signIn();
    await database
      .prepare("UPDATE member SET role = 'owner' WHERE organizationId = ? AND userId = ?")
      .bind("organization-alpha", "calendar-manager")
      .run();

    const settingsResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie),
    );
    const settings = organizationAuditionSettingsResponseSchema.parse(
      await settingsResponse.json(),
    );
    expect(settings.enabled).toBe(true);
    const auditionVenue = organizationVenueSchema.parse(
      await (
        await post("alpha.localhost", "/api/organization/venues", cookie, {
          address: "123 Audition Lane",
          name: "Audition Hall",
        })
      ).json(),
    );
    const settingsWithVenue = { ...settings, venueId: auditionVenue.id };
    const missingVenueSettings = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify(settings),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(missingVenueSettings.status).toBe(400);
    expect(await missingVenueSettings.json()).toMatchObject({
      code: "venue_required",
      message: "Choose an Organization venue for the auditions before saving.",
    });
    const settingsUpdate = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          confirmationMessage: "We received your inquiry.",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(
      organizationAuditionSettingsResponseSchema.parse(await settingsUpdate.json())
        .confirmationMessage,
    ).toBe("We received your inquiry.");

    const invalidPerformanceSettings = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          defaultPerformanceId: "00000000-0000-4000-8000-000000000999",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(invalidPerformanceSettings.status).toBe(400);
    expect(await invalidPerformanceSettings.json()).toMatchObject({
      code: "performance_not_found",
      message:
        "The selected target Performance is no longer available. Choose another Performance.",
    });

    const invalidSlotSettings = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          slots: [
            {
              endsAt: "2026-07-30T17:45:00.000Z",
              id: "invalid-slot",
              startsAt: "2026-07-30T18:00:00.000Z",
            },
          ],
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(invalidSlotSettings.status).toBe(400);
    expect(await invalidSlotSettings.json()).toMatchObject({
      code: "validation_failed",
      message: "Check audition time slot 1: An audition slot must end after it starts.",
    });
    const auditionPerformance = organizationEventSchema.parse(
      await (
        await post("alpha.localhost", "/api/organization/events", cookie, {
          startsAt: "2026-09-30T17:00:00.000Z",
          title: "Audition Performance",
          type: "Performance",
          rsvpDeadlineDate: "2030-01-01",
          venueId: auditionVenue.id,
        })
      ).json(),
    );
    const validSettings = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          defaultPerformanceId: auditionPerformance.id,
          slots: [
            {
              endsAt: "2026-08-26T14:15:00.000Z",
              id: "valid-slot",
              startsAt: "2026-08-26T14:00:00.000Z",
            },
          ],
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(validSettings.status).toBe(200);
    const savedSettings = organizationAuditionSettingsResponseSchema.parse(
      await validSettings.json(),
    );
    expect(organizationAuditionSettingsSchema.parse(savedSettings)).toMatchObject({
      defaultPerformanceId: auditionPerformance.id,
      venueId: auditionVenue.id,
    });
    const publicSettingsResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/public/audition-settings"),
    );
    expect(publicSettingsResponse.status).toBe(200);
    expect(publicAuditionSettingsSchema.parse(await publicSettingsResponse.json())).toMatchObject({
      defaultPerformanceId: auditionPerformance.id,
      performance: {
        id: auditionPerformance.id,
        startsAt: auditionPerformance.startsAt,
        title: "Audition Performance",
      },
      sections: expect.arrayContaining([{ code: "S", name: "Sopranos" }]),
      timezone: "UTC",
      venue: {
        address: "123 Audition Lane",
        name: "Audition Hall",
      },
      voiceParts: expect.arrayContaining([
        { fullName: "Soprano 1", label: "S1", sectionCode: "S" },
      ]),
    });

    const created = await post("alpha.localhost", "/api/organization/auditions", cookie, {
      availabilityNotes: "Weekends",
      email: "admin-created@example.com",
      experience: "Community choir",
      name: "Admin Created Singer",
      requestedSlots: [],
      status: "pending",
      voicePart: "Alto",
    });
    expect(created.status).toBe(201);
    const audition = organizationAuditionResponseSchema.parse(await created.json());
    const listed = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/auditions", cookie),
    );
    expect(organizationAuditionListResponseSchema.parse(await listed.json()).auditions).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: audition.id })]),
    );

    const updated = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/auditions/${audition.id}`, cookie, {
        body: JSON.stringify({
          adminNotes: "Review complete",
          scheduledTimeSlot: "2026-08-01T15:00:00.000Z",
          status: "scheduled",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(organizationAuditionResponseSchema.parse(await updated.json()).status).toBe("scheduled");

    const convertible = await post("alpha.localhost", "/api/organization/auditions", cookie, {
      availabilityNotes: "Evenings",
      email: "convertible@example.com",
      experience: "Local choir",
      name: "Convertible Singer",
      requestedSlots: [],
      status: "pending",
      voicePart: "S1",
    });
    expect(convertible.status).toBe(201);
    const convertibleAudition = organizationAuditionResponseSchema.parse(await convertible.json());
    const converted = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/auditions/${convertibleAudition.id}/convert`,
        cookie,
        { method: "POST" },
      ),
    );
    expect(converted.status).toBe(201);
    expect(await converted.json()).toMatchObject({
      auditionId: convertibleAudition.id,
      profile: { displayName: "Convertible Singer", voicePart: "S1" },
    });
    const repeatedConversion = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/auditions/${convertibleAudition.id}/convert`,
        cookie,
        { method: "POST" },
      ),
    );
    expect(repeatedConversion.status).toBe(409);
    expect(await repeatedConversion.json()).toMatchObject({ code: "audition_already_converted" });

    const sectionOnlyInquiry = await post(
      "alpha.localhost",
      "/api/organization/auditions",
      cookie,
      {
        availabilityNotes: "Tuesdays",
        email: "section.only@example.com",
        experience: "Community choir",
        name: "Section Only Singer",
        requestedSlots: [],
        status: "contacted",
        voicePart: "Sopranos",
      },
    );
    expect(sectionOnlyInquiry.status).toBe(201);
    const sectionOnlyAudition = organizationAuditionResponseSchema.parse(
      await sectionOnlyInquiry.json(),
    );
    const sectionOnlyRejected = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/auditions/${sectionOnlyAudition.id}/convert`,
        cookie,
        { method: "POST" },
      ),
    );
    expect(sectionOnlyRejected.status).toBe(409);
    expect(await sectionOnlyRejected.json()).toMatchObject({
      code: "voice_part_not_configured",
    });

    const sectionOnlyConverted = await exports.default.fetch(
      api(
        "alpha.localhost",
        `/api/organization/auditions/${sectionOnlyAudition.id}/convert`,
        cookie,
        {
          body: JSON.stringify({ voicePart: "S1" }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      ),
    );
    expect(sectionOnlyConverted.status).toBe(201);
    expect(await sectionOnlyConverted.json()).toMatchObject({
      auditionId: sectionOnlyAudition.id,
      profile: {
        displayName: "Section Only Singer",
        voicePart: "S1",
      },
    });

    const deleted = await exports.default.fetch(
      api("alpha.localhost", `/api/organization/auditions/${audition.id}`, cookie, {
        method: "DELETE",
      }),
    );
    expect(deleted.status).toBe(200);

    const openInquiryMissingVenueUpdate = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          defaultPerformanceId: "00000000-0000-4000-8000-000000000999",
          mode: "open_inquiry",
          rehearsalNotes: "We rehearse every Tuesday. No audition required!",
          rehearsalSchedule: [
            {
              dayOfWeek: "tuesday",
              endTime: "21:30",
              locationName: "",
              startTime: "19:00",
              venueId: null,
            },
          ],
          slots: [],
          startDate: "2026-09-08",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(openInquiryMissingVenueUpdate.status).toBe(400);
    expect(await openInquiryMissingVenueUpdate.json()).toMatchObject({
      code: "rehearsal_venue_required",
      message: "Choose an Organization venue for each regular rehearsal before saving.",
    });

    const openInquiryInvalidVenueUpdate = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          defaultPerformanceId: "00000000-0000-4000-8000-000000000999",
          mode: "open_inquiry",
          rehearsalSchedule: [
            {
              dayOfWeek: "tuesday",
              endTime: "21:30",
              locationName: "",
              startTime: "19:00",
              venueId: "00000000-0000-4000-8000-000000000998",
            },
          ],
          slots: [],
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(openInquiryInvalidVenueUpdate.status).toBe(400);
    expect(await openInquiryInvalidVenueUpdate.json()).toMatchObject({
      code: "rehearsal_venue_not_found",
      message:
        "A regular rehearsal references a venue that is no longer available. Choose another venue.",
    });

    const openInquirySettingsUpdate = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify({
          ...settingsWithVenue,
          defaultPerformanceId: "00000000-0000-4000-8000-000000000999",
          mode: "open_inquiry",
          rehearsalNotes: "We rehearse every Tuesday. No audition required!",
          rehearsalSchedule: [
            {
              dayOfWeek: "tuesday",
              endTime: "21:30",
              locationName: "",
              startTime: "19:00",
              venueId: auditionVenue.id,
            },
          ],
          slots: [],
          startDate: "2026-09-08",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(openInquirySettingsUpdate.status).toBe(200);
    const openInquirySaved = organizationAuditionSettingsResponseSchema.parse(
      await openInquirySettingsUpdate.json(),
    );
    expect(openInquirySaved).toMatchObject({
      defaultPerformanceId: null,
      mode: "open_inquiry",
      rehearsalNotes: "We rehearse every Tuesday. No audition required!",
      rehearsalSchedule: [
        {
          dayOfWeek: "tuesday",
          endTime: "21:30",
          locationName: "",
          startTime: "19:00",
          venueId: auditionVenue.id,
        },
      ],
      startDate: "2026-09-08",
    });

    const openInquiryPublicSettings = await exports.default.fetch(
      api("alpha.localhost", "/api/public/audition-settings"),
    );
    expect(openInquiryPublicSettings.status).toBe(200);
    expect(
      publicAuditionSettingsSchema.parse(await openInquiryPublicSettings.json()),
    ).toMatchObject({
      mode: "open_inquiry",
      rehearsalNotes: "We rehearse every Tuesday. No audition required!",
      rehearsalSchedule: [
        {
          dayOfWeek: "tuesday",
          endTime: "21:30",
          locationName: "",
          startTime: "19:00",
          venue: {
            address: "123 Audition Lane",
            name: "Audition Hall",
          },
          venueId: auditionVenue.id,
        },
      ],
      startDate: "2026-09-08",
    });

    const publicInquiry = await post("alpha.localhost", "/api/public/audition-inquiry", "", {
      availabilityNotes: "Available Tuesdays",
      email: "join-inquiry@example.com",
      experience: "Sang in high school choir",
      name: "Prospective Community Singer",
      requestedSlots: [],
      voicePart: "Unsure / Voice placement needed",
    });
    expect(publicInquiry.status).toBe(201);

    const crossTenant = await exports.default.fetch(
      api("bravo.localhost", `/api/organization/auditions/${audition.id}`, cookie, {
        body: JSON.stringify({ status: "completed" }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(crossTenant.status).toBe(404);
  });

  it("queues direct messages via the org sender, marks contacted, and uses open-inquiry confirmation copy", async () => {
    const cookie = await signIn();
    const venueResponse = await post("alpha.localhost", "/api/organization/venues", cookie, {
      address: "123 Main St",
      name: "Community Hall",
    });
    expect(venueResponse.status).toBe(201);
    const venue = organizationVenueSchema.parse(await venueResponse.json());

    const settingsResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/audition-settings", cookie, {
        body: JSON.stringify(
          organizationAuditionSettingsSchema.parse({
            confirmationMessage: "Thanks! See you at rehearsal.",
            defaultPerformanceId: null,
            enabled: true,
            mode: "open_inquiry",
            rehearsalNotes: "Bring a pencil.",
            rehearsalSchedule: [
              {
                dayOfWeek: "tuesday",
                endTime: "21:00",
                locationName: "",
                startTime: "19:00",
                venueId: venue.id,
              },
            ],
            slots: [],
            startDate: null,
            venueId: null,
          }),
        ),
        headers: { "content-type": "application/json" },
        method: "PUT",
      }),
    );
    expect(settingsResponse.status).toBe(200);

    const inquiryResponse = await post("alpha.localhost", "/api/public/audition-inquiry", "", {
      availabilityNotes: "Free Tuesdays",
      email: "carter.open@example.test",
      experience: "Community choir",
      name: "Carter Mitchell",
      requestedSlots: [],
      voicePart: "Tenor",
    });
    expect(inquiryResponse.status).toBe(201);
    const inquiryBody = publicAuditionInquiryResponseSchema.parse(await inquiryResponse.json());
    const auditionId = inquiryBody.id;

    const stub = stores.getByName("organization-alpha");
    await runInDurableObject(stub, (_instance, { storage }) => {
      const confirmation = storage.sql
        .exec<{ readonly contentMarkdown: string; readonly subject: string }>(
          `SELECT subject, content_markdown AS contentMarkdown
           FROM audition_notifications
           WHERE audition_id = ? AND kind = 'inquiry_confirmation'
           LIMIT 1`,
          auditionId,
        )
        .toArray()
        .at(0);
      expect(confirmation?.subject).toBe("Thanks for your interest in singing with us");
      expect(confirmation?.contentMarkdown).toContain("Tuesdays");
      expect(confirmation?.contentMarkdown).toContain("Community Hall, 123 Main St");
      expect(confirmation?.contentMarkdown).toContain("Bring a pencil.");
    });

    const messagePath = `/api/organization/auditions/${auditionId}/message`;
    const payload = {
      contentMarkdown: "Hi Carter,\n\nWe would love to see you Tuesday at 7 PM!",
      markContacted: true,
      subject: "Welcome to Organization Alpha",
    };

    expect((await post("alpha.localhost", messagePath, "", payload)).status).toBe(401);
    expect((await post("bravo.localhost", messagePath, cookie, payload)).status).toBe(404);
    expect(
      (await post("alpha.localhost", messagePath, cookie, { contentMarkdown: "", subject: "" }))
        .status,
    ).toBe(400);

    await database
      .prepare("UPDATE member SET role = 'member' WHERE userId = ?")
      .bind("calendar-manager")
      .run();
    expect((await post("alpha.localhost", messagePath, cookie, payload)).status).toBe(403);
    await database
      .prepare("UPDATE member SET role = 'owner' WHERE userId = ?")
      .bind("calendar-manager")
      .run();

    // R2 #25: Clear any prior alarm before sending direct audition message so we verify /internal/audition/message wakes the alarm immediately
    await runInDurableObject(stub, (_instance, { storage }) => storage.deleteAlarm());

    const sentResponse = await post("alpha.localhost", messagePath, cookie, payload);
    expect(sentResponse.status).toBe(201);
    const sent = organizationAuditionMessageResponseSchema.parse(await sentResponse.json());
    expect(sent.audition.status).toBe("contacted");
    expect(sent.audition.lastContactedAt).toBeTruthy();

    await runInDurableObject(stub, async (_instance, { storage }) => {
      expect(await storage.getAlarm()).not.toBeNull();
      const directNotification = storage.sql
        .exec<{
          readonly destination: string;
          readonly kind: string;
          readonly status: string;
          readonly subject: string;
        }>(
          `SELECT destination, kind, status, subject
           FROM audition_notifications
           WHERE id = ? LIMIT 1`,
          sent.notificationId,
        )
        .toArray()
        .at(0);
      expect(directNotification).toEqual({
        destination: "carter.open@example.test",
        kind: "direct_message",
        status: "queued",
        subject: "Welcome to Organization Alpha",
      });
      const outbox = storage.sql
        .exec<{ readonly kind: string }>(
          "SELECT kind FROM scheduled_job_outbox WHERE idempotency_key = ? LIMIT 1",
          `audition-notification:${sent.notificationId}`,
        )
        .toArray()
        .at(0);
      expect(outbox?.kind).toBe("audition_notification");
      const audit = storage.sql
        .exec<{ readonly action: string }>(
          "SELECT action FROM audit_events WHERE target_id = ? AND action = 'audition.message_sent' LIMIT 1",
          auditionId,
        )
        .toArray()
        .at(0);
      expect(audit?.action).toBe("audition.message_sent");
    });

    const followUpResponse = await post("alpha.localhost", messagePath, cookie, {
      contentMarkdown: "Looking forward to tonight!",
      markContacted: false,
      subject: "Quick reminder",
    });
    expect(followUpResponse.status).toBe(201);
    const followUp = organizationAuditionMessageResponseSchema.parse(await followUpResponse.json());
    expect(followUp.audition.status).toBe("contacted");
  });

  it("notifies opted-in linked members via their D1 email when no roster contact exists", async () => {
    const linkedNoContactProfileId = crypto.randomUUID();
    const contactOverrideProfileId = crypto.randomUUID();
    const inboxOnlyProfileId = crypto.randomUUID();
    const otherOrgUserId = crypto.randomUUID();
    const linkedUserId = crypto.randomUUID();
    const overrideUserId = crypto.randomUUID();
    const now = "2026-12-28T18:00:00.000Z";

    await database
      .prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
         VALUES (?, ?, ?, 1, ?, ?), (?, ?, ?, 1, ?, ?), (?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        linkedUserId,
        "Wes Linked",
        "wes.linked@example.test",
        now,
        now,
        overrideUserId,
        "Contact Override",
        "override.d1@example.test",
        now,
        now,
        otherOrgUserId,
        "Bravo Leak",
        "bravo.leak@example.test",
        now,
        now,
      )
      .run();
    await database
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, profileId, createdAt)
         VALUES (?, 'organization-alpha', ?, 'owner', ?, ?),
                (?, 'organization-alpha', ?, 'admin', ?, ?),
                (?, 'organization-bravo', ?, 'owner', ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        linkedUserId,
        linkedNoContactProfileId,
        now,
        crypto.randomUUID(),
        overrideUserId,
        contactOverrideProfileId,
        now,
        crypto.randomUUID(),
        otherOrgUserId,
        inboxOnlyProfileId,
        now,
      )
      .run();

    const stub = stores.getByName("organization-alpha");
    await runInDurableObject(stub, (_instance, { storage }) => {
      storage.sql.exec(
        `INSERT INTO profiles
          (id, display_name, global_status, do_not_email, provider_email_suppressed,
           receive_audition_notifications, created_at, updated_at)
         VALUES (?, 'Wes Linked', 'Active', 0, 0, 1, ?, ?),
                (?, 'Contact Override', 'Active', 0, 0, 1, ?, ?),
                (?, 'Inbox Only', 'Active', 0, 0, 1, ?, ?)`,
        linkedNoContactProfileId,
        now,
        now,
        contactOverrideProfileId,
        now,
        now,
        inboxOnlyProfileId,
        now,
        now,
      );
      storage.sql.exec(
        `INSERT INTO contacts
          (id, display_name, email, normalized_email, profile_id, source, created_at, updated_at)
         VALUES (?, 'Contact Override', 'override.contact@example.test', 'override.contact@example.test',
                 ?, 'roster', ?, ?)`,
        crypto.randomUUID(),
        contactOverrideProfileId,
        now,
        now,
      );
    });

    const inquiryResponse = await post("alpha.localhost", "/api/public/audition-inquiry", "", {
      availabilityNotes: "Mondays",
      email: "jeff.inquiry@example.test",
      experience: "Barbershop",
      name: "Jeff Metzger",
      requestedSlots: [],
      voicePart: "Tenor",
    });
    expect(inquiryResponse.status).toBe(201);
    const auditionId = publicAuditionInquiryResponseSchema.parse(await inquiryResponse.json()).id;

    await runInDurableObject(stub, (_instance, { storage }) => {
      const alerts = storage.sql
        .exec<{
          readonly destination: string;
          readonly profileId: string;
          readonly status: string;
        }>(
          `SELECT profile_id AS profileId, destination, status
           FROM audition_notifications
           WHERE audition_id = ? AND kind = 'admin_alert'
           ORDER BY destination ASC`,
          auditionId,
        )
        .toArray();
      expect(alerts).toEqual([
        {
          destination: "override.contact@example.test",
          profileId: contactOverrideProfileId,
          status: "queued",
        },
        {
          destination: "wes.linked@example.test",
          profileId: linkedNoContactProfileId,
          status: "queued",
        },
      ]);

      const expectedPrefix = `audition-admin-alert:${auditionId}:`;
      const receipts = storage.sql
        .exec<{ readonly recipientProfileId: string; readonly kind: string }>(
          `SELECT recipient_profile_id AS recipientProfileId, kind
           FROM notification_receipts
           WHERE kind = 'audition' AND substr(source_key, 1, ?) = ?
           ORDER BY recipient_profile_id ASC`,
          expectedPrefix.length,
          expectedPrefix,
        )
        .toArray();
      expect(receipts.map((row) => row.recipientProfileId).sort()).toEqual(
        [contactOverrideProfileId, inboxOnlyProfileId, linkedNoContactProfileId].sort(),
      );
    });
  });
});
