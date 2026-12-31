import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { organizationProfileSchema, type CurrentAuthSession } from "@choir/contracts";

import {
  createOrganizationProfile,
  linkOrganizationMembershipProfile,
  listOrganizationMemberships,
} from "../../../api/profiles";
import { UnlinkedAdminBanner } from "./UnlinkedAdminBanner";

vi.mock("../../../api/profiles", () => ({
  createOrganizationProfile: vi.fn(),
  linkOrganizationMembershipProfile: vi.fn(),
  listOrganizationMemberships: vi.fn(),
}));

const SESSION: NonNullable<CurrentAuthSession> = {
  session: {
    createdAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
    id: "sess-1",
    updatedAt: "2026-12-01T00:00:00.000Z",
    userId: "user-admin",
  },
  user: {
    createdAt: "2026-12-01T00:00:00.000Z",
    email: "admin@example.test",
    emailVerified: true,
    id: "user-admin",
    name: "Platform Administrator",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
};

function renderBanner(onNavigate = vi.fn(), onProfileLinked = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <UnlinkedAdminBanner
          currentSession={SESSION}
          onNavigate={onNavigate}
          onProfileLinked={onProfileLinked}
        />
      </QueryClientProvider>,
    ),
    onNavigate,
    onProfileLinked,
  };
}

describe("UnlinkedAdminBanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("links to Roster invitations & links instead of /admin/members", async () => {
    const user = userEvent.setup();
    const { onNavigate } = renderBanner();

    const link = screen.getByRole("link", { name: "Link existing in Roster" });
    expect(link).toHaveAttribute("href", "/admin/roster?section=invitations");

    await user.click(link);
    expect(onNavigate).toHaveBeenCalledWith("/admin/roster?section=invitations");
  });

  it("creates and links a directory-hidden administrative Profile in one click", async () => {
    const user = userEvent.setup();
    vi.mocked(listOrganizationMemberships).mockResolvedValue({
      memberships: [
        {
          boxOffice: false,
          boxOfficeOnly: false,
          email: "admin@example.test",
          id: "mem-admin",
          name: "Platform Administrator",
          profileId: null,
          role: "owner",
          userId: "user-admin",
        },
      ],
      requestId: "req-1",
      truncated: false,
    });
    vi.mocked(createOrganizationProfile).mockResolvedValue(
      organizationProfileSchema.parse({
        createdAt: "2026-12-01T00:00:00.000Z",
        displayName: "Platform Administrator",
        email: "admin@example.test",
        globalStatus: "Active",
        id: "55555555-5555-4555-8555-555555555555",
        receiveAdminNotifications: true,
        receiveFinancialAlerts: true,
        receiveRsvpDeclineNotices: true,
        showInDirectory: false,
        updatedAt: "2026-12-01T00:00:00.000Z",
        voicePart: "",
      }),
    );
    vi.mocked(linkOrganizationMembershipProfile).mockResolvedValue(undefined);

    const { onProfileLinked } = renderBanner();

    await user.click(screen.getByRole("button", { name: "Create & link my Profile" }));

    await waitFor(() => {
      expect(onProfileLinked).toHaveBeenCalledTimes(1);
    });
    expect(createOrganizationProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Platform Administrator",
        receiveAdminNotifications: true,
        receiveFinancialAlerts: true,
        receiveRsvpDeclineNotices: true,
        showInDirectory: false,
      }),
      "admin@example.test",
    );
    expect(linkOrganizationMembershipProfile).toHaveBeenCalledWith(
      "mem-admin",
      "55555555-5555-4555-8555-555555555555",
    );
  });
});
