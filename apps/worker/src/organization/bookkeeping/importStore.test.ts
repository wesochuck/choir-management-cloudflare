import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  batchConfirmBankImportSuggestionsInStore,
  completeBankImportInStore,
  confirmBankImportSuggestionInStore,
  createBankImportDraftInStore,
  createEntryFromBankImportLineInStore,
  createManualLedgerEntryInStore,
  discardBankImportInStore,
  listBankImportsFromStore,
  listBookkeepingCategoriesFromStore,
  listOpenUndepositedReceiptsFromStore,
  readBankImportDetailFromStore,
  readSavedCsvMappingFromStore,
  reconstructDepositFromBankImportLineInStore,
  recordDerivedDonationPaidInStore,
  recordDerivedTicketPaidInStore,
  skipBankImportLineInStore,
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
  adapter.storage.sql.exec(
    `INSERT INTO setup_state
      (organization_id, organization_name, completed_steps, current_step,
       launched, module_config, theme_config, created_at, updated_at)
     VALUES (?, 'Test Choir', '[]', NULL, 1, ?, '{}', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    DEFAULT_CONTACT_TEST_ORG_ID,
    JSON.stringify({ bookkeeping: true }),
  );
  return {
    close: () => {
      db.close();
    },
    storage: adapter.storage,
  };
}

const actor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-phase4",
};

const signedMapping = {
  amountColumn: 2,
  amountMode: "signed" as const,
  creditColumn: null,
  dateColumn: 0,
  dateFormat: "mdy_slash" as const,
  debitColumn: null,
  descriptionColumn: 1,
  hasHeaderRow: true,
};

describe("bookkeeping bank CSV import store (real SQLite)", () => {
  it("saves mapping, deduplicates overlapping CSVs, and preserves identical same-day charges", () => {
    const { close, storage } = createMigratedStorage();
    try {
      const csv1 = [
        "Date,Description,Amount",
        "03/01/2026,COFFEE SHOP,-5.25",
        "03/01/2026,COFFEE SHOP,-5.25",
        "03/02/2026,HALL RENT,-400.00",
      ].join("\n");

      const draft1 = createBankImportDraftInStore(
        storage,
        actor,
        { csvText: csv1, fileName: "march-part1.csv", mapping: signedMapping },
        "2026-03-05T12:00:00.000Z",
      );
      expect(draft1.bankImport.rowCount).toBe(3);
      expect(draft1.bankImport.skippedDuplicateCount).toBe(0);
      expect(draft1.bankImport.status).toBe("draft");

      const saved = readSavedCsvMappingFromStore(storage, actor.organizationId);
      expect(saved).toEqual(signedMapping);

      const csv2 = [
        "Date,Description,Amount",
        "03/01/2026,COFFEE SHOP,-5.25",
        "03/01/2026,COFFEE SHOP,-5.25",
        "03/03/2026,SHEET MUSIC,-65.00",
      ].join("\n");

      const draft2 = createBankImportDraftInStore(
        storage,
        actor,
        { csvText: csv2, fileName: "march-part2.csv", mapping: signedMapping },
        "2026-03-06T12:00:00.000Z",
      );
      expect(draft2.bankImport.rowCount).toBe(1);
      expect(draft2.bankImport.skippedDuplicateCount).toBe(2);

      const list = listBankImportsFromStore(storage, actor.organizationId);
      expect(list.imports).toHaveLength(2);
      expect(list.activeDraft?.id).toBe(draft2.bankImport.id);
    } finally {
      close();
    }
  });

  it("suggests & batch-confirms bank matches, reconstructed deposit, and Stripe payout", () => {
    const { close, storage } = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(storage, actor, { booksStartDate: "2026-01-01" });
      const categories = listBookkeepingCategoriesFromStore(storage, actor.organizationId);
      const venueCat = categories.find((c) => c.name === "Facility Rent");
      const musicCat = categories.find((c) => c.name === "Music");
      if (!venueCat || !musicCat) throw new Error("Missing starter categories.");

      const checkEntry = createManualLedgerEntryInStore(storage, actor, {
        account: "bank",
        amountCents: 30000,
        categoryId: venueCat.id,
        entryDate: "2026-01-10",
        entryKind: "expense",
        memo: "Check #101",
        payee: "First Church",
      });

      recordDerivedDonationPaidInStore(storage, {
        amountCents: 5000,
        buyerName: "Alice",
        donationId: "don-1",
        feeCents: 0,
        occurredAt: "2026-02-01T15:00:00.000Z",
        paymentMethod: "check",
      });
      recordDerivedDonationPaidInStore(storage, {
        amountCents: 10000,
        buyerName: "Bob",
        donationId: "don-2",
        feeCents: 0,
        occurredAt: "2026-02-02T15:00:00.000Z",
        paymentMethod: "cash",
      });

      recordDerivedTicketPaidInStore(storage, {
        amountPaidCents: 20000,
        buyerName: "Carol",
        feeCents: 0,
        isBundle: false,
        label: "Spring Concert",
        occurredAt: "2026-02-05T15:00:00.000Z",
        purchaseId: "tix-1",
      });

      const csv = [
        "Date,Description,Amount",
        "02/20/2026,CHECK 101,-300.00",
        "02/21/2026,BRANCH DEPOSIT,150.00",
        "02/22/2026,STRIPE TRANSFER,200.00",
        "02/23/2026,SUPPLY STORE,-90.00",
      ].join("\n");

      const draft = createBankImportDraftInStore(
        storage,
        actor,
        { csvText: csv, fileName: "feb.csv", mapping: signedMapping },
        "2026-02-25T12:00:00.000Z",
      );

      const suggestions = draft.lines.map((l) => l.suggestion?.type);
      expect(suggestions).toEqual([
        "bank_entry",
        "reconstructed_deposit",
        "stripe_payout",
        undefined,
      ]);

      const batch = batchConfirmBankImportSuggestionsInStore(
        storage,
        actor,
        draft.bankImport.id,
        "all",
        "2026-02-25T12:05:00.000Z",
      );
      expect(batch.confirmedCount).toBe(3);
      expect(batch.bankImport.matchedCount).toBe(1);
      expect(batch.bankImport.createdCount).toBe(2);
      expect(batch.bankImport.pendingCount).toBe(1);

      const openAfter = listOpenUndepositedReceiptsFromStore(storage, actor.organizationId);
      expect(openAfter.receipts).toHaveLength(0);

      const checkLine = batch.lines.find((l) => l.amountCents === -30000);
      expect(checkLine?.matchedEntryId).toBe(checkEntry.id);

      const supplyLine = batch.lines.find((l) => l.amountCents === -9000);
      if (!supplyLine) throw new Error("Expected supply store line.");
      const created = createEntryFromBankImportLineInStore(
        storage,
        actor,
        draft.bankImport.id,
        supplyLine.id,
        {
          categoryId: null,
          memo: "Split receipt",
          payee: "Supply Store",
          splits: [
            { amountCents: 4000, categoryId: venueCat.id, memo: "" },
            { amountCents: 5000, categoryId: musicCat.id, memo: "" },
          ],
        },
        "2026-02-25T12:10:00.000Z",
      );
      expect(created.entry.isSplit).toBe(true);
      expect(created.entry.sourceType).toBe("bank_import");
      expect(created.entry.splits).toHaveLength(2);

      const finished = completeBankImportInStore(
        storage,
        actor,
        draft.bankImport.id,
        "2026-02-25T12:15:00.000Z",
      );
      expect(finished.bankImport.status).toBe("completed");
      expect(finished.bankImport.pendingCount).toBe(0);

      const reloaded = readBankImportDetailFromStore(
        storage,
        actor.organizationId,
        draft.bankImport.id,
      );
      expect(reloaded.bankImport.matchedCount).toBe(1);
      expect(reloaded.bankImport.createdCount).toBe(3);
    } finally {
      close();
    }
  });

  it("supports manual deposit reconstruction, skip, confirm single, and discard draft", () => {
    const { close, storage } = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        booksStartDate: "2026-01-01",
        undepositedOpeningBalanceCents: 7500,
      });

      const csv = [
        "Date,Description,Amount",
        "01/10/2026,PRIOR YEAR CHECK DEPOSIT,75.00",
        "01/11/2026,UNKNOWN FEE,-15.00",
      ].join("\n");

      const draft = createBankImportDraftInStore(
        storage,
        actor,
        { csvText: csv, fileName: "jan.csv", mapping: signedMapping },
        "2026-01-12T12:00:00.000Z",
      );

      const depositLine = draft.lines[0];
      const feeLine = draft.lines[1];
      if (!depositLine || !feeLine) throw new Error("Expected two import lines.");

      const reconstructed = reconstructDepositFromBankImportLineInStore(
        storage,
        actor,
        draft.bankImport.id,
        depositLine.id,
        { memo: "Dec check", priorPeriodDeposit: true, receiptIds: [] },
        "2026-01-12T12:05:00.000Z",
      );
      expect(reconstructed.entry.priorPeriodTransfer).toBe(true);
      expect(reconstructed.line.reviewStatus).toBe("created");

      const skipped = skipBankImportLineInStore(
        storage,
        actor,
        draft.bankImport.id,
        feeLine.id,
        "2026-01-12T12:06:00.000Z",
      );
      expect(skipped.line.reviewStatus).toBe("skipped");

      const discarded = discardBankImportInStore(
        storage,
        actor,
        draft.bankImport.id,
        "2026-01-12T12:07:00.000Z",
      );
      expect(discarded.bankImport.status).toBe("discarded");

      expect(() =>
        confirmBankImportSuggestionInStore(storage, actor, draft.bankImport.id, depositLine.id),
      ).toThrow();

      // BUG-007: discarded unposted lines (feeLine) can be re-imported, while posted lines stay deduped.
      const reimported = createBankImportDraftInStore(
        storage,
        actor,
        { csvText: csv, fileName: "jan-retry.csv", mapping: signedMapping },
        "2026-01-12T12:10:00.000Z",
      );
      expect(reimported.bankImport.status).toBe("draft");
      expect(reimported.lines).toHaveLength(1);
      expect(reimported.lines[0]?.description).toBe("UNKNOWN FEE");
    } finally {
      close();
    }
  });
});
