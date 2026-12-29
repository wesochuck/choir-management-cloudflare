import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { organizationProfileSchema, type OrganizationProfile } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import { financialAlertRecipients, type FinancialAlertDatabase } from "./ticketSaleAlerts";

const migrationDirectory = new URL("../control/migrations/", import.meta.url);
const migrationFiles = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith(".sql"))
  .sort();

function createTestDb() {
  const db = new DatabaseSync(":memory:");
  for (const file of migrationFiles) {
    db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
  }
  const adapter: FinancialAlertDatabase = {
    prepare(query: string) {
      const stmt = db.prepare(query);
      return {
        bind(...values: readonly unknown[]) {
          const bound: SQLInputValue[] = values.map((v) => {
            if (
              v === null ||
              typeof v === "string" ||
              typeof v === "number" ||
              typeof v === "bigint"
            ) {
              return v;
            }
            throw new TypeError(`Unsupported param type: ${typeof v}`);
          });
          return {
            all() {
              return Promise.resolve({ results: stmt.all(...bound) });
            },
          };
        },
      };
    },
  };
  return { adapter, db };
}

function makeProfile(
  overrides: Partial<OrganizationProfile> & { id: string; displayName: string },
): OrganizationProfile {
  return organizationProfileSchema.parse({
    createdAt: "2026-01-01T00:00:00.000Z",
    doNotEmail: false,
    email: "",
    globalStatus: "Active",
    hidden: false,
    isSectionLeader: false,
    notes: "",
    phone: "",
    receiveAdminNotifications: false,
    receiveAllCommunications: false,
    receiveAttendanceReports: false,
    receiveAuditionNotifications: false,
    receiveFinancialAlerts: false,
    receiveOtherEventReminders: false,
    receivePerformanceReminders: false,
    receiveRehearsalReminders: false,
    receiveRsvpDeclineNotices: false,
    showEmailInDirectory: true,
    showInDirectory: true,
    showPhoneInDirectory: true,
    statusIsManual: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    voicePart: "",
    ...overrides,
  });
}

describe("financialAlertRecipients with Treasurer Access (real SQLite)", () => {
  it("always includes treasurer-only and member+treasurer accounts while honoring suppressions", async () => {
    const { adapter, db } = createTestDb();
    try {
      const mtId = "11111111-1111-4111-8111-111111111111";
      const mtSuppressedId = "22222222-2222-4222-8222-222222222222";
      const memOffId = "33333333-3333-4333-8333-333333333333";
      const memOnId = "44444444-4444-4444-8444-444444444444";

      db.exec(`
        INSERT INTO organizations (id, name, slug, lifecycle_state, durable_object_key, mfa_required, created_at, updated_at)
          VALUES ('org-a', 'Choir A', 'choir-a', 'active', 'org-a', 0, 1, 1);
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
          VALUES
            ('u-to', 'Only Treasurer', 'to@example.test', 1, 1, 1),
            ('u-mt', 'Member Treasurer', 'mt@example.test', 1, 1, 1),
            ('u-mts', 'Suppressed Treasurer', 'mts@example.test', 1, 1, 1),
            ('u-off', 'Member Off', 'off@example.test', 1, 1, 1),
            ('u-on', 'Member On', 'on@example.test', 1, 1, 1);
        INSERT INTO member (id, organizationId, userId, role, createdAt, profileId, websiteEditor, boxOffice, treasurer)
          VALUES
            ('m-to', 'org-a', 'u-to', 'treasurer', 1, NULL, 0, 0, 1),
            ('m-mt', 'org-a', 'u-mt', 'member', 1, '${mtId}', 0, 0, 1),
            ('m-mts', 'org-a', 'u-mts', 'member', 1, '${mtSuppressedId}', 0, 0, 1),
            ('m-off', 'org-a', 'u-off', 'member', 1, '${memOffId}', 0, 0, 0),
            ('m-on', 'org-a', 'u-on', 'member', 1, '${memOnId}', 0, 0, 0);
      `);

      const profiles: OrganizationProfile[] = [
        makeProfile({ id: mtId, displayName: "Member Treasurer", receiveFinancialAlerts: false }),
        makeProfile({
          id: mtSuppressedId,
          displayName: "Suppressed Treasurer",
          doNotEmail: true,
          receiveFinancialAlerts: false,
        }),
        makeProfile({ id: memOffId, displayName: "Member Off", receiveFinancialAlerts: false }),
        makeProfile({ id: memOnId, displayName: "Member On", receiveFinancialAlerts: true }),
      ];

      const recipients = await financialAlertRecipients(adapter, "org-a", profiles);
      expect(recipients.map((r) => r.email).sort()).toEqual([
        "mt@example.test",
        "on@example.test",
        "to@example.test",
      ]);
      expect(recipients.find((r) => r.email === "to@example.test")?.name).toBe("Only Treasurer");
    } finally {
      db.close();
    }
  });
});
