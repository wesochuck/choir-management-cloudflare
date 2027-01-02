import { env } from "cloudflare:workers";
import {
  applyD1Migrations,
  reset,
  createMessageBatch,
  createExecutionContext,
  getQueueResult,
  runInDurableObject,
} from "cloudflare:test";
import { formatCommunicationCalendarDate } from "@choir/domain";
import { provisionOrganization, seedAuthUser, pastDateString, relativeDate } from "@choir/testkit";
import { afterEach, beforeEach, expect, inject, it, vi } from "vitest";
import { processEmailProviderQueue } from "../src/communications/emailFeedback";
import { deliverCommunicationJob } from "../src/jobs/deliveries/communication";
import { deliverComplianceReminderJob } from "../src/jobs/deliveries/compliance";
import type { JobConsumerEnv } from "../src/jobs/deliveries/shared";
import type { DeliveryJob } from "../src/jobs/contracts";

function binding<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing test binding");
  return value;
}
const database = binding(env.CONTROL_DB);
const stores = binding(env.ORGANIZATION_STORE);
const organizationId = "compliance-delivery";
const actor = { actorUserId: "owner", organizationId, requestId: crypto.randomUUID() };
const dueDate = pastDateString({ days: 30 });
let taskId = "";

const ownerProfileId = "11111111-1111-4111-8111-111111111101";
const adminProfileId = "11111111-1111-4111-8111-111111111102";

async function drainQueuedCommunications(deliveryEnv: JobConsumerEnv): Promise<void> {
  const stub = stores.getByName(organizationId);
  const queued = await runInDurableObject(stub, (_instance, state) =>
    state.storage.sql
      .exec<{ readonly job_id: string; readonly idempotency_key: string }>(
        "SELECT job_id, idempotency_key FROM scheduled_job_outbox WHERE kind = 'communication_delivery' AND enqueued_at IS NULL ORDER BY created_at, job_id",
      )
      .toArray(),
  );
  for (const row of queued) {
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE scheduled_job_outbox SET enqueued_at = ? WHERE job_id = ?",
        new Date().toISOString(),
        row.job_id,
      );
    });
    await deliverCommunicationJob(deliveryEnv, {
      attempt: 1,
      idempotencyKey: row.idempotency_key,
      jobId: row.job_id,
      kind: "communication_delivery",
      organizationId,
      version: 1,
    });
  }
}

beforeEach(async () => {
  await applyD1Migrations(database, [...inject("controlMigrations")]);
  await seedAuthUser(database, "owner", "owner@example.test", "Owner");
  await seedAuthUser(database, "admin", "admin@example.test", "Admin");
  await seedAuthUser(database, "member", "member@example.test", "Member");
  await seedAuthUser(database, "other", "other@example.test", "Other Organization Owner");
  await provisionOrganization(database, stores, {
    id: organizationId,
    slug: "compliance",
    userId: "owner",
    role: "owner",
  });
  await provisionOrganization(database, stores, {
    id: "other-organization",
    slug: "other-compliance",
    userId: "other",
  });
  for (const role of ["admin", "member"]) {
    await database
      .prepare(
        "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(`compliance-${role}`, organizationId, role, role, Date.now())
      .run();
  }
  const stub = stores.getByName(organizationId);
  await runInDurableObject(stub, (_instance, state) => {
    const now = new Date().toISOString();
    state.storage.sql.exec(
      `INSERT INTO profiles (id, display_name, global_status, created_at, updated_at)
       VALUES (?, 'Owner', 'Active', ?, ?), (?, 'Admin', 'Active', ?, ?)`,
      ownerProfileId,
      now,
      now,
      adminProfileId,
      now,
      now,
    );
  });
  await database
    .prepare("UPDATE member SET profileId = ? WHERE organizationId = ? AND userId = 'owner'")
    .bind(ownerProfileId, organizationId)
    .run();
  await database
    .prepare("UPDATE member SET profileId = ? WHERE organizationId = ? AND userId = 'admin'")
    .bind(adminProfileId, organizationId)
    .run();
  const settings = await stub.setNonprofitEnabled({ ...actor, enabled: true });
  const task = settings.tasks.find(({ kind }) => kind === "irs_annual_return");
  if (!task) throw new Error("Missing seeded task");
  taskId = task.id;
  await stub.updateComplianceTask({ ...actor, taskId: task.id, nextDueDate: dueDate });
});
afterEach(async () => {
  await reset();
});

function job(occurrence: string, key?: string): DeliveryJob {
  return {
    attempt: 1,
    version: 1,
    jobId: crypto.randomUUID(),
    organizationId,
    kind: "compliance_reminder",
    idempotencyKey: `nonprofit-compliance:${organizationId}:${key ?? taskId}:${dueDate}:${occurrence}`,
  };
}

it("sends to each administrator once per occurrence, with replay and tenant isolation", async () => {
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () =>
      Promise.resolve({
        messageId: crypto.randomUUID(),
      }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  const first = job(dueDate);
  await deliverComplianceReminderJob(deliveryEnv, first);
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map(([message]) => message.to).sort()).toEqual([
    "admin@example.test",
    "owner@example.test",
  ]);
  const expectedFormattedDueDate = formatCommunicationCalendarDate(dueDate);
  expect(expectedFormattedDueDate).toMatch(
    /^(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), /,
  );
  for (const [message] of send.mock.calls) {
    if (!("html" in message)) throw new Error("Expected an HTML email builder");
    expect(message.html).toContain(expectedFormattedDueDate);
    expect(message.text).toContain(expectedFormattedDueDate);
    expect(message.html).toContain("Review task and mark completed");
    const destination = `/admin/settings?tab=compliance&task=${taskId}`;
    expect(message.html).toContain(`/login?returnTo=${encodeURIComponent(destination)}`);
    expect(message.text).toContain(`/login?returnTo=${encodeURIComponent(destination)}`);
    expect(message.html).not.toContain("other-compliance");
  }
  // A reconstructed queue job for the same occurrence must reuse the same provider routes.
  await deliverComplianceReminderJob(deliveryEnv, {
    ...first,
    attempt: 2,
    jobId: crypto.randomUUID(),
  });
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(2);
  await deliverComplianceReminderJob(
    deliveryEnv,
    job(relativeDate({ days: -23 }).toISOString().slice(0, 10)),
  );
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(4);
  const routes = await database
    .prepare(
      "SELECT source_id, organization_id FROM email_provider_routes WHERE source_kind = 'communication_delivery'",
    )
    .all<{ source_id: string; organization_id: string }>();
  expect(new Set(routes.results.map((route) => route.source_id)).size).toBe(4);
  expect(routes.results.every((route) => route.organization_id === organizationId)).toBe(true);
  await stores.getByName(organizationId).setNonprofitEnabled({ ...actor, enabled: false });
  await deliverComplianceReminderJob(
    deliveryEnv,
    job(relativeDate({ days: -16 }).toISOString().slice(0, 10)),
  );
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(4);
});

it("delivers legacy kind-keyed jobs until old queue entries drain", async () => {
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  await deliverComplianceReminderJob(deliveryEnv, job(dueDate, "irs_annual_return"));
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(2);
});

it("keeps all-admin fanout when a responsible administrator is assigned", async () => {
  const stub = stores.getByName(organizationId);
  await stub.updateComplianceTask({
    ...actor,
    responsibleMembershipId: "compliance-admin",
    responsibleUserId: "admin",
    taskId,
  });
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  await deliverComplianceReminderJob(deliveryEnv, job(dueDate));
  await drainQueuedCommunications(deliveryEnv);
  // Assignee receives one copy like every other admin; ordinary members receive none.
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map(([message]) => message.to).sort()).toEqual([
    "admin@example.test",
    "owner@example.test",
  ]);
});

it("delivers custom reminders while nonprofit tracking is disabled", async () => {
  const stub = stores.getByName(organizationId);
  const created = await stub.createComplianceTask({
    ...actor,
    nextDueDate: dueDate,
    title: "Custom deadline",
  });
  if (!created.ok || !created.task) throw new Error("Custom creation failed.");
  await stub.setNonprofitEnabled({ ...actor, enabled: false });
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  const customJob: DeliveryJob = {
    attempt: 1,
    version: 1,
    jobId: crypto.randomUUID(),
    organizationId,
    kind: "compliance_reminder",
    idempotencyKey: `nonprofit-compliance:${organizationId}:${created.task.id}:${dueDate}:${dueDate}`,
  };
  await deliverComplianceReminderJob(deliveryEnv, customJob);
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(2);
  // Builtin stops while disabled.
  await deliverComplianceReminderJob(deliveryEnv, job(dueDate));
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(2);
});

it("drops archived tasks without sending", async () => {
  const stub = stores.getByName(organizationId);
  const created = await stub.createComplianceTask({
    ...actor,
    nextDueDate: dueDate,
    title: "Archivable",
  });
  if (!created.ok || !created.task) throw new Error("Custom creation failed.");
  await stub.archiveComplianceTask({ ...actor, taskId: created.task.id });
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  const archivedJob: DeliveryJob = {
    attempt: 1,
    version: 1,
    jobId: crypto.randomUUID(),
    organizationId,
    kind: "compliance_reminder",
    idempotencyKey: `nonprofit-compliance:${organizationId}:${created.task.id}:${dueDate}:${dueDate}`,
  };
  await deliverComplianceReminderJob(deliveryEnv, archivedJob);
  expect(send).not.toHaveBeenCalled();
});

it("processes compliance bounces through the global suppression ledger", async () => {
  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };
  await deliverComplianceReminderJob(deliveryEnv, job(dueDate));
  await drainQueuedCommunications(deliveryEnv);
  const route = await database
    .prepare(
      "SELECT provider_message_id FROM email_provider_routes WHERE destination = 'owner@example.test'",
    )
    .first<{ provider_message_id: string }>();
  if (!route) throw new Error("Missing provider route");
  const eventId = crypto.randomUUID();
  const batch = createMessageBatch(env.EMAIL_EVENTS_QUEUE_NAME, [
    {
      attempts: 0,
      id: crypto.randomUUID(),
      timestamp: new Date(),
      body: {
        metadata: { eventTimestamp: new Date().toISOString() },
        source: { domain: "example.test", type: "email.sending" },
        type: "cf.email.sending.message.bounced",
        payload: {
          eventId,
          messageId: route.provider_message_id,
          recipient: "owner@example.test",
          sender: "notifications@example.test",
          terminal: true,
          bounce: { reason: "Mailbox unavailable", type: "hard" },
        },
      },
    },
  ]);
  await processEmailProviderQueue(batch, { CONTROL_DB: database, ORGANIZATION_STORE: stores });
  await getQueueResult(batch, createExecutionContext());
  expect(
    await database
      .prepare("SELECT state FROM email_provider_events WHERE event_id = ?")
      .bind(eventId)
      .first(),
  ).toMatchObject({ state: "processed" });
  expect(
    await database
      .prepare(
        "SELECT active FROM email_recipient_suppressions WHERE email_normalized = 'owner@example.test'",
      )
      .first(),
  ).toMatchObject({ active: 1 });
  await deliverComplianceReminderJob(
    deliveryEnv,
    job(relativeDate({ days: -23 }).toISOString().slice(0, 10)),
  );
  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.lastCall?.[0].to).toBe("admin@example.test");
});

it("records compliance inbox notices for linked administrators and repeats per occurrence", async () => {
  const stub = stores.getByName(organizationId);
  const ownerProfileId = crypto.randomUUID();
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec(
      `INSERT INTO profiles (id, display_name, phone, voice_part, global_status, notes, show_in_directory, do_not_email, receive_attendance_reports, receive_rsvp_decline_notices, receive_admin_notifications, receive_audition_notifications, receive_financial_alerts, is_section_leader, receive_rehearsal_reminders, receive_performance_reminders, receive_other_event_reminders, status_is_manual, status_changed_at, status_change_reason, created_at, updated_at, hidden)
       VALUES (?, 'Owner User', '', 'Tenor', 'Active', '', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '2026-01-01T00:00:00Z', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0)`,
      ownerProfileId,
    );
  });
  await database
    .prepare("UPDATE member SET profileId = ? WHERE organizationId = ? AND userId = 'owner'")
    .bind(ownerProfileId, organizationId)
    .run();

  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };

  const firstJob = job(dueDate);
  await deliverComplianceReminderJob(deliveryEnv, firstJob);

  // Notice should exist for linked owner, but not unlinked admin
  await runInDurableObject(stub, (_instance, state) => {
    const rows = state.storage.sql
      .exec(
        "SELECT id, kind, title, body FROM notification_receipts WHERE recipient_profile_id = ?",
        ownerProfileId,
      )
      .toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe("compliance");
    expect(rows[0]?.title).toContain("Action required:");
    expect(rows[0]?.body).toContain(`Due ${dueDate}`);
  });

  // Replaying the job for attempt 2 does not insert a duplicate notice
  await deliverComplianceReminderJob(deliveryEnv, {
    ...firstJob,
    attempt: 2,
    jobId: crypto.randomUUID(),
  });
  await runInDurableObject(stub, (_instance, state) => {
    const rows = state.storage.sql
      .exec("SELECT id FROM notification_receipts WHERE recipient_profile_id = ?", ownerProfileId)
      .toArray();
    expect(rows).toHaveLength(1);
  });

  // Next week's occurrence generates a new notice
  const secondOccurrenceDate = relativeDate({ days: -23 }).toISOString().slice(0, 10);
  await deliverComplianceReminderJob(deliveryEnv, job(secondOccurrenceDate));
  await runInDurableObject(stub, (_instance, state) => {
    const rows = state.storage.sql
      .exec("SELECT id FROM notification_receipts WHERE recipient_profile_id = ?", ownerProfileId)
      .toArray();
    expect(rows).toHaveLength(2);
  });
});

it("delivers bookkeeping-review compliance reminders to standalone treasurers without bogus inbox receipts", async () => {
  await seedAuthUser(database, "treasurer", "treasurer@example.test", "Solo Treasurer");
  await database
    .prepare(
      "INSERT INTO member (id, organizationId, userId, role, profileId, treasurer, createdAt) VALUES (?, ?, ?, 'treasurer', NULL, 1, ?)",
    )
    .bind("compliance-treasurer", organizationId, "treasurer", Date.now())
    .run();

  const stub = stores.getByName(organizationId);
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE organization_compliance_tasks SET kind = 'bookkeeping_review', template_key = 'bookkeeping_review', title = 'Monthly bookkeeping review' WHERE id = ?",
      taskId,
    );
  });
  await database
    .prepare("UPDATE member SET profileId = ? WHERE organizationId = ? AND userId = 'owner'")
    .bind(ownerProfileId, organizationId)
    .run();

  const send = vi.fn<(message: EmailMessage | EmailMessageBuilder) => Promise<EmailSendResult>>(
    () => Promise.resolve({ messageId: crypto.randomUUID() }),
  );
  const deliveryEnv: JobConsumerEnv = {
    ...env,
    EXTERNAL_EFFECTS_MODE: "sandbox",
    PLATFORM_EMAIL_MODE: "sandbox",
    PLATFORM_EMAIL_FROM: "notifications@example.test",
    PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "",
    PLATFORM_EMAIL: { send },
  };

  await deliverComplianceReminderJob(deliveryEnv, job(dueDate));

  await runInDurableObject(stub, (_instance, state) => {
    const treasurerDelivery = state.storage.sql
      .exec<{
        readonly destination: string;
        readonly profile_id: string;
        readonly recipient_subject_json: string;
        readonly unsubscribe_url: string | null;
      }>(
        "SELECT destination, profile_id, recipient_subject_json, unsubscribe_url FROM communication_deliveries WHERE destination = 'treasurer@example.test'",
      )
      .toArray();
    expect(treasurerDelivery).toHaveLength(1);
    expect(treasurerDelivery[0]?.profile_id).toBe("user:treasurer");
    expect(JSON.parse(treasurerDelivery[0]?.recipient_subject_json ?? "{}")).toEqual({
      kind: "user",
      userId: "treasurer",
    });
    expect(treasurerDelivery[0]?.unsubscribe_url).toBeNull();

    const bogusReceipts = state.storage.sql
      .exec("SELECT id FROM notification_receipts WHERE recipient_profile_id = 'user:treasurer'")
      .toArray();
    expect(bogusReceipts).toHaveLength(0);
  });

  await drainQueuedCommunications(deliveryEnv);
  expect(send).toHaveBeenCalledTimes(3);
});
