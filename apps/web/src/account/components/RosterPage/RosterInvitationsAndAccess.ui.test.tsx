import { organizationProfileSchema } from "@choir/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createOrganizationInvitation,
  getOrganizationRosterConfiguration,
  linkOrganizationMembershipProfile,
  listOrganizationInvitations,
  listOrganizationMemberships,
  listOrganizationProfiles,
  listRosterInviteLinks,
} from "../../../api";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { RosterPage } from "./controller";

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createOrganizationInvitation: vi.fn(),
    getOrganizationRosterConfiguration: vi.fn(),
    listOrganizationInvitations: vi.fn(),
  };
});

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    linkOrganizationMembershipProfile: vi.fn(),
    listOrganizationMemberships: vi.fn(),
    listOrganizationProfiles: vi.fn(),
  };
});

vi.mock("../../../api/rosterInvites", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listRosterInviteLinks: vi.fn(),
  };
});

const MOCK_CONFIG = {
  attendanceReportWarningThreshold: 3,
  onBreakTimeoutDays: 365,
  onBreakTimeoutEnabled: true,
  performerLabel: "Singer",
  rehearsalAttendanceReportsEnabled: true,
  rosterStructure: "sections_with_parts" as const,
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: true,
  rsvpFollowUpEnabled: false,
  rsvpFollowUpLeadHours: 48,
  sections: [{ code: "S", color: "#2563eb", name: "Sopranos", trackOnly: false }],
  statusAutomationEnabled: true,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: true,
  voiceParts: [{ fullName: "Soprano 1", label: "S1", sectionCode: "S" }],
};

const LINKED_PROFILE_ID = "00000000-0000-4000-8000-000000000011";
const INVITED_PROFILE_ID = "00000000-0000-4000-8000-000000000012";
const UNINVITED_PROFILE_ID = "00000000-0000-4000-8000-000000000013";

const PROFILES = [
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Linked Singer",
    email: "linked@example.test",
    globalStatus: "Active",
    id: LINKED_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "S1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Invited Singer",
    email: "invited@example.test",
    globalStatus: "Active",
    id: INVITED_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "S1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Uninvited Singer",
    email: "uninvited@example.test",
    globalStatus: "Active",
    id: UNINVITED_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "S1",
  }),
];

const MEMBERSHIPS = [
  {
    email: "linked@example.test",
    id: "mem-linked",
    name: "Linked Singer",
    profileId: LINKED_PROFILE_ID,
    role: "member" as const,
    userId: "u-linked",
    websiteEditor: false,
    websiteOnly: false,
  },
  {
    email: "orphan@example.test",
    id: "mem-orphan",
    name: "Orphan Account",
    profileId: null,
    role: "member" as const,
    userId: "u-orphan",
    websiteEditor: false,
    websiteOnly: false,
  },
];

describe("Roster integrated invitations, linking, and access status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrganizationRosterConfiguration).mockResolvedValue(MOCK_CONFIG);
    vi.mocked(listOrganizationProfiles).mockResolvedValue(PROFILES);
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: MEMBERSHIPS,
      requestId: "req-m",
      truncated: false,
    });
    vi.mocked(listOrganizationInvitations).mockResolvedValue({
      invitations: [
        {
          createdAt: "2026-12-01T00:00:00Z",
          email: "invited@example.test",
          expiresAt: "2026-12-09T00:00:00Z",
          id: "inv-1",
          role: "member",
          status: "pending",
        },
      ],
      requestId: "req-i",
      truncated: false,
    });
    vi.mocked(listRosterInviteLinks).mockResolvedValue({
      links: [],
      requestId: "req-l",
    });
  });

  it("shows Member, Invited, and No account statuses and filters by portal access", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<RosterPage actorRole="owner" enabled />);

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Linked Singer")).toBeInTheDocument();
    expect(within(table).getByText("Invited Singer")).toBeInTheDocument();
    expect(within(table).getByText("Uninvited Singer")).toBeInTheDocument();

    // Unlinked portal account callout is visible
    expect(
      screen.getByText(/1 portal account is not linked to a Roster Profile/i),
    ).toBeInTheDocument();

    // Filter to Invited (pending)
    await user.selectOptions(screen.getByLabelText("Filter by portal access"), "invited");
    expect(within(table).getByText("Invited Singer")).toBeInTheDocument();
    expect(within(table).queryByText("Linked Singer")).not.toBeInTheDocument();
    expect(within(table).queryByText("Uninvited Singer")).not.toBeInTheDocument();
  });

  it("invites an uninvited profile directly from the row menu with pre-filled email", async () => {
    const user = userEvent.setup();
    vi.mocked(createOrganizationInvitation).mockResolvedValue({
      expiresAt: "2026-12-12T00:00:00Z",
      id: "inv-new",
      requestId: "req-inv",
      status: "pending",
    });

    renderWithQueryClient(<RosterPage actorRole="owner" enabled />);
    const table = await screen.findByRole("table");

    await user.click(
      within(table).getByRole("button", { name: "More actions for Uninvited Singer" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Invite to portal" }));

    const dialog = await screen.findByRole("dialog", { name: "Invite Uninvited Singer" });
    expect(within(dialog).getByLabelText("Email address")).toHaveValue("uninvited@example.test");
    await user.click(within(dialog).getByRole("button", { name: "Create invitation" }));

    expect(createOrganizationInvitation).toHaveBeenCalledWith({
      email: "uninvited@example.test",
      role: "member",
    });
  });

  it("links an unlinked login directly to a Roster Profile and shows the Invitations & links tab", async () => {
    const user = userEvent.setup();
    vi.mocked(linkOrganizationMembershipProfile).mockResolvedValue(undefined);

    renderWithQueryClient(<RosterPage actorRole="owner" enabled />);
    const table = await screen.findByRole("table");

    await user.click(
      within(table).getByRole("button", { name: "More actions for Uninvited Singer" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Link existing login" }));

    const dialog = await screen.findByRole("dialog", { name: "Link existing login" });
    await user.click(within(dialog).getByRole("button", { name: "Link login" }));

    expect(linkOrganizationMembershipProfile).toHaveBeenCalledWith(
      "mem-orphan",
      UNINVITED_PROFILE_ID,
    );

    // Switch to Invitations & links tab via the callout button
    await user.click(screen.getByRole("button", { name: "Review & link" }));
    expect(await screen.findByRole("group", { name: "Invite by link" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Pending invitations" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Unlinked portal accounts" })).toBeInTheDocument();
  });
});
