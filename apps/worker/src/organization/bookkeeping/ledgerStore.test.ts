import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  BookkeepingStoreError,
  createManualLedgerEntryInStore,
  listBookkeepingCategoriesFromStore,
  listRegisterFromStore,
  queueBookkeepingBackfillInStore,
  readBackfillStatusFromStore,
  recordDerivedDisputeInStore,
  recordDerivedDonationPaidInStore,
  recordDerivedDonationRefundInStore,
  recordDerivedProcessorFeeInStore,
  recordDerivedTicketPaidInStore,
  recordDerivedTicketRefundInStore,
  runBookkeepingBackfillBatchInStore,
  updateBookkeepingSettingsInStore,
  updateLedgerEntryInStore,
  voidLedgerEntryInStore,
} from "./index";

function createMigratedStorage(options?: { readonly bookkeepingEnabled?: boolean }) {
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
    JSON.stringify({ bookkeeping: options?.bookkeepingEnabled ?? true }),
  );
  return adapter;
}

const actor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-1",
};

describe("bookkeeping ledger, derived entries, parity, and backfill (real SQLite)", () => {
  it("creates, edits, splits, and voids manual entries with exact split-sum enforcement", () => {
    const adapter = createMigratedStorage();
    const storage = adapter.storage;
    try {
      const categories = listBookkeepingCategoriesFromStore(storage, DEFAULT_CONTACT_TEST_ORG_ID);
      const expenseCats = categories.filter((c) => c.kind === "expense");
      const cat1 = expenseCats[0];
      const cat2 = expenseCats[1];
      if (!cat1 || !cat2) {
        throw new Error("Expected at least two starter expense categories.");
      }

      // Reject 1¢ split mismatch
      expect(() =>
        createManualLedgerEntryInStore(storage, actor, {
          account: "bank",
          amountCents: 10000,
          categoryId: null,
          entryDate: "2026-03-15",
          entryKind: "expense",
          memo: "Off by one cent",
          payee: "Vendor",
          splits: [
            { amountCents: 5000, categoryId: cat1.id, memo: "" },
            { amountCents: 4999, categoryId: cat2.id, memo: "" },
          ],
        }),
      ).toThrow(BookkeepingStoreError);

      // Valid split expense
      const created = createManualLedgerEntryInStore(storage, actor, {
        account: "bank",
        amountCents: 10000,
        categoryId: null,
        entryDate: "2026-03-15",
        entryKind: "expense",
        memo: "Spring concert supplies",
        payee: "Music Store",
        splits: [
          { amountCents: 6000, categoryId: cat1.id, memo: "Hall deposit" },
          { amountCents: 4000, categoryId: cat2.id, memo: "Scores" },
        ],
      });
      expect(created.isSplit).toBe(true);
      expect(created.amountCents).toBe(-10000);
      expect(created.splits).toHaveLength(2);

      // Update memo and reallocate splits keeping exact total
      const updated = updateLedgerEntryInStore(storage, actor, created.id, {
        memo: "Updated concert supplies",
        splits: [
          { amountCents: 7000, categoryId: cat1.id, memo: "Hall" },
          { amountCents: 3000, categoryId: cat2.id, memo: "Scores" },
        ],
      });
      expect(updated.memo).toBe("Updated concert supplies");
      expect(updated.splits?.map((s) => s.amountCents)).toEqual([-7000, -3000]);

      // Void entry removes it from balance and persists optional void reason
      const voided = voidLedgerEntryInStore(storage, actor, created.id, "Duplicate check");
      expect(voided.status).toBe("voided");
      expect(voided.voidReason).toBe("Duplicate check");

      const register = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "bank", includeVoided: false },
        "req-reg",
      );
      expect(register.endingBalanceCents).toBe(0);
      expect(register.rows).toHaveLength(0);
    } finally {
      adapter.db.close();
    }
  });

  it("gates Derived Entries on module enabled and Books Start Date, and stays idempotent on replays", () => {
    const disabled = createMigratedStorage({ bookkeepingEnabled: false });
    try {
      recordDerivedTicketPaidInStore(disabled.storage, {
        amountPaidCents: 5175,
        buyerName: "Alice",
        feeCents: 175,
        isBundle: false,
        label: "Spring Concert",
        occurredAt: "2026-03-10T18:00:00.000Z",
        purchaseId: "ticket-disabled",
      });
      const count = disabled.storage.sql
        .exec<{ readonly count: number }>("SELECT COUNT(*) AS count FROM ledger_entries")
        .toArray()[0]?.count;
      expect(count).toBe(0);
    } finally {
      disabled.db.close();
    }

    const adapter = createMigratedStorage({ bookkeepingEnabled: true });
    const storage = adapter.storage;
    try {
      updateBookkeepingSettingsInStore(storage, actor, { booksStartDate: "2026-03-01" });

      // Before Books Start Date -> excluded
      recordDerivedDonationPaidInStore(storage, {
        amountCents: 5000,
        buyerName: "Early Donor",
        donationId: "don-early",
        feeCents: 0,
        occurredAt: "2026-02-28T12:00:00.000Z",
        paymentMethod: "check",
      });
      // `other` payment method -> excluded
      recordDerivedDonationPaidInStore(storage, {
        amountCents: 10000,
        buyerName: "In-kind Donor",
        donationId: "don-other",
        feeCents: 0,
        occurredAt: "2026-03-05T12:00:00.000Z",
        paymentMethod: "other",
      });

      // Replay same ticket sale twice -> only one gross + one buyer_fee row
      for (let i = 0; i < 2; i += 1) {
        recordDerivedTicketPaidInStore(storage, {
          amountPaidCents: 5175,
          buyerName: "Alice",
          feeCents: 175,
          isBundle: false,
          label: "Spring Concert",
          occurredAt: "2026-03-10T18:00:00.000Z",
          purchaseId: "ticket-1",
        });
      }

      // Refund ticket + linked donation
      recordDerivedTicketRefundInStore(storage, {
        amountPaidCents: 5175,
        buyerName: "Alice",
        feeCents: 175,
        isBundle: false,
        label: "Spring Concert",
        occurredAt: "2026-03-12T10:00:00.000Z",
        purchaseId: "ticket-1",
      });
      recordDerivedDonationPaidInStore(storage, {
        amountCents: 2000,
        buyerName: "Alice",
        donationId: "don-linked",
        feeCents: 100,
        occurredAt: "2026-03-10T18:00:00.000Z",
        paymentMethod: "stripe",
      });
      recordDerivedDonationRefundInStore(storage, {
        amountCents: 2000,
        buyerName: "Alice",
        donationId: "don-linked",
        feeCents: 100,
        occurredAt: "2026-03-12T10:00:00.000Z",
        paymentMethod: "stripe",
      });

      // Dispute open -> won nets to 0
      recordDerivedDisputeInStore(storage, {
        amountCents: 3000,
        disputeId: "dp_1",
        disputeStatus: "needs_response",
        occurredAt: "2026-03-14T12:00:00.000Z",
        reason: "fraudulent",
      });
      recordDerivedDisputeInStore(storage, {
        amountCents: 3000,
        disputeId: "dp_1",
        disputeStatus: "won",
        occurredAt: "2026-03-20T12:00:00.000Z",
        reason: "fraudulent",
      });

      // Un-won dispute remains negative
      recordDerivedDisputeInStore(storage, {
        amountCents: 1500,
        disputeId: "dp_2",
        disputeStatus: "needs_response",
        occurredAt: "2026-03-15T12:00:00.000Z",
        reason: "product_not_received",
      });

      const register = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "stripe_balance", includeVoided: false },
        "req-1",
      );
      // Ticket net = 0, linked donation net = 0, dp_1 net = 0, dp_2 = -1500
      expect(register.endingBalanceCents).toBe(-1500);
    } finally {
      adapter.db.close();
    }
  });

  it("backfills in bounded cursor steps and matches commerceReportStore to the exact cent", () => {
    const adapter = createMigratedStorage({ bookkeepingEnabled: true });
    const storage = adapter.storage;
    try {
      updateBookkeepingSettingsInStore(storage, actor, { booksStartDate: "2026-01-01" });

      // Seed 2 paid ticket purchases + 1 processor fee + 1 paid donation
      storage.sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           provider_session_id, provider_payment_id, status, created_at, updated_at)
         VALUES
          ('t-1', 'ck-1', 'ev-1', 'Gala', '2026-04-01T19:00:00Z', 'America/New_York',
           'Alice', 'alice@example.test', 2, 2500, 175, 5175, 'cs_1', 'pi_1', 'paid', '2026-02-01T15:00:00.000Z', '2026-02-01T15:00:00.000Z'),
          ('t-2', 'ck-2', 'ev-1', 'Gala', '2026-04-01T19:00:00Z', 'America/New_York',
           'Bob', 'bob@example.test', 1, 2500, 100, 2600, 'cs_2', 'pi_2', 'paid', '2026-02-02T15:00:00.000Z', '2026-02-02T15:00:00.000Z')`,
      );
      storage.sql.exec(
        `INSERT INTO payment_attempts
          (id, payment_type, resource_id, checkout_request_id, provider_session_id,
           provider_payment_id, status, amount_cents, processor_fee_cents, created_at, updated_at)
         VALUES
          ('pa-1', 'ticket', 't-1', 'ck-1', 'cs_1', 'pi_1', 'paid', 5175, 180, '2026-02-01T15:00:00.000Z', '2026-02-01T15:00:00.000Z')`,
      );
      storage.sql.exec(
        `INSERT INTO donations
          (id, checkout_request_id, status, amount_cents, fee_cents, payment_method, payment_reference,
           tribute_type, tribute_name, tribute_notify_email, anonymous, marketing_consent,
           buyer_name, buyer_email, provider_session_id, provider_payment_id, created_at, updated_at)
         VALUES
          ('d-1', 'ck-d1', 'paid', 10000, 320, 'stripe', '', 'none', '', '', 0, 0,
           'Carol', 'carol@example.test', 'cs_d1', 'pi_d1', '2026-02-03T15:00:00.000Z', '2026-02-03T15:00:00.000Z')`,
      );

      // Run bounded backfill 1 record per batch until done
      queueBookkeepingBackfillInStore(storage, DEFAULT_CONTACT_TEST_ORG_ID, "2026-01-01");
      let safety = 0;
      let done = false;
      while (!done && safety < 20) {
        const step = runBookkeepingBackfillBatchInStore(storage, DEFAULT_CONTACT_TEST_ORG_ID, {
          batchSize: 1,
        });
        done = step.done;
        safety += 1;
      }
      expect(done).toBe(true);
      expect(readBackfillStatusFromStore(storage, DEFAULT_CONTACT_TEST_ORG_ID).status).toBe(
        "completed",
      );

      // Re-run fee posting directly to confirm idempotency
      recordDerivedProcessorFeeInStore(storage, {
        occurredAt: "2026-02-04T00:00:00.000Z",
        processorFeeCents: 180,
        providerPaymentId: "pi_1",
      });

      // Compare Bookkeeping net Stripe Balance to commerceReportStore (using exact SQL parity)
      const ticketNetRow = storage.sql
        .exec<{ readonly net: number }>(
          `SELECT COALESCE(SUM(tp.amount_paid_cents - COALESCE(pa.processor_fee_cents, 0)), 0) AS net
           FROM ticket_purchases tp
           LEFT JOIN payment_attempts pa ON pa.resource_id = tp.id AND pa.payment_type IN ('ticket', 'bundle')
           WHERE tp.status IN ('paid', 'refunded') AND tp.created_at >= '2026-01-01T00:00:00.000Z'`,
        )
        .toArray()
        .at(0);
      const donationNetRow = storage.sql
        .exec<{ readonly net: number }>(
          `SELECT COALESCE(SUM(d.amount_cents + d.fee_cents - COALESCE(pa.processor_fee_cents, 0)), 0) AS net
           FROM donations d
           LEFT JOIN payment_attempts pa ON pa.resource_id = d.id AND pa.payment_type = 'donation'
           WHERE d.status IN ('paid', 'refunded') AND d.created_at >= '2026-01-01T00:00:00.000Z'`,
        )
        .toArray()
        .at(0);
      const expectedNet = (ticketNetRow?.net ?? 0) + (donationNetRow?.net ?? 0);

      const register = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "stripe_balance", includeVoided: false },
        "req-parity",
      );
      expect(register.endingBalanceCents).toBe(expectedNet);
      expect(expectedNet).toBe(5175 - 180 + 2600 + 10000 + 320);
    } finally {
      adapter.db.close();
    }
  });

  it("assigns manual and split entries to a concert series and keeps event/series mutually exclusive", () => {
    const adapter = createMigratedStorage({ bookkeepingEnabled: true });
    const storage = adapter.storage;
    try {
      const seriesId = "00000000-0000-4000-8000-000000000701";
      const eventId = "00000000-0000-4000-8000-000000000702";
      storage.sql.exec(
        `INSERT INTO performance_series (id, name, created_at, updated_at)
         VALUES (?, '2026 Christmas Concert', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        seriesId,
      );
      storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, series_id, created_at, updated_at)
         VALUES (?, '2026 Christmas Concert — Night 1', 'Performance', '2026-12-12T23:00:00.000Z', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        eventId,
        seriesId,
      );
      const expenseCategories = listBookkeepingCategoriesFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      ).filter((c) => c.kind === "expense");
      const catA = expenseCategories[0];
      const catB = expenseCategories[1];
      if (!catA || !catB) {
        throw new Error("Expected at least two expense categories.");
      }

      const created = createManualLedgerEntryInStore(storage, actor, {
        account: "bank",
        amountCents: 32115,
        categoryId: catA.id,
        entryDate: "2026-12-23",
        entryKind: "expense",
        eventId,
        memo: "Xmas concert programs",
        payee: "North End Press",
        referenceNumber: "1290",
        seriesId,
      });
      expect(created.seriesId).toBe(seriesId);
      expect(created.seriesName).toBe("2026 Christmas Concert");
      expect(created.eventId).toBeNull();
      expect(created.eventTitle).toBeNull();

      const switchedToEvent = updateLedgerEntryInStore(storage, actor, created.id, {
        eventId,
        seriesId: null,
      });
      expect(switchedToEvent.eventId).toBe(eventId);
      expect(switchedToEvent.seriesId).toBeNull();
      expect(switchedToEvent.seriesName).toBeNull();

      const switchedToSeries = updateLedgerEntryInStore(storage, actor, created.id, {
        eventId: null,
        seriesId,
      });
      expect(switchedToSeries.seriesId).toBe(seriesId);
      expect(switchedToSeries.eventId).toBeNull();

      const searchResult = listRegisterFromStore(
        storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { account: "bank", includeVoided: false, search: "christmas concert" },
        "req-series-search",
      );
      expect(searchResult.rows).toHaveLength(1);

      const splitEntry = createManualLedgerEntryInStore(storage, actor, {
        account: "bank",
        amountCents: 10000,
        categoryId: null,
        entryDate: "2026-12-24",
        entryKind: "expense",
        memo: "Split series cost",
        payee: "Print Shop",
        splits: [
          { amountCents: 6000, categoryId: catA.id, memo: "Programs", seriesId },
          { amountCents: 4000, categoryId: catB.id, eventId, memo: "Night 1 posters" },
        ],
      });
      expect(splitEntry.splits?.[0]?.seriesId).toBe(seriesId);
      expect(splitEntry.splits?.[0]?.seriesName).toBe("2026 Christmas Concert");
      expect(splitEntry.splits?.[0]?.eventId).toBeNull();
      expect(splitEntry.splits?.[1]?.eventId).toBe(eventId);
      expect(splitEntry.splits?.[1]?.seriesId).toBeNull();
    } finally {
      adapter.db.close();
    }
  });

  it("blocks editing voided entries and editing or voiding deposited receipts (BUG-008, BUG-009)", () => {
    const adapter = createMigratedStorage({ bookkeepingEnabled: true });
    const storage = adapter.storage;
    try {
      const cat = listBookkeepingCategoriesFromStore(storage, DEFAULT_CONTACT_TEST_ORG_ID).find(
        (c) => c.kind === "income",
      );
      if (!cat) throw new Error("Expected income category.");

      const receipt = createManualLedgerEntryInStore(storage, actor, {
        account: "undeposited_funds",
        amountCents: 2500,
        categoryId: cat.id,
        entryDate: "2026-03-01",
        entryKind: "income",
        memo: "",
        payee: "Cash Buyer",
      });
      // Simulate being linked to a deposit.
      storage.sql.exec(
        "UPDATE ledger_entries SET deposit_id = 'deposit-1' WHERE id = ?",
        receipt.id,
      );
      expect(() =>
        updateLedgerEntryInStore(storage, actor, receipt.id, { amountCents: 3000 }),
      ).toThrow(/Undo the deposit/i);
      expect(() => voidLedgerEntryInStore(storage, actor, receipt.id, "mistake")).toThrow(
        /Undo the deposit/i,
      );

      // Unlink, void, then ensure further edits are blocked.
      storage.sql.exec("UPDATE ledger_entries SET deposit_id = NULL WHERE id = ?", receipt.id);
      voidLedgerEntryInStore(storage, actor, receipt.id, "mistake");
      expect(() => updateLedgerEntryInStore(storage, actor, receipt.id, { memo: "nope" })).toThrow(
        /Voided Ledger Entries cannot be edited/i,
      );
    } finally {
      adapter.db.close();
    }
  });
});
