import type { OrganizationProfile, OrganizationRosterConfiguration } from "@choir/contracts";
import { organizationProfileSchema } from "@choir/contracts";
import { screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getOrganizationRosterConfiguration,
  listOrganizationInvitations,
  listOrganizationMemberships,
  listOrganizationProfiles,
} from "../../../api";
import { renderWithQueryClient as render } from "../../../shared/queryTestUtils";
import { RosterPage } from "./controller";

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationRosterConfiguration: vi.fn(),
    listOrganizationInvitations: vi.fn(),
  };
});

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationMemberships: vi.fn(),
    listOrganizationProfiles: vi.fn(),
  };
});

const mockConfig: OrganizationRosterConfiguration = {
  attendanceReportWarningThreshold: 1,
  onBreakTimeoutDays: 365,
  onBreakTimeoutEnabled: true,
  performerLabel: "Singer",
  rehearsalAttendanceReportsEnabled: true,
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: true,
  rsvpFollowUpEnabled: true,
  rsvpFollowUpLeadHours: 48,
  sections: [
    { code: "S", color: "#2563eb", name: "Soprano", trackOnly: false },
    { code: "T", color: "#7c3aed", name: "Tenor", trackOnly: false },
  ],
  statusAutomationEnabled: true,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: true,
  voiceParts: [
    { fullName: "Soprano 1", label: "Soprano 1", sectionCode: "S" },
    { fullName: "Tenor 1", label: "Tenor 1", sectionCode: "T" },
  ],
};

const mockProfiles: OrganizationProfile[] = [
  organizationProfileSchema.parse({
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Maya Alvarez",
    doNotEmail: false,
    email: "maya@example.org",
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000001",
    receiveAdminNotifications: true,
    receiveAllCommunications: true,
    receiveAuditionNotifications: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
    voicePart: "Soprano 1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Jordan Ellis",
    doNotEmail: true,
    email: "jordan@example.org",
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000002",
    receiveAuditionNotifications: true,
    receiveRsvpDeclineNotices: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
    voicePart: "Tenor 1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Daniel Brooks",
    doNotEmail: false,
    email: "daniel@example.org",
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000003",
    receiveFinancialAlerts: true,
    receiveOtherEventReminders: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    voicePart: "Tenor 1",
  }),
];

describe("RosterEmailNotificationFilter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrganizationRosterConfiguration).mockResolvedValue(mockConfig);
    vi.mocked(listOrganizationProfiles).mockResolvedValue(mockProfiles);
    vi.mocked(listOrganizationInvitations).mockResolvedValue({
      invitations: [],
      requestId: "req-1",
      truncated: false,
    });
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: [],
      requestId: "req-1",
      truncated: false,
    });
  });

  it("filters by grouped notification pills, OR/AND mode, and Deliverable only", async () => {
    const user = userEvent.setup();
    render(<RosterPage enabled />);

    const table = await screen.findByRole("table");
    const tableQueries = within(table);
    expect(tableQueries.getByText("Maya Alvarez")).toBeInTheDocument();
    expect(tableQueries.getByText("Jordan Ellis")).toBeInTheDocument();
    expect(tableQueries.getByText("Daniel Brooks")).toBeInTheDocument();

    // Override note shown for blocked member with opt-in alerts
    expect(
      tableQueries.getByText("Blocked by Do not email — won't receive alerts above."),
    ).toBeInTheDocument();
    expect(tableQueries.getByText("1 reminder off")).toBeInTheDocument();

    // Open the popover
    await user.click(screen.getByText("Email notifications"));
    expect(screen.getByText("Delivery status")).toBeInTheDocument();
    expect(screen.getByText("Admin alerts (opt-in)")).toBeInTheDocument();
    expect(screen.getByText("Event reminders")).toBeInTheDocument();

    // Filter by Audition notices -> shows Maya and Jordan, hides Daniel
    await user.click(screen.getByRole("button", { name: /Audition notices/i }));
    expect(tableQueries.getByText("Maya Alvarez")).toBeInTheDocument();
    expect(tableQueries.getByText("Jordan Ellis")).toBeInTheDocument();
    expect(tableQueries.queryByText("Daniel Brooks")).not.toBeInTheDocument();

    // Active chip appears
    expect(screen.getByRole("button", { name: "Remove Audition notices filter" })).toBeVisible();

    // Enable Deliverable only -> excludes Jordan (doNotEmail)
    await user.click(screen.getByRole("checkbox", { name: /Deliverable only/i }));
    expect(tableQueries.getByText("Maya Alvarez")).toBeInTheDocument();
    expect(tableQueries.queryByText("Jordan Ellis")).not.toBeInTheDocument();

    // Disable Deliverable only and add Financial alerts in OR mode
    await user.click(screen.getByRole("checkbox", { name: /Deliverable only/i }));
    await user.click(screen.getByRole("button", { name: /Financial alerts/i }));
    expect(tableQueries.getByText("Maya Alvarez")).toBeInTheDocument();
    expect(tableQueries.getByText("Jordan Ellis")).toBeInTheDocument();
    expect(tableQueries.getByText("Daniel Brooks")).toBeInTheDocument();

    // Switch to AND mode -> nobody has both Audition notices and Financial alerts
    await user.click(screen.getByRole("button", { name: "AND" }));
    expect(screen.getByText("0 shown")).toBeInTheDocument();

    // Clear resets everything back to 3 shown
    await user.click(screen.getByRole("button", { name: /^Clear$/ }));
    expect(screen.getByText("3 shown")).toBeInTheDocument();
  });
});
