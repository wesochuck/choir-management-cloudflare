import { communicationHistoryPageResponseSchema } from "@choir/contracts";
import { formatCommunicationEventDate } from "@choir/domain";
import {
  futureIsoDate,
  organizationRequest,
  readEmailOneTimeCode,
  signInWithOtp,
} from "@choir/testkit";
import {
  createExecutionContext,
  createMessageBatch,
  getQueueResult,
  runInDurableObject,
} from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readCapturedPlatformEmailsForTest } from "../src/auth/platformEmail";
import { processDeliveryBatch } from "../src/jobs/consumer";
import type { DeliveryJob } from "../src/jobs/contracts";
import { scheduledEventTemplateIds } from "../src/jobs/deliveries/shared";
import type { OrganizationStore } from "../src/organization/OrganizationStore";
import {
  requireIntegrationBinding,
  setupOrganizationIntegration,
  teardownOrganizationIntegration,
} from "./organization.integration.fixture";

const database = requireIntegrationBinding(env.CONTROL_DB, "CONTROL_DB");
const stores = requireIntegrationBinding(env.ORGANIZATION_STORE, "ORGANIZATION_STORE");
const organizationFiles = requireIntegrationBinding(env.ORGANIZATION_FILES, "ORGANIZATION_FILES");
const managerEmail = "communications.manager@example.test";

const api = organizationRequest;

const signIn = () =>
  signInWithOtp(exports.default, "alpha.localhost", managerEmail, (email) =>
    readEmailOneTimeCode(readCapturedPlatformEmailsForTest(), email),
  );

beforeEach(async () => {
  await setupOrganizationIntegration(database, stores, {
    displayName: "Communications Manager",
    email: managerEmail,
    organizations: [{ id: "organization-alpha", role: "admin", slug: "alpha" }],
    userId: "communications-manager",
  });
});

afterEach(async () => teardownOrganizationIntegration());

describe("Event reminder rendered Communications history (#172)", () => {
  it("persists rendered event reminder subject snapshot and preserves it when event is renamed", async () => {
    const cookie = await signIn();
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const eventId = crypto.randomUUID();
    const reminderJobId = crypto.randomUUID();

    // 1. Create event, profile, roster and schedule event-reminder outbox job
    const memberProfileId = crypto.randomUUID();
    const memberUserId = crypto.randomUUID();
    const nowMs = Date.now();
    await database.batch([
      database
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, twoFactorEnabled)
           VALUES (?, 'Alice Singer', 'alice@example.test', 1, ?, ?, 0)`,
        )
        .bind(memberUserId, nowMs, nowMs),
      database
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, profileId, createdAt)
           VALUES (?, 'organization-alpha', ?, 'member', ?, ?)`,
        )
        .bind(crypto.randomUUID(), memberUserId, memberProfileId, nowMs),
    ]);

    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO profiles (id, display_name, phone, voice_part, global_status,
           show_in_directory, receive_rehearsal_reminders, created_at, updated_at)
         VALUES (?, 'Alice Singer', '+15550000000', 'S1', 'Active', 1, 1, ?, ?)`,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
         VALUES (?, 'Fall Concert Rehearsal', 'Rehearsal', ?, ?, ?)`,
        eventId,
        new Date(Date.now() + 86_400_000).toISOString(),
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
         VALUES (?, ?, 'Yes', 'Pending', ?, ?)`,
        eventId,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES (?, 'event_reminder', ?, ?, ?)`,
        reminderJobId,
        `event-reminder:organization-alpha:${eventId}`,
        now,
        now,
      );
      return null;
    });

    // 2. Deliver the outer event_reminder job
    const reminderDeliveryJob: DeliveryJob = {
      attempt: 1,
      idempotencyKey: `event-reminder:organization-alpha:${eventId}`,
      jobId: reminderJobId,
      kind: "event_reminder",
      organizationId: "organization-alpha",
      version: 1,
    };
    const batch = createMessageBatch("choir-management-jobs-local", [
      {
        attempts: 1,
        body: reminderDeliveryJob,
        id: `reminder-${reminderJobId}`,
        timestamp: new Date(),
      },
    ]);
    await processDeliveryBatch(batch, {
      CONTROL_DB: database,
      EXTERNAL_EFFECTS_MODE: "fake",
      ORGANIZATION_FILES: organizationFiles,
      ORGANIZATION_STORE: stores,
      PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
      SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
    });
    expect(await getQueueResult(batch, createExecutionContext())).toMatchObject({
      explicitAcks: [`reminder-${reminderJobId}`],
    });

    // 3. Inspect communication_messages row directly in DO storage
    const stored = await runInDurableObject<
      OrganizationStore,
      {
        readonly contentMarkdown: string;
        readonly status: string;
        readonly subject: string;
      }
    >(alphaStub, (_instance, state) =>
      state.storage.sql
        .exec<{
          contentMarkdown: string;
          status: string;
          subject: string;
        }>(
          `SELECT subject, content_markdown AS contentMarkdown, status
           FROM communication_messages
           WHERE automation_json IS NOT NULL
           ORDER BY created_at DESC LIMIT 1`,
        )
        .one(),
    );

    expect(stored.status).toBe("Queued");
    expect(stored.subject).toBe("Rehearsal reminder: Fall Concert Rehearsal");
    expect(stored.subject).not.toContain("{eventTitle}");
    expect(stored.contentMarkdown).toContain("Fall Concert Rehearsal");

    const storedUnsubscribeUrl = await runInDurableObject<OrganizationStore, string | null>(
      alphaStub,
      (_instance, state) =>
        state.storage.sql
          .exec<{ readonly unsubscribeUrl: string | null }>(
            `SELECT unsubscribe_url AS unsubscribeUrl
             FROM communication_deliveries
             ORDER BY created_at DESC LIMIT 1`,
          )
          .toArray()
          .at(0)?.unsubscribeUrl ?? null,
    );
    expect(storedUnsubscribeUrl).toMatch(/^https:\/\/alpha\.localhost\/unsubscribe\?token=/);

    // 4. Query Communications history API
    const historyRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/history", cookie),
    );
    expect(historyRes.status).toBe(200);
    const historyPage = communicationHistoryPageResponseSchema.parse(await historyRes.json());
    const reminderItem = historyPage.items.find(
      (item) => item.kind === "manual" && item.message.subject.includes("Fall Concert Rehearsal"),
    );
    expect(reminderItem).toBeDefined();
    if (reminderItem?.kind === "manual") {
      expect(reminderItem.message.subject).toBe("Rehearsal reminder: Fall Concert Rehearsal");
    }

    // 5. Rename the event in storage
    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE events SET title = 'Winter Concert Rehearsal' WHERE id = ?",
        eventId,
      );
      return null;
    });

    // 6. Query Communications history again: snapshot must remain stable!
    const historyResAfterRename = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/history", cookie),
    );
    expect(historyResAfterRename.status).toBe(200);
    const historyPageAfterRename = communicationHistoryPageResponseSchema.parse(
      await historyResAfterRename.json(),
    );
    const reminderMessageId = reminderItem?.kind === "manual" ? reminderItem.message.id : null;
    expect(reminderMessageId).toBeTruthy();
    const reminderItemAfterRename = historyPageAfterRename.items.find(
      (item) => item.kind === "manual" && item.message.id === reminderMessageId,
    );
    expect(reminderItemAfterRename).toBeDefined();
    if (reminderItemAfterRename?.kind === "manual") {
      // Historical subject retains the rendered snapshot from send time, not current event title
      expect(reminderItemAfterRename.message.subject).toBe(
        "Rehearsal reminder: Fall Concert Rehearsal",
      );
    }
  });

  it("resolves legacy unrendered {eventTitle} placeholder in history from linked event", async () => {
    const cookie = await signIn();
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const eventId = crypto.randomUUID();
    const messageId = crypto.randomUUID();

    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
         VALUES (?, 'Spring Gala Rehearsal', 'Rehearsal', ?, ?, ?)`,
        eventId,
        new Date(Date.now() + 86_400_000).toISOString(),
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json,
           created_by, created_at, updated_at, queued_at, automation_json)
         VALUES (?, 'Email', 'Sent', 'Rehearsal reminder: {eventTitle}', 'Details for {eventTitle}',
           ?, '{"total":1,"email":1,"sms":0,"both":0,"unreachable":0}',
           'system:scheduler', ?, ?, ?, ?)`,
        messageId,
        JSON.stringify({ eventId }),
        now,
        now,
        now,
        JSON.stringify({ eventId, eventType: "Rehearsal", kind: "event_reminder" }),
      );
      return null;
    });

    const historyRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/history", cookie),
    );
    expect(historyRes.status).toBe(200);
    const historyPage = communicationHistoryPageResponseSchema.parse(await historyRes.json());
    const legacyItem = historyPage.items.find(
      (item) => item.kind === "manual" && item.message.id === messageId,
    );
    expect(legacyItem).toBeDefined();
    if (legacyItem?.kind === "manual") {
      expect(legacyItem.message.subject).toBe("Rehearsal reminder: Spring Gala Rehearsal");
    }
  });

  it("catches unresolvable placeholders at send time and marks delivery failed without provider dispatch", async () => {
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const messageId = crypto.randomUUID();
    const deliveryId = crypto.randomUUID();
    const jobId = crypto.randomUUID();

    const memberProfileId = crypto.randomUUID();
    // Create a message that has {eventTitle} in the subject, but no eventId in audience
    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO profiles (id, display_name, phone, voice_part, global_status,
           show_in_directory, created_at, updated_at)
         VALUES (?, 'Alice Singer', '+15550000000', 'S1', 'Active', 1, ?, ?)`,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json,
           created_by, created_at, updated_at, queued_at)
         VALUES (?, 'Email', 'Queued', 'Missing event: {eventTitle}', 'Hello {recipientName}',
           '{"eventId":null,"globalStatuses":["Active"]}',
           '{"total":1,"email":1,"sms":0,"both":0,"unreachable":0}',
           'communications-manager', ?, ?, ?)`,
        messageId,
        now,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status,
           created_at, updated_at, unsubscribe_url)
         VALUES (?, ?, ?, 'Alice Singer', 'email', 'alice@example.test', 'queued',
           ?, ?, NULL)`,
        deliveryId,
        messageId,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES (?, 'communication_delivery', ?, ?, ?)`,
        jobId,
        `communication_delivery:${messageId}`,
        now,
        now,
      );
      return null;
    });

    const deliveryJob: DeliveryJob = {
      attempt: 1,
      idempotencyKey: `communication_delivery:${messageId}`,
      jobId,
      kind: "communication_delivery",
      organizationId: "organization-alpha",
      version: 1,
    };
    const batch = createMessageBatch("choir-management-jobs-local", [
      {
        attempts: 1,
        body: deliveryJob,
        id: `delivery-${jobId}`,
        timestamp: new Date(),
      },
    ]);
    await processDeliveryBatch(batch, {
      CONTROL_DB: database,
      EXTERNAL_EFFECTS_MODE: "fake",
      ORGANIZATION_FILES: organizationFiles,
      ORGANIZATION_STORE: stores,
      PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
      SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
    });

    // Verify delivery row status in DO storage
    const delivery = await runInDurableObject<
      OrganizationStore,
      { failureDetail: string; status: string }
    >(alphaStub, (_instance, state) =>
      state.storage.sql
        .exec<{ failureDetail: string; status: string }>(
          `SELECT status, failure_detail AS failureDetail
           FROM communication_deliveries WHERE id = ?`,
          deliveryId,
        )
        .one(),
    );

    expect(delivery.status).toBe("failed");
    expect(delivery.failureDetail).toContain(
      "unresolved_placeholders: Cannot deliver communication due to unresolvable placeholders: {eventTitle}",
    );
  });

  it("rejects test-email requests containing unresolvable placeholders", async () => {
    const cookie = await signIn();
    const res = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/test-email", cookie, {
        body: JSON.stringify({
          audience: { eventId: null },
          contentMarkdown: "Testing placeholders without event context.\n\n{setlist}",
          email: "test@example.test",
          subject: "Test reminder: {eventTitle}",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );

    expect(res.status).toBeGreaterThanOrEqual(400);
    const body = await res.json<{ message?: string }>();
    expect(body.message).toContain("unresolvable placeholders: {eventTitle}, {setlist}");
  });

  it("resolves {setlist} in test emails and real deliveries for a selected event", async () => {
    const cookie = await signIn();
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const populatedEventId = crypto.randomUUID();
    const emptyEventId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const deliveryId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    const memberProfileId = crypto.randomUUID();

    const populatedStartsAt = futureIsoDate({ days: 10 });
    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec("UPDATE organization_metadata SET timezone = 'America/New_York'");
      state.storage.sql.exec(
        `INSERT INTO profiles (id, display_name, phone, voice_part, global_status,
           show_in_directory, created_at, updated_at)
         VALUES (?, 'Johann Sebastian Bach', '+15550000001', 'B1', 'Active', 1, ?, ?)`,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, call_time, location, set_list_json, created_at, updated_at)
         VALUES (?, 'Downtown Christmas Stroll', 'Performance', ?, '17:30', 'Main Hall', ?, ?, ?)`,
        populatedEventId,
        populatedStartsAt,
        JSON.stringify([{ title: "Adeste Fideles" }, { title: "God Rest You Merry, Gentlemen" }]),
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, call_time, location, set_list_json, created_at, updated_at)
         VALUES (?, 'Spring Showcase', 'Performance', ?, '18:00', 'Main Hall', '[]', ?, ?)`,
        emptyEventId,
        futureIsoDate({ days: 20 }),
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json,
           created_by, created_at, updated_at, queued_at)
         VALUES (?, 'Email', 'Queued', 'Performance details for: {eventTitle} on {eventDate}',
           'When: {eventDate}\n\n### Set list\n\n{setlist}', ?,
           '{"total":1,"email":1,"sms":0,"both":0,"unreachable":0}',
           'communications-manager', ?, ?, ?)`,
        messageId,
        JSON.stringify({ eventId: populatedEventId, globalStatuses: ["Active"] }),
        now,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status,
           created_at, updated_at, unsubscribe_url)
         VALUES (?, ?, ?, 'Johann Sebastian Bach', 'email', 'bach@example.test', 'queued',
           ?, ?, NULL)`,
        deliveryId,
        messageId,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES (?, 'communication_delivery', ?, ?, ?)`,
        jobId,
        `communication_delivery:${messageId}`,
        now,
        now,
      );
      return null;
    });

    const populatedRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/test-email", cookie, {
        body: JSON.stringify({
          audience: { eventId: populatedEventId },
          contentMarkdown:
            "Hi {recipientName},\n\n### Set list\n\n{setlist}\n\n{{RSVP_LINKS}}\n\n{{PLAYER_LINK}}",
          email: "director@example.test",
          subject: "Performance details for: {eventTitle}",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(populatedRes.status).toBe(202);

    const emptyRes = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/test-email", cookie, {
        body: JSON.stringify({
          audience: { eventId: emptyEventId },
          contentMarkdown: "### Set list\n\n{setlist}",
          email: "director@example.test",
          subject: "Performance details for: {eventTitle}",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(emptyRes.status).toBe(202);

    const sentEmails: { readonly html: string; readonly text: string }[] = [];
    const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
      (message) => {
        if ("to" in message) {
          sentEmails.push({
            html: "html" in message && typeof message.html === "string" ? message.html : "",
            text: "text" in message && typeof message.text === "string" ? message.text : "",
          });
        }
        return Promise.resolve({ messageId: `msg-${String(sentEmails.length)}` });
      },
    );
    const batch = createMessageBatch("choir-management-jobs-local", [
      {
        attempts: 1,
        body: {
          attempt: 1,
          idempotencyKey: `communication_delivery:${messageId}`,
          jobId,
          kind: "communication_delivery",
          organizationId: "organization-alpha",
          version: 1,
        } satisfies DeliveryJob,
        id: `delivery-${jobId}`,
        timestamp: new Date(),
      },
    ]);
    await processDeliveryBatch(batch, {
      CONTROL_DB: database,
      EXTERNAL_EFFECTS_MODE: "sandbox",
      ORGANIZATION_FILES: organizationFiles,
      ORGANIZATION_STORE: stores,
      PLATFORM_EMAIL: { send } satisfies SendEmail,
      PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
      PLATFORM_EMAIL_FROM: "notifications@example.test",
      PLATFORM_EMAIL_MODE: "sandbox",
      PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
      SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
    });
    expect(await getQueueResult(batch, createExecutionContext())).toMatchObject({
      explicitAcks: [`delivery-${jobId}`],
    });
    const expectedEventDate = formatCommunicationEventDate(populatedStartsAt, "America/New_York");
    expect(expectedEventDate).toMatch(
      /^(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), /,
    );
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.html).toContain(expectedEventDate);
    expect(sentEmails[0]?.text).toContain(expectedEventDate);
    expect(sentEmails[0]?.text).not.toContain("{eventDate}");
    expect(sentEmails[0]?.html).toContain(">1.</strong> Adeste Fideles");
    expect(sentEmails[0]?.html).toContain(">2.</strong> God Rest You Merry, Gentlemen");
    expect(sentEmails[0]?.text).toContain("1. Adeste Fideles\n2. God Rest You Merry, Gentlemen");
    expect(sentEmails[0]?.text).not.toContain("{setlist}");
  });

  it("falls back to the linked performance's published set list for {setlist} on a rehearsal without a published set list", async () => {
    const cookie = await signIn();
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const memberProfileId = crypto.randomUUID();
    const parentPerformanceId = crypto.randomUUID();
    const linkedRehearsalId = crypto.randomUUID();
    const parentStartsAt = futureIsoDate({ days: 14, hours: 2 });
    const rehearsalStartsAt = futureIsoDate({ days: 10, hours: 2 });
    const messageId = crypto.randomUUID();
    const deliveryId = crypto.randomUUID();
    const jobId = crypto.randomUUID();

    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec("UPDATE organization_metadata SET timezone = 'America/New_York'");
      state.storage.sql.exec(
        `INSERT INTO profiles (id, display_name, phone, voice_part, global_status,
           show_in_directory, created_at, updated_at)
         VALUES (?, 'Sam Soprano', '+15550000002', 'S1', 'Active', 1, ?, ?)`,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO events (
           id, title, type, starts_at, call_time, location, details,
           set_list_json, set_list_approved, is_archived, is_canceled, created_at, updated_at
         ) VALUES (?, 'Spring Gala', 'Performance', ?, '18:30', 'Main Hall', '', ?, 1, 0, 0, ?, ?)`,
        parentPerformanceId,
        parentStartsAt,
        JSON.stringify([
          { title: "Gala Opener", type: "song" },
          { title: "No Announcements", type: "intermission" },
          { title: "Gala Finale", type: "song" },
        ]),
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO events (
           id, title, type, starts_at, call_time, location, details,
           parent_performance_id, set_list_json, set_list_approved, is_archived, is_canceled, created_at, updated_at
         ) VALUES (?, 'Spring Gala Dress Rehearsal', 'Rehearsal', ?, '18:00', 'Rehearsal Room', '', ?, '[]', 0, 0, 0, ?, ?)`,
        linkedRehearsalId,
        rehearsalStartsAt,
        parentPerformanceId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_messages
          (id, channel, status, subject, content_markdown, audience_json, reach_json,
           created_by, created_at, updated_at, queued_at)
         VALUES (?, 'Email', 'Queued', 'Rehearsal set list for {eventTitle}',
           '### Set list\n\n{setlist}', ?,
           '{"total":1,"email":1,"sms":0,"both":0,"unreachable":0}',
           'communications-manager', ?, ?, ?)`,
        messageId,
        JSON.stringify({ eventId: linkedRehearsalId, globalStatuses: ["Active"] }),
        now,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO communication_deliveries
          (id, message_id, profile_id, recipient_name, channel, destination, status,
           created_at, updated_at, unsubscribe_url)
         VALUES (?, ?, ?, 'Sam Soprano', 'email', 'sam-rehearsal@example.test', 'queued',
           ?, ?, NULL)`,
        deliveryId,
        messageId,
        memberProfileId,
        now,
        now,
      );
      state.storage.sql.exec(
        `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
         VALUES (?, 'communication_delivery', ?, ?, ?)`,
        jobId,
        `communication_delivery:${messageId}`,
        now,
        now,
      );
      return null;
    });

    const testEmailResponse = await exports.default.fetch(
      api("alpha.localhost", "/api/organization/communications/test-email", cookie, {
        body: JSON.stringify({
          audience: { eventId: linkedRehearsalId },
          contentMarkdown: "### Set list\n\n{setlist}",
          email: "qa-rehearsal@example.test",
          subject: "Test: {eventTitle}",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );
    expect(testEmailResponse.status).toBe(202);

    const sentEmails: { readonly text: string }[] = [];
    const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
      (message) => {
        if ("text" in message && typeof message.text === "string") {
          sentEmails.push({ text: message.text });
        }
        return Promise.resolve({ messageId: `msg-${String(sentEmails.length)}` });
      },
    );
    const batch = createMessageBatch("choir-management-jobs-local", [
      {
        attempts: 1,
        body: {
          attempt: 1,
          idempotencyKey: `communication_delivery:${messageId}`,
          jobId,
          kind: "communication_delivery",
          organizationId: "organization-alpha",
          version: 1,
        } satisfies DeliveryJob,
        id: `delivery-${jobId}`,
        timestamp: new Date(),
      },
    ]);
    await processDeliveryBatch(batch, {
      CONTROL_DB: database,
      EXTERNAL_EFFECTS_MODE: "sandbox",
      ORGANIZATION_FILES: organizationFiles,
      ORGANIZATION_STORE: stores,
      PLATFORM_EMAIL: { send } satisfies SendEmail,
      PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
      PLATFORM_EMAIL_FROM: "notifications@example.test",
      PLATFORM_EMAIL_MODE: "sandbox",
      PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
      SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
    });
    expect(await getQueueResult(batch, createExecutionContext())).toMatchObject({
      explicitAcks: [`delivery-${jobId}`],
    });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.text).toContain("1. Gala Opener\n— No Announcements\n2. Gala Finale");
    expect(sentEmails[0]?.text).not.toContain("Set list not published");
  });

  it("shows event details once in automated reminders and omits the heading when blank", async () => {
    const alphaStub = stores.get(stores.idFromName("organization-alpha"));
    const now = new Date().toISOString();
    const memberProfileId = crypto.randomUUID();
    const memberUserId = crypto.randomUUID();
    const nowMs = Date.now();
    const performanceDetails = "- Park in the east lot.\n- Bring black folders.";
    const events = [
      {
        id: crypto.randomUUID(),
        title: "Dress Rehearsal",
        type: "Rehearsal",
        details: "Enter via north stage door. Bring black folders.",
      },
      {
        id: crypto.randomUUID(),
        title: "Sectional Rehearsal",
        type: "Rehearsal",
        details: "",
      },
      {
        id: crypto.randomUUID(),
        title: "Winter Concert",
        type: "Performance",
        details: performanceDetails,
      },
    ].map((event) => ({
      ...event,
      jobId: crypto.randomUUID(),
      idempotencyKey: `event-reminder:organization-alpha:${event.id}`,
    }));

    await database.batch([
      database
        .prepare(
          `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, twoFactorEnabled)
           VALUES (?, 'Taylor Tenor', 'taylor@example.test', 1, ?, ?, 0)`,
        )
        .bind(memberUserId, nowMs, nowMs),
      database
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, profileId, createdAt)
           VALUES (?, 'organization-alpha', ?, 'member', ?, ?)`,
        )
        .bind(crypto.randomUUID(), memberUserId, memberProfileId, nowMs),
    ]);

    await runInDurableObject<OrganizationStore, null>(alphaStub, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE communication_templates SET content_markdown = ? WHERE id = ?",
        "Hi {recipientName},\n\n## Performance reminder: {eventTitle}\n\n- **Call time:** {eventCallTime}\n- **Performance:** {eventDate}\n- **Location:** {eventLocation}\n- **Details:**: {eventDetails}\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\n{{upcoming_performances}}",
        scheduledEventTemplateIds.performanceReminder,
      );
      state.storage.sql.exec(
        `INSERT INTO profiles (id, display_name, phone, voice_part, global_status,
           show_in_directory, receive_rehearsal_reminders, created_at, updated_at)
         VALUES (?, 'Taylor Tenor', '+15550000001', 'T1', 'Active', 1, 1, ?, ?)`,
        memberProfileId,
        now,
        now,
      );
      for (const { id, title, type, details, jobId, idempotencyKey } of events) {
        state.storage.sql.exec(
          `INSERT INTO events (id, title, type, starts_at, call_time, location, details, created_at, updated_at)
           VALUES (?, ?, ?, ?, '17:30', 'Main Hall', ?, ?, ?)`,
          id,
          title,
          type,
          futureIsoDate({ days: 2 }),
          details,
          now,
          now,
        );
        state.storage.sql.exec(
          `INSERT INTO event_rosters (event_id, profile_id, rsvp, attendance, created_at, updated_at)
           VALUES (?, ?, 'Yes', 'Pending', ?, ?)`,
          id,
          memberProfileId,
          now,
          now,
        );
        state.storage.sql.exec(
          `INSERT INTO scheduled_job_outbox (job_id, kind, idempotency_key, due_at, created_at)
           VALUES (?, 'event_reminder', ?, ?, ?)`,
          jobId,
          idempotencyKey,
          now,
          now,
        );
      }
      return null;
    });

    const batch = createMessageBatch(
      "choir-management-jobs-local",
      events.map(({ jobId, idempotencyKey }) => ({
        attempts: 1,
        body: {
          attempt: 1,
          idempotencyKey,
          jobId,
          kind: "event_reminder",
          organizationId: "organization-alpha",
          version: 1,
        } satisfies DeliveryJob,
        id: `reminder-${jobId}`,
        timestamp: new Date(),
      })),
    );
    await processDeliveryBatch(batch, {
      CONTROL_DB: database,
      EXTERNAL_EFFECTS_MODE: "fake",
      ORGANIZATION_FILES: organizationFiles,
      ORGANIZATION_STORE: stores,
      PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
      SIGNED_LINK_SECRET: env.SIGNED_LINK_SECRET,
    });
    expect(await getQueueResult(batch, createExecutionContext())).toMatchObject({
      explicitAcks: events.map(({ jobId }) => `reminder-${jobId}`),
    });

    const messages = await runInDurableObject<
      OrganizationStore,
      readonly { readonly contentMarkdown: string; readonly subject: string }[]
    >(alphaStub, (_instance, state) =>
      state.storage.sql
        .exec<{ readonly contentMarkdown: string; readonly subject: string }>(
          `SELECT subject, content_markdown AS contentMarkdown
           FROM communication_messages
           WHERE automation_json IS NOT NULL
           ORDER BY subject ASC`,
        )
        .toArray(),
    );

    const withDetails = messages.find((m) => m.subject.includes("Dress Rehearsal"));
    const withoutDetails = messages.find((m) => m.subject.includes("Sectional Rehearsal"));
    expect(withDetails?.contentMarkdown).toContain(
      "### Event details\n\nEnter via north stage door. Bring black folders.",
    );
    expect(withDetails?.contentMarkdown).not.toContain("{eventInternalDetails}");
    expect(withDetails?.contentMarkdown).not.toContain("{eventDetails}");
    expect(withoutDetails?.contentMarkdown).not.toContain("### Event details");
    expect(withoutDetails?.contentMarkdown).not.toContain("{eventInternalDetails}");
    expect(withoutDetails?.contentMarkdown).not.toContain("{eventDetails}");

    const performance = messages.find((m) => m.subject === "Performance reminder: Winter Concert");
    expect(performance?.contentMarkdown).toContain("- **Call time:** 5:30 PM");
    expect(performance?.contentMarkdown).toMatch(
      /- \*\*Location:\*\* Main Hall[^\n]*\n\n\{\{RSVP_LINKS\}\}/,
    );
    expect(performance?.contentMarkdown).toContain(
      `### Event details\n\n${performanceDetails}\n\n{{upcoming_performances}}`,
    );
    expect(performance?.contentMarkdown.match(/Park in the east lot\./g)).toHaveLength(1);
  });
});
