import type { BookkeepingLedgerEntry } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import {
  applyEntrySign,
  buildRegisterRows,
  entryDateInOrganizationTimeZone,
  normalizePayee,
  routePaymentMethodToAccount,
  splitRemainingCents,
  validateSimpleSplits,
} from "./index";

function makeEntry(
  overrides: Partial<BookkeepingLedgerEntry> & { id: string },
): BookkeepingLedgerEntry {
  return {
    account: "stripe_balance",
    amountCents: 1000,
    categoryId: "00000000-0000-4000-8000-000000000001",
    categoryName: "Ticket sales",
    createdAt: "2026-03-10T15:00:00.000Z",
    createdBy: "system:bookkeeping",
    depositId: null,
    entryDate: "2026-03-10",
    entryKind: "income",
    importLineId: null,
    isSplit: false,
    memo: "",
    payee: "Buyer",
    priorPeriodTransfer: false,
    reconciliationId: null,
    sourceId: overrides.id,
    sourceRole: "gross",
    sourceType: "ticket",
    status: "active",
    transferGroupId: null,
    updatedAt: "2026-03-10T15:00:00.000Z",
    updatedBy: "system:bookkeeping",
    ...overrides,
  };
}

describe("bookkeeping splits, routing, and register grouping", () => {
  it("validates exact split conservation and rejects a 1-cent mismatch", () => {
    const exact = validateSimpleSplits(-10000, [
      { amountCents: 6000, categoryId: "cat-1", memo: "Music" },
      { amountCents: 4000, categoryId: "cat-2", memo: "Venue" },
    ]);
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.signedSplits.map((s) => s.amountCents)).toEqual([-6000, -4000]);
    }

    const offByOne = validateSimpleSplits(-10000, [
      { amountCents: 6000, categoryId: "cat-1" },
      { amountCents: 3999, categoryId: "cat-2" },
    ]);
    expect(offByOne.ok).toBe(false);
    if (!offByOne.ok) {
      expect(offByOne.differenceCents).toBe(1);
    }

    expect(splitRemainingCents(10000, [{ amountCents: 6000 }, { amountCents: 3999 }])).toBe(1);
    expect(applyEntrySign(500, "expense")).toBe(-500);
    expect(applyEntrySign(500, "income")).toBe(500);
    expect(normalizePayee("  Sheet   Music\tPlus ")).toBe("sheet music plus");
  });

  it("routes payment methods to cash accounts and excludes other", () => {
    expect(routePaymentMethodToAccount("stripe")).toBe("stripe_balance");
    expect(routePaymentMethodToAccount("online")).toBe("stripe_balance");
    expect(routePaymentMethodToAccount("fake")).toBe("stripe_balance");
    expect(routePaymentMethodToAccount("bank_transfer")).toBe("bank");
    expect(routePaymentMethodToAccount("check")).toBe("undeposited_funds");
    expect(routePaymentMethodToAccount("cash")).toBe("undeposited_funds");
    expect(routePaymentMethodToAccount("card_offline")).toBe("undeposited_funds");
    expect(routePaymentMethodToAccount("other")).toBeNull();
  });

  it("resolves entry dates in the Organization timezone across midnight and DST", () => {
    // 2026-03-08 04:59 UTC is 2026-03-07 23:59 EST (before spring-forward).
    expect(entryDateInOrganizationTimeZone("2026-03-08T04:59:00.000Z", "America/New_York")).toBe(
      "2026-03-07",
    );
    // 2026-03-08 05:01 UTC is 2026-03-08 00:01 EST.
    expect(entryDateInOrganizationTimeZone("2026-03-08T05:01:00.000Z", "America/New_York")).toBe(
      "2026-03-08",
    );
  });

  it("computes chronological running balances and groups same-day Derived Entries", () => {
    const t1 = makeEntry({ id: "t1", amountCents: 2500, entryDate: "2026-03-10" });
    const t2 = makeEntry({
      id: "t2",
      amountCents: 3500,
      createdAt: "2026-03-10T16:00:00.000Z",
      entryDate: "2026-03-10",
    });
    const m1 = makeEntry({
      id: "m1",
      amountCents: -1000,
      entryDate: "2026-03-11",
      entryKind: "expense",
      sourceId: null,
      sourceRole: null,
      sourceType: "manual",
    });
    const v1 = makeEntry({
      id: "v1",
      amountCents: -9999,
      entryDate: "2026-03-11",
      entryKind: "expense",
      sourceId: null,
      sourceRole: null,
      sourceType: "manual",
      status: "voided",
    });

    const result = buildRegisterRows([t1, t2, m1, v1], "stripe_balance", 1000);
    expect(result.endingBalanceCents).toBe(6000);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]?.rowType).toBe("entry"); // voided entry newest
    expect(result.rows[1]?.rowType).toBe("entry"); // m1
    expect(result.rows[2]?.rowType).toBe("group"); // t1 + t2 grouped
    if (result.rows[2]?.rowType === "group") {
      expect(result.rows[2].count).toBe(2);
      expect(result.rows[2].totalAmountCents).toBe(6000);
      expect(result.rows[2].runningBalanceCents).toBe(7000);
    }
  });
});
