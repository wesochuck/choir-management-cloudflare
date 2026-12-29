import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { createQueryClientWrapper } from "../../shared/queryTestUtils";
import { SettingsTab } from "./SettingsTab";

vi.mock("../../api/bookkeeping", () => ({
  createBookkeepingCategory: vi.fn(),
  getBookkeepingSettings: vi.fn(() =>
    Promise.resolve({
      bankAccountName: "Primary checking",
      bankOpeningBalanceCents: 125000,
      booksStartDate: "2026-01-01",
      fiscalYearStartMonth: 1,
      form990NThresholdCents: 5_000_000,
      hasCompletedReconciliation: false,
      reviewCadence: "quarterly",
      reviewReminderTaskId: null,
      stripeOpeningBalanceCents: 0,
      undepositedOpeningBalanceCents: 0,
      updatedAt: "2026-12-29T00:00:00.000Z",
    }),
  ),
  listBookkeepingCategories: vi.fn(() =>
    Promise.resolve([
      {
        archived: false,
        builtIn: true,
        createdAt: "2026-12-29T00:00:00.000Z",
        form990Line: null,
        functionalClass: null,
        id: "11111111-1111-4111-8111-111111111111",
        kind: "income",
        name: "Member dues",
        sortOrder: 30,
        systemKey: "dues",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        archived: false,
        builtIn: true,
        createdAt: "2026-12-29T00:00:00.000Z",
        form990Line: "occupancy",
        functionalClass: "program",
        id: "22222222-2222-4222-8222-222222222222",
        kind: "expense",
        name: "Venue & rehearsal space",
        sortOrder: 10,
        systemKey: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ]),
  ),
  updateBookkeepingCategory: vi.fn(),
  updateBookkeepingSettings: vi.fn(() =>
    Promise.resolve({
      bankAccountName: "Main Checking",
      bankOpeningBalanceCents: 125000,
      booksStartDate: "2026-01-01",
      fiscalYearStartMonth: 1,
      form990NThresholdCents: 5_000_000,
      hasCompletedReconciliation: false,
      reviewCadence: "monthly",
      reviewReminderTaskId: null,
      stripeOpeningBalanceCents: 0,
      undepositedOpeningBalanceCents: 0,
      updatedAt: "2026-12-29T00:01:00.000Z",
    }),
  ),
}));

import { updateBookkeepingSettings } from "../../api/bookkeeping";

describe("Bookkeeping SettingsTab", () => {
  it("renders settings, prompts for unmapped Member dues, and saves updated settings", async () => {
    const user = userEvent.setup();
    render(<SettingsTab />, { wrapper: createQueryClientWrapper() });

    expect(await screen.findByLabelText("Bank account name")).toHaveValue("Primary checking");
    expect(screen.getByText(/Choose a Form 990 line for/i)).toBeInTheDocument();
    expect(screen.getByText("Venue & rehearsal space")).toBeInTheDocument();

    const bankInput = screen.getByLabelText("Bank account name");
    await user.clear(bankInput);
    await user.type(bankInput, "Main Checking");
    await user.selectOptions(screen.getByLabelText("Review cadence reminder"), "monthly");
    await user.click(screen.getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(vi.mocked(updateBookkeepingSettings).mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({
          bankAccountName: "Main Checking",
          bankOpeningBalanceCents: 125000,
          reviewCadence: "monthly",
        }),
      );
    });
    expect(await screen.findByText("Bookkeeping settings saved.")).toBeInTheDocument();
  });
});
