import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseCsvRows } from "../../../../../packages/domain/src/csvRows";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  createManualLedgerEntryInStore,
  exportBookkeepingLedgerCsvFromStore,
  listBookkeepingCategoriesFromStore,
  readForm990SummaryFromStore,
  readIncomeExpenseReportFromStore,
  recordStripePayoutInStore,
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
  return { adapter, db };
}

const actor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-reports-test",
};

describe("bookkeeping reportStore (real SQLite)", () => {
  it("computes Income & Expense with expanded splits, excludes transfers, and computes Form 990 retroactively", () => {
    const { adapter, db } = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, actor, {
        bankOpeningBalanceCents: 100_000,
        booksStartDate: "2026-01-01",
        fiscalYearStartMonth: 1,
      });

      const categories = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      const donationsCat = categories.find((c) => c.systemKey === "donations");
      const duesCat = categories.find((c) => c.systemKey === "dues");
      const venueCat = categories.find((c) => c.name === "Venue & rehearsal space");
      const marketingCat = categories.find((c) => c.name === "Printing & marketing");
      if (!donationsCat || !duesCat || !venueCat || !marketingCat) {
        throw new Error("Expected starter bookkeeping categories to exist.");
      }

      createManualLedgerEntryInStore(adapter.storage, actor, {
        account: "bank",
        amountCents: 250_000,
        categoryId: donationsCat.id,
        entryDate: "2026-02-01",
        entryKind: "income",
        memo: "Annual gala",
        payee: "=SUM(B1:B2) Donor",
      });

      createManualLedgerEntryInStore(adapter.storage, actor, {
        account: "bank",
        amountCents: 40_000,
        categoryId: duesCat.id,
        entryDate: "2026-02-05",
        entryKind: "income",
        memo: "Spring dues",
        payee: "Member Dues Batch",
      });

      // Split expense: $100 venue + $50 marketing = $150
      createManualLedgerEntryInStore(adapter.storage, actor, {
        account: "bank",
        amountCents: 15_000,
        categoryId: null,
        entryDate: "2026-02-10",
        entryKind: "expense",
        memo: "Concert costs",
        payee: "City Hall",
        splits: [
          { amountCents: 10_000, categoryId: venueCat.id, memo: "Hall rental" },
          { amountCents: 5_000, categoryId: marketingCat.id, memo: "Programs" },
        ],
      });

      // Transfer must NOT appear in Income & Expense totals
      recordStripePayoutInStore(adapter.storage, actor, {
        amountCents: 50_000,
        entryDate: "2026-02-12",
        memo: "Payout",
        payee: "Stripe payout",
        priorPeriodTransfer: true,
      });

      const ie = readIncomeExpenseReportFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, {
        compare: false,
        fiscalYear: 2026,
        period: "fiscal_year",
      });
      expect(ie.totalIncomeCents).toBe(290_000);
      expect(ie.totalExpenseCents).toBe(15_000);
      expect(ie.netCents).toBe(275_000);

      // Before remapping Member dues, it appears under unmappedCategories
      const f990Before = readForm990SummaryFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, {
        fiscalYear: 2026,
      });
      expect(f990Before.unmappedCategories.map((u) => u.categoryName)).toEqual(["Member dues"]);
      expect(f990Before.ninetyNineN.eligible).toBe(true);
      expect(f990Before.ninetyNineN.hasFullThreeYearHistory).toBe(false);

      // Remap Member dues -> applies retroactively
      updateBookkeepingCategoryInStore(adapter.storage, actor, duesCat.id, {
        form990Line: "membership_dues",
      });
      const f990After = readForm990SummaryFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, {
        fiscalYear: 2026,
      });
      expect(f990After.unmappedCategories).toHaveLength(0);
      expect(f990After.revenueByLine.find((r) => r.line === "membership_dues")?.amountCents).toBe(
        40_000,
      );

      // Export CSV: split entry expands to 2 rows, formula injection neutralized, sums match exact ledger net
      const exported = exportBookkeepingLedgerCsvFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { includeVoided: false },
      );
      expect(exported.csv).toContain("'=SUM(B1:B2) Donor");
      expect(exported.csv).toContain("Export created at ");
      const rows = parseCsvRows(exported.csv)
        .slice(1)
        .filter((row) => row.length === 12);
      // 1 donation + 1 dues + 2 split expense lines + 2 transfer legs = 6 rows
      expect(rows).toHaveLength(6);
      const sumCents = rows.reduce((sum, row) => sum + Math.round(Number(row[4]) * 100), 0);
      // Transfer legs (+50000 and -50000) cancel to 0! Net = 290000 - 15000 = 275000
      expect(sumCents).toBe(275_000);
    } finally {
      db.close();
    }
  });
});
