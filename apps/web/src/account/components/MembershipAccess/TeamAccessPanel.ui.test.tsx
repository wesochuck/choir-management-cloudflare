import { organizationProfileSchema } from "@choir/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  cancelOrganizationInvitation,
  createOrganizationInvitation,
  createOrganizationProfile,
  getCurrentSession,
  linkOrganizationMembershipProfile,
  listOrganizationInvitations,
  listOrganizationMemberships,
  listOrganizationProfiles,
  updateOrganizationBoxOfficeAccess,
  updateOrganizationMemberRole,
  updateOrganizationWebsiteAccess,
} from "../../../api";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { TeamAccessPanel } from "./TeamAccessPanel";

vi.mock("../../../api/account", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    cancelOrganizationInvitation: vi.fn(),
    createOrganizationInvitation: vi.fn(),
    listOrganizationInvitations: vi.fn(),
    updateOrganizationBoxOfficeAccess: vi.fn(),
    updateOrganizationWebsiteAccess: vi.fn(),
  };
});

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createOrganizationProfile: vi.fn(),
    linkOrganizationMembershipProfile: vi.fn(),
    listOrganizationMemberships: vi.fn(),
    listOrganizationProfiles: vi.fn(),
    updateOrganizationMemberRole: vi.fn(),
  };
});

const OWNER_PROFILE_ID = "00000000-0000-4000-8000-000000000001";
const SAM_PROFILE_ID = "00000000-0000-4000-8000-000000000002";
const SINGER_PROFILE_ID = "00000000-0000-4000-8000-000000000003";
const ALEX_PROFILE_ID = "00000000-0000-4000-8000-000000000004";

const MOCK_MEMBERSHIPS = [
  {
    email: "owner@example.test",
    id: "mem-owner",
    name: "Olivia Owner",
    profileId: OWNER_PROFILE_ID,
    role: "owner" as const,
    userId: "user-owner",
    websiteEditor: false,
    websiteOnly: false,
  },
  {
    email: "admin@example.test",
    id: "mem-admin",
    name: "Alex Admin",
    profileId: null,
    role: "administrator" as const,
    userId: "user-admin",
    websiteEditor: false,
    websiteOnly: false,
  },
  {
    email: "webeditor@example.test",
    id: "mem-web",
    name: "Wendy Web",
    profileId: null,
    role: "member" as const,
    userId: "user-web",
    websiteEditor: true,
    websiteOnly: true,
  },
  {
    email: "singer-web@example.test",
    id: "mem-singer-web",
    name: "Sam SingerWeb",
    profileId: SAM_PROFILE_ID,
    role: "member" as const,
    userId: "user-sam",
    websiteEditor: true,
    websiteOnly: false,
  },
  {
    email: "singer@example.test",
    id: "mem-singer",
    name: "Regular Singer",
    profileId: SINGER_PROFILE_ID,
    role: "member" as const,
    userId: "user-singer",
    websiteEditor: false,
    websiteOnly: false,
  },
];

const MOCK_PROFILES = [
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Olivia Owner",
    email: "owner@example.test",
    globalStatus: "Active",
    id: OWNER_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "S1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Sam SingerWeb",
    email: "singer-web@example.test",
    globalStatus: "Active",
    id: SAM_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "A1",
  }),
  organizationProfileSchema.parse({
    createdAt: "2026-12-01T00:00:00Z",
    displayName: "Regular Singer",
    email: "singer@example.test",
    globalStatus: "Active",
    id: SINGER_PROFILE_ID,
    updatedAt: "2026-12-01T00:00:00Z",
    voicePart: "T1",
  }),
];

describe("TeamAccessPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCurrentSession).mockResolvedValue({
      session: {
        createdAt: "2026-12-01T00:00:00Z",
        expiresAt: "2026-12-31T00:00:00Z",
        id: "sess-1",
        updatedAt: "2026-12-01T00:00:00Z",
        userId: "user-owner",
      },
      user: {
        createdAt: "2026-12-01T00:00:00Z",
        email: "owner@example.test",
        emailVerified: true,
        id: "user-owner",
        name: "Olivia Owner",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    });
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: MOCK_MEMBERSHIPS,
      requestId: "req-m",
      truncated: false,
    });
    vi.mocked(listOrganizationProfiles).mockResolvedValue(MOCK_PROFILES);
    vi.mocked(listOrganizationInvitations).mockResolvedValue({
      invitations: [
        {
          createdAt: "2026-12-01T00:00:00Z",
          email: "newadmin@example.test",
          expiresAt: "2026-12-09T00:00:00Z",
          id: "inv-admin",
          role: "administrator",
          status: "pending",
        },
        {
          createdAt: "2026-12-01T00:00:00Z",
          email: "newsinger@example.test",
          expiresAt: "2026-12-09T00:00:00Z",
          id: "inv-member",
          role: "member",
          status: "pending",
        },
      ],
      requestId: "req-i",
      truncated: false,
    });
  });

  it("defaults to elevated team members and lets admins switch to all portal accounts to promote a roster member", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrganizationMemberRole).mockResolvedValue({
      membershipId: "mem-singer",
      organizationId: "org-1",
      previousRole: "member",
      requestId: "req-r",
      role: "administrator",
    });

    renderWithQueryClient(<TeamAccessPanel actorRole="owner" enabled={true} />);

    // Default "Team" filter shows Owner, Admin, Website-only editor, and Roster member with Website Editor access
    const table = await screen.findByRole("table");
    expect(within(table).getByText("owner@example.test")).toBeInTheDocument();
    expect(within(table).getByText("admin@example.test")).toBeInTheDocument();
    expect(within(table).getByText("webeditor@example.test")).toBeInTheDocument();
    expect(within(table).getByText("singer-web@example.test")).toBeInTheDocument();
    expect(within(table).queryByText("singer@example.test")).not.toBeInTheDocument();

    // Unlinked admin callout is visible
    expect(
      screen.getByRole("alert", { name: "Administrators without a linked Profile" }),
    ).toBeInTheDocument();

    // Pending team invitations filters out member-only invites when roster is enabled
    expect(screen.getByText("newadmin@example.test")).toBeInTheDocument();
    expect(screen.queryByText("newsinger@example.test")).not.toBeInTheDocument();

    // Switch filter to All portal accounts to reveal and promote Regular Singer
    await user.selectOptions(screen.getByLabelText("Filter by access level"), "all");
    expect(await within(table).findByText("singer@example.test")).toBeInTheDocument();

    const actionsTrigger = within(table).getByRole("button", {
      name: "Actions for Regular Singer",
    });
    await user.click(actionsTrigger);
    await user.click(await screen.findByRole("menuitem", { name: "Change role" }));

    const dialog = await screen.findByRole("dialog", { name: "Change member role" });
    await user.selectOptions(within(dialog).getByLabelText("Organization role"), "administrator");
    await user.click(within(dialog).getByRole("button", { name: "Save role" }));

    expect(updateOrganizationMemberRole).toHaveBeenCalledWith(
      "mem-singer",
      "administrator",
      "member",
    );
  });

  it("invites a team member via dialog defaulting to Organization Administrator", async () => {
    const user = userEvent.setup();
    vi.mocked(createOrganizationInvitation).mockResolvedValue({
      expiresAt: "2026-12-12T00:00:00Z",
      id: "inv-new",
      requestId: "req-new",
      status: "pending",
    });

    renderWithQueryClient(<TeamAccessPanel actorRole="owner" enabled={true} />);
    await screen.findByRole("table");

    await user.click(screen.getByRole("button", { name: "Invite team member" }));
    const dialog = await screen.findByRole("dialog", { name: "Invite team member" });
    expect(within(dialog).getByLabelText("Organization role")).toHaveValue("administrator");

    await user.type(within(dialog).getByLabelText("Email address"), "director@example.test");
    await user.click(within(dialog).getByRole("button", { name: "Create invitation" }));

    expect(createOrganizationInvitation).toHaveBeenCalledWith({
      email: "director@example.test",
      role: "administrator",
    });
  });

  it("omits Roster Profile lookups and shows all pending invitations when roster module is disabled", async () => {
    renderWithQueryClient(
      <TeamAccessPanel actorRole="owner" enabled={true} rosterModuleEnabled={false} />,
    );

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Olivia Owner")).toBeInTheDocument();
    expect(listOrganizationProfiles).not.toHaveBeenCalled();
    expect(screen.queryByRole("columnheader", { name: /Roster Profile/ })).not.toBeInTheDocument();
    expect(screen.getByText("newadmin@example.test")).toBeInTheDocument();
    expect(screen.getByText("newsinger@example.test")).toBeInTheDocument();
  });

  it("supports creating and linking a Profile for an unlinked admin and toggling website access", async () => {
    const user = userEvent.setup();
    vi.mocked(createOrganizationProfile).mockResolvedValue(
      organizationProfileSchema.parse({
        createdAt: "2026-12-01T00:00:00Z",
        displayName: "Alex Admin",
        email: "admin@example.test",
        globalStatus: "Active",
        id: ALEX_PROFILE_ID,
        updatedAt: "2026-12-01T00:00:00Z",
        voicePart: "",
      }),
    );
    vi.mocked(linkOrganizationMembershipProfile).mockResolvedValue(undefined);
    vi.mocked(updateOrganizationWebsiteAccess).mockResolvedValue(undefined);
    vi.mocked(cancelOrganizationInvitation).mockResolvedValue({
      id: "inv-admin",
      requestId: "req-cancel",
      status: "canceled",
    });

    renderWithQueryClient(<TeamAccessPanel actorRole="owner" enabled={true} />);
    const table = await screen.findByRole("table");

    await user.click(
      within(table).getByRole("button", { name: "Create and link Profile for Alex Admin" }),
    );
    expect(createOrganizationProfile).toHaveBeenCalled();
    expect(linkOrganizationMembershipProfile).toHaveBeenCalledWith("mem-admin", ALEX_PROFILE_ID);
  });

  it("filters Box Office accounts and toggles Box Office access for an existing member", async () => {
    const user = userEvent.setup();
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: [
        ...MOCK_MEMBERSHIPS,
        {
          boxOffice: true,
          boxOfficeOnly: true,
          email: "boxoffice@example.test",
          id: "mem-box-only",
          name: "Bea BoxOffice",
          profileId: null,
          role: "member" as const,
          userId: "user-box-only",
        },
      ],
      requestId: "req-mem-bo",
      truncated: false,
    });
    vi.mocked(updateOrganizationBoxOfficeAccess).mockResolvedValue(undefined);

    renderWithQueryClient(<TeamAccessPanel actorRole="owner" enabled={true} />);
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Bea BoxOffice")).toBeInTheDocument();
    expect(within(table).getByText("Box Office-only")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by access level"), "boxOffice");
    expect(within(table).getByText("Bea BoxOffice")).toBeInTheDocument();
    expect(within(table).queryByText("Olivia Owner")).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by access level"), "all");
    await user.click(within(table).getByRole("button", { name: "Actions for Regular Singer" }));
    await user.click(await screen.findByRole("menuitem", { name: "Grant box office access" }));
    expect(updateOrganizationBoxOfficeAccess).toHaveBeenCalledWith("mem-singer", true);
  });
});
