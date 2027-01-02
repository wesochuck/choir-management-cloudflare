import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookkeepingRegisterRow } from "@choir/contracts";

import { renderWithQueryClient } from "../../shared/queryTestUtils";
import { RegisterTab } from "./RegisterTab";

const mockGetDepositDetail = vi.fn();
const mockGetRegister = vi.fn();
const mockListCategories = vi.fn();
const mockListEvents = vi.fn();
const mockCreateEntry = vi.fn();
const mockGetStatus = vi.fn();
const mockListOpenReceipts = vi.fn();
const mockRecordDeposit = vi.fn();
const mockUndoDeposit = vi.fn();
const mockRecordStripePayout = vi.fn();
const mockVoidEntry = vi.fn();
const mockUpdateEntry = vi.fn();

vi.mock("../../api/bookkeeping", () => ({
  createManualBookkeepingEntry: (...args: unknown[]) => mockCreateEntry(...args) as unknown,
  getBookkeepingDepositDetail: (...args: unknown[]) => mockGetDepositDetail(...args) as unknown,
  getBookkeepingRegister: (...args: unknown[]) => mockGetRegister(...args) as unknown,
  getBookkeepingStatus: (...args: unknown[]) => mockGetStatus(...args) as unknown,
  listBookkeepingCategories: (...args: unknown[]) => mockListCategories(...args) as unknown,
  listBookkeepingEvents: (...args: unknown[]) => mockListEvents(...args) as unknown,
  listOpenUndepositedReceipts: (...args: unknown[]) => mockListOpenReceipts(...args) as unknown,
  recordBookkeepingDeposit: (...args: unknown[]) => mockRecordDeposit(...args) as unknown,
  recordBookkeepingStripePayout: (...args: unknown[]) => mockRecordStripePayout(...args) as unknown,
  undoBookkeepingDeposit: (...args: unknown[]) => mockUndoDeposit(...args) as unknown,
  updateBookkeepingEntry: (...args: unknown[]) => mockUpdateEntry(...args) as unknown,
  voidBookkeepingEntry: (...args: unknown[]) => mockVoidEntry(...args) as unknown,
}));

const otherIncomeCategoryId = "00000000-0000-4000-8000-000000000013";

const expenseCategories = [
  {
    archived: false,
    builtIn: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    form990Line: "occupancy",
    functionalClass: "program",
    id: "00000000-0000-4000-8000-000000000011",
    kind: "expense",
    name: "Venue & rehearsal space",
    sortOrder: 10,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    archived: false,
    builtIn: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    form990Line: "other_expenses",
    functionalClass: "program",
    id: "00000000-0000-4000-8000-000000000012",
    kind: "expense",
    name: "Music & licensing",
    sortOrder: 20,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    archived: false,
    builtIn: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    form990Line: "other_revenue",
    functionalClass: null,
    id: otherIncomeCategoryId,
    kind: "income",
    name: "Interest & other",
    sortOrder: 10,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("RegisterTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListCategories.mockResolvedValue(expenseCategories);
    mockListEvents.mockResolvedValue([]);
    mockGetStatus.mockResolvedValue({
      bankBalanceCents: 12500,
      expectedStripeBalanceCents: 4825,
      openReceiptCount: 1,
      reconciledThroughDate: "2026-02-28",
      staleReceiptCount: 1,
      staleReceiptTotalCents: 3500,
      undepositedFundsBalanceCents: 3500,
      unmatchedImportLineCount: 2,
    });
    mockListOpenReceipts.mockResolvedValue({
      openingBalanceCents: 0,
      receipts: [
        {
          ageDays: 72,
          amountCents: 3500,
          entryDate: "2026-01-02",
          id: "00000000-0000-4000-8000-000000000091",
          isStaleOver60Days: true,
          memo: "Check #104",
          payee: "Clara Donor",
          sourceId: "don-check-1",
          sourceRole: "gross",
          sourceType: "donation",
        },
      ],
      requestId: "req-open",
      totalOpenCents: 3500,
    });
    mockRecordDeposit.mockResolvedValue({
      bankEntry: {},
      requestId: "req-dep",
      sourceEntry: {},
      transferGroupId: "00000000-0000-4000-8000-000000000099",
    });
    mockUndoDeposit.mockResolvedValue({
      requestId: "req-undo",
      restoredReceiptIds: ["00000000-0000-4000-8000-000000000091"],
      transferGroupId: "00000000-0000-4000-8000-000000000088",
      voidedEntryIds: [],
    });
    mockRecordStripePayout.mockResolvedValue({
      bankEntry: {},
      requestId: "req-pay",
      sourceEntry: {},
      transferGroupId: "00000000-0000-4000-8000-000000000077",
    });
    mockGetRegister.mockResolvedValue({
      account: "bank",
      endingBalanceCents: 12500,
      openingBalanceCents: 10000,
      reconciledThroughDate: "2026-02-28",
      requestId: "req-1",
      rows: [
        {
          account: "bank",
          count: 2,
          entries: [
            {
              account: "bank",
              amountCents: 1500,
              categoryId: otherIncomeCategoryId,
              categoryName: "Donations & contributions",
              createdAt: "2026-03-10T12:00:00.000Z",
              createdBy: "system:bookkeeping",
              depositId: null,
              entryDate: "2026-03-10",
              entryKind: "income",
              id: "00000000-0000-4000-8000-000000000021",
              importLineId: null,
              isSplit: false,
              memo: "Bank transfer gift",
              payee: "Alice",
              priorPeriodTransfer: false,
              reconciliationId: null,
              sourceId: "don-1",
              sourceRole: "gross",
              sourceType: "donation",
              status: "active",
              transferGroupId: null,
              updatedAt: "2026-03-10T12:00:00.000Z",
              updatedBy: "system:bookkeeping",
            },
            {
              account: "bank",
              amountCents: 1000,
              categoryId: otherIncomeCategoryId,
              categoryName: "Donations & contributions",
              createdAt: "2026-03-10T13:00:00.000Z",
              createdBy: "system:bookkeeping",
              depositId: null,
              entryDate: "2026-03-10",
              entryKind: "income",
              id: "00000000-0000-4000-8000-000000000022",
              importLineId: null,
              isSplit: false,
              memo: "Second transfer gift",
              payee: "Bob",
              priorPeriodTransfer: false,
              reconciliationId: null,
              sourceId: "don-2",
              sourceRole: "gross",
              sourceType: "donation",
              status: "active",
              transferGroupId: null,
              updatedAt: "2026-03-10T13:00:00.000Z",
              updatedBy: "system:bookkeeping",
            },
          ],
          entryDate: "2026-03-10",
          id: "group:2026-03-10|donation|bank",
          label: "2 donations",
          rowType: "group",
          runningBalanceCents: 12500,
          sourceType: "donation",
          totalAmountCents: 2500,
        },
      ],
    });
  });

  it("renders grouped derived rows, expands individual entries, and shows reconciled-through status", async () => {
    renderWithQueryClient(<RegisterTab />);

    expect(await screen.findByText(/Reconciled through 2026-02-28/)).toBeInTheDocument();
    const expandButton = screen.getByRole("button", { name: /Show 2 donations/i });
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();

    fireEvent.click(expandButton);
    expect(await screen.findByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("validates inline splits with live Remaining indicator", async () => {
    renderWithQueryClient(<RegisterTab />);
    await screen.findByText(/Reconciled through 2026-02-28/);

    fireEvent.click(screen.getByRole("button", { name: "Add expense" }));
    const amountInput = await screen.findByLabelText("Amount ($)");
    fireEvent.change(amountInput, { target: { value: "100.00" } });
    fireEvent.click(screen.getByRole("button", { name: "Split" }));

    const line1Amount = screen.getByLabelText("Split line 1 amount");
    const line2Amount = screen.getByLabelText("Split line 2 amount");
    fireEvent.change(line1Amount, { target: { value: "60.00" } });
    fireEvent.change(line2Amount, { target: { value: "39.99" } });

    expect(screen.getByText("Remaining: $0.01")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save entry" })).toBeDisabled();

    fireEvent.change(line2Amount, { target: { value: "40.00" } });
    expect(screen.getByText("Remaining: $0.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save entry" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Payee"), { target: { value: "Sheet Music Plus" } });
    expect(screen.getByRole("button", { name: "Save entry" })).toBeEnabled();
  });

  it("shows the donor-check nudge when opening Add other income", async () => {
    renderWithQueryClient(<RegisterTab />);
    await screen.findByText(/Reconciled through 2026-02-28/);

    fireEvent.click(screen.getByRole("button", { name: "Add other income" }));
    expect(await screen.findByText(/Recording a donation\?/)).toBeInTheDocument();
  });

  it("renders account cards with balances and attention notices", async () => {
    renderWithQueryClient(<RegisterTab />);
    const notice = await screen.findByLabelText("Bookkeeping attention notices");
    expect(notice).toHaveTextContent("Unmatched import lines: 2");
    expect(notice).toHaveTextContent("older than 60 days");

    const accounts = screen.getByRole("tablist", { name: "Money accounts" });
    expect(accounts).toHaveTextContent("Reconciled through 2026-02-28");
    expect(accounts).toHaveTextContent("$48.25");
  });

  it("opens Record deposit dialog, selects receipt, and records deposit", async () => {
    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /Checks & cash to deposit/i }));

    fireEvent.click(screen.getByRole("button", { name: "Record deposit" }));
    const dialog = await screen.findByRole("dialog", { name: "Record deposit" });
    expect(within(dialog).getByText("Clara Donor")).toBeInTheDocument();
    const checkbox = within(dialog).getByRole("checkbox", { name: /Clara Donor/i });
    fireEvent.click(checkbox);
    expect(within(dialog).getByText(/1 selected/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Record deposit" }));

    await waitFor(() => {
      expect(mockRecordDeposit).toHaveBeenCalledWith(
        expect.objectContaining({
          priorPeriodDeposit: false,
          receiptIds: ["00000000-0000-4000-8000-000000000091"],
        }),
      );
    });
  });

  it("hides bank rows while the Stripe register loads", async () => {
    renderWithQueryClient(<RegisterTab />);
    await screen.findByRole("button", { name: /Show 2 donations/i });
    mockGetRegister.mockImplementationOnce(() => Promise.withResolvers<unknown>().promise);
    fireEvent.click(screen.getByRole("tab", { name: /Stripe Balance/i }));
    expect(screen.queryByRole("button", { name: /Show 2 donations/i })).toBeNull();
  });
  it("offers retry when open receipts fail", async () => {
    mockListOpenReceipts.mockRejectedValueOnce(new Error("offline"));
    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /cash to deposit/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry open receipts" }));
    await waitFor(() => {
      expect(mockListOpenReceipts).toHaveBeenCalledTimes(2);
    });
  });
  it("opens Stripe payout dialog showing expected balance and submits transfer", async () => {
    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /Stripe Balance/i }));

    fireEvent.click(screen.getByRole("button", { name: "Stripe payout to bank" }));
    const dialog = await screen.findByRole("dialog", { name: "Stripe payout to bank" });
    expect(within(dialog).getByText(/Available to transfer:/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Amount ($)"), { target: { value: "48.25" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Prior-period payout/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Record payout" }));

    await waitFor(() => {
      expect(mockRecordStripePayout).toHaveBeenCalledWith(
        expect.objectContaining({
          amountCents: 4825,
          priorPeriodTransfer: true,
        }),
      );
    });
  });

  it("shows deposit details modal with included receipts and confirms Undo deposit", async () => {
    const transferGroupId = "00000000-0000-4000-8000-000000000088";
    const bankDepositEntry = {
      account: "bank" as const,
      amountCents: 3500,
      categoryId: null,
      categoryName: null,
      createdAt: "2026-03-10T12:00:00.000Z",
      createdBy: "user-1",
      depositCategories: ["Donations & contributions"],
      depositId: transferGroupId,
      depositReceiptCount: 2,
      entryDate: "2026-03-10",
      entryKind: "deposit" as const,
      id: "00000000-0000-4000-8000-000000000089",
      importLineId: null,
      isSplit: false,
      memo: "",
      payee: "Bank deposit",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: transferGroupId,
      sourceRole: "deposit_in" as const,
      sourceType: "deposit" as const,
      status: "active" as const,
      transferGroupId,
      updatedAt: "2026-03-10T12:00:00.000Z",
      updatedBy: "user-1",
    };
    const receiptOne = {
      account: "undeposited_funds" as const,
      amountCents: 2000,
      categoryId: otherIncomeCategoryId,
      categoryName: "Donations & contributions",
      createdAt: "2026-03-01T12:00:00.000Z",
      createdBy: "user-1",
      depositId: transferGroupId,
      entryDate: "2026-03-01",
      entryKind: "income" as const,
      id: "00000000-0000-4000-8000-000000000071",
      importLineId: null,
      isSplit: false,
      memo: "Check #11",
      payee: "Alice Donor",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: "don-1",
      sourceRole: "gross" as const,
      sourceType: "donation" as const,
      status: "active" as const,
      transferGroupId: null,
      updatedAt: "2026-03-01T12:00:00.000Z",
      updatedBy: "user-1",
    };
    const receiptTwo = {
      ...receiptOne,
      amountCents: 1500,
      entryDate: "2026-03-02",
      id: "00000000-0000-4000-8000-000000000072",
      memo: "Cash gift",
      payee: "Bob Donor",
      sourceId: "don-2",
    };

    mockGetRegister.mockResolvedValueOnce({
      account: "bank",
      endingBalanceCents: 3500,
      openingBalanceCents: 0,
      reconciledThroughDate: null,
      requestId: "req-dep-row",
      rows: [
        {
          entry: bankDepositEntry,
          id: "entry-dep-1",
          rowType: "entry",
          runningBalanceCents: 3500,
        },
      ],
    });
    mockGetDepositDetail.mockResolvedValue({
      bankEntry: bankDepositEntry,
      receipts: [receiptOne, receiptTwo],
      requestId: "req-dep-detail",
      sourceEntry: null,
      transferGroupId,
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("2 receipts · Donations & contributions")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo deposit" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "Bank deposit" });
    expect(await within(dialog).findByText("Included receipts (2)")).toBeInTheDocument();
    expect(within(dialog).getByText("Alice Donor")).toBeInTheDocument();
    expect(within(dialog).getByText("Bob Donor")).toBeInTheDocument();
    expect(within(dialog).getByText("Total $35.00")).toBeInTheDocument();

    // Drill into receipt editor and return to deposit modal via breadcrumb.
    const editButtons = within(dialog).getAllByRole("button", { name: "Edit" });
    const firstEditButton = editButtons[0];
    if (!firstEditButton) throw new Error("Expected Edit button for included receipt");
    fireEvent.click(firstEditButton);
    const receiptDialog = await screen.findByRole("dialog", { name: "Edit entry" });
    expect(
      within(receiptDialog).getByText(/This receipt is included in a bank deposit/i),
    ).toBeInTheDocument();
    fireEvent.click(
      within(receiptDialog).getByRole("button", { name: /Back to Bank deposit \(\$35\.00\)/i }),
    );

    const reopenedDialog = await screen.findByRole("dialog", { name: "Bank deposit" });
    fireEvent.click(within(reopenedDialog).getByRole("button", { name: "Undo deposit" }));
    expect(within(reopenedDialog).getByText(/Undo this \$35\.00 deposit\?/i)).toBeInTheDocument();
    fireEvent.click(within(reopenedDialog).getByRole("button", { name: "Confirm undo" }));
    await waitFor(() => {
      expect(mockUndoDeposit).toHaveBeenCalledWith(transferGroupId);
    });

    fireEvent.click(screen.getByRole("tab", { name: /Checks & cash to deposit/i }));
    expect(await screen.findByText("Clara Donor")).toBeInTheDocument();
    expect(screen.getByText("72 days old")).toBeInTheDocument();
  });

  it("jumps from Deposit details modal to Checks & cash filtered to that deposit", async () => {
    const transferGroupId = "00000000-0000-4000-8000-000000000088";
    const bankDepositEntry = {
      account: "bank" as const,
      amountCents: 3500,
      categoryId: null,
      categoryName: null,
      createdAt: "2026-03-10T12:00:00.000Z",
      createdBy: "user-1",
      depositCategories: ["Donations & contributions"],
      depositId: transferGroupId,
      depositReceiptCount: 1,
      entryDate: "2026-03-10",
      entryKind: "deposit" as const,
      id: "00000000-0000-4000-8000-000000000089",
      importLineId: null,
      isSplit: false,
      memo: "",
      payee: "Bank deposit",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: transferGroupId,
      sourceRole: "deposit_in" as const,
      sourceType: "deposit" as const,
      status: "active" as const,
      transferGroupId,
      updatedAt: "2026-03-10T12:00:00.000Z",
      updatedBy: "user-1",
    };
    const includedReceipt = {
      account: "undeposited_funds" as const,
      amountCents: 3500,
      categoryId: otherIncomeCategoryId,
      categoryName: "Donations & contributions",
      createdAt: "2026-03-01T12:00:00.000Z",
      createdBy: "user-1",
      depositId: transferGroupId,
      entryDate: "2026-03-01",
      entryKind: "income" as const,
      id: "00000000-0000-4000-8000-000000000071",
      importLineId: null,
      isSplit: false,
      memo: "Check #11",
      payee: "Included Donor",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: "don-1",
      sourceRole: "gross" as const,
      sourceType: "donation" as const,
      status: "active" as const,
      transferGroupId: null,
      updatedAt: "2026-03-01T12:00:00.000Z",
      updatedBy: "user-1",
    };
    const otherReceipt = {
      ...includedReceipt,
      depositId: "00000000-0000-4000-8000-000000000099",
      id: "00000000-0000-4000-8000-000000000072",
      payee: "Unrelated Donor",
    };

    mockGetRegister.mockImplementation((params: { account: string }) => {
      if (params.account === "bank") {
        return Promise.resolve({
          account: "bank",
          endingBalanceCents: 3500,
          openingBalanceCents: 0,
          reconciledThroughDate: null,
          requestId: "req-bank",
          rows: [
            {
              entry: bankDepositEntry,
              id: bankDepositEntry.id,
              rowType: "entry",
              runningBalanceCents: 3500,
            },
          ],
        });
      }
      return Promise.resolve({
        account: "undeposited_funds",
        endingBalanceCents: 0,
        openingBalanceCents: 0,
        reconciledThroughDate: null,
        requestId: "req-uf",
        rows: [
          {
            entry: {
              ...bankDepositEntry,
              account: "undeposited_funds",
              amountCents: -3500,
              id: "00000000-0000-4000-8000-000000000090",
              sourceRole: "deposit_out",
            },
            id: "row-dep-out",
            rowType: "entry",
            runningBalanceCents: 0,
          },
          { entry: includedReceipt, id: "row-inc", rowType: "entry", runningBalanceCents: 3500 },
          { entry: otherReceipt, id: "row-other", rowType: "entry", runningBalanceCents: 7000 },
        ],
      });
    });
    mockGetDepositDetail.mockResolvedValue({
      bankEntry: bankDepositEntry,
      receipts: [includedReceipt],
      requestId: "req-dep-detail",
      sourceEntry: null,
      transferGroupId,
    });

    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "Bank deposit" });
    fireEvent.click(await within(dialog).findByRole("button", { name: /View in Checks & cash/i }));

    expect(await screen.findByText(/Showing/i)).toBeInTheDocument();
    expect(await screen.findByText("Included Donor")).toBeInTheDocument();
    expect(screen.queryByText("Unrelated Donor")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to Bank" }));
    expect(await screen.findByRole("heading", { name: "Bank" })).toBeInTheDocument();
  });

  it("shows prior-period notice, hides Undo when reconciled, and offers Retry on load error", async () => {
    const priorEntry = {
      account: "bank" as const,
      amountCents: 12000,
      categoryId: null,
      categoryName: null,
      createdAt: "2026-01-10T12:00:00.000Z",
      createdBy: "user-1",
      depositCategories: [],
      depositId: "00000000-0000-4000-8000-000000000101",
      depositReceiptCount: 0,
      entryDate: "2026-01-10",
      entryKind: "deposit" as const,
      id: "00000000-0000-4000-8000-000000000102",
      importLineId: null,
      isSplit: false,
      memo: "",
      payee: "Prior-period cash deposit",
      priorPeriodTransfer: true,
      reconciliationId: "recon-1",
      sourceId: "00000000-0000-4000-8000-000000000101",
      sourceRole: "deposit_in" as const,
      sourceType: "deposit" as const,
      status: "active" as const,
      transferGroupId: "00000000-0000-4000-8000-000000000101",
      updatedAt: "2026-01-10T12:00:00.000Z",
      updatedBy: "user-1",
    };
    const errorEntry = {
      ...priorEntry,
      depositId: "00000000-0000-4000-8000-000000000103",
      depositReceiptCount: 1,
      id: "00000000-0000-4000-8000-000000000104",
      payee: "Retry deposit",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: "00000000-0000-4000-8000-000000000103",
      transferGroupId: "00000000-0000-4000-8000-000000000103",
    };

    mockGetRegister.mockResolvedValue({
      account: "bank",
      endingBalanceCents: 24000,
      openingBalanceCents: 0,
      reconciledThroughDate: null,
      requestId: "req-edge-deps",
      rows: [
        { entry: priorEntry, id: priorEntry.id, rowType: "entry", runningBalanceCents: 12000 },
        { entry: errorEntry, id: errorEntry.id, rowType: "entry", runningBalanceCents: 24000 },
      ],
    });
    mockGetDepositDetail.mockRejectedValueOnce(new Error("Temporary error")).mockResolvedValueOnce({
      bankEntry: errorEntry,
      receipts: [],
      requestId: "req-retry-ok",
      sourceEntry: null,
      transferGroupId: errorEntry.transferGroupId,
    });

    renderWithQueryClient(<RegisterTab />);
    expect(
      await screen.findByText("Prior-period deposit · no linked receipts"),
    ).toBeInTheDocument();

    const detailsButtons = screen.getAllByRole("button", { name: "Details" });
    const priorDetailsButton = detailsButtons[0];
    const retryDetailsButton = detailsButtons[1];
    if (!priorDetailsButton || !retryDetailsButton) {
      throw new Error("Expected Details buttons for both deposit rows");
    }
    fireEvent.click(priorDetailsButton);
    const priorDialog = await screen.findByRole("dialog", { name: "Prior-period cash deposit" });
    expect(
      within(priorDialog).getByText(/This deposit covers checks or cash received before/i),
    ).toBeInTheDocument();
    expect(
      within(priorDialog).queryByRole("button", { name: "Undo deposit" }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(priorDialog).getByRole("button", { name: "Cancel" }));

    fireEvent.click(retryDetailsButton);
    const retryDialog = await screen.findByRole("dialog", { name: "Retry deposit" });
    expect(
      await within(retryDialog).findByText("Unable to load included receipts for this deposit."),
    ).toBeInTheDocument();
    fireEvent.click(within(retryDialog).getByRole("button", { name: "Retry" }));
    expect(
      await within(retryDialog).findByText(
        "No individual receipt lines are linked to this deposit.",
      ),
    ).toBeInTheDocument();
  });

  it("suggests existing payees in the Received from input datalist", async () => {
    renderWithQueryClient(<RegisterTab />);
    await screen.findByText("Show 2 donations");
    fireEvent.click(screen.getByRole("button", { name: "Add other income" }));

    const input = await screen.findByLabelText("Received from (optional)");
    expect(input).toHaveAttribute("list", "bookkeeping-payee-suggestions");
    const datalist = document.getElementById("bookkeeping-payee-suggestions");
    expect(datalist).not.toBeNull();
    const values = Array.from(datalist?.querySelectorAll("option") ?? []).map((opt) =>
      opt.getAttribute("value"),
    );
    expect(values).toEqual(["Alice", "Bob"]);
  });

  it("does not duplicate open receipts in the ledger table and lets users edit them directly", async () => {
    const openReceiptEntry = {
      account: "undeposited_funds",
      amountCents: 3500,
      categoryId: otherIncomeCategoryId,
      categoryName: "Donations & contributions",
      createdAt: "2026-01-02T12:00:00.000Z",
      createdBy: "user-1",
      depositId: null,
      entryDate: "2026-01-02",
      entryKind: "income",
      id: "00000000-0000-4000-8000-000000000091",
      importLineId: null,
      isSplit: false,
      memo: "Check #104",
      payee: "Clara Donor",
      priorPeriodTransfer: false,
      reconciliationId: null,
      sourceId: "don-check-1",
      sourceRole: "gross",
      sourceType: "donation",
      status: "active",
      transferGroupId: null,
      updatedAt: "2026-01-02T12:00:00.000Z",
      updatedBy: "user-1",
    };

    mockGetRegister.mockImplementation((params: { account: string }) => {
      if (params.account === "undeposited_funds") {
        return Promise.resolve({
          account: "undeposited_funds",
          endingBalanceCents: 3500,
          openingBalanceCents: 0,
          reconciledThroughDate: null,
          requestId: "req-uf-only",
          rows: [
            {
              entry: openReceiptEntry,
              id: "row-open-1",
              rowType: "entry",
              runningBalanceCents: 3500,
            },
          ],
        });
      }
      return Promise.resolve({
        account: params.account,
        endingBalanceCents: 0,
        openingBalanceCents: 0,
        reconciledThroughDate: null,
        requestId: "req-other",
        rows: [],
      });
    });

    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /Checks & cash to deposit/i }));

    expect(await screen.findByText("Open receipts waiting for deposit (1)")).toBeInTheDocument();
    expect(screen.getAllByText("Clara Donor")).toHaveLength(1);
    expect(screen.queryByText("Deposit & transfer history")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("dialog", { name: "Edit entry" })).toBeInTheDocument();
  });

  it("shows Deposit & transfer history heading when non-open ledger rows exist alongside open receipts", async () => {
    mockGetRegister.mockImplementation((params: { account: string }) => {
      if (params.account === "undeposited_funds") {
        return Promise.resolve({
          account: "undeposited_funds",
          endingBalanceCents: 3500,
          openingBalanceCents: 0,
          reconciledThroughDate: null,
          requestId: "req-uf-mixed",
          rows: [
            {
              entry: {
                account: "undeposited_funds",
                amountCents: 3500,
                categoryId: otherIncomeCategoryId,
                categoryName: "Donations & contributions",
                createdAt: "2026-01-02T12:00:00.000Z",
                createdBy: "user-1",
                depositId: null,
                entryDate: "2026-01-02",
                entryKind: "income",
                id: "00000000-0000-4000-8000-000000000091",
                importLineId: null,
                isSplit: false,
                memo: "Check #104",
                payee: "Clara Donor",
                priorPeriodTransfer: false,
                reconciliationId: null,
                sourceId: "don-check-1",
                sourceRole: "gross",
                sourceType: "donation",
                status: "active",
                transferGroupId: null,
                updatedAt: "2026-01-02T12:00:00.000Z",
                updatedBy: "user-1",
              },
              id: "row-open-1",
              rowType: "entry",
              runningBalanceCents: 3500,
            },
            {
              entry: {
                account: "undeposited_funds",
                amountCents: -2000,
                categoryId: null,
                categoryName: null,
                createdAt: "2026-01-10T12:00:00.000Z",
                createdBy: "user-1",
                depositId: "dep-1",
                entryDate: "2026-01-10",
                entryKind: "deposit",
                id: "00000000-0000-4000-8000-000000000092",
                importLineId: null,
                isSplit: false,
                memo: "Bank run",
                payee: "Bank deposit",
                priorPeriodTransfer: false,
                reconciliationId: null,
                sourceId: "dep-1",
                sourceRole: "deposit_out",
                sourceType: "deposit",
                status: "active",
                transferGroupId: "dep-1",
                updatedAt: "2026-01-10T12:00:00.000Z",
                updatedBy: "user-1",
              },
              id: "row-dep-1",
              rowType: "entry",
              runningBalanceCents: 1500,
            },
          ],
        });
      }
      return Promise.resolve({
        account: params.account,
        endingBalanceCents: 0,
        openingBalanceCents: 0,
        reconciledThroughDate: null,
        requestId: "req-other",
        rows: [],
      });
    });

    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /Checks & cash to deposit/i }));

    expect(await screen.findByText("Open receipts waiting for deposit (1)")).toBeInTheDocument();
    expect(screen.getAllByText("Clara Donor")).toHaveLength(1);
    expect(await screen.findByText("Deposit & transfer history")).toBeInTheDocument();
    expect(screen.getByText("Bank deposit")).toBeInTheDocument();
  });

  it("allows searching and assigning a manual expense to a concert series in EntryDrawer", async () => {
    const seriesId = "00000000-0000-4000-8000-000000000701";
    const eventId = "00000000-0000-4000-8000-000000000702";
    mockListEvents.mockResolvedValue([
      {
        id: eventId,
        seriesId,
        seriesName: "2026 Christmas Concert",
        startsAt: "2026-12-13T20:00:00.000Z",
        title: "2026 Christmas Concert — Sunday",
      },
      {
        id: "00000000-0000-4000-8000-000000000703",
        seriesId: null,
        seriesName: null,
        startsAt: "2025-05-10T20:00:00.000Z",
        title: "Ham & Eggs 2025 Saturday",
      },
    ]);
    mockCreateEntry.mockResolvedValue({ id: "entry-new" });

    renderWithQueryClient(<RegisterTab />);
    await screen.findByText("Show 2 donations");
    fireEvent.click(screen.getByRole("button", { name: "Add expense" }));

    fireEvent.change(await screen.findByLabelText("Amount ($)"), {
      target: { value: "321.15" },
    });
    expect(screen.getByRole("button", { name: "Save entry" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Payee"), {
      target: { value: "North End Press" },
    });
    expect(screen.getByRole("button", { name: "Save entry" })).toBeEnabled();
    const assignmentInput = await screen.findByLabelText("Concert series / Event (optional)");
    fireEvent.focus(assignmentInput);
    fireEvent.change(assignmentInput, { target: { value: "christmas" } });

    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).queryByText("Ham & Eggs 2025 Saturday")).toBeNull();
    fireEvent.click(
      within(listbox).getByRole("option", { name: /2026 Christmas Concert Series/i }),
    );
    expect(assignmentInput).toHaveValue("2026 Christmas Concert");

    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));

    await waitFor(() => {
      expect(mockCreateEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          amountCents: 32115,
          eventId: null,
          seriesId,
        }),
      );
    });
  });

  it("paginates register rows using the shared data-table pagination controls", async () => {
    const manyRows: BookkeepingRegisterRow[] = Array.from({ length: 30 }, (_, index) => {
      const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
      const payee = `Payee ${String(index + 1)}`;
      return {
        entry: {
          account: "bank",
          amountCents: -1000,
          categoryId: null,
          categoryName: "Supplies",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdBy: "user-1",
          depositId: null,
          entryDate: "2026-12-01",
          entryKind: "expense",
          eventId: null,
          eventTitle: null,
          id,
          importLineId: null,
          isSplit: false,
          memo: "",
          normalizedPayee: payee.toLowerCase(),
          payee,
          priorPeriodTransfer: false,
          providerPayoutId: null,
          reconciliationId: null,
          referenceNumber: "",
          seriesId: null,
          seriesName: null,
          sourceId: null,
          sourceRole: null,
          sourceType: "manual",
          status: "active",
          transferGroupId: null,
          updatedAt: "2026-12-01T00:00:00.000Z",
          updatedBy: "user-1",
        },
        id,
        rowType: "entry",
        runningBalanceCents: (30 - index) * -1000,
      };
    });

    mockGetRegister.mockResolvedValue({
      account: "bank",
      endingBalanceCents: -30_000,
      openingBalanceCents: 0,
      reconciledThroughDate: null,
      requestId: "req-page",
      rows: manyRows,
    });

    renderWithQueryClient(<RegisterTab />);

    expect(await screen.findByText("Payee 1")).toBeInTheDocument();
    expect(screen.queryByText("Payee 26")).not.toBeInTheDocument();
    expect(screen.getByText("1–25 of 30 items")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Payee 26")).toBeInTheDocument();
    expect(screen.queryByText("Payee 1")).not.toBeInTheDocument();
    expect(screen.getByText("26–30 of 30 items")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Items per page"), { target: { value: "10" } });
    expect(await screen.findByText("1–10 of 30 items")).toBeInTheDocument();
    expect(screen.getByText("Payee 1")).toBeInTheDocument();
    expect(screen.queryByText("Payee 11")).not.toBeInTheDocument();

    // Searching filters the already-loaded rows instantaneously without extra API requests.
    const callsBeforeSearch = mockGetRegister.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Search register"), { target: { value: "Payee 27" } });
    expect(screen.getByText("Payee 27")).toBeInTheDocument();
    expect(screen.queryByText("Payee 1")).not.toBeInTheDocument();
    expect(mockGetRegister.mock.calls.length).toBe(callsBeforeSearch);
  });

  it("displays creator and last-updated metadata when editing an entry", async () => {
    const id = "00000000-0000-4000-8000-000000000999";
    mockGetRegister.mockResolvedValue({
      account: "bank",
      endingBalanceCents: -5000,
      openingBalanceCents: 0,
      reconciledThroughDate: null,
      requestId: "req-meta",
      rows: [
        {
          entry: {
            account: "bank",
            amountCents: -5000,
            categoryId: null,
            categoryName: "Supplies",
            createdAt: "2026-12-10T15:30:00.000Z",
            createdBy: "user-alice",
            createdByName: "Alice Treasurer",
            depositId: null,
            entryDate: "2026-12-10",
            entryKind: "expense",
            eventId: null,
            eventTitle: null,
            id,
            importLineId: null,
            isSplit: false,
            memo: "Folders",
            normalizedPayee: "music shop",
            payee: "Music Shop",
            priorPeriodTransfer: false,
            providerPayoutId: null,
            reconciliationId: null,
            referenceNumber: "",
            seriesId: null,
            seriesName: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-12T18:45:00.000Z",
            updatedBy: "user-bob",
            updatedByName: "Bob Admin",
          },
          id,
          rowType: "entry",
          runningBalanceCents: -5000,
        },
      ],
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("Music Shop")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Music Shop"));

    const details = await screen.findByLabelText("Entry details");
    expect(within(details).getByText("Created")).toBeInTheDocument();
    expect(within(details).getByText(/Alice Treasurer/)).toBeInTheDocument();
    expect(within(details).getByText("Last updated")).toBeInTheDocument();
    expect(within(details).getByText(/Bob Admin/)).toBeInTheDocument();
  });

  it("lets the user enter an optional void reason when voiding an entry", async () => {
    const id = "00000000-0000-4000-8000-000000000902";
    mockVoidEntry.mockReset();
    mockVoidEntry.mockResolvedValueOnce({
      account: "bank",
      amountCents: -5000,
      categoryId: "00000000-0000-4000-8000-000000000010",
      categoryName: "Supplies",
      createdAt: "2026-12-10T15:30:00.000Z",
      createdBy: "user-alice",
      depositId: null,
      entryDate: "2026-12-10",
      entryKind: "expense",
      eventId: null,
      eventTitle: null,
      id,
      importLineId: null,
      isSplit: false,
      memo: "Folders",
      payee: "Voidable Shop",
      priorPeriodTransfer: false,
      reconciliationId: null,
      referenceNumber: "",
      seriesId: null,
      seriesName: null,
      sourceId: null,
      sourceRole: null,
      sourceType: "manual",
      status: "voided",
      transferGroupId: null,
      updatedAt: "2026-12-12T18:45:00.000Z",
      updatedBy: "user-bob",
      voidReason: "Duplicate entry",
    });
    mockGetRegister.mockResolvedValueOnce({
      account: "bank",
      endingBalanceCents: -5000,
      hasMore: false,
      nextCursor: null,
      openingBalanceCents: 0,
      periodEndDate: "2026-12-31",
      periodStartDate: "2026-01-01",
      reconciledThroughDate: null,
      requestId: "req-void",
      rows: [
        {
          entry: {
            account: "bank",
            amountCents: -5000,
            categoryId: "00000000-0000-4000-8000-000000000010",
            categoryName: "Supplies",
            createdAt: "2026-12-10T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-10",
            entryKind: "expense",
            eventId: null,
            eventTitle: null,
            id,
            importLineId: null,
            isSplit: false,
            memo: "Folders",
            payee: "Voidable Shop",
            priorPeriodTransfer: false,
            reconciliationId: null,
            referenceNumber: "",
            seriesId: null,
            seriesName: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-12T18:45:00.000Z",
            updatedBy: "user-bob",
          },
          id,
          rowType: "entry",
          runningBalanceCents: -5000,
        },
      ],
    });

    mockGetStatus.mockResolvedValueOnce({
      bankBalanceCents: -5000,
      expectedStripeBalanceCents: 0,
      openReceiptCount: 0,
      reconciledThroughDate: null,
      staleReceiptCount: 0,
      staleReceiptTotalCents: 0,
      undepositedFundsBalanceCents: 0,
      unmatchedImportLineCount: 0,
    });
    mockGetStatus.mockResolvedValueOnce({
      bankBalanceCents: 0,
      expectedStripeBalanceCents: 0,
      openReceiptCount: 0,
      reconciledThroughDate: null,
      staleReceiptCount: 0,
      staleReceiptTotalCents: 0,
      undepositedFundsBalanceCents: 0,
      unmatchedImportLineCount: 0,
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("Voidable Shop")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Bank\b/i })).toHaveTextContent("-$50.00");
    fireEvent.click(screen.getByText("Voidable Shop"));
    fireEvent.click(await screen.findByRole("button", { name: "Void entry" }));

    const reasonInput = await screen.findByLabelText("Reason for void (optional)");
    fireEvent.change(reasonInput, { target: { value: "Duplicate entry" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm void" }));

    await waitFor(() => {
      expect(mockVoidEntry).toHaveBeenCalledWith(id, "Duplicate entry");
    });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Bank\b/i })).toHaveTextContent("$0.00");
    });
  });

  it("paginates and opens edit drawer when clicking an open receipt row in Checks & cash to deposit", async () => {
    const receipts = Array.from({ length: 12 }, (_, index) => {
      const id = `00000000-0000-4000-8000-${String(index + 101).padStart(12, "0")}`;
      return {
        ageDays: 10 + index,
        amountCents: 1500,
        categoryName: "Donations & contributions",
        entryDate: "2026-12-01",
        id,
        isStaleOver60Days: false,
        memo: `Check #${String(index + 1)}`,
        payee: `Receipt Donor ${String(index + 1)}`,
        sourceType: "donation" as const,
      };
    });

    const rows: BookkeepingRegisterRow[] = receipts.map((receipt, index) => ({
      entry: {
        account: "undeposited_funds",
        amountCents: receipt.amountCents,
        categoryId: null,
        categoryName: receipt.categoryName,
        createdAt: "2026-12-01T00:00:00.000Z",
        createdBy: "user-1",
        depositId: null,
        entryDate: receipt.entryDate,
        entryKind: "income",
        eventId: null,
        eventTitle: null,
        id: receipt.id,
        importLineId: null,
        isSplit: false,
        memo: receipt.memo,
        normalizedPayee: receipt.payee.toLowerCase(),
        payee: receipt.payee,
        priorPeriodTransfer: false,
        providerPayoutId: null,
        reconciliationId: null,
        referenceNumber: "",
        seriesId: null,
        seriesName: null,
        sourceId: `don-${String(index + 1)}`,
        sourceRole: null,
        sourceType: "donation",
        status: "active",
        transferGroupId: null,
        updatedAt: "2026-12-01T00:00:00.000Z",
        updatedBy: "user-1",
      },
      id: receipt.id,
      rowType: "entry",
      runningBalanceCents: (index + 1) * 1500,
    }));

    mockListOpenReceipts.mockResolvedValue({
      receipts,
      requestId: "req-open-page",
    });
    mockGetRegister.mockImplementation((params: { readonly account: string }) => {
      if (params.account === "undeposited_funds") {
        return Promise.resolve({
          account: "undeposited_funds",
          endingBalanceCents: 18_000,
          openingBalanceCents: 0,
          reconciledThroughDate: null,
          requestId: "req-undep",
          rows,
        });
      }
      return Promise.resolve({
        account: params.account,
        endingBalanceCents: 0,
        openingBalanceCents: 0,
        reconciledThroughDate: null,
        requestId: "req-other",
        rows: [],
      });
    });

    renderWithQueryClient(<RegisterTab />);
    fireEvent.click(await screen.findByRole("tab", { name: /Checks & cash to deposit/i }));

    expect(await screen.findByText("Open receipts waiting for deposit (12)")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Open receipts pagination" });
    expect(within(pagination).getByText("1–12 of 12 items")).toBeInTheDocument();

    fireEvent.change(within(pagination).getByLabelText("Items per page"), {
      target: { value: "10" },
    });
    expect(within(pagination).getByText("1–10 of 12 items")).toBeInTheDocument();
    expect(screen.queryByText("Receipt Donor 11")).not.toBeInTheDocument();

    fireEvent.click(within(pagination).getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Receipt Donor 11")).toBeInTheDocument();
    expect(within(pagination).getByText("11–12 of 12 items")).toBeInTheDocument();

    // Clicking the receipt row opens the edit drawer with a link to the source section.
    fireEvent.click(screen.getByText("Receipt Donor 11"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByLabelText("Received from (optional)")).toHaveValue("Receipt Donor 11");
    expect(within(dialog).getByRole("link", { name: "Donations" })).toHaveAttribute(
      "href",
      "/admin/donations?donationId=don-11",
    );
  });

  it("formats entry and split line dollar inputs with thousand separators while saving integer cents", async () => {
    const id = "00000000-0000-4000-8000-000000000099";
    mockUpdateEntry.mockResolvedValueOnce({ id });
    mockGetRegister.mockResolvedValueOnce({
      account: "bank",
      endingBalanceCents: 348_700,
      hasMore: false,
      nextCursor: null,
      openingBalanceCents: 0,
      periodEndDate: "2026-12-31",
      periodStartDate: "2026-01-01",
      reconciledThroughDate: null,
      requestId: "req-split-format",
      rows: [
        {
          entry: {
            account: "bank",
            amountCents: -348_700,
            categoryId: null,
            categoryName: null,
            createdAt: "2026-12-21T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-21",
            entryKind: "expense",
            eventId: null,
            eventTitle: null,
            id,
            importLineId: null,
            isSplit: true,
            memo: "Concert costs",
            payee: "Holiday Concert Deposit",
            priorPeriodTransfer: false,
            reconciliationId: null,
            referenceNumber: "",
            seriesId: null,
            seriesName: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            splits: [
              {
                amountCents: -318_700,
                categoryId: "00000000-0000-4000-8000-000000000011",
                categoryName: "Venue & rehearsal space",
                eventId: null,
                id: "split-1",
                memo: "",
                seriesId: null,
              },
              {
                amountCents: -30_000,
                categoryId: "00000000-0000-4000-8000-000000000012",
                categoryName: "Music & licensing",
                eventId: null,
                id: "split-2",
                memo: "",
                seriesId: null,
              },
            ],
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-21T15:30:00.000Z",
            updatedBy: "user-alice",
          },
          id,
          rowType: "entry",
          runningBalanceCents: -348_700,
        },
      ],
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("Holiday Concert Deposit")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Holiday Concert Deposit"));

    const dialog = await screen.findByRole("dialog", { name: "Edit entry" });
    const amountInput = within(dialog).getByLabelText("Amount ($)");
    const split1Input = within(dialog).getByLabelText("Split line 1 amount");
    const split2Input = within(dialog).getByLabelText("Split line 2 amount");

    expect(amountInput).toHaveValue("3,487.00");
    expect(split1Input).toHaveValue("3,187.00");
    expect(split2Input).toHaveValue("300.00");

    fireEvent.change(amountInput, { target: { value: "4000" } });
    fireEvent.blur(amountInput);
    expect(amountInput).toHaveValue("4,000.00");

    fireEvent.change(split1Input, { target: { value: "3500.0" } });
    fireEvent.blur(split1Input);
    expect(split1Input).toHaveValue("3,500.00");

    fireEvent.change(split2Input, { target: { value: "500" } });
    fireEvent.blur(split2Input);
    expect(split2Input).toHaveValue("500.00");

    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(mockUpdateEntry).toHaveBeenCalledWith(
        id,
        expect.objectContaining({
          amountCents: 400_000,
          splits: [
            expect.objectContaining({ amountCents: 350_000 }),
            expect.objectContaining({ amountCents: 50_000 }),
          ],
        }),
      );
    });
  });

  it("shows loading and error states instead of hiding Concert series / Event when events fail to load", async () => {
    const id = "00000000-0000-4000-8000-000000000098";
    mockListEvents.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000051",
        seriesId: "00000000-0000-4000-8000-000000000061",
        seriesName: "Winter Season",
        startsAt: "2026-12-20T19:00:00.000Z",
        title: "2026 Christmas Concert",
      },
    ]);
    mockGetRegister.mockResolvedValueOnce({
      account: "bank",
      endingBalanceCents: -32_115,
      hasMore: false,
      nextCursor: null,
      openingBalanceCents: 0,
      periodEndDate: "2026-12-31",
      periodStartDate: "2026-01-01",
      reconciledThroughDate: null,
      requestId: "req-events-fail",
      rows: [
        {
          entry: {
            account: "bank",
            amountCents: -32_115,
            categoryId: "00000000-0000-4000-8000-000000000012",
            categoryName: "Music & licensing",
            createdAt: "2026-12-23T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-23",
            entryKind: "expense",
            eventId: null,
            eventTitle: null,
            id,
            importLineId: null,
            isSplit: false,
            memo: "Programs",
            payee: "North End Press",
            priorPeriodTransfer: false,
            reconciliationId: null,
            referenceNumber: "1290",
            seriesId: null,
            seriesName: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-23T15:30:00.000Z",
            updatedBy: "user-alice",
          },
          id,
          rowType: "entry",
          runningBalanceCents: -32_115,
        },
      ],
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("North End Press")).toBeInTheDocument();
    fireEvent.click(screen.getByText("North End Press"));

    const dialog = await screen.findByRole("dialog", { name: "Edit entry" });
    expect(
      await within(dialog).findByText("Couldn't load concert series or events."),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(
      await within(dialog).findByLabelText("Concert series / Event (optional)"),
    ).toBeInTheDocument();
  });

  it("renders monochrome solid income pills and outlined expense pills without a key row", async () => {
    const incomeId = "00000000-0000-4000-8000-000000000201";
    const expenseId = "00000000-0000-4000-8000-000000000202";
    const zeroId = "00000000-0000-4000-8000-000000000203";
    mockGetRegister.mockResolvedValue({
      account: "bank",
      endingBalanceCents: 316_585,
      openingBalanceCents: 0,
      reconciledThroughDate: null,
      requestId: "req-pills",
      rows: [
        {
          entry: {
            account: "bank",
            amountCents: 348_700,
            categoryId: otherIncomeCategoryId,
            categoryName: "Ticket sales",
            createdAt: "2026-12-21T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-21",
            entryKind: "income",
            id: incomeId,
            importLineId: null,
            isSplit: false,
            memo: "Concert deposit",
            payee: "Christmas concert ticket sales",
            priorPeriodTransfer: false,
            reconciliationId: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-21T15:30:00.000Z",
            updatedBy: "user-alice",
          },
          id: incomeId,
          rowType: "entry",
          runningBalanceCents: 316_585,
        },
        {
          entry: {
            account: "bank",
            amountCents: -32_115,
            categoryId: "00000000-0000-4000-8000-000000000012",
            categoryName: "Printing & marketing",
            createdAt: "2026-12-23T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-23",
            entryKind: "expense",
            id: expenseId,
            importLineId: null,
            isSplit: false,
            memo: "Programs",
            payee: "North End Press",
            priorPeriodTransfer: false,
            reconciliationId: null,
            referenceNumber: "1290",
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-23T15:30:00.000Z",
            updatedBy: "user-alice",
          },
          id: expenseId,
          rowType: "entry",
          runningBalanceCents: -32_115,
        },
        {
          entry: {
            account: "bank",
            amountCents: 0,
            categoryId: null,
            categoryName: null,
            createdAt: "2026-12-20T15:30:00.000Z",
            createdBy: "user-alice",
            depositId: null,
            entryDate: "2026-12-20",
            entryKind: "transfer",
            id: zeroId,
            importLineId: null,
            isSplit: false,
            memo: "Zero adjustment",
            payee: "Adjustment",
            priorPeriodTransfer: false,
            reconciliationId: null,
            sourceId: null,
            sourceRole: null,
            sourceType: "manual",
            status: "active",
            transferGroupId: null,
            updatedAt: "2026-12-20T15:30:00.000Z",
            updatedBy: "user-alice",
          },
          id: zeroId,
          rowType: "entry",
          runningBalanceCents: 0,
        },
      ],
    });

    renderWithQueryClient(<RegisterTab />);
    expect(await screen.findByText("Christmas concert ticket sales")).toBeInTheDocument();

    const incomeRow = screen.getByText("Christmas concert ticket sales").closest("tr");
    const expenseRow = screen.getByText("North End Press").closest("tr");
    const zeroRow = screen.getByText("Adjustment").closest("tr");
    expect(incomeRow).not.toBeNull();
    expect(expenseRow).not.toBeNull();
    expect(zeroRow).not.toBeNull();

    const incomePill = incomeRow?.querySelector(".register-amount-pill--income");
    const expensePill = expenseRow?.querySelector(".register-amount-pill--expense");
    expect(incomePill).toHaveTextContent("+$3,487.00 (income)");
    expect(expensePill).toHaveTextContent("−$321.15 (expense)");
    expect(zeroRow?.querySelector(".register-amount-pill")).toBeNull();
    expect(screen.queryByText(/^Key:/i)).not.toBeInTheDocument();
  });
});
