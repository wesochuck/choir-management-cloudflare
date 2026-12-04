import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type {
  CurrentAuthSession,
  OrganizationAuthStatusResponse,
  OrganizationInvitationSummary,
  OrganizationMembershipSummary,
  OrganizationProfile,
} from "@choir/contracts";
import { organizationProfileSchema } from "@choir/contracts";
import type * as BrowserApi from "../api";
import { renderWithQueryClient as render } from "../shared/queryTestUtils";
import { OrganizationInvitations } from "./OrganizationInvitations";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof BrowserApi>();
  class MockAuthApiError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(message: string, status = 400, code = "error") {
      super(message);
      this.name = "AuthApiError";
      this.status = status;
      this.code = code;
    }
  }
  return {
    ...actual,
    AuthApiError: MockAuthApiError,
    cancelOrganizationInvitation: vi.fn(),
    createOrganizationInvitation: vi.fn(),
    getCurrentSession: vi.fn(),
    linkOrganizationMembershipProfile: vi.fn(),
    listOrganizationInvitations: vi.fn(),
    listOrganizationMemberships: vi.fn(),
    listOrganizationProfiles: vi.fn(),
    updateOrganizationMemberRole: vi.fn(),
  };
});

vi.mock("../api/profiles", () => ({
  createOrganizationProfile: vi.fn(),
}));

import {
  AuthApiError,
  getCurrentSession,
  linkOrganizationMembershipProfile,
  listOrganizationInvitations,
  listOrganizationMemberships,
  listOrganizationProfiles,
  updateOrganizationMemberRole,
} from "../api";

const MOCK_INVITATIONS: OrganizationInvitationSummary[] = [];

const MOCK_PROFILES: OrganizationProfile[] = [
  organizationProfileSchema.parse({
    createdAt: new Date().toISOString(),
    displayName: "Alice Smith",
    id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    updatedAt: new Date().toISOString(),
  }),
];

const MOCK_MEMBERSHIPS: OrganizationMembershipSummary[] = [
  {
    email: "alice@example.com",
    id: "mem-alice",
    name: "Alice Smith",
    profileId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    role: "member",
    userId: "user-alice",
  },
  {
    email: "bob-admin@example.com",
    id: "mem-bob",
    name: "Bob Admin",
    profileId: null,
    role: "administrator",
    userId: "user-bob",
  },
  {
    email: "owner@example.com",
    id: "mem-owner",
    name: "Owner User",
    profileId: null,
    role: "owner",
    userId: "user-owner",
  },
];

const MOCK_SESSION_OWNER: CurrentAuthSession = {
  session: {
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    id: "session-1",
    updatedAt: new Date().toISOString(),
    userId: "user-owner",
  },
  user: {
    createdAt: new Date().toISOString(),
    email: "owner@example.com",
    emailVerified: true,
    id: "user-owner",
    name: "Owner User",
    twoFactorEnabled: true,
    updatedAt: new Date().toISOString(),
  },
};

const OWNER_CONTEXT: OrganizationAuthStatusResponse = {
  mfaRequired: false,
  mfaSatisfied: true,
  mfaSatisfiedBy: null,
  mfaVerifiedUntil: null,
  organizationId: "org-1",
  profileLinked: true,
  requestId: "req-1",
  role: "owner",
  twoFactorEnabled: true,
  twoFactorVerified: true,
};

const ADMIN_CONTEXT: OrganizationAuthStatusResponse = {
  mfaRequired: false,
  mfaSatisfied: true,
  mfaSatisfiedBy: null,
  mfaVerifiedUntil: null,
  organizationId: "org-1",
  profileLinked: true,
  requestId: "req-1",
  role: "administrator",
  twoFactorEnabled: true,
  twoFactorVerified: true,
};

describe("OrganizationInvitations membership role management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listOrganizationInvitations).mockResolvedValue({
      invitations: MOCK_INVITATIONS,
      requestId: "req-1",
      truncated: false,
    });
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: MOCK_MEMBERSHIPS,
      requestId: "req-1",
      truncated: false,
    });
    vi.mocked(listOrganizationProfiles).mockResolvedValue(MOCK_PROFILES);
    vi.mocked(getCurrentSession).mockResolvedValue(MOCK_SESSION_OWNER);
  });

  it("renders Organization Memberships table with role badges and row action menus", async () => {
    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const membershipsGroup = screen.getByRole("group", { name: "Organization Memberships" });
    const table = within(membershipsGroup).getByRole("table");

    expect(within(table).getByText("alice@example.com")).toBeInTheDocument();
    expect(within(table).getByText("Bob Admin")).toBeInTheDocument();
    expect(within(table).getByText("Owner User")).toBeInTheDocument();

    expect(within(table).getByText("Organization Member")).toBeInTheDocument();
    expect(within(table).getByText("Organization Administrator")).toBeInTheDocument();
    expect(within(table).getByText("Organization Owner")).toBeInTheDocument();

    expect(
      within(table).getByRole("button", { name: "Actions for Alice Smith" }),
    ).toBeInTheDocument();
  });

  it("opens dialog from Actions menu, allows selecting new role, displays owner promotion notice, and saves role", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrganizationMemberRole).mockResolvedValue({
      membershipId: "mem-alice",
      organizationId: "org-1",
      previousRole: "member",
      requestId: "req-update",
      role: "owner",
    });

    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const table = within(screen.getByRole("group", { name: "Organization Memberships" })).getByRole(
      "table",
    );
    await user.click(within(table).getByRole("button", { name: "Actions for Alice Smith" }));
    await user.click(screen.getByRole("menuitem", { name: "Change role" }));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("Change member role")).toBeInTheDocument();

    const roleSelect = within(dialog).getByLabelText("Organization role");
    expect(roleSelect).toHaveValue("member");

    // Select "owner"
    await user.selectOptions(roleSelect, "owner");
    expect(
      within(dialog).getByText(/Promoting to Organization Owner grants full management access/i),
    ).toBeInTheDocument();

    // Click Save role
    const saveButton = within(dialog).getByRole("button", { name: "Save role" });
    await user.click(saveButton);

    expect(updateOrganizationMemberRole).toHaveBeenCalledWith("mem-alice", "owner", "member");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(
      screen.getByText("Role updated to Organization Owner for Alice Smith."),
    ).toBeInTheDocument();
  });

  it("preserves draft on error and displays error alert", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrganizationMemberRole).mockRejectedValue(
      new AuthApiError("Failed to update role. Please try again.", 400, "bad_request"),
    );

    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const table = within(screen.getByRole("group", { name: "Organization Memberships" })).getByRole(
      "table",
    );
    await user.click(within(table).getByRole("button", { name: "Actions for Alice Smith" }));
    await user.click(screen.getByRole("menuitem", { name: "Change role" }));

    const dialog = screen.getByRole("dialog");
    const roleSelect = within(dialog).getByLabelText("Organization role");

    await user.selectOptions(roleSelect, "administrator");
    await user.click(within(dialog).getByRole("button", { name: "Save role" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Failed to update role. Please try again.",
      );
    });

    // Draft is preserved
    expect(roleSelect).toHaveValue("administrator");
  });

  it("administrator cannot change their own role or owner role", async () => {
    const user = userEvent.setup();
    const mockSessionAdmin: CurrentAuthSession = {
      session: {
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        id: "session-2",
        updatedAt: new Date().toISOString(),
        userId: "user-bob",
      },
      user: {
        createdAt: new Date().toISOString(),
        email: "bob-admin@example.com",
        emailVerified: true,
        id: "user-bob",
        name: "Bob Admin",
        twoFactorEnabled: true,
        updatedAt: new Date().toISOString(),
      },
    };
    vi.mocked(getCurrentSession).mockResolvedValue(mockSessionAdmin);

    render(<OrganizationInvitations context={ADMIN_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const table = within(screen.getByRole("group", { name: "Organization Memberships" })).getByRole(
      "table",
    );

    // Admin can change Alice's role (member)
    await user.click(within(table).getByRole("button", { name: "Actions for Alice Smith" }));
    expect(screen.getByRole("menuitem", { name: "Change role" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Admin cannot change their own role (Bob Admin)
    await user.click(within(table).getByRole("button", { name: "Actions for Bob Admin" }));
    expect(screen.queryByRole("menuitem", { name: "Change role" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Admin cannot change Owner User's role
    await user.click(within(table).getByRole("button", { name: "Actions for Owner User" }));
    expect(screen.queryByRole("menuitem", { name: "Change role" })).not.toBeInTheDocument();
  });

  it("shows invite links as a section of Membership invitations", () => {
    render(<OrganizationInvitations context={ADMIN_CONTEXT} />);

    const inviteByLinkSection = screen.getByRole("group", { name: "Invite by link" });
    expect(inviteByLinkSection).toBeInTheDocument();
    expect(within(inviteByLinkSection).getByLabelText("Link label")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Roster invite links" })).not.toBeInTheDocument();
  });

  it("displays warning for unlinked administrators with Create and link action", async () => {
    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    expect(
      screen.getByRole("alert", { name: "Administrators without a linked Profile" }),
    ).toBeInTheDocument();

    const table = within(screen.getByRole("group", { name: "Organization Memberships" })).getByRole(
      "table",
    );
    expect(
      within(table).getByRole("button", { name: "Create and link Profile for Bob Admin" }),
    ).toBeInTheDocument();
  });

  it("shows profile link required warning and disables save when promoting unlinked member to administrator", async () => {
    const user = userEvent.setup();
    const unlinkedMember: OrganizationMembershipSummary = {
      email: "unlinked@example.com",
      id: "mem-unlinked",
      name: "Unlinked Singer",
      profileId: null,
      role: "member",
      userId: "user-unlinked",
    };
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: [unlinkedMember],
      requestId: "req-1",
      truncated: false,
    });

    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const table = within(screen.getByRole("group", { name: "Organization Memberships" })).getByRole(
      "table",
    );
    await user.click(within(table).getByRole("button", { name: "Actions for Unlinked Singer" }));
    await user.click(screen.getByRole("menuitem", { name: "Change role" }));

    const dialog = screen.getByRole("dialog", { name: "Change member role" });
    expect(dialog).toBeInTheDocument();

    const roleSelect = within(dialog).getByLabelText("Organization role");
    await user.selectOptions(roleSelect, "administrator");

    expect(
      within(dialog).getByText(
        /A linked Organization Profile is required to assign an Administrator or Owner role/,
      ),
    ).toBeInTheDocument();

    const saveButton = within(dialog).getByRole("button", { name: "Save role" });
    expect(saveButton).toBeDisabled();
  });

  it("filters memberships by search, role, and link status, and links a profile inline", async () => {
    const user = userEvent.setup();
    const unlinkedProfile = organizationProfileSchema.parse({
      createdAt: new Date().toISOString(),
      displayName: "Bob Tenor",
      id: "11111111-1111-4111-8111-111111111111",
      updatedAt: new Date().toISOString(),
    });
    vi.mocked(listOrganizationProfiles).mockResolvedValue([...MOCK_PROFILES, unlinkedProfile]);
    vi.mocked(linkOrganizationMembershipProfile).mockResolvedValue(undefined);

    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const membershipsGroup = screen.getByRole("group", { name: "Organization Memberships" });
    const searchInput = within(membershipsGroup).getByLabelText("Search Organization Memberships");
    const roleFilter = within(membershipsGroup).getByLabelText("Filter by role");
    const linkFilter = within(membershipsGroup).getByLabelText("Filter by Profile link status");

    await user.selectOptions(linkFilter, "unlinked");
    let table = within(membershipsGroup).getByRole("table");
    expect(within(table).queryByText("alice@example.com")).not.toBeInTheDocument();
    expect(within(table).getByText("Bob Admin")).toBeInTheDocument();

    await user.selectOptions(roleFilter, "administrator");
    expect(within(table).queryByText("Owner User")).not.toBeInTheDocument();
    expect(within(table).getByText("Bob Admin")).toBeInTheDocument();

    await user.type(searchInput, "bob-admin");
    expect(within(table).getByText("Bob Admin")).toBeInTheDocument();

    // Selecting a new Profile reveals the Save button
    const profileSelect = within(table).getByLabelText("Organization Profile for Bob Admin");
    await user.selectOptions(profileSelect, unlinkedProfile.id);

    const saveLinkButton = within(table).getByRole("button", {
      name: "Link Profile for Bob Admin",
    });
    await user.click(saveLinkButton);

    expect(linkOrganizationMembershipProfile).toHaveBeenCalledWith("mem-bob", unlinkedProfile.id);
    await waitFor(() => {
      expect(screen.getByText("Profile linked for bob-admin@example.com.")).toBeInTheDocument();
    });

    // Clear filters and verify Alice is visible again
    await user.clear(searchInput);
    await user.selectOptions(roleFilter, "all");
    await user.selectOptions(linkFilter, "all");
    table = within(membershipsGroup).getByRole("table");
    expect(within(table).getByText("alice@example.com")).toBeInTheDocument();
  });

  it("paginates Organization Memberships and resets to page 1 when filtering", async () => {
    const user = userEvent.setup();
    const manyMemberships: OrganizationMembershipSummary[] = Array.from(
      { length: 30 },
      (_, index) => {
        const num = String(index + 1).padStart(2, "0");
        return {
          email: `member${num}@example.com`,
          id: `mem-${num}`,
          name: `Member ${num}`,
          profileId: null,
          role: "member",
          userId: `user-${num}`,
        };
      },
    );
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: manyMemberships,
      requestId: "req-1",
      truncated: false,
    });

    render(<OrganizationInvitations context={OWNER_CONTEXT} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Organization Memberships" })).toBeInTheDocument();
    });

    const membershipsGroup = screen.getByRole("group", { name: "Organization Memberships" });
    const table = within(membershipsGroup).getByRole("table");

    // Page 1 shows 25 of 30
    expect(within(membershipsGroup).getByText("1–25 of 30 items")).toBeInTheDocument();
    expect(within(table).getByText("Member 01")).toBeInTheDocument();
    expect(within(table).queryByText("Member 26")).not.toBeInTheDocument();

    // Go to Page 2
    await user.click(within(membershipsGroup).getByRole("button", { name: "Next page" }));
    expect(within(membershipsGroup).getByText("26–30 of 30 items")).toBeInTheDocument();
    expect(within(table).getByText("Member 26")).toBeInTheDocument();
    expect(within(table).queryByText("Member 01")).not.toBeInTheDocument();

    // Filtering resets back to page 1
    await user.type(
      within(membershipsGroup).getByLabelText("Search Organization Memberships"),
      "Member 01",
    );
    expect(within(table).getByText("Member 01")).toBeInTheDocument();
  });
});
