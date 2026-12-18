import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../api";
import { createAppQueryClient } from "../api/queryClient";
import { SaveBar, SaveCoordinatorProvider } from "../persistence";
import { renderWithQueryClient } from "../shared/queryTestUtils";
import {
  ORGANIZATION_CORE_STALE_TIME_MS,
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationMembershipsQueryOptions,
  organizationMusicQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "./hooks/organizationQueries";
import { OrganizationSettingsPage } from "./OrganizationSettingsPage";

vi.mock("../api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationCalendarSettings: vi.fn(),
    updateOrganizationCalendarSettings: vi.fn(),
  };
});

vi.mock("../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationBranding: vi.fn(),
    getOrganizationTransactionFeeSettings: vi.fn(),
  };
});

describe("TanStack Query shared cache lifecycle", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.getOrganizationBranding).mockResolvedValue({
      logoFileId: null,
      organizationId: "org-1",
      organizationName: "Alpha Choir",
      physicalAddress: "",
    });
    vi.mocked(api.getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.mocked(api.getOrganizationTransactionFeeSettings).mockResolvedValue({
      fixedCents: 30,
      passFeeToDonor: false,
      percentage: 2.9,
    });
    vi.mocked(api.updateOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/Chicago",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("configures a 30s default staleTime on the shared app QueryClient", () => {
    const client = createAppQueryClient();
    expect(client.getDefaultOptions().queries?.staleTime).toBe(30_000);
  });

  it("configures a 30s staleTime on all shared Organization core query options", () => {
    expect(ORGANIZATION_CORE_STALE_TIME_MS).toBe(30_000);
    expect(organizationEventsQueryOptions().staleTime).toBe(30_000);
    expect(organizationVenuesQueryOptions().staleTime).toBe(30_000);
    expect(organizationCalendarSettingsQueryOptions().staleTime).toBe(30_000);
    expect(organizationRosterConfigurationQueryOptions().staleTime).toBe(30_000);
    expect(organizationProfilesQueryOptions().staleTime).toBe(30_000);
    expect(organizationMembershipsQueryOptions().staleTime).toBe(30_000);
    expect(organizationMusicQueryOptions().staleTime).toBe(30_000);
  });

  it("updates cached calendarSettings immediately when Organization timezone is saved", async () => {
    const { queryClient } = renderWithQueryClient(
      <SaveCoordinatorProvider>
        <OrganizationSettingsPage enabled />
        <SaveBar />
      </SaveCoordinatorProvider>,
    );

    queryClient.setQueryData(api.queryKeys.organization.calendarSettings, {
      timezone: "America/New_York",
    });

    const tzSelect = await screen.findByLabelText("IANA timezone");
    fireEvent.change(tzSelect, { target: { value: "America/Chicago" } });

    const saveButton = await screen.findByRole("button", { name: /save changes/i });
    act(() => {
      fireEvent.click(saveButton);
    });

    await waitFor(() => {
      expect(api.updateOrganizationCalendarSettings).toHaveBeenCalledWith("America/Chicago");
      expect(queryClient.getQueryData(api.queryKeys.organization.calendarSettings)).toEqual({
        timezone: "America/Chicago",
      });
    });
  });
});
