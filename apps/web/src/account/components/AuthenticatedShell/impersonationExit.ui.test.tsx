import { act, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentAuthSession } from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";

import * as profilesApi from "../../../api/profiles";
import * as organizationApi from "../../../api/organization";
import { appQueryClient } from "../../../api/queryClient";
import type { PostSignInBootstrap } from "../../../auth/postSignIn";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { useRoute } from "./hooks";
import { AuthenticatedShell } from "./shell";

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationImpersonationStatus: vi.fn(),
    stopOrganizationImpersonation: vi.fn(),
  };
});

vi.mock("../../../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationAuthStatus: vi.fn(),
    getOrganizationBranding: vi.fn(),
    getOrganizationRosterConfiguration: vi.fn(),
  };
});

vi.mock("../../../api/platform", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPlatformMfaStatus: vi.fn().mockResolvedValue({ activePlatformAdministrator: false }),
    getPlatformOrganizationContext: vi.fn(),
  };
});

vi.mock("../../../api/notifications", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getNotificationInbox: vi.fn().mockResolvedValue({ items: [], unreadCount: 0 }),
  };
});

vi.mock("./workspaces", () => ({
  WorkspacePage: () => <div data-testid="workspace-page">Workspace</div>,
  WorkspacePageLoading: () => <div>Loading…</div>,
}));

describe("useRoute navigation safety", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin");
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("rejects javascript: and protocol-relative or cross-origin URLs without calling location.assign", async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign: assignSpy,
        hash: "",
        hostname: "choir.example.test",
        origin: "https://choir.example.test",
        pathname: "/admin",
        search: "",
      },
    });
    const pushStateSpy = vi.spyOn(window.history, "pushState");
    const { result } = renderHook(() => useRoute());

    await expect(result.current[1]("javascript:alert(1)")).resolves.toBe(false);
    await expect(result.current[1]("//evil.example.test/steal")).resolves.toBe(false);
    await expect(result.current[1]("https://evil.example.test/steal")).resolves.toBe(false);
    await expect(result.current[1]("/admin\\evil")).resolves.toBe(false);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(pushStateSpy).not.toHaveBeenCalled();

    await act(async () => {
      await expect(result.current[1]("/admin/roster?tab=members")).resolves.toBe(true);
    });
    expect(pushStateSpy).toHaveBeenCalledWith(null, "", "/admin/roster?tab=members");
  });
});

describe("AuthenticatedShell impersonation exit error handling", () => {
  const currentSession: NonNullable<CurrentAuthSession> = {
    session: {
      createdAt: pastIsoDate({ days: 1 }),
      expiresAt: futureIsoDate({ days: 7 }),
      id: "session-1",
      updatedAt: pastIsoDate({ days: 1 }),
      userId: "user-admin-1",
    },
    user: {
      createdAt: pastIsoDate({ days: 30 }),
      email: "admin@example.test",
      emailVerified: true,
      id: "user-admin-1",
      name: "Admin User",
      twoFactorEnabled: true,
      updatedAt: pastIsoDate({ days: 1 }),
    },
  };

  const impersonationActive = {
    active: true,
    impersonatedProfile: {
      displayName: "Pat Singer",
      id: "profile-pat",
      voicePart: "Soprano 1",
    },
    requestId: "req-imp-1",
  };

  const rosterConfiguration = {
    attendanceReportWarningThreshold: 3,
    onBreakTimeoutDays: 90,
    onBreakTimeoutEnabled: false,
    performerLabel: "Singer",
    rehearsalAttendanceReportsEnabled: false,
    rosterStructure: "sections_with_parts" as const,
    rsvpEmergencyCancelEnabled: false,
    rsvpExpiryEnabled: false,
    rsvpFollowUpEnabled: false,
    rsvpFollowUpLeadHours: 24,
    sections: [],
    statusAutomationEnabled: false,
    statusAutomationMissThreshold: 3,
    statusAutomationRecoveryEnabled: false,
    voiceParts: [],
  };

  const organizationAuthStatus = {
    boxOffice: false,
    boxOfficeOnly: false,
    mfaRequired: false,
    mfaSatisfied: true,
    mfaSatisfiedBy: null,
    mfaVerifiedUntil: null,
    organizationId: "org-1",
    profileLinked: true,
    requestId: "req-auth-status-1",
    role: "owner" as const,
    twoFactorEnabled: false,
    twoFactorVerified: false,
    websiteEditor: false,
    websiteOnly: false,
    bootstrap: {
      branding: {
        logoFileId: null,
        organizationId: "org-1",
        organizationName: "Example Choir",
        physicalAddress: null,
      },
      impersonation: impersonationActive,
      modules: [
        { category: "people" as const, enabled: true, id: "roster" as const, label: "Roster" },
      ],
      rosterConfiguration,
    },
  };

  function createBootstrap(host: string): PostSignInBootstrap {
    return {
      host,
      modules: organizationAuthStatus.bootstrap.modules,
      organizationAuthStatus,
      userId: currentSession.user.id,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/schedule");
    vi.mocked(organizationApi.getOrganizationAuthStatus).mockResolvedValue(organizationAuthStatus);
    vi.mocked(organizationApi.getOrganizationBranding).mockResolvedValue({
      logoFileId: null,
      organizationId: "org-1",
      organizationName: "Example Choir",
      physicalAddress: null,
    });
    vi.mocked(organizationApi.getOrganizationRosterConfiguration).mockResolvedValue(
      rosterConfiguration,
    );
    vi.mocked(profilesApi.getOrganizationImpersonationStatus).mockResolvedValue(
      impersonationActive,
    );
  });

  it("keeps the impersonation banner, cache, and route intact on API failure, then exits cleanly on retry", async () => {
    const user = userEvent.setup();
    const clearSpy = vi.spyOn(appQueryClient, "clear");
    vi.mocked(profilesApi.stopOrganizationImpersonation)
      .mockRejectedValueOnce(new Error("Impersonation service unavailable"))
      .mockResolvedValueOnce({ active: false, requestId: "req-imp-stop" });

    renderWithQueryClient(
      <AuthenticatedShell
        baseHostname="example.test"
        baseHostnameResolved
        currentSession={currentSession}
        initialLogoFileId={null}
        initialOrganizationName="Example Choir"
        initialPlatformMfaStatus={null}
        onSignedOut={vi.fn()}
        shellBootstrap={createBootstrap(window.location.host)}
      />,
    );

    const banner = await screen.findByRole("status", { name: "Impersonation status" });
    expect(banner).toHaveTextContent("Viewing as Pat Singer (Soprano 1)");

    const exitButton = screen.getByRole("button", { name: "Exit Impersonation" });
    await user.click(exitButton);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Impersonation service unavailable");
    expect(banner).toContainElement(alert);
    expect(clearSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/schedule");

    await user.click(exitButton);

    await waitFor(() => {
      expect(
        screen.queryByRole("status", { name: "Impersonation status" }),
      ).not.toBeInTheDocument();
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/admin/roster");
  });
});
