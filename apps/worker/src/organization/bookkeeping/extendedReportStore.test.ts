import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { createContactTestAdapter, DEFAULT_CONTACT_TEST_ORG_ID } from "../contactTestkit";
import { organizationSchemaMigrations } from "../schema/migrations";
import {
  createManualLedgerEntryInStore,
  listBookkeepingCategoriesFromStore,
  listBookkeepingEventsFromStore,
  readCashFlowReportFromStore,
  readEventFinancialReportFromStore,
  readTransactionDetailReportFromStore,
  recordDerivedProcessorFeeInStore,
  recordDerivedTicketPaidInStore,
  recordStripePayoutInStore,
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
  return { adapter, db };
}

const actor = {
  actorUserId: "user-treasurer-1",
  organizationId: DEFAULT_CONTACT_TEST_ORG_ID,
  requestId: "req-ext-reports-test",
};

const EVENT_XMAS = "11111111-1111-4111-8111-111111111111";
const EVENT_SPRING = "22222222-2222-4222-8222-222222222222";

describe("bookkeeping extendedReportStore (real SQLite)", () => {
  it("prefills event_id on online single tickets & fees, allocates bundles by mode, and produces Transaction Detail & Cash Flow", () => {
    const { adapter, db } = createMigratedStorage();
    try {
      updateBookkeepingSettingsInStore(adapter.storage, actor, {
        bankOpeningBalanceCents: 1_000_000,
        booksStartDate: "2026-01-01",
        fiscalYearStartMonth: 1,
      });

      // Seed two performance events with different advance prices
      adapter.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, advance_price_cents, day_of_price_cents, created_at, updated_at)
         VALUES (?, '2026 Xmas Concert', 'Performance', '2026-12-12T23:00:00.000Z', 2000, 2500, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        EVENT_XMAS,
      );
      adapter.storage.sql.exec(
        `INSERT INTO events (id, title, type, starts_at, advance_price_cents, day_of_price_cents, created_at, updated_at)
         VALUES (?, '2026 Spring Concert', 'Performance', '2026-05-10T23:00:00.000Z', 1000, 1500, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        EVENT_SPRING,
      );

      const events = listBookkeepingEventsFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID);
      expect(events.map((e) => e.id)).toEqual([EVENT_XMAS, EVENT_SPRING]);
      expect(events.map((e) => e.hasFinancialActivity)).toEqual([false, false]);

      // Seed single-ticket pre-sale purchase + day-of purchase + bundle purchase
      const pPresale = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
      const pDayOf = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
      const pBundle = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
      const bundleId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";

      adapter.storage.sql.exec(
        `INSERT INTO ticket_bundles (id, title, price_cents, capacity, sale_end_at, is_active, created_at, updated_at)
         VALUES (?, 'Season Bundle', 3000, 100, '2026-12-12T00:00:00Z', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        bundleId,
      );
      adapter.storage.sql.exec(
        `INSERT INTO ticket_bundle_events (bundle_id, event_id, sort_order) VALUES (?, ?, 0), (?, ?, 1)`,
        bundleId,
        EVENT_XMAS,
        bundleId,
        EVENT_SPRING,
      );

      // Single presale ticket purchased Dec 1
      adapter.storage.sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           currency, provider_session_id, provider_payment_id, status, created_at, updated_at)
         VALUES (?, 'chk-1', ?, '2026 Xmas Concert', '2026-12-12T23:00:00.000Z', 'America/New_York',
                 'Alice', 'alice@example.com', 2, 2000, 0, 4000, 'usd', 'cs_1', 'pi_presale_1', 'paid', '2026-12-01T15:00:00.000Z', '2026-12-01T15:00:00.000Z')`,
        pPresale,
        EVENT_XMAS,
      );
      // Single day-of ticket purchased Dec 12
      adapter.storage.sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           buyer_name, buyer_email, quantity, unit_price_cents, fee_cents, amount_paid_cents,
           currency, provider_session_id, provider_payment_id, status, created_at, updated_at)
         VALUES (?, 'chk-2', ?, '2026 Xmas Concert', '2026-12-12T23:00:00.000Z', 'America/New_York',
                 'Bob', 'bob@example.com', 1, 2500, 0, 2500, 'usd', 'cs_2', 'pi_dayof_2', 'paid', '2026-12-12T18:00:00.000Z', '2026-12-12T18:00:00.000Z')`,
        pDayOf,
        EVENT_XMAS,
      );
      // Bundle purchase
      adapter.storage.sql.exec(
        `INSERT INTO ticket_purchases
          (id, checkout_request_id, event_id, event_title, event_starts_at, event_timezone,
           bundle_id, bundle_title, buyer_name, buyer_email, quantity, unit_price_cents, fee_cents,
           amount_paid_cents, currency, provider_session_id, provider_payment_id, status, created_at, updated_at)
         VALUES (?, 'chk-3', ?, '2026 Xmas Concert', '2026-12-12T23:00:00.000Z', 'America/New_York',
                 ?, 'Season Bundle', 'Carol', 'carol@example.com', 1, 3000, 0, 3000, 'usd', 'cs_3', 'pi_bundle_3', 'paid', '2026-11-15T15:00:00.000Z', '2026-11-15T15:00:00.000Z')`,
        pBundle,
        EVENT_XMAS,
        bundleId,
      );
      adapter.storage.sql.exec(
        `INSERT INTO ticket_bundle_allocations (purchase_id, event_id, quantity) VALUES (?, ?, 1), (?, ?, 1)`,
        pBundle,
        EVENT_XMAS,
        pBundle,
        EVENT_SPRING,
      );

      // Record derived ticket entries
      recordDerivedTicketPaidInStore(adapter.storage, {
        amountPaidCents: 4000,
        buyerName: "Alice",
        feeCents: 0,
        isBundle: false,
        label: "2026 Xmas Concert",
        occurredAt: "2026-12-01T15:00:00.000Z",
        purchaseId: pPresale,
      });
      recordDerivedTicketPaidInStore(adapter.storage, {
        amountPaidCents: 2500,
        buyerName: "Bob",
        feeCents: 0,
        isBundle: false,
        label: "2026 Xmas Concert",
        occurredAt: "2026-12-12T18:00:00.000Z",
        purchaseId: pDayOf,
      });
      recordDerivedTicketPaidInStore(adapter.storage, {
        amountPaidCents: 3000,
        buyerName: "Carol",
        feeCents: 0,
        isBundle: true,
        label: "Season Bundle",
        occurredAt: "2026-11-15T15:00:00.000Z",
        purchaseId: pBundle,
      });

      // Record processor fee for single presale ticket (via payment_attempts)
      adapter.storage.sql.exec(
        `INSERT INTO payment_attempts
          (id, payment_type, resource_id, checkout_request_id, provider_session_id,
           provider_payment_id, status, amount_cents, processor_fee_cents, created_at, updated_at)
         VALUES ('pa-1', 'ticket', ?, 'chk-1', 'cs_1', 'pi_presale_1', 'paid', 4000, 146, '2026-12-01T15:00:00.000Z', '2026-12-01T15:00:00.000Z')`,
        pPresale,
      );
      recordDerivedProcessorFeeInStore(adapter.storage, {
        occurredAt: "2026-12-01T15:05:00.000Z",
        processorFeeCents: 146,
        providerPaymentId: "pi_presale_1",
      });

      // Manual expense with check number tagged to Xmas concert
      const categories = listBookkeepingCategoriesFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      const contractCat = categories.find((c) => c.name === "Contract services");
      if (!contractCat) throw new Error("Expected Contract services category");

      createManualLedgerEntryInStore(adapter.storage, actor, {
        account: "bank",
        amountCents: 83_300,
        categoryId: contractCat.id,
        entryDate: "2026-12-12",
        entryKind: "expense",
        eventId: EVENT_XMAS,
        memo: "Xmas concert director",
        payee: "Mark Severance",
        referenceNumber: "1283",
      });

      // Stripe payout transfer (must not affect operating cash flow or total cash)
      recordStripePayoutInStore(adapter.storage, actor, {
        amountCents: 5000,
        entryDate: "2026-12-15",
        memo: "Payout",
        payee: "Stripe payout",
        priorPeriodTransfer: false,
      });

      // 1. Event Financial Report — Even bundle split
      const evenReport = readEventFinancialReportFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { bundleAllocation: "even", eventId: EVENT_XMAS },
      );
      expect(evenReport.totalIncomeCents).toBe(4000 + 2500 + 1500);
      expect(evenReport.totalExpenseCents).toBe(83_300 + 146);
      const ticketRow = evenReport.incomeRows.find((r) => r.categoryName === "Tickets");
      expect(ticketRow?.sublines?.map((s) => [s.channel, s.amountCents])).toEqual([
        ["presale", 4000],
        ["day_of", 2500],
        ["bundle", 1500],
      ]);
      expect(evenReport.expenseItems.some((e) => e.referenceNumber === "1283")).toBe(true);

      // 1b. Event Financial Report — Proportional (2000 vs 1000 => 2/3 of 3000 = 2000)
      const propReport = readEventFinancialReportFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { bundleAllocation: "proportional", eventId: EVENT_XMAS },
      );
      expect(propReport.totalIncomeCents).toBe(4000 + 2500 + 2000);

      // 1c. Event Financial Report — Exclude bundles
      const exclReport = readEventFinancialReportFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { bundleAllocation: "exclude", eventId: EVENT_XMAS },
      );
      expect(exclReport.totalIncomeCents).toBe(4000 + 2500);

      // Events with direct or bundle ledger entries report hasFinancialActivity = true
      const eventsAfter = listBookkeepingEventsFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
      );
      expect(
        eventsAfter.map((e) => ({ hasFinancialActivity: e.hasFinancialActivity, id: e.id })),
      ).toEqual([
        { hasFinancialActivity: true, id: EVENT_XMAS },
        { hasFinancialActivity: true, id: EVENT_SPRING },
      ]);

      // 2. Transaction Detail by Category
      const detail = readTransactionDetailReportFromStore(
        adapter.storage,
        DEFAULT_CONTACT_TEST_ORG_ID,
        { endDate: "2026-12-31", period: "custom", startDate: "2026-12-01" },
      );
      expect(detail.totalIncomeCents).toBe(4000 + 2500);
      expect(detail.totalExpenseCents).toBe(83_300 + 146);
      const contractGroup = detail.groups.find((g) => g.categoryName === "Contract services");
      expect(contractGroup?.rows[0]?.referenceNumber).toBe("1283");
      expect(contractGroup?.rows[0]?.eventTitle).toBe("2026 Xmas Concert");

      // 3. Statement of Cash Flows
      const cashFlow = readCashFlowReportFromStore(adapter.storage, DEFAULT_CONTACT_TEST_ORG_ID, {
        compare: false,
        endDate: "2026-12-31",
        period: "custom",
        startDate: "2026-12-01",
      });
      // Beginning cash on Dec 1 = $10,000 bank opening + $30 Nov 15 bundle in stripe_balance = 1_003_000
      expect(cashFlow.beginningCashCents).toBe(1_003_000);
      expect(cashFlow.operatingIncomeCents).toBe(6500);
      expect(cashFlow.operatingExpensesCents).toBe(83_446);
      expect(cashFlow.operatingNetCashCents).toBe(6500 - 83_446);
      expect(cashFlow.netCashChangeCents).toBe(6500 - 83_446);
      expect(cashFlow.endingCashCents).toBe(1_003_000 + 6500 - 83_446);
    } finally {
      db.close();
    }
  });
});
