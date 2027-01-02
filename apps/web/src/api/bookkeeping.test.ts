import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getBookkeepingDepositDetail,
  getBookkeepingSettings,
  listBookkeepingCategories,
} from "./bookkeeping";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bookkeeping API client", () => {
  it("parses JSON response bodies for settings and categories instead of validating Response objects", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            requestId: "5fec4db8-b9ad-40ab-bcee-0dee97d62021",
            settings: {
              bankAccountName: "Primary checking",
              bankOpeningBalanceCents: 0,
              booksStartDate: "2026-01-01",
              fiscalYearStartMonth: 1,
              form990NThresholdCents: 5_000_000,
              hasCompletedReconciliation: false,
              reviewCadence: "quarterly",
              reviewReminderTaskId: "280d1c3c-02d5-45fb-8910-739094b2fbc4",
              stripeOpeningBalanceCents: 0,
              undepositedOpeningBalanceCents: 0,
              updatedAt: "2026-12-29T20:22:22.622Z",
            },
          }),
          { headers: { "content-type": "application/json" }, status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            categories: [
              {
                archived: false,
                builtIn: true,
                createdAt: "2026-12-29T20:22:22.622Z",
                form990Line: "contributions",
                functionalClass: null,
                id: "cd9ba70e-3759-4fec-8b13-9e201800f80c",
                kind: "income",
                name: "Donations & contributions",
                sortOrder: 10,
                systemKey: "donations",
                updatedAt: "2026-12-29T20:22:22.622Z",
              },
            ],
            requestId: "8ff0ec18-6258-417d-aab7-1bbba9730a9e",
          }),
          { headers: { "content-type": "application/json" }, status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const settings = await getBookkeepingSettings();
    expect(settings.bankAccountName).toBe("Primary checking");
    expect(settings.booksStartDate).toBe("2026-01-01");

    const categories = await listBookkeepingCategories();
    expect(categories).toHaveLength(1);
    expect(categories[0]?.systemKey).toBe("donations");
  });

  it("fetches and parses deposit detail response", async () => {
    const transferGroupId = "00000000-0000-4000-8000-000000000088";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          bankEntry: {
            account: "bank",
            amountCents: 5555,
            categoryId: null,
            categoryName: null,
            createdAt: "2027-01-02T12:00:00.000Z",
            createdBy: "user-1",
            depositCategories: ["Donations & contributions"],
            depositId: transferGroupId,
            depositReceiptCount: 1,
            entryDate: "2027-01-02",
            entryKind: "deposit",
            id: "00000000-0000-4000-8000-000000000089",
            importLineId: null,
            isSplit: false,
            memo: "",
            payee: "Bank deposit",
            priorPeriodTransfer: false,
            reconciliationId: null,
            sourceId: transferGroupId,
            sourceRole: "deposit_in",
            sourceType: "deposit",
            status: "active",
            transferGroupId,
            updatedAt: "2027-01-02T12:00:00.000Z",
            updatedBy: "user-1",
          },
          receipts: [
            {
              account: "undeposited_funds",
              amountCents: 5555,
              categoryId: "00000000-0000-4000-8000-000000000013",
              categoryName: "Donations & contributions",
              createdAt: "2027-01-01T12:00:00.000Z",
              createdBy: "user-1",
              depositId: transferGroupId,
              entryDate: "2027-01-01",
              entryKind: "income",
              id: "00000000-0000-4000-8000-000000000091",
              importLineId: null,
              isSplit: false,
              memo: "Check #12",
              payee: "Alice Donor",
              priorPeriodTransfer: false,
              reconciliationId: null,
              sourceId: "don-1",
              sourceRole: "gross",
              sourceType: "donation",
              status: "active",
              transferGroupId: null,
              updatedAt: "2027-01-01T12:00:00.000Z",
              updatedBy: "user-1",
            },
          ],
          requestId: "8ff0ec18-6258-417d-aab7-1bbba9730a9e",
          sourceEntry: null,
          transferGroupId,
        }),
        { headers: { "content-type": "application/json" }, status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const detail = await getBookkeepingDepositDetail(transferGroupId);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/organization/bookkeeping/deposits/${transferGroupId}`,
      expect.objectContaining({ method: "GET" }),
    );
    expect(detail.bankEntry?.depositReceiptCount).toBe(1);
    expect(detail.receipts).toHaveLength(1);
    expect(detail.receipts[0]?.payee).toBe("Alice Donor");
  });
});
