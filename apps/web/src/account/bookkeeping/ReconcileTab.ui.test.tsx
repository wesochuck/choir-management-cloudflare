import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClientWrapper } from "../../shared/queryTestUtils";
import { ReconcileTab } from "./ReconcileTab";

const mockOverviewEmpty = {
  active: null,
  history: [
    {
      account: "bank" as const,
      clearedCount: 2,
      clearedNetCents: 25_000,
      completedAt: "2026-02-01T12:00:00.000Z",
      completedBy: "admin-1",
      createdAt: "2026-02-01T11:00:00.000Z",
      id: "11111111-1111-4111-8111-111111111111",
      openingBalanceCents: 100_000,
      snapshot: {
        clearedCount: 2,
        clearedNetCents: 25_000,
        completedAt: "2026-02-01T12:00:00.000Z",
        completedBy: "admin-1",
        entries: [
          {
            amountCents: 25_000,
            categoryName: "Donations & contributions",
            entryDate: "2026-01-15",
            entryKind: "income" as const,
            id: "22222222-2222-4222-8222-222222222222",
            isImported: true,
            memo: "Winter gift",
            payee: "Jane Donor",
            sourceType: "donation" as const,
          },
        ],
        openingBalanceCents: 100_000,
        periodStartDate: "2026-01-01",
        statementEndDate: "2026-01-31",
        statementEndingBalanceCents: 125_000,
      },
      statementEndDate: "2026-01-31",
      statementEndingBalanceCents: 125_000,
      status: "completed" as const,
      undoneAt: null,
      undoneBy: null,
    },
  ],
  nextOpeningBalanceCents: 125_000,
  nextPeriodStartDate: "2026-02-01",
  reconciledThroughDate: "2026-01-31",
  requestId: "req-1",
};

const mockOverviewActiveUnbalanced = {
  ...mockOverviewEmpty,
  active: {
    calculatedEndingBalanceCents: 120_000,
    candidates: [
      {
        amountCents: -5_000,
        categoryName: "Music & licensing",
        entryDate: "2026-02-10",
        entryKind: "expense" as const,
        id: "33333333-3333-4333-8333-333333333333",
        importLineId: "line-1",
        isCleared: true,
        isImported: true,
        isSplit: false,
        memo: "Sheet music",
        payee: "Music Store",
        sourceType: "manual" as const,
      },
    ],
    clearedCount: 1,
    clearedEntryIds: ["33333333-3333-4333-8333-333333333333"],
    clearedNetCents: -5_000,
    differenceCents: -100,
    discrepancyHints: ["Your cleared balance is $1.00 lower than the statement ending balance."],
    id: "44444444-4444-4444-8444-444444444444",
    isBalanced: false,
    openingBalanceCents: 125_000,
    periodStartDate: "2026-02-01",
    statementEndDate: "2026-02-28",
    statementEndingBalanceCents: 120_100,
  },
};

vi.mock("../../api/bookkeeping", () => ({
  completeBookkeepingReconciliation: vi.fn(),
  discardBookkeepingReconciliation: vi.fn(),
  getBookkeepingReconciliationOverview: vi.fn(),
  startBookkeepingReconciliation: vi.fn(),
  undoLatestBookkeepingReconciliation: vi.fn(() =>
    Promise.resolve({
      reconciliation: {
        ...mockOverviewEmpty.history[0],
        status: "undone",
      },
      requestId: "req-undo",
      unlockedEntryCount: 2,
    }),
  ),
  updateBookkeepingReconciliation: vi.fn(),
}));

import {
  getBookkeepingReconciliationOverview,
  undoLatestBookkeepingReconciliation,
} from "../../api/bookkeeping";

describe("Bookkeeping ReconcileTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows discrepancy hints, disables Complete when unbalanced, and hides Undo for treasurer", async () => {
    vi.mocked(getBookkeepingReconciliationOverview).mockResolvedValueOnce(
      mockOverviewActiveUnbalanced,
    );

    render(<ReconcileTab canUndo={false} />, { wrapper: createQueryClientWrapper() });

    expect(await screen.findByText("In-progress reconciliation")).toBeInTheDocument();
    expect(screen.getByTestId("reconciliation-difference")).toHaveTextContent("-$1.00");
    expect(
      screen.getByText("Your cleared balance is $1.00 lower than the statement ending balance."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Complete reconciliation" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Undo latest" })).not.toBeInTheDocument();
  });

  it("allows Owner/Admin to view snapshot and undo the latest completed reconciliation", async () => {
    const user = userEvent.setup();
    vi.mocked(getBookkeepingReconciliationOverview).mockResolvedValue(mockOverviewEmpty);

    render(<ReconcileTab canUndo={true} />, { wrapper: createQueryClientWrapper() });

    expect(await screen.findByText("Reconcile Bank account")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo latest" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View snapshot" }));
    expect(await screen.findByText("Reconciliation report — 2026-01-31")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("dialog--reconciliation-snapshot");
    expect(document.querySelector(".reconciliation-snapshot__summary")).not.toBeNull();
    expect(screen.getByText("Jane Donor")).toBeInTheDocument();
    const closeButton = screen.getAllByRole("button", { name: "Close" }).at(-1);
    expect(closeButton).toBeDefined();
    if (closeButton) await user.click(closeButton);

    await user.click(screen.getByRole("button", { name: "Undo latest" }));
    expect(await screen.findByText("Undo latest completed reconciliation?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo reconciliation" }));

    await waitFor(() => {
      expect(undoLatestBookkeepingReconciliation).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
      );
    });
  });

  it("renders starting summary KPI cards and highlights when not yet reconciled", async () => {
    vi.mocked(getBookkeepingReconciliationOverview).mockResolvedValueOnce({
      ...mockOverviewEmpty,
      history: [],
      nextOpeningBalanceCents: 250_000,
      nextPeriodStartDate: "2026-01-01",
      reconciledThroughDate: null,
    });

    render(<ReconcileTab canUndo={false} />, { wrapper: createQueryClientWrapper() });

    expect(await screen.findByText("Reconcile Bank account")).toBeInTheDocument();
    const statusValue = screen.getByText("Not yet reconciled");
    expect(statusValue).toHaveClass("bookkeeping-kpi__status");
    expect(statusValue.closest("article")).toHaveClass("summary-card", "bookkeeping-kpi--warning");
    expect(screen.getByText("2026-01-01").closest("article")).toHaveClass("summary-card");
    expect(screen.getByText("$2,500.00").closest("article")).toHaveClass(
      "summary-card",
      "bookkeeping-kpi--balance",
    );
  });
});
