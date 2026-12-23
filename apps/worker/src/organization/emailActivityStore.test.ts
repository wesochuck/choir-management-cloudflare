import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { organizationSchemaMigrations } from "./schema/migrations";
import {
  linkEmailActivityForContact,
  listContactEmailActivity,
  listProfileEmailActivity,
  mergeProfileEmailActivity,
  readContactLastEmailAt,
  readProfileLastDeliveredAt,
  upsertEmailActivityInStore,
  type EmailActivitySqlStorage,
} from "./emailActivityStore";

function createMigratedDatabase(): {
  readonly db: DatabaseSync;
  readonly storage: EmailActivitySqlStorage;
} {
  const db = new DatabaseSync(":memory:");
  const makeCursor = <T>(rows: T[]) => ({
    toArray: () => rows,
    [Symbol.iterator]: () => rows[Symbol.iterator](),
  });
  for (const migration of organizationSchemaMigrations) {
    for (const statement of migration.statements) {
      db.exec(statement);
    }
    if ("apply" in migration && typeof migration.apply === "function") {
      migration.apply({
        exec(query: string, ...bindings: unknown[]) {
          const stmt = db.prepare(query);
          const trimmed = query.trim().toUpperCase();
          if (trimmed.startsWith("SELECT") || trimmed.startsWith("PRAGMA")) {
            const rows = stmt.all(...(bindings as never[])) as Record<string, SqlStorageValue>[];
            return makeCursor(rows);
          }
          stmt.run(...(bindings as never[]));
          return makeCursor([]);
        },
      } as unknown as SqlStorage);
    }
  }
  const storage: EmailActivitySqlStorage = {
    sql: {
      exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
        query: string,
        ...bindings: readonly unknown[]
      ) {
        const stmt = db.prepare(query);
        const trimmed = query.trim().toUpperCase();
        if (trimmed.startsWith("SELECT") || trimmed.startsWith("PRAGMA")) {
          const rows = stmt.all(...(bindings as never[])) as T[];
          return { toArray: () => rows };
        }
        stmt.run(...(bindings as never[]));
        return { toArray: () => [] as T[] };
      },
    },
  };
  return { db, storage };
}

describe("emailActivityStore", () => {
  it("attributes emails across linked Profile and Contact and excludes test_email from health", () => {
    const { db, storage } = createMigratedDatabase();
    const profileId = "11111111-1111-4111-8111-111111111111";
    const contactId = "22222222-2222-4222-8222-222222222222";
    const now = "2026-12-20T12:00:00.000Z";
    db.prepare(
      `INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES (?, 'Jane Singer', ?, ?)`,
    ).run(profileId, now, now);
    db.prepare(
      `INSERT INTO contacts (id, display_name, email, normalized_email, profile_id, created_at, updated_at)
       VALUES (?, 'Jane Singer', 'jane@example.com', 'jane@example.com', ?, ?, ?)`,
    ).run(contactId, profileId, now, now);

    // Sent with only profileId -> should resolve contactId too.
    upsertEmailActivityInStore(storage, {
      category: "reminder",
      occurredAt: "2026-12-20T13:00:00.000Z",
      profileId,
      recipientEmail: "Jane@Example.com",
      sourceId: "comm-1",
      sourceKind: "communication_delivery",
      status: "sent",
      subject: "Rehearsal Reminder",
    });

    // Sent with only raw email -> should match contactId and profileId.
    upsertEmailActivityInStore(storage, {
      category: "commerce",
      occurredAt: "2026-12-20T14:00:00.000Z",
      recipientEmail: "jane@example.com",
      sourceId: "ticket-1",
      sourceKind: "ticket_lookup",
      status: "sent",
      subject: "Your tickets",
    });

    // Test email -> included in activity list, excluded from lastDeliveredAt / lastEmailAt.
    upsertEmailActivityInStore(storage, {
      automatic: false,
      category: "test",
      occurredAt: "2026-12-20T15:00:00.000Z",
      profileId,
      recipientEmail: "jane@example.com",
      sourceId: "test-1",
      sourceKind: "test_email",
      status: "sent",
      subject: "Test: Newsletter",
    });

    // Suppressed email -> hidden by default, shown when includeSuppressed is true.
    upsertEmailActivityInStore(storage, {
      category: "campaign",
      failureDetail: "recipient unsubscribed",
      occurredAt: "2026-12-20T16:00:00.000Z",
      contactId,
      recipientEmail: "jane@example.com",
      sourceId: "comm-suppressed",
      sourceKind: "communication_delivery",
      status: "suppressed",
      subject: "Newsletter",
    });

    const profilePage = listProfileEmailActivity(storage, profileId);
    expect(profilePage.items.map((item) => item.sourceId)).toEqual([
      "test-1",
      "ticket-1",
      "comm-1",
    ]);

    const profileWithSuppressed = listProfileEmailActivity(storage, profileId, {
      includeSuppressed: true,
    });
    expect(profileWithSuppressed.items.map((item) => item.sourceId)).toEqual([
      "comm-suppressed",
      "test-1",
      "ticket-1",
      "comm-1",
    ]);

    const contactCommerce = listContactEmailActivity(storage, contactId, {
      category: "commerce",
    });
    expect(contactCommerce.items.map((item) => item.sourceId)).toEqual(["ticket-1"]);

    expect(readProfileLastDeliveredAt(storage, profileId)).toBe("2026-12-20T14:00:00.000Z");
    expect(readContactLastEmailAt(storage, contactId)).toBe("2026-12-20T14:00:00.000Z");
    db.close();
  });

  it("late-links unattributed emails when a Contact is created and transfers rows on Profile merge", () => {
    const { db, storage } = createMigratedDatabase();
    const sourceProfileId = "33333333-3333-4333-8333-333333333333";
    const targetProfileId = "44444444-4444-4444-8444-444444444444";
    const contactId = "55555555-5555-4555-8555-555555555555";
    const now = "2026-12-20T12:00:00.000Z";

    db.prepare(
      `INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES (?, 'Source', ?, ?)`,
    ).run(sourceProfileId, now, now);
    db.prepare(
      `INSERT INTO profiles (id, display_name, created_at, updated_at) VALUES (?, 'Target', ?, ?)`,
    ).run(targetProfileId, now, now);

    upsertEmailActivityInStore(storage, {
      category: "portal",
      occurredAt: "2026-12-20T12:30:00.000Z",
      recipientEmail: "late@example.com",
      sourceId: "invite-1",
      sourceKind: "organization_invitation",
      status: "sent",
      subject: "You're invited",
    });

    db.prepare(
      `INSERT INTO contacts (id, display_name, email, normalized_email, profile_id, created_at, updated_at)
       VALUES (?, 'Late Joiner', 'late@example.com', 'late@example.com', ?, ?, ?)`,
    ).run(contactId, sourceProfileId, now, now);

    linkEmailActivityForContact(storage, {
      contactId,
      normalizedEmail: "late@example.com",
      profileId: sourceProfileId,
    });

    expect(
      listProfileEmailActivity(storage, sourceProfileId).items.map((item) => item.sourceId),
    ).toEqual(["invite-1"]);

    mergeProfileEmailActivity(storage, sourceProfileId, targetProfileId, now);
    expect(listProfileEmailActivity(storage, sourceProfileId).items).toEqual([]);
    expect(
      listProfileEmailActivity(storage, targetProfileId).items.map((item) => item.sourceId),
    ).toEqual(["invite-1"]);
    db.close();
  });
});
