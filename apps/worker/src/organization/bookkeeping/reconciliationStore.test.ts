import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  BookkeepingStoreError,
  completeReconciliationInStore,
  createManualLedgerEntryInStore,
  discardReconciliationInStore,
  listBookkeepingCategoriesFromStore,
  readBookkeepingSettingsFromStore,
  readLedgerEntryFromStore,
  readReconciliationOverviewFromStore,
  startReconciliationInStore,
  undoLatestReconciliationInStore,
  updateBookkeepingSettingsInStore,
  updateLedgerEntryInStore,
  updateReconciliationInStore,
  voidLedgerEntryInStore,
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

const treasurerActor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-treasurer",
};

const adminActor = {
  actorUserId: "user-admin-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-admin",
};

describe("bookkeeping reconciliation store (real SQLite)", () => {
  it("pre-selects imported bank entries, rejects ±1¢ completion, completes at $0.00, and locks opening balances", () => {
    const adapter = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 100_000,
        booksStartDate: "2026-01-01",
      });
      const categories = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      const venueCat = categories.find((c) => c.name === "Facility Rent");
      const musicCat = categories.find((c) => c.name === "Music");
      const incomeCat = categories.find((c) => c.name === "Concert donations");
      expect(venueCat && musicCat && incomeCat).toBeTruthy();

      const importedExpense = createManualLedgerEntryInStore(adapter.storage, treasurerActor, {
        account: "bank",
        amountCents: 20_000,
        categoryId: venueCat?.id ?? null,
        entryDate: "2026-01-10",
        entryKind: "expense",
        memo: "Jan hall",
        payee: "Town Hall",
      });
      // Mark entry as linked to an imported bank line
      adapter.storage.sql.exec(
        "UPDATE ledger_entries SET import_line_id = ? WHERE id = ?",
        "import-line-1",
        importedExpense.id,
      );

      const manualIncome = createManualLedgerEntryInStore(adapter.storage, treasurerActor, {
        account: "bank",
        amountCents: 50_000,
        categoryId: incomeCat?.id ?? null,
        entryDate: "2026-01-15",
        entryKind: "income",
        memo: "Gift",
        payee: "Patrons",
      });

      const started = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 130_001, // 1¢ off from 100_000 - 20_000 + 50_000 = 130_000
      });

      // Imported entry is pre-checked; manual entry is not.
      expect(started.clearedEntryIds).toEqual([importedExpense.id]);
      expect(started.isBalanced).toBe(false);

      // Cannot start a second in-progress reconciliation.
      expect(() =>
        startReconciliationInStore(adapter.storage, treasurerActor, {
          statementEndDate: "2026-02-28",
          statementEndingBalanceCents: 130_000,
        }),
      ).toThrow(BookkeepingStoreError);

      // Include manual income -> still off by -1¢
      const offByOne = updateReconciliationInStore(adapter.storage, treasurerActor, started.id, {
        clearedEntryIds: [importedExpense.id, manualIncome.id],
      });
      expect(offByOne.differenceCents).toBe(-1);
      expect(() =>
        completeReconciliationInStore(adapter.storage, treasurerActor, started.id),
      ).toThrow(/exactly \$0\.00/);

      // Fix statement balance to exact match -> completes cleanly
      updateReconciliationInStore(adapter.storage, treasurerActor, started.id, {
        statementEndingBalanceCents: 130_000,
      });
      const completed = completeReconciliationInStore(adapter.storage, treasurerActor, started.id);
      expect(completed.reconciliation.status).toBe("completed");
      expect(completed.reconciliation.snapshot?.entries).toHaveLength(2);
      expect(completed.reconciliation.snapshot?.openingBalanceCents).toBe(100_000);
      expect(completed.reconciliation.snapshot?.statementEndingBalanceCents).toBe(130_000);

      // Books Start Date and opening balances are now locked.
      expect(
        readBookkeepingSettingsFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID)
          .hasCompletedReconciliation,
      ).toBe(true);
      expect(() =>
        updateBookkeepingSettingsInStore(adapter.storage, adminActor, {
          bankOpeningBalanceCents: 99_999,
        }),
      ).toThrow(/cannot be changed after a completed reconciliation/);
    } finally {
      adapter.db.close();
    }
  });

  it("enforces partial locks on reconciled entries while allowing audited recategorization and split reallocation", () => {
    const adapter = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 50_000,
        booksStartDate: "2026-01-01",
      });
      const categories = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      const venueCat = categories.find((c) => c.name === "Facility Rent");
      const musicCat = categories.find((c) => c.name === "Music");
      expect(venueCat && musicCat).toBeTruthy();

      const entry = createManualLedgerEntryInStore(adapter.storage, treasurerActor, {
        account: "bank",
        amountCents: 10_000,
        categoryId: venueCat?.id ?? null,
        entryDate: "2026-01-12",
        entryKind: "expense",
        memo: "Initial memo",
        payee: "Original Payee",
      });

      const rec = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 40_000,
      });
      updateReconciliationInStore(adapter.storage, treasurerActor, rec.id, {
        clearedEntryIds: [entry.id],
      });
      completeReconciliationInStore(adapter.storage, treasurerActor, rec.id);

      // Blocked: date change
      expect(() =>
        updateLedgerEntryInStore(adapter.storage, treasurerActor, entry.id, {
          entryDate: "2026-01-13",
        }),
      ).toThrow(/Date cannot be changed/);

      // Blocked: amount change
      expect(() =>
        updateLedgerEntryInStore(adapter.storage, treasurerActor, entry.id, {
          amountCents: 10_001,
        }),
      ).toThrow(/Amount cannot be changed/);

      // Blocked: void
      expect(() => voidLedgerEntryInStore(adapter.storage, treasurerActor, entry.id)).toThrow(
        /Reconciled entries cannot be voided/,
      );

      // Blocked: split reallocation that misses total by 1¢
      expect(() =>
        updateLedgerEntryInStore(adapter.storage, treasurerActor, entry.id, {
          splits: [
            { amountCents: 6_000, categoryId: venueCat?.id ?? "", memo: "Hall" },
            { amountCents: 3_999, categoryId: musicCat?.id ?? "", memo: "Scores" },
          ],
        }),
      ).toThrow(BookkeepingStoreError);

      // Allowed: recategorization + payee + memo update
      const recategorized = updateLedgerEntryInStore(adapter.storage, treasurerActor, entry.id, {
        categoryId: musicCat?.id ?? null,
        memo: "Corrected memo",
        payee: "Updated Payee",
      });
      expect(recategorized.categoryId).toBe(musicCat?.id);
      expect(recategorized.payee).toBe("Updated Payee");
      expect(recategorized.memo).toBe("Corrected memo");

      // Allowed: split reallocation preserving exact locked total
      const splitUpdated = updateLedgerEntryInStore(adapter.storage, treasurerActor, entry.id, {
        splits: [
          { amountCents: 6_000, categoryId: venueCat?.id ?? "", memo: "Hall" },
          { amountCents: 4_000, categoryId: musicCat?.id ?? "", memo: "Scores" },
        ],
      });
      expect(splitUpdated.isSplit).toBe(true);
      expect(splitUpdated.amountCents).toBe(-10_000);
      expect(splitUpdated.splits).toHaveLength(2);

      // Audit events record reconciledEdit: true
      const audits = adapter.storage.sql
        .exec<{ readonly action: string; readonly change_summary: string }>(
          "SELECT action, change_summary FROM audit_events WHERE action = 'bookkeeping.entry.updated' AND target_id = ?",
          entry.id,
        )
        .toArray();
      expect(audits.length).toBeGreaterThanOrEqual(2);
      expect(audits.every((row) => row.change_summary.includes('"reconciledEdit":true'))).toBe(
        true,
      );
    } finally {
      adapter.db.close();
    }
  });

  it("allows undoing only the latest completed reconciliation and unlocks its entries", () => {
    const adapter = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 100_000,
        booksStartDate: "2026-01-01",
      });
      const incomeCat = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      ).find((c) => c.name === "Concert donations");
      expect(incomeCat).toBeTruthy();

      const janEntry = createManualLedgerEntryInStore(adapter.storage, treasurerActor, {
        account: "bank",
        amountCents: 10_000,
        categoryId: incomeCat?.id ?? null,
        entryDate: "2026-01-20",
        entryKind: "income",
        memo: "",
        payee: "Jan Donor",
      });
      const rec1 = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 110_000,
      });
      updateReconciliationInStore(adapter.storage, treasurerActor, rec1.id, {
        clearedEntryIds: [janEntry.id],
      });
      completeReconciliationInStore(adapter.storage, treasurerActor, rec1.id);

      const febEntry = createManualLedgerEntryInStore(adapter.storage, treasurerActor, {
        account: "bank",
        amountCents: 20_000,
        categoryId: incomeCat?.id ?? null,
        entryDate: "2026-02-15",
        entryKind: "income",
        memo: "",
        payee: "Feb Donor",
      });
      const rec2 = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-02-28",
        statementEndingBalanceCents: 130_000,
      });
      updateReconciliationInStore(adapter.storage, treasurerActor, rec2.id, {
        clearedEntryIds: [febEntry.id],
      });
      completeReconciliationInStore(adapter.storage, treasurerActor, rec2.id);

      // Cannot undo rec1 while rec2 is completed.
      expect(() => undoLatestReconciliationInStore(adapter.storage, adminActor, rec1.id)).toThrow(
        /most recent completed reconciliation/,
      );

      // Undo rec2 unlocks febEntry.
      const undone = undoLatestReconciliationInStore(adapter.storage, adminActor, rec2.id);
      expect(undone.reconciliation.status).toBe("undone");
      expect(undone.unlockedEntryCount).toBe(1);
      expect(
        readLedgerEntryFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, febEntry.id)
          .reconciliationId,
      ).toBeNull();
      expect(
        readLedgerEntryFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, janEntry.id)
          .reconciliationId,
      ).toBe(rec1.id);

      // Overview reflects reconciled-through back to Jan 31.
      const overview = readReconciliationOverviewFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "req-ov",
      );
      expect(overview.reconciledThroughDate).toBe("2026-01-31");
      expect(overview.nextOpeningBalanceCents).toBe(110_000);
    } finally {
      adapter.db.close();
    }
  });

  it("auto-completes the linked compliance review reminder when statement end date meets or passes due date", () => {
    const adapter = createMigratedStorage();
    try {
      const settings = updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 0,
        booksStartDate: "2026-01-01",
        reviewCadence: "quarterly",
      });
      expect(settings.reviewReminderTaskId).toBeTruthy();

      // Force a known due date in the reminder task.
      adapter.storage.sql.exec(
        "UPDATE organization_compliance_tasks SET next_due_date = '2026-03-31' WHERE id = ?",
        settings.reviewReminderTaskId,
      );

      const rec = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-03-31",
        statementEndingBalanceCents: 0,
      });
      const completed = completeReconciliationInStore(adapter.storage, treasurerActor, rec.id);
      expect(completed.completedReminderTaskId).toBe(settings.reviewReminderTaskId);

      const task = adapter.storage.sql
        .exec<{
          readonly last_completed_date: string | null;
          readonly next_due_date: string | null;
        }>(
          "SELECT last_completed_date, next_due_date FROM organization_compliance_tasks WHERE id = ?",
          settings.reviewReminderTaskId,
        )
        .toArray()
        .at(0);
      expect(task).toEqual({
        last_completed_date: "2026-03-31",
        next_due_date: "2026-06-30",
      });
    } finally {
      adapter.db.close();
    }
  });

  it("discards an in-progress reconciliation without locking entries", () => {
    const adapter = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 0,
        booksStartDate: "2026-01-01",
      });
      const rec = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 500,
      });
      const discarded = discardReconciliationInStore(adapter.storage, treasurerActor, rec.id);
      expect(discarded.discardedId).toBe(rec.id);
      const overview = readReconciliationOverviewFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "req-after",
      );
      expect(overview.active).toBeNull();
    } finally {
      adapter.db.close();
    }
  });

  it("blocks undoing a completed reconciliation while another reconciliation is in progress (BUG-010)", () => {
    const adapter = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, treasurerActor, {
        bankOpeningBalanceCents: 100_000,
        booksStartDate: "2026-01-01",
      });
      const rec1 = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 100_000,
      });
      completeReconciliationInStore(adapter.storage, treasurerActor, rec1.id);

      const rec2 = startReconciliationInStore(adapter.storage, treasurerActor, {
        statementEndDate: "2026-02-28",
        statementEndingBalanceCents: 100_000,
      });
      expect(() => undoLatestReconciliationInStore(adapter.storage, adminActor, rec1.id)).toThrow(
        /in-progress reconciliation/i,
      );

      discardReconciliationInStore(adapter.storage, treasurerActor, rec2.id);
      const undone = undoLatestReconciliationInStore(adapter.storage, adminActor, rec1.id);
      expect(undone.reconciliation.status).toBe("undone");
    } finally {
      adapter.db.close();
    }
  });
});
