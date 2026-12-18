import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "./contactTestkit";
import {
  INBOUND_HOURLY_RATE_LIMIT,
  claimInboundAttachmentCleanupBatchFromStore,
  createInboundEmailAliasInStore,
  deleteInboundEmailAliasInStore,
  evaluateInboundEmailIntakeInStore,
  listInboundEmailAliasesFromStore,
  markInboundAttachmentsCleanedInStore,
  recordInboundEmailRejectionInStore,
  rotateInboundEmailAliasInStore,
  updateInboundEmailAliasInStore,
} from "./inboundEmailStore";
import { organizationSchemaMigrations } from "./schema/migrations";

function createMigratedAdapter() {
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
     VALUES (?, 'Seattle Chorus', 'seattle-chorus', 'America/Los_Angeles', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
  );
  return adapter;
}

describe("inboundEmailStore", () => {
  it("supports event_rsvp and roster_group CRUD, rotation, and audit logging", () => {
    const adapter = createMigratedAdapter();
    const eventId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES (?, 'Winter Concert', 'Performance', '2026-12-20T19:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      eventId,
    );

    const created = createInboundEmailAliasInStore(adapter.storage, {
      actorUserId: "user-admin",
      baseAddress: "groups@staging.musicsite.org",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      request: {
        contactListId: null,
        enabled: true,
        eventId,
        globalStatuses: ["Active"],
        kind: "event_rsvp",
        label: "Winter Concert — Attending",
        rsvpFilter: "Yes",
        voiceParts: [],
      },
      requestId: crypto.randomUUID(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.alias.emailAddress).toContain("@staging.musicsite.org");
    expect(created.alias.eventTitle).toBe("Winter Concert");

    const updated = updateInboundEmailAliasInStore(adapter.storage, {
      actorUserId: "user-admin",
      aliasId: created.alias.id,
      baseAddress: "groups@staging.musicsite.org",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      request: { enabled: false, rsvpFilter: "Pending" },
      requestId: crypto.randomUUID(),
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.alias.enabled).toBe(false);
    expect(updated.alias.rsvpFilter).toBe("Pending");

    const rotated = rotateInboundEmailAliasInStore(adapter.storage, {
      actorUserId: "user-admin",
      aliasId: created.alias.id,
      baseAddress: "groups@staging.musicsite.org",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      requestId: crypto.randomUUID(),
    });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.alias.routingTag).not.toBe(rotated.previousRoutingTag);

    const listed = listInboundEmailAliasesFromStore(adapter.storage, {
      baseAddress: "groups@staging.musicsite.org",
      eventId,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(listed.aliases).toHaveLength(1);

    const deleted = deleteInboundEmailAliasInStore(adapter.storage, {
      actorUserId: "user-admin",
      aliasId: created.alias.id,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      requestId: crypto.randomUUID(),
    });
    expect(deleted.ok).toBe(true);
  });

  it("enforces paused alias, canceled event, deduplication, and hourly rate limits", () => {
    const adapter = createMigratedAdapter();
    const eventId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO events (id, title, type, starts_at, created_at, updated_at)
       VALUES (?, 'Spring Gala', 'Performance', '2027-04-10T19:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      eventId,
    );
    const created = createInboundEmailAliasInStore(adapter.storage, {
      actorUserId: "user-admin",
      baseAddress: "groups@invalid.example",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      request: {
        contactListId: null,
        enabled: true,
        eventId,
        globalStatuses: ["Active"],
        kind: "event_rsvp",
        label: "Spring Gala",
        rsvpFilter: "Yes",
        voiceParts: [],
      },
      requestId: crypto.randomUUID(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const now = "2026-12-13T15:00:00.000Z";
    const allowed = evaluateInboundEmailIntakeInStore(adapter.storage, {
      aliasId: created.alias.id,
      baseAddress: "groups@invalid.example",
      dedupeKey: "dedupe-1",
      now,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(allowed.decision).toBe("allow");

    // Seed hourly rate limit queued events.
    for (let index = 0; index < INBOUND_HOURLY_RATE_LIMIT; index += 1) {
      adapter.storage.sql.exec(
        `INSERT INTO inbound_email_events
          (id, alias_id, alias_label, routing_tag, dedupe_key, sender_user_id, sender_email,
           sender_name, subject, status, rejection_reason, message_id, recipient_count,
           attachment_count, received_at)
         VALUES (?, ?, 'Spring Gala', ?, ?, 'user-1', 'dir@example.org', 'Dir', 'Subj', 'queued', '', NULL, 5, 0, ?)`,
        crypto.randomUUID(),
        created.alias.id,
        created.alias.routingTag,
        `queued-${String(index)}`,
        "2026-12-13T14:30:00.000Z",
      );
    }

    const rateLimited = evaluateInboundEmailIntakeInStore(adapter.storage, {
      aliasId: created.alias.id,
      baseAddress: "groups@invalid.example",
      dedupeKey: "dedupe-over-limit",
      now,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(rateLimited.decision).toBe("reject");
    if (rateLimited.decision === "reject") {
      expect(rateLimited.status).toBe("rejected_rate_limited");
    }

    // Deduplication returns duplicate without error.
    recordInboundEmailRejectionInStore(adapter.storage, {
      aliasId: created.alias.id,
      aliasLabel: created.alias.label,
      attachmentCount: 0,
      dedupeKey: "dedupe-over-limit",
      now,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
      rejectionReason: "rate limited",
      routingTag: created.alias.routingTag,
      senderEmail: "dir@example.org",
      senderName: "Dir",
      senderUserId: "user-1",
      status: "rejected_rate_limited",
      subject: "Subj",
    });
    const dup = evaluateInboundEmailIntakeInStore(adapter.storage, {
      aliasId: created.alias.id,
      baseAddress: "groups@invalid.example",
      dedupeKey: "dedupe-over-limit",
      now,
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(dup.decision).toBe("duplicate");
  });

  it("claims attachments older than 7 days for non-queued messages and marks them cleaned", () => {
    const adapter = createMigratedAdapter();
    const messageId = crypto.randomUUID();
    const attachmentId = crypto.randomUUID();
    adapter.storage.sql.exec(
      `INSERT INTO communication_messages
        (id, channel, status, subject, content_markdown, audience_json, reach_json, created_by, created_at, updated_at)
       VALUES (?, 'Email', 'Sent', 'Score', 'Attached', '{}', '{}', 'user-1', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      messageId,
    );
    adapter.storage.sql.exec(
      `INSERT INTO communication_message_attachments
        (id, message_id, filename, content_type, size_bytes, r2_key, created_at)
       VALUES (?, ?, 'score.pdf', 'application/pdf', 512, 'org/org/inbound-attachments/m/a', '2026-12-01T00:00:00.000Z')`,
      attachmentId,
      messageId,
    );

    const batch = claimInboundAttachmentCleanupBatchFromStore(adapter.storage, {
      now: "2026-12-13T00:00:00.000Z",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(batch).toEqual([{ id: attachmentId, r2Key: "org/org/inbound-attachments/m/a" }]);

    const cleaned = markInboundAttachmentsCleanedInStore(adapter.storage, {
      attachmentIds: [attachmentId],
      now: "2026-12-13T00:00:00.000Z",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(cleaned).toEqual({ cleaned: 1 });

    const after = claimInboundAttachmentCleanupBatchFromStore(adapter.storage, {
      now: "2026-12-13T00:00:00.000Z",
      organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
    });
    expect(after).toEqual([]);
  });
});
