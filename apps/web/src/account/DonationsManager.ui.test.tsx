import type { DonationSettings } from "@choir/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as donationsApi from "../api/donations";
import * as eventsApi from "../api/events";
import * as platformApi from "../api/platform";
import { SaveBar, SaveCoordinatorProvider } from "../persistence";
import { renderWithQueryClient } from "../shared/queryTestUtils";
import { DonationsManager } from "./DonationsManager";

vi.mock("../api/donations", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationDonationSettings: vi.fn(),
    listDonationPublications: vi.fn(),
    listOrganizationDonations: vi.fn(),
    listOrganizationPatrons: vi.fn(),
    updateOrganizationDonationSettings: vi.fn(),
  };
});

vi.mock("../api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationCalendarSettings: vi.fn(),
  };
});

vi.mock("../api/platform", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationPaymentSettings: vi.fn(),
  };
});

const initialSettings: DonationSettings = {
  buttonText: "Support our Music",
  description: "Your gift supports our work.",
  levels: [],
  thankYouMessage: "Thank you for supporting our choir.",
};

describe("DonationsManager saveSettings error propagation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(donationsApi.listOrganizationDonations).mockResolvedValue([]);
    vi.mocked(donationsApi.listOrganizationPatrons).mockResolvedValue([]);
    vi.mocked(donationsApi.getOrganizationDonationSettings).mockResolvedValue(initialSettings);
    vi.mocked(donationsApi.listDonationPublications).mockResolvedValue({
      current: null,
      nextCursor: null,
      publications: [],
    });
    vi.mocked(eventsApi.getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.mocked(platformApi.getOrganizationPaymentSettings).mockResolvedValue({
      activations: { donations: true, dues: true, tickets: true },
      environment: "local",
      externalEffectsMode: "fake",
      globalPaymentsEnabled: true,
      organizationName: "Demo Choir",
      readiness: {
        brevoConfigured: true,
        stripeAccountReady: true,
        stripeConfigured: true,
        webhookConfigured: true,
      },
      requestId: "req-pay",
      stripe: {
        accountId: null,
        chargesEnabled: false,
        detailsSubmitted: false,
        payoutsEnabled: false,
        requirementsDue: [],
        status: "not_started",
      },
    });
  });

  it("orders donation tabs from daily activity to setup and embeds the public portal in Page settings", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(
      <SaveCoordinatorProvider>
        <DonationsManager enabled />
        <SaveBar />
      </SaveCoordinatorProvider>,
    );

    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent.trim())).toEqual([
      "Donation history",
      "Patron summaries",
      "Program recognition",
      "Donor levels",
      "Page settings",
    ]);

    await user.click(screen.getByRole("tab", { name: "Page settings" }));
    expect(await screen.findByRole("group", { name: "Public donation page" })).toBeInTheDocument();
  });

  it("rethrows saveSettings failures, keeps the portal copy draft dirty, and renders the error", async () => {
    const user = userEvent.setup();
    vi.mocked(donationsApi.updateOrganizationDonationSettings).mockRejectedValueOnce(
      new Error("Server rejected donation settings"),
    );

    renderWithQueryClient(
      <SaveCoordinatorProvider>
        <DonationsManager enabled />
        <SaveBar />
      </SaveCoordinatorProvider>,
    );

    await user.click(await screen.findByRole("tab", { name: "Page settings" }));
    const ctaInput = await screen.findByLabelText("Call-to-action heading");
    await user.clear(ctaInput);
    await user.type(ctaInput, "Donate Today");

    await user.click(screen.getByRole("button", { name: "Save page settings" }));

    await waitFor(() => {
      expect(donationsApi.updateOrganizationDonationSettings).toHaveBeenCalledTimes(1);
    });
    // Error is rendered in Page settings and SaveBar still reports unsaved changes
    expect(screen.getByText("Server rejected donation settings")).toBeInTheDocument();
    expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
    expect(screen.queryByText("Donation settings saved.")).not.toBeInTheDocument();
  });
});
