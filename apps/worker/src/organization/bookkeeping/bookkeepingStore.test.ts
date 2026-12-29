import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  BookkeepingStoreError,
  createBookkeepingCategoryInStore,
  listBookkeepingCategoriesFromStore,
  readBookkeepingSettingsFromStore,
  updateBookkeepingCategoryInStore,
  updateBookkeepingSettingsInStore,
} from "./index";

function createMigratedStorage() {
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
     VALUES (?, 'Test Choir', 'test-choir', 'America/New_York', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
  );
  return adapter;
}

const actor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-1",
};

describe("bookkeeping settings and categories store (real SQLite)", () => {
  it("initializes settings, starter categories (Dues unmapped), and linked compliance reminder", () => {
    const adapter = createMigratedStorage();
    try {
      const settings = readBookkeepingSettingsFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      expect(settings.fiscalYearStartMonth).toBe(1);
      expect(settings.reviewCadence).toBe("quarterly");
      expect(settings.hasCompletedReconciliation).toBe(false);
      expect(settings.reviewReminderTaskId).toBeTruthy();

      const categories = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      expect(categories).toHaveLength(15);
      expect(categories.filter((c) => c.kind === "income").map((c) => c.name)).toEqual([
        "Concert donations",
        "Tickets",
        "Sponsorships",
        "Memorial donations",
        "Grants",
        "Dues",
        "Other donations",
      ]);
      expect(categories.filter((c) => c.kind === "expense").map((c) => c.name)).toEqual([
        "Contract services",
        "Music",
        "Supplies",
        "Facility Rent",
        "Scholarships",
        "Donations",
        "Financial expenses/fees",
        "Equipment",
      ]);
      const dues = categories.find((c) => c.systemKey === "dues");
      expect(dues?.form990Line).toBeNull();
      const fees = categories.find((c) => c.systemKey === "processing_fees");
      expect(fees?.functionalClass).toBe("management_general");

      const task = adapter.storage.sql
        .exec<{
          readonly applicable: number;
          readonly kind: string;
          readonly recurrence_months: number;
        }>(
          "SELECT kind, applicable, recurrence_months FROM organization_compliance_tasks WHERE id = ?",
          settings.reviewReminderTaskId,
        )
        .toArray()
        .at(0);
      expect(task).toEqual({ applicable: 1, kind: "bookkeeping_review", recurrence_months: 3 });
    } finally {
      adapter.db.close();
    }
  });

  it("updates settings, syncs compliance reminder recurrence, and locks opening balances after reconciliation", () => {
    const adapter = createMigratedStorage();
    const storage = adapter.storage;
    try {
      const updated = updateBookkeepingSettingsInStore(storage, actor, {
        bankAccountName: "Operating Checking",
        bankOpeningBalanceCents: 250000,
        fiscalYearStartMonth: 7,
        reviewCadence: "monthly",
        stripeOpeningBalanceCents: 4500,
        undepositedOpeningBalanceCents: 10000,
      });
      expect(updated.bankAccountName).toBe("Operating Checking");
      expect(updated.bankOpeningBalanceCents).toBe(250000);
      expect(updated.reviewCadence).toBe("monthly");

      const taskAfterMonthly = adapter.storage.sql
        .exec<{ readonly applicable: number; readonly recurrence_months: number }>(
          "SELECT applicable, recurrence_months FROM organization_compliance_tasks WHERE id = ?",
          updated.reviewReminderTaskId,
        )
        .toArray()
        .at(0);
      expect(taskAfterMonthly).toEqual({ applicable: 1, recurrence_months: 1 });

      const disabled = updateBookkeepingSettingsInStore(storage, actor, {
        reviewCadence: "none",
      });
      const taskAfterNone = adapter.storage.sql
        .exec<{ readonly applicable: number }>(
          "SELECT applicable FROM organization_compliance_tasks WHERE id = ?",
          disabled.reviewReminderTaskId,
        )
        .toArray()
        .at(0);
      expect(taskAfterNone).toEqual({ applicable: 0 });

      // Simulate a completed Bank reconciliation
      adapter.storage.sql.exec(
        `INSERT INTO reconciliations
          (id, account, statement_end_date, opening_balance_cents, statement_ending_balance_cents,
           cleared_net_cents, status, completed_by, completed_at, created_at)
         VALUES ('rec-1', 'bank', '2026-03-31', 250000, 250000, 0, 'completed', 'user-owner', '2026-04-01T00:00:00.000Z', '2026-04-01T00:00:00.000Z')`,
      );

      expect(() =>
        updateBookkeepingSettingsInStore(storage, actor, { bankOpeningBalanceCents: 99999 }),
      ).toThrow(BookkeepingStoreError);

      // Non-opening fields remain editable
      const renamed = updateBookkeepingSettingsInStore(storage, actor, {
        bankAccountName: "Main Operating Checking",
      });
      expect(renamed.bankAccountName).toBe("Main Operating Checking");
      expect(renamed.hasCompletedReconciliation).toBe(true);
    } finally {
      adapter.db.close();
    }
  });

  it("supports category CRUD, rejects invalid functional classes, and writes audit events", () => {
    const adapter = createMigratedStorage();
    const storage = adapter.storage;
    try {
      const created = createBookkeepingCategoryInStore(storage, actor, {
        form990Line: "occupancy",
        functionalClass: "program",
        kind: "expense",
        name: "Percussion rental",
      });
      expect(created.name).toBe("Percussion rental");
      expect(created.builtIn).toBe(false);

      const updated = updateBookkeepingCategoryInStore(storage, actor, created.id, {
        archived: true,
        functionalClass: "fundraising",
        name: "Event equipment rental",
      });
      expect(updated.archived).toBe(true);
      expect(updated.functionalClass).toBe("fundraising");

      expect(() =>
        updateBookkeepingCategoryInStore(storage, actor, created.id, { functionalClass: null }),
      ).toThrow(BookkeepingStoreError);

      const audits = adapter.storage.sql
        .exec<{ readonly action: string; readonly actor_id: string }>(
          "SELECT action, actor_id FROM audit_events WHERE target_id = ? ORDER BY occurred_at",
          created.id,
        )
        .toArray();
      expect(audits.map((a) => a.action)).toEqual([
        "bookkeeping.category.created",
        "bookkeeping.category.updated",
      ]);
      expect(audits[0]?.actor_id).toBe(actor.actorUserId);
    } finally {
      adapter.db.close();
    }
  });
});
