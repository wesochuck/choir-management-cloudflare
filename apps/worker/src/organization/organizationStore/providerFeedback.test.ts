import { describe, expect, it } from "vitest";

import {
  createFreshContactContext,
  DEFAULT_CONTACT_TEST_ORG_ID as ORG_ID,
  uuidFor,
} from "../contactTestkit";
import { recordProviderEmailFeedback, releaseProviderEmailSuppression } from "./providerFeedback";

function toDurableObjectStorage(
  contactStorage: ReturnType<typeof createFreshContactContext>["storage"],
): DurableObjectStorage {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural adapter for sql/transactionSync.
  return contactStorage as unknown as DurableObjectStorage;
}

describe("organizationStore/providerFeedback (real migrated SQLite)", () => {
  it("R1 #1: releaseProviderEmailSuppression looks up email via primary linked contact instead of non-existent profiles.email", async () => {
    const { db, storage } = createFreshContactContext(ORG_ID);
    const doStorage = toDurableObjectStorage(storage);
    const profileId = uuidFor(10);
    const primaryContactId = uuidFor(11);
    const secondaryContactId = uuidFor(12);
    const now = "2026-06-01T12:00:00.000Z";

    db.prepare(
      `INSERT INTO profiles
         (id, display_name, provider_email_suppressed, provider_email_suppressed_at,
          provider_email_suppressed_reason, last_bounce_at, bounce_reason, created_at, updated_at)
       VALUES (?, 'Suppressed Singer', 1, ?, 'Hard bounce', ?, 'Hard bounce', ?, ?)`,
    ).run(profileId, now, now, now, now);

    db.prepare(
      `INSERT INTO communication_suppressions
         (id, profile_id, channel, reason, active, created_at, updated_at)
       VALUES (?, ?, 'email', 'provider', 1, ?, ?)`,
    ).run(uuidFor(13), profileId, now, now);

    // Primary linked contact (oldest created_at, id)
    db.prepare(
      `INSERT INTO contacts
         (id, profile_id, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, ?, 'Suppressed Singer', 'Primary@Example.Test', 'primary@example.test', 'roster', '2026-01-01T00:00:00.000Z', ?)`,
    ).run(primaryContactId, profileId, now);

    // Secondary contact linked to same profile
    db.prepare(
      `INSERT INTO contacts
         (id, profile_id, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, ?, 'Suppressed Singer', 'secondary@example.test', 'secondary@example.test', 'manual', '2026-02-01T00:00:00.000Z', ?)`,
    ).run(secondaryContactId, profileId, now);

    // Mismatched email (secondary or unrelated) returns 404
    const mismatch = await releaseProviderEmailSuppression(
      doStorage,
      new Request("https://organization.internal/internal/email-provider/release", {
        body: JSON.stringify({
          actorUserId: "platform-admin-1",
          email: "secondary@example.test",
          organizationId: ORG_ID,
          profileId,
          reason: "Verified corrected email",
          requestId: uuidFor(14),
        }),
        method: "POST",
      }),
    );
    expect(mismatch.status).toBe(404);

    // Matching primary contact email (case-insensitive) releases suppression
    const ok = await releaseProviderEmailSuppression(
      doStorage,
      new Request("https://organization.internal/internal/email-provider/release", {
        body: JSON.stringify({
          actorUserId: "platform-admin-1",
          email: "primary@example.test",
          organizationId: ORG_ID,
          profileId,
          reason: "Confirmed bounce was transient",
          requestId: uuidFor(15),
        }),
        method: "POST",
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ released: true });

    const profileRow = db
      .prepare("SELECT provider_email_suppressed AS suppressed FROM profiles WHERE id = ?")
      .get(profileId);
    expect(profileRow).toEqual({ suppressed: 0 });
  });

  it("releases provider suppression via fallbackEmail when no primary contact row exists", async () => {
    const { db, storage } = createFreshContactContext(ORG_ID);
    const doStorage = toDurableObjectStorage(storage);
    const profileId = uuidFor(20);
    const now = "2026-06-01T12:00:00.000Z";

    db.prepare(
      `INSERT INTO profiles
         (id, display_name, provider_email_suppressed, provider_email_suppressed_at,
          provider_email_suppressed_reason, last_bounce_at, bounce_reason, created_at, updated_at)
       VALUES (?, 'Linked Without Contact', 1, ?, 'Hard bounce', ?, 'Hard bounce', ?, ?)`,
    ).run(profileId, now, now, now, now);

    db.prepare(
      `INSERT INTO communication_suppressions
         (id, profile_id, channel, reason, active, created_at, updated_at)
       VALUES (?, ?, 'email', 'provider', 1, ?, ?)`,
    ).run(uuidFor(21), profileId, now, now);

    const wrongFallback = await releaseProviderEmailSuppression(
      doStorage,
      new Request("https://organization.internal/internal/email-provider/release", {
        body: JSON.stringify({
          actorUserId: "platform-admin-1",
          email: "member@example.test",
          fallbackEmail: "other@example.test",
          organizationId: ORG_ID,
          profileId,
          reason: "Confirmed bounce was transient",
          requestId: uuidFor(22),
        }),
        method: "POST",
      }),
    );
    expect(wrongFallback.status).toBe(404);

    const released = await releaseProviderEmailSuppression(
      doStorage,
      new Request("https://organization.internal/internal/email-provider/release", {
        body: JSON.stringify({
          actorUserId: "platform-admin-1",
          email: "member@example.test",
          fallbackEmail: "Member@Example.Test",
          organizationId: ORG_ID,
          profileId,
          reason: "Confirmed bounce was transient",
          requestId: uuidFor(23),
        }),
        method: "POST",
      }),
    );
    expect(released.status).toBe(200);
    expect(await released.json()).toMatchObject({ released: true });

    const profileRow = db
      .prepare("SELECT provider_email_suppressed AS suppressed FROM profiles WHERE id = ?")
      .get(profileId);
    expect(profileRow).toEqual({ suppressed: 0 });

    const suppressionRow = db
      .prepare("SELECT active FROM communication_suppressions WHERE profile_id = ?")
      .get(profileId);
    expect(suppressionRow).toEqual({ active: 0 });
  });

  it("R2 #17: recordProviderEmailFeedback applies both contact suppression and profile suppression when both IDs exist", async () => {
    const { db, storage } = createFreshContactContext(ORG_ID);
    const doStorage = toDurableObjectStorage(storage);
    const profileId = uuidFor(20);
    const contactId = uuidFor(21);
    const deliveryId = uuidFor(22);
    const messageId = uuidFor(23);
    const activityId = uuidFor(24);
    const now = "2026-06-01T12:00:00.000Z";

    db.prepare(
      `INSERT INTO profiles (id, display_name, created_at, updated_at)
       VALUES (?, 'Linked Member', ?, ?)`,
    ).run(profileId, now, now);

    db.prepare(
      `INSERT INTO contacts
         (id, profile_id, display_name, email, normalized_email, source, created_at, updated_at)
       VALUES (?, ?, 'Linked Member', 'linked@example.test', 'linked@example.test', 'roster', ?, ?)`,
    ).run(contactId, profileId, now, now);

    db.prepare(
      `INSERT INTO communication_messages
         (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
       VALUES (?, 'Email', 'Sent', 'Rehearsal Update', 'Body', '{}', '{}', 'admin-1', ?, ?)`,
    ).run(messageId, now, now);

    db.prepare(
      `INSERT INTO communication_deliveries
         (id, message_id, profile_id, recipient_name, channel, destination, status, provider_message_id, created_at, updated_at)
       VALUES (?, ?, ?, 'Linked Member', 'email', 'linked@example.test', 'sent', 'pm-dual-1', ?, ?)`,
    ).run(deliveryId, messageId, profileId, now, now);

    db.prepare(
      `INSERT INTO email_activity
         (id, source_kind, source_id, recipient_email, recipient_email_normalized,
          recipient_name, category, automatic, subject, status, actor_type, actor_id,
          profile_id, contact_id, provider_message_id, occurred_at, created_at, updated_at)
       VALUES (?, 'communication_delivery', ?, 'linked@example.test', 'linked@example.test',
               'Linked Member', 'campaign', 0, 'Rehearsal Update', 'sent', 'administrator', 'admin-1',
               ?, ?, 'pm-dual-1', ?, ?, ?)`,
    ).run(activityId, deliveryId, profileId, contactId, now, now, now);

    const response = await recordProviderEmailFeedback(
      doStorage,
      new Request("https://organization.internal/internal/email-provider/feedback", {
        body: JSON.stringify({
          bounceType: "hard",
          eventId: "evt-dual-1",
          eventTimestamp: now,
          organizationId: ORG_ID,
          providerMessageId: "pm-dual-1",
          providerReason: "550 5.1.1 User unknown",
          providerSmtpEnhancedStatusCode: "5.1.1",
          providerSmtpResponse: "550 5.1.1 User unknown",
          providerSmtpStatusCode: "550",
          providerStatus: "bounced",
          recipient: "linked@example.test",
          rejectionParty: null,
          shouldSuppress: true,
          sourceId: deliveryId,
          sourceKind: "communication_delivery",
        }),
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      contactId,
      profileId,
      providerSuppressed: true,
      recorded: true,
    });

    const contactPref = db
      .prepare(
        "SELECT status, source FROM contact_communication_preferences WHERE contact_id = ? AND channel = 'email'",
      )
      .get(contactId);
    expect(contactPref).toEqual({ source: "provider_bounce", status: "unsubscribed" });

    const profileRow = db
      .prepare("SELECT provider_email_suppressed AS suppressed FROM profiles WHERE id = ?")
      .get(profileId);
    expect(profileRow).toEqual({ suppressed: 1 });

    const suppressionRow = db
      .prepare(
        "SELECT reason, active FROM communication_suppressions WHERE profile_id = ? AND channel = 'email'",
      )
      .get(profileId);
    expect(suppressionRow).toEqual({ active: 1, reason: "provider" });
  });
});
