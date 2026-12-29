import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithQueryClient } from "../../shared/queryTestUtils";
import { ImportTab } from "./ImportTab";

const mockListImports = vi.fn();
const mockGetImportDetail = vi.fn();
const mockPreviewCsv = vi.fn();
const mockCreateImport = vi.fn();
const mockBatchConfirm = vi.fn();
const mockConfirmSuggestion = vi.fn();
const mockCreateEntryFromLine = vi.fn();
const mockReconstructDeposit = vi.fn();
const mockStripePayout = vi.fn();
const mockSkipLine = vi.fn();
const mockCompleteImport = vi.fn();
const mockDiscardImport = vi.fn();
const mockListCategories = vi.fn();
const mockListOpenReceipts = vi.fn();

vi.mock("../../api/bookkeeping", () => ({
  batchConfirmBookkeepingImportSuggestions: (...args: unknown[]) =>
    mockBatchConfirm(...args) as unknown,
  completeBookkeepingImport: (...args: unknown[]) => mockCompleteImport(...args) as unknown,
  confirmBookkeepingImportSuggestion: (...args: unknown[]) =>
    mockConfirmSuggestion(...args) as unknown,
  createBookkeepingBankImport: (...args: unknown[]) => mockCreateImport(...args) as unknown,
  createBookkeepingEntryFromImportLine: (...args: unknown[]) =>
    mockCreateEntryFromLine(...args) as unknown,
  discardBookkeepingImport: (...args: unknown[]) => mockDiscardImport(...args) as unknown,
  getBookkeepingImportDetail: (...args: unknown[]) => mockGetImportDetail(...args) as unknown,
  listBookkeepingCategories: (...args: unknown[]) => mockListCategories(...args) as unknown,
  listBookkeepingImports: (...args: unknown[]) => mockListImports(...args) as unknown,
  listOpenUndepositedReceipts: (...args: unknown[]) => mockListOpenReceipts(...args) as unknown,
  previewBookkeepingBankCsv: (...args: unknown[]) => mockPreviewCsv(...args) as unknown,
  reconstructBookkeepingDepositFromImportLine: (...args: unknown[]) =>
    mockReconstructDeposit(...args) as unknown,
  recordBookkeepingStripePayoutFromImportLine: (...args: unknown[]) =>
    mockStripePayout(...args) as unknown,
  skipBookkeepingImportLine: (...args: unknown[]) => mockSkipLine(...args) as unknown,
}));

const IMPORT_ID = "00000000-0000-4000-8000-000000000101";
const LINE_MATCHED = "00000000-0000-4000-8000-000000000201";
const LINE_DEPOSIT = "00000000-0000-4000-8000-000000000202";
const LINE_EXPENSE = "00000000-0000-4000-8000-000000000203";
const CAT_VENUE = "00000000-0000-4000-8000-000000000301";
const CAT_MUSIC = "00000000-0000-4000-8000-000000000302";

const sampleDraft = {
  completedAt: null,
  createdAt: "2026-03-01T12:00:00.000Z",
  createdCount: 0,
  fileName: "march.csv",
  id: IMPORT_ID,
  matchedCount: 0,
  pendingCount: 3,
  rowCount: 3,
  skippedCount: 0,
  skippedDuplicateCount: 0,
  status: "draft" as const,
  uploadedBy: "user-1",
};

const sampleCategories = [
  {
    archived: false,
    builtIn: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    form990Line: "occupancy",
    functionalClass: "program",
    id: CAT_VENUE,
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
    id: CAT_MUSIC,
    kind: "expense",
    name: "Music & licensing",
    sortOrder: 20,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("ImportTab UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListCategories.mockResolvedValue(sampleCategories);
    mockListOpenReceipts.mockResolvedValue({
      openingBalanceCents: 0,
      receipts: [],
      requestId: "req-1",
      totalOpenCents: 0,
    });
  });

  it("shows resume draft banner and renders three-bucket review with batch confirm and split", async () => {
    mockListImports.mockResolvedValue({
      activeDraft: sampleDraft,
      imports: [sampleDraft],
      requestId: "req-1",
      savedMapping: null,
    });
    mockGetImportDetail.mockResolvedValue({
      bankImport: sampleDraft,
      lines: [
        {
          amountCents: 20000,
          bucket: "matched",
          description: "STRIPE TRANSFER",
          entryDate: "2026-03-01",
          id: LINE_MATCHED,
          importId: IMPORT_ID,
          matchedEntryId: null,
          normalizedDescription: "stripe transfer",
          reviewStatus: "pending",
          rowIndex: 0,
          suggestion: { label: "Likely Stripe payout", type: "stripe_payout" },
          updatedAt: "2026-03-01T12:00:00.000Z",
        },
        {
          amountCents: 15000,
          bucket: "deposits",
          description: "BRANCH DEPOSIT",
          entryDate: "2026-03-02",
          id: LINE_DEPOSIT,
          importId: IMPORT_ID,
          matchedEntryId: null,
          normalizedDescription: "branch deposit",
          reviewStatus: "pending",
          rowIndex: 1,
          suggestion: null,
          updatedAt: "2026-03-01T12:00:00.000Z",
        },
        {
          amountCents: -9000,
          bucket: "needs_category",
          description: "SUPPLY STORE",
          entryDate: "2026-03-03",
          id: LINE_EXPENSE,
          importId: IMPORT_ID,
          matchedEntryId: null,
          normalizedDescription: "supply store",
          reviewStatus: "pending",
          rowIndex: 2,
          suggestion: null,
          updatedAt: "2026-03-01T12:00:00.000Z",
        },
      ],
      requestId: "req-1",
    });
    mockBatchConfirm.mockResolvedValue({
      bankImport: { ...sampleDraft, createdCount: 1, pendingCount: 2 },
      confirmedCount: 1,
      lines: [],
      requestId: "req-2",
    });

    renderWithQueryClient(<ImportTab />);

    expect(await screen.findByText(/Draft import ready to resume/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume draft" }));

    expect(await screen.findByText("Matched for you (1)")).toBeTruthy();
    expect(screen.getByText("Bank deposits to link (1)")).toBeTruthy();
    expect(screen.getByText("Needs a category (1)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Confirm all (1)" }));
    await waitFor(() => {
      expect(mockBatchConfirm).toHaveBeenCalledWith(IMPORT_ID, "all");
    });

    // Inline split on Needs a category line
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(screen.getByText("Remaining: $90.00")).toBeTruthy();
    const amountInputs = screen.getAllByPlaceholderText("0.00");
    if (!amountInputs[0] || !amountInputs[1]) {
      throw new Error("Expected two split amount inputs.");
    }
    fireEvent.change(amountInputs[0], { target: { value: "40.00" } });
    fireEvent.change(amountInputs[1], { target: { value: "50.00" } });
    expect(screen.getByText("Remaining: $0.00")).toBeTruthy();
  });

  it("uploads CSV, renders 5-row preview, and starts review", async () => {
    mockListImports.mockResolvedValue({
      activeDraft: null,
      imports: [],
      requestId: "req-1",
      savedMapping: null,
    });
    mockPreviewCsv.mockResolvedValue({
      hasValidMapping: true,
      headers: ["Date", "Description", "Amount"],
      mapping: {
        amountColumn: 2,
        amountMode: "signed",
        creditColumn: null,
        dateColumn: 0,
        dateFormat: "mdy_slash",
        debitColumn: null,
        descriptionColumn: 1,
        hasHeaderRow: true,
      },
      previewRows: [
        {
          amountCents: -5000,
          description: "Hall Rent",
          entryDate: "2026-03-01",
          error: null,
          rawCells: ["03/01/2026", "Hall Rent", "-50.00"],
          rowIndex: 0,
          valid: true,
        },
      ],
      requestId: "req-preview",
      savedMappingUsed: false,
      totalRows: 1,
    });
    mockCreateImport.mockResolvedValue({
      bankImport: sampleDraft,
      lines: [],
      requestId: "req-create",
    });

    renderWithQueryClient(<ImportTab />);

    const fileInput = await screen.findByLabelText("Bank CSV file");
    const file = new File(["Date,Description,Amount\n03/01/2026,Hall Rent,-50.00"], "march.csv", {
      type: "text/csv",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByText("Preview (first 5 rows)")).toBeTruthy();
    expect(screen.getByText("Hall Rent")).toBeTruthy();
    expect(screen.getByText("Valid")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    await waitFor(() => {
      expect(mockCreateImport).toHaveBeenCalledTimes(1);
    });
  });
});
