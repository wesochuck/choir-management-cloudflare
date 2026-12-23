import { screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient as render } from "../../../shared/queryTestUtils";

import type {
  OrganizationMembershipSummary,
  OrganizationProfile,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { organizationProfileSchema } from "@choir/contracts";

import {
  getOrganizationRosterConfiguration,
  listOrganizationMemberships,
  listOrganizationProfiles,
} from "../../../api";
import { RosterPage } from "./controller";

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationRosterConfiguration: vi.fn(),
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

const mockConfiguration: OrganizationRosterConfiguration = {
  attendanceReportWarningThreshold: 1,
  onBreakTimeoutDays: 365,
  onBreakTimeoutEnabled: true,
  performerLabel: "Singer",
  rehearsalAttendanceReportsEnabled: true,
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: true,
  rsvpFollowUpEnabled: true,
  rsvpFollowUpLeadHours: 48,
  sections: [],
  statusAutomationEnabled: true,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: true,
  voiceParts: [],
};

const mockProfiles: OrganizationProfile[] = [
  organizationProfileSchema.parse({
    createdAt: "2026-08-01T00:00:00Z",
    displayName: "Alice Singer",
    doNotEmail: false,
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000001",
    providerEmailSuppressed: false,
    updatedAt: "2026-08-01T00:00:00Z",
    voicePart: "Soprano 1",
  }),
  organizationProfileSchema.parse({
    bounceReason: "Mailbox full",
    createdAt: "2026-08-01T00:00:00Z",
    displayName: "Bob Singer",
    doNotEmail: true,
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000002",
    providerEmailSuppressed: false,
    updatedAt: "2026-08-01T00:00:00Z",
    voicePart: "Tenor 1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-08-01T00:00:00Z",
    displayName: "Charlie Singer",
    doNotEmail: false,
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000003",
    providerEmailSuppressed: true,
    updatedAt: "2026-08-01T00:00:00Z",
    voicePart: "Bass 1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-08-01T00:00:00Z",
    displayName: "Mark Director",
    doNotEmail: false,
    globalStatus: "Active",
    id: "00000000-0000-4000-8000-000000000004",
    providerEmailSuppressed: false,
    receiveAllCommunications: true,
    updatedAt: "2026-08-01T00:00:00Z",
    voicePart: "",
  }),
];

const mockMemberships: OrganizationMembershipSummary[] = [
  {
    email: "alice@example.test",
    id: "m-1",
    name: "Alice Singer",
    profileId: "00000000-0000-4000-8000-000000000001",
    role: "member",
  },
];

describe("RosterPage Email & Delivery Status table headers (#175)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrganizationRosterConfiguration).mockResolvedValue(mockConfiguration);
    vi.mocked(listOrganizationProfiles).mockResolvedValue(mockProfiles);
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: mockMemberships,
      requestId: "req-1",
      truncated: false,
    });
  });

  it("renders distinct sortable headers for Email address and Email delivery", async () => {
    render(<RosterPage enabled />);

    // Wait for table to load
    const emailHeader = await screen.findByRole("button", { name: "Sort by Email address" });
    const deliveryHeader = screen.getByRole("button", { name: "Sort by Email delivery" });

    expect(emailHeader).toBeInTheDocument();
    expect(deliveryHeader).toBeInTheDocument();

    // Verify there are no duplicate generic "Sort by Email" buttons
    expect(screen.queryByRole("button", { name: "Sort by Email" })).not.toBeInTheDocument();
  });

  it("renders Allowed as plain text and uses pills for other delivery statuses", async () => {
    render(<RosterPage enabled />);

    const table = await screen.findByRole("table");
    const tableQueries = within(table);

    const allowedElements = tableQueries.getAllByText("Allowed");
    for (const allowed of allowedElements) {
      expect(allowed.closest(".status-pill")).toBeNull();
    }

    const alwaysCopiedElements = tableQueries.getAllByText("Always copied");
    expect(alwaysCopiedElements[0]).toHaveClass("status-pill--info");

    const blockedElements = tableQueries.getAllByText("Blocked");
    expect(blockedElements[0]).toHaveClass("status-pill--warning");

    const suppressedElements = tableQueries.getAllByText("Suppressed");
    expect(suppressedElements[0]).toHaveClass("status-pill--suppressed");
  });
});
