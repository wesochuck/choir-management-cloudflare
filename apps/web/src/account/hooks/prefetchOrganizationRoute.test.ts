import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getOrganizationCalendarSettings,
  getOrganizationRosterConfiguration,
  listOrganizationEvents,
  listOrganizationProfiles,
  listOrganizationVenues,
} from "../../api";
import { createTestQueryClient } from "../../shared/queryTestUtils";
import { prefetchOrganizationRoute } from "./prefetchOrganizationRoute";

vi.mock("../../api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationCalendarSettings: vi.fn(),
    listOrganizationEvents: vi.fn(),
    listOrganizationVenues: vi.fn(),
  };
});

vi.mock("../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationRosterConfiguration: vi.fn(),
  };
});

vi.mock("../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationProfiles: vi.fn(),
  };
});

describe("prefetchOrganizationRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listOrganizationEvents).mockResolvedValue([]);
    vi.mocked(listOrganizationVenues).mockResolvedValue([]);
    vi.mocked(listOrganizationProfiles).mockResolvedValue([]);
    vi.mocked(getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.mocked(getOrganizationRosterConfiguration).mockResolvedValue({
      attendanceReportWarningThreshold: 3,
      onBreakTimeoutDays: 365,
      onBreakTimeoutEnabled: true,
      performerLabel: "Performer",
      rehearsalAttendanceReportsEnabled: true,
      rsvpEmergencyCancelEnabled: true,
      rsvpExpiryEnabled: true,
      rsvpFollowUpEnabled: true,
      rsvpFollowUpLeadHours: 48,
      sections: [],
      statusAutomationEnabled: false,
      statusAutomationMissThreshold: 3,
      statusAutomationRecoveryEnabled: false,
      voiceParts: [],
    });
  });

  it("prefetches core queries for mapped admin routes and strips query params", async () => {
    const queryClient = createTestQueryClient();
    prefetchOrganizationRoute(queryClient, "/admin/events?tab=upcoming");
    await vi.waitFor(() => {
      expect(listOrganizationEvents).toHaveBeenCalledTimes(1);
      expect(listOrganizationVenues).toHaveBeenCalledTimes(1);
      expect(getOrganizationCalendarSettings).toHaveBeenCalledTimes(1);
      expect(getOrganizationRosterConfiguration).toHaveBeenCalledTimes(1);
    });
    expect(listOrganizationProfiles).not.toHaveBeenCalled();
  });

  it("deduplicates prefetches within the 30s staleTime window", async () => {
    const queryClient = createTestQueryClient();
    prefetchOrganizationRoute(queryClient, "/admin/roster");
    await vi.waitFor(() => {
      expect(listOrganizationProfiles).toHaveBeenCalledTimes(1);
      expect(getOrganizationRosterConfiguration).toHaveBeenCalledTimes(1);
    });

    prefetchOrganizationRoute(queryClient, "/admin/rsvp");
    await vi.waitFor(() => {
      expect(listOrganizationEvents).toHaveBeenCalledTimes(1);
    });
    // Profiles and roster configuration were already warm from /admin/roster.
    expect(listOrganizationProfiles).toHaveBeenCalledTimes(1);
    expect(getOrganizationRosterConfiguration).toHaveBeenCalledTimes(1);
  });

  it("is a no-op for unmapped routes", () => {
    const queryClient = createTestQueryClient();
    prefetchOrganizationRoute(queryClient, "/admin/settings");
    prefetchOrganizationRoute(queryClient, "/dashboard");
    expect(listOrganizationEvents).not.toHaveBeenCalled();
    expect(listOrganizationProfiles).not.toHaveBeenCalled();
    expect(listOrganizationVenues).not.toHaveBeenCalled();
  });
});
