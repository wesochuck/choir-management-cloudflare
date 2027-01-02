import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  BookkeepingStoreError,
  listOpenUndepositedReceiptsFromStore,
  listRegisterFromStore,
  readBookkeepingStatusFromStore,
  readDepositDetailFromStore,
  recordDepositInStore,
  recordDerivedDonationPaidInStore,
  recordDerivedDuesPaidInStore,
  recordDerivedProcessorFeeInStore,
  recordDerivedTicketPaidInStore,
  recordStripePayoutInStore,
  undoDepositInStore,
  updateBookkeepingSettingsInStore,
  updateLedgerEntryInStore,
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
  requestId: "req-phase3",
};

describe("bookkeeping deposits, Stripe payouts & Undeposited Funds (real SQLite)", () => {
  it("tracks online sale -> processor fee -> Stripe payout with zero double-counting", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        bankOpeningBalanceCents: 100000,
        booksStartDate: "2026-01-01",
      });

      recordDerivedTicketPaidInStore(storage, {
        amountPaidCents: 5000,
        buyerName: "Jane Buyer",
        feeCents: 0,
        isBundle: false,
        label: "Spring Concert",
        occurredAt: "2026-02-10T18:00:00.000Z",
        purchaseId: "ord-1",
      });
      storage.sql.exec(
        `INSERT INTO payment_attempts
          (id, payment_type, resource_id, checkout_request_id, provider_session_id,
           provider_payment_id, status, amount_cents, processor_fee_cents, created_at, updated_at)
         VALUES
          ('pa-1', 'ticket', 'ord-1', 'ck-1', 'cs_test_1', 'pi_test_1', 'paid', 5000, 175,
           '2026-02-10T18:00:00.000Z', '2026-02-10T18:00:00.000Z')`,
      );
      recordDerivedProcessorFeeInStore(storage, {
        occurredAt: "2026-02-10T18:05:00.000Z",
        processorFeeCents: 175,
        providerPaymentId: "pi_test_1",
      });

      const beforePayout = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-02-15T12:00:00.000Z",
      );
      expect(beforePayout.expectedStripeBalanceCents).toBe(4825);
      expect(beforePayout.bankBalanceCents).toBe(100000);

      const payout = recordStripePayoutInStore(storage, actor, {
        amountCents: 4825,
        entryDate: "2026-02-14",
        memo: "Weekly payout",
        payee: "Stripe payout",
        priorPeriodTransfer: false,
      });

      expect(payout.bankEntry.entryKind).toBe("transfer");
      expect(payout.bankEntry.amountCents).toBe(4825);
      expect(payout.sourceEntry.amountCents).toBe(-4825);
      expect(payout.sourceEntry.account).toBe("stripe_balance");

      const providerRow = storage.sql
        .exec<{ readonly provider_payout_id: string | null }>(
          "SELECT provider_payout_id FROM ledger_entries WHERE id = ?",
          payout.bankEntry.id,
        )
        .toArray()
        .at(0);
      expect(providerRow?.provider_payout_id).toBeNull();

      const afterPayout = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-02-15T12:00:00.000Z",
      );
      expect(afterPayout.expectedStripeBalanceCents).toBe(0);
      expect(afterPayout.bankBalanceCents).toBe(104825);

      // Income & expense rows exclude transfer entries.
      const incomeExpenseNet = storage.sql
        .exec<{ readonly net: number }>(
          `SELECT COALESCE(SUM(amount_cents), 0) AS net
           FROM ledger_entries
           WHERE status = 'active' AND entry_kind IN ('income', 'expense')`,
        )
        .toArray()
        .at(0);
      expect(incomeExpenseNet?.net).toBe(4825);
    } finally {
      adapter.close();
    }
  });

  it("links check donations into a Deposit, blocks double-deposit, and restores on undo", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        bankOpeningBalanceCents: 0,
        booksStartDate: "2026-01-01",
      });

      recordDerivedDonationPaidInStore(storage, {
        amountCents: 2500,
        buyerName: "Alice Donor",
        donationId: "don-check-1",
        feeCents: 0,
        occurredAt: "2026-01-05T15:00:00.000Z",
        paymentMethod: "check",
      });
      recordDerivedDonationPaidInStore(storage, {
        amountCents: 7500,
        buyerName: "Bob Donor",
        donationId: "don-cash-2",
        feeCents: 0,
        occurredAt: "2026-03-20T15:00:00.000Z",
        paymentMethod: "cash",
      });

      const openBefore = listOpenUndepositedReceiptsFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-03-25T12:00:00.000Z",
      );
      expect(openBefore.receipts).toHaveLength(2);
      expect(openBefore.totalOpenCents).toBe(10000);
      const oldReceipt = openBefore.receipts.find((r) => r.sourceId === "don-check-1");
      const newReceipt = openBefore.receipts.find((r) => r.sourceId === "don-cash-2");
      expect(oldReceipt?.isStaleOver60Days).toBe(true);
      expect(newReceipt?.isStaleOver60Days).toBe(false);
      if (!oldReceipt || !newReceipt) throw new Error("Expected both receipts");

      const statusBefore = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-03-25T12:00:00.000Z",
      );
      expect(statusBefore.staleReceiptCount).toBe(1);
      expect(statusBefore.staleReceiptTotalCents).toBe(2500);
      expect(statusBefore.undepositedFundsBalanceCents).toBe(10000);

      // Mismatched amount is rejected.
      expect(() =>
        recordDepositInStore(storage, actor, {
          amountCents: 9999,
          entryDate: "2026-03-25",
          memo: "",
          payee: "Bank deposit",
          priorPeriodDeposit: false,
          receiptIds: [oldReceipt.id, newReceipt.id],
        }),
      ).toThrow(BookkeepingStoreError);

      const deposit = recordDepositInStore(storage, actor, {
        entryDate: "2026-03-25",
        memo: "Spring deposit",
        payee: "Bank deposit",
        priorPeriodDeposit: false,
        receiptIds: [oldReceipt.id, newReceipt.id],
      });
      expect(deposit.bankEntry.amountCents).toBe(10000);
      expect(deposit.sourceEntry.amountCents).toBe(-10000);

      const statusAfter = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-03-25T12:00:00.000Z",
      );
      expect(statusAfter.bankBalanceCents).toBe(10000);
      expect(statusAfter.undepositedFundsBalanceCents).toBe(0);
      expect(statusAfter.openReceiptCount).toBe(0);
      expect(statusAfter.staleReceiptCount).toBe(0);

      // Re-depositing the same receipt fails.
      expect(() =>
        recordDepositInStore(storage, actor, {
          entryDate: "2026-03-26",
          memo: "",
          payee: "Duplicate",
          priorPeriodDeposit: false,
          receiptIds: [oldReceipt.id],
        }),
      ).toThrow(BookkeepingStoreError);

      // Undo restores both receipts and voids both legs.
      const undone = undoDepositInStore(storage, actor, deposit.transferGroupId);
      expect(undone.restoredReceiptIds).toHaveLength(2);
      expect(undone.voidedEntryIds).toHaveLength(2);

      const openAfterUndo = listOpenUndepositedReceiptsFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-03-25T12:00:00.000Z",
      );
      expect(openAfterUndo.receipts).toHaveLength(2);
      expect(openAfterUndo.totalOpenCents).toBe(10000);

      const bankRegister = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "bank", includeVoided: false },
        "req-reg",
      );
      expect(bankRegister.endingBalanceCents).toBe(0);
      expect(bankRegister.rows).toHaveLength(0);
    } finally {
      adapter.close();
    }
  });

  it("blocks undoing reconciled deposits and supports prior-period payouts/deposits", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        bankOpeningBalanceCents: 20000,
        booksStartDate: "2026-01-01",
        stripeOpeningBalanceCents: 15000,
        undepositedOpeningBalanceCents: 5000,
      });

      const priorPayout = recordStripePayoutInStore(storage, actor, {
        amountCents: 15000,
        entryDate: "2026-01-03",
        memo: "December payout arriving in January",
        payee: "Stripe payout",
        priorPeriodTransfer: true,
      });
      expect(priorPayout.bankEntry.priorPeriodTransfer).toBe(true);

      const priorDeposit = recordDepositInStore(storage, actor, {
        amountCents: 5000,
        entryDate: "2026-01-04",
        memo: "December checks deposited in January",
        payee: "Prior-period deposit",
        priorPeriodDeposit: true,
        receiptIds: [],
      });
      expect(priorDeposit.bankEntry.priorPeriodTransfer).toBe(true);

      const status = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-01-10T12:00:00.000Z",
      );
      expect(status.bankBalanceCents).toBe(40000);
      expect(status.expectedStripeBalanceCents).toBe(0);
      expect(status.undepositedFundsBalanceCents).toBe(0);

      // Simulate reconciled state on the bank leg of priorDeposit.
      storage.sql.exec(
        "UPDATE ledger_entries SET reconciliation_id = 'recon-1' WHERE id = ?",
        priorDeposit.bankEntry.id,
      );

      expect(() => undoDepositInStore(storage, actor, priorDeposit.transferGroupId)).toThrow(
        BookkeepingStoreError,
      );
      expect(() => voidLedgerEntryInStore(storage, actor, priorDeposit.sourceEntry.id)).toThrow(
        BookkeepingStoreError,
      );

      // Voiding an unreconciled transfer voids both legs atomically.
      voidLedgerEntryInStore(storage, actor, priorPayout.bankEntry.id);
      const afterVoid = readBookkeepingStatusFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-01-10T12:00:00.000Z",
      );
      expect(afterVoid.expectedStripeBalanceCents).toBe(15000);
      expect(afterVoid.bankBalanceCents).toBe(25000);
    } finally {
      adapter.close();
    }
  });

  it("counts unmatched bank import lines and enforces Organization identity", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      storage.sql.exec(
        `INSERT INTO bank_imports (id, file_name, row_count, skipped_duplicate_count, status, uploaded_by, created_at)
         VALUES ('imp-1', 'jan.csv', 2, 0, 'draft', 'user-1', '2026-01-20T00:00:00Z')`,
      );
      storage.sql.exec(
        `INSERT INTO bank_import_lines
          (id, import_id, row_index, entry_date, amount_cents, description, normalized_description, fingerprint, review_status, updated_at)
         VALUES
          ('line-1', 'imp-1', 0, '2026-01-15', -1000, 'Coffee', 'coffee', 'fp-1', 'pending', '2026-01-20T00:00:00Z'),
          ('line-2', 'imp-1', 1, '2026-01-16', -2000, 'Paper', 'paper', 'fp-2', 'matched', '2026-01-20T00:00:00Z')`,
      );

      const status = readBookkeepingStatusFromStore(storage, DEFAULT_CONTACT_TEST_ORG_ID);
      expect(status.unmatchedImportLineCount).toBe(1);

      expect(() =>
        readBookkeepingStatusFromStore(storage, "00000000-0000-4000-8000-999999999999"),
      ).toThrow(BookkeepingStoreError);
    } finally {
      adapter.close();
    }
  });

  it("reads deposit detail receipts and attaches register summaries", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        bankOpeningBalanceCents: 0,
        booksStartDate: "2026-01-01",
      });

      recordDerivedDonationPaidInStore(storage, {
        amountCents: 4000,
        buyerName: "Alice Donor",
        donationId: "don-detail-1",
        feeCents: 0,
        occurredAt: "2026-02-01T12:00:00.000Z",
        paymentMethod: "check",
      });
      recordDerivedDuesPaidInStore(storage, {
        amountCents: 2500,
        duesId: "dues-detail-1",
        feeCents: 0,
        occurredAt: "2026-02-02T12:00:00.000Z",
        payerName: "Bob Member",
        paymentMethod: "cash",
        seasonName: "Winter Season",
      });
      const open = listOpenUndepositedReceiptsFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        "2026-02-05T12:00:00.000Z",
      );
      const donReceipt = open.receipts.find((r) => r.sourceId === "don-detail-1");
      const duesReceipt = open.receipts.find((r) => r.sourceId === "dues-detail-1");
      if (!donReceipt || !duesReceipt) throw new Error("Expected both receipts");

      const deposit = recordDepositInStore(storage, actor, {
        entryDate: "2026-02-05",
        memo: "Friday bank run",
        payee: "Bank deposit",
        priorPeriodDeposit: false,
        receiptIds: [donReceipt.id, duesReceipt.id],
      });

      const detail = readDepositDetailFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        deposit.transferGroupId,
      );
      expect(detail.bankEntry?.id).toBe(deposit.bankEntry.id);
      expect(detail.sourceEntry?.id).toBe(deposit.sourceEntry.id);
      expect(detail.bankEntry?.depositReceiptCount).toBe(2);
      expect(detail.sourceEntry?.depositReceiptCount).toBe(2);
      expect(detail.receipts.map((r) => r.id)).toEqual([donReceipt.id, duesReceipt.id]);
      expect(detail.receipts.reduce((sum, r) => sum + r.amountCents, 0)).toBe(6500);

      const bankRegister = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "bank", includeVoided: false },
        "req-bank-sum",
      );
      const bankRow = bankRegister.rows.find((r) => r.id === deposit.bankEntry.id);
      expect(bankRow?.rowType === "entry" ? bankRow.entry.depositReceiptCount : null).toBe(2);
      expect(bankRow?.rowType === "entry" ? bankRow.entry.depositCategories : null).toHaveLength(2);

      const ufRegister = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "undeposited_funds", includeVoided: false },
        "req-uf-sum",
      );
      const ufDepositRow = ufRegister.rows.find((r) => r.id === deposit.sourceEntry.id);
      expect(
        ufDepositRow?.rowType === "entry" ? ufDepositRow.entry.depositReceiptCount : null,
      ).toBe(2);
    } finally {
      adapter.close();
    }
  });

  it("syncs paired deposit leg metadata, handles prior-period deposits, and 404s unknown IDs", () => {
    const adapter = createMigratedStorage();
    const { storage } = adapter;
    try {
      updateBookkeepingSettingsInStore(storage, actor, {
        bankOpeningBalanceCents: 0,
        booksStartDate: "2026-01-01",
      });

      const prior = recordDepositInStore(storage, actor, {
        amountCents: 1000,
        entryDate: "2026-02-06",
        memo: "Prior",
        payee: "Prior deposit",
        priorPeriodDeposit: true,
        receiptIds: [],
      });

      updateLedgerEntryInStore(storage, actor, prior.bankEntry.id, {
        memo: "Updated bank slip memo",
        payee: "February deposit #1",
        referenceNumber: "SLIP-007",
      });
      const afterSync = readDepositDetailFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        prior.transferGroupId,
      );
      expect(afterSync.receipts).toEqual([]);
      expect(afterSync.bankEntry?.depositReceiptCount).toBe(0);
      expect(afterSync.bankEntry?.payee).toBe("February deposit #1");
      expect(afterSync.sourceEntry?.payee).toBe("February deposit #1");
      expect(afterSync.sourceEntry?.memo).toBe("Updated bank slip memo");
      expect(afterSync.sourceEntry?.referenceNumber).toBe("SLIP-007");

      expect(() =>
        readDepositDetailFromStore(
          storage,
          DEFAULT_CONTACT_TEST_ORG_ID,
          "00000000-0000-4000-8000-000000000404",
        ),
      ).toThrow(BookkeepingStoreError);
    } finally {
      adapter.close();
    }
  });
});
