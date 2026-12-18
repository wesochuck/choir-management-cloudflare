import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishedOrganizationProjectionSchema } from "@choir/contracts";

import { App } from "./App";
import * as api from "./api";
import * as postSignIn from "./auth/postSignIn";
import { setSessionHint } from "./auth/sessionHint";

vi.mock("./api/account", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
    signOut: vi.fn(),
  };
});

vi.mock("./api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationDashboardSummary: vi.fn(),
  };
});

vi.mock("./api/health", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getHealth: vi.fn(),
  };
});

vi.mock("./api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationAuthStatus: vi.fn(),
    getOrganizationModuleState: vi.fn(),
  };
});

vi.mock("./api/platform", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPlatformMfaStatus: vi.fn(),
  };
});

vi.mock("./api/public", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPublishedOrganizationProjection: vi.fn(),
  };
});

const mockProjection = publishedOrganizationProjectionSchema.parse({
  generatedAt: "2026-07-20T12:00:00.000Z",
  organizationId: "11111111-1111-4111-8111-111111111111",
  payload: {
    mediaFileIds: [],
    organizationName: "Test Chorus",
    performances: [],
    settings: {
      aboutUsText: "We sing songs.",
      bodyFont: "system",
      contactEmail: "info@example.test",
      enabledNavigation: [],
      headerFont: "system",
      heroFileId: null,
      heroHeadline: "Welcome to Test Chorus",
      heroSubtitle: "A community choir",
      historyText: "",
      logoFileId: null,
      showBrandingHeaderFooter: false,
    },
    ticketBundles: [],
    timezone: "America/New_York",
  },
  version: 1,
});

describe("App startup network optimization (#317)", () => {
  const originalLocationHref = window.location.href;

  beforeEach(() => {
    vi.clearAllMocks();
    setSessionHint(false);
  });

  afterEach(() => {
    window.history.pushState({}, "", originalLocationHref);
    setSessionHint(false);
  });

  it("on anonymous visit to published Organization home page (/), calls getPublishedOrganizationProjection once and skips getHealth and getCurrentSession", async () => {
    setSessionHint(false);
    window.history.pushState({}, "", "/");
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue(mockProjection);

    render(<App />);

    await screen.findByRole("heading", { name: "Welcome to Test Chorus" });

    expect(api.getPublishedOrganizationProjection).toHaveBeenCalledTimes(1);
    expect(api.getHealth).not.toHaveBeenCalled();
    expect(api.getCurrentSession).not.toHaveBeenCalled();
  });

  it("on visit to published Organization page with active session hint, verifies session and renders dashboard link", async () => {
    setSessionHint(true);
    window.history.pushState({}, "", "/");
    vi.mocked(api.getCurrentSession).mockResolvedValue({
      session: {
        activeOrganizationId: "11111111-1111-4111-8111-111111111111",
        createdAt: "2026-07-20T12:00:00.000Z",
        expiresAt: "2026-07-27T12:00:00.000Z",
        id: "session-1",
        ipAddress: "127.0.0.1",
        updatedAt: "2026-07-20T12:00:00.000Z",
        userAgent: "TestBrowser",
        userId: "user-1",
      },
      user: {
        createdAt: "2026-07-20T12:00:00.000Z",
        email: "singer@example.test",
        emailVerified: true,
        id: "user-1",
        image: null,
        name: "Test Singer",
        twoFactorEnabled: false,
        updatedAt: "2026-07-20T12:00:00.000Z",
      },
    });
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue(mockProjection);

    render(<App />);

    await screen.findByRole("heading", { name: "Welcome to Test Chorus" });
    expect(await screen.findByRole("link", { name: "My dashboard" })).toBeInTheDocument();
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1);
    expect(api.getHealth).not.toHaveBeenCalled();
  });

  it("on visit to standalone public route like /tickets, skips health and session check on initial load", async () => {
    setSessionHint(false);
    window.history.pushState({}, "", "/tickets");

    render(<App />);

    expect(api.getHealth).not.toHaveBeenCalled();
    expect(api.getCurrentSession).not.toHaveBeenCalled();
    await screen.findByRole("heading", { name: "Tickets" });
  });

  it("on visit to unpublished home page (/), triggers health and session check to determine platform fallback", async () => {
    setSessionHint(false);
    window.history.pushState({}, "", "/");
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue(null);
    vi.mocked(api.getHealth).mockResolvedValue({
      baseHostname: "localhost",
      environment: "local",
      fingerprint: "cloudflare-worker",
      requestId: "req-1",
      service: "choir-management-cloudflare",
      status: "ok",
      version: "test-ver",
    });
    vi.mocked(api.getCurrentSession).mockResolvedValue(null);

    render(<App />);

    await waitFor(() => {
      expect(api.getHealth).toHaveBeenCalledTimes(1);
      expect(api.getCurrentSession).toHaveBeenCalledTimes(1);
    });
  });

  it("on cold /admin load with session hint on an organization host, prefetches admin-overview bootstrap in parallel with getCurrentSession", async () => {
    setSessionHint(true);
    window.history.pushState({}, "", "/admin");
    const hostSpy = vi.spyOn(postSignIn, "isOrganizationHost").mockReturnValue(true);
    try {
      vi.mocked(api.getHealth).mockResolvedValue({
        baseHostname: "example.test",
        environment: "local",
        fingerprint: "cloudflare-worker",
        requestId: "req-1",
        service: "choir-management-cloudflare",
        status: "ok",
        version: "test-ver",
      });
      vi.mocked(api.getCurrentSession).mockResolvedValue({
        session: {
          activeOrganizationId: "11111111-1111-4111-8111-111111111111",
          createdAt: "2026-07-20T12:00:00.000Z",
          expiresAt: "2026-07-27T12:00:00.000Z",
          id: "session-1",
          ipAddress: "127.0.0.1",
          updatedAt: "2026-07-20T12:00:00.000Z",
          userAgent: "TestBrowser",
          userId: "user-1",
        },
        user: {
          createdAt: "2026-07-20T12:00:00.000Z",
          email: "admin@example.test",
          emailVerified: true,
          id: "user-1",
          image: null,
          name: "Test Admin",
          twoFactorEnabled: false,
          updatedAt: "2026-07-20T12:00:00.000Z",
        },
      });
      vi.mocked(api.getOrganizationAuthStatus).mockResolvedValue({
        bootstrap: {
          branding: {
            logoFileId: null,
            organizationId: "11111111-1111-4111-8111-111111111111",
            organizationName: "Test Chorus",
            physicalAddress: null,
          },
          dashboardSummary: {
            activeProfileCount: 12,
            doNotEmailCount: 0,
            nextEvents: [],
            pendingAuditionCount: 3,
            recentBounceCount: 0,
            requestId: "req-boot",
            upcomingEventCount: 2,
          },
          impersonation: { active: false, requestId: "req-boot" },
          modules: [{ enabled: true, id: "roster" }],
          notifications: {
            hasMoreUnread: false,
            nextCursor: null,
            notifications: [],
            requestId: "req-boot",
            snapshotBoundary: "2026-07-20T12:00:00.000Z",
            unreadCount: 0,
          },
          rosterConfiguration: {
            attendanceReportWarningThreshold: 1,
            onBreakTimeoutDays: 365,
            onBreakTimeoutEnabled: true,
            performerLabel: "Singer",
            rehearsalAttendanceReportsEnabled: true,
            rosterStructure: "sections_with_parts",
            rsvpEmergencyCancelEnabled: true,
            rsvpExpiryEnabled: true,
            rsvpFollowUpEnabled: true,
            rsvpFollowUpLeadHours: 48,
            sections: [{ code: "S", color: "#3b82f6", name: "Soprano", trackOnly: false }],
            statusAutomationEnabled: true,
            statusAutomationMissThreshold: 3,
            statusAutomationRecoveryEnabled: true,
            voiceParts: [],
          },
        },
        mfaRequired: false,
        mfaSatisfied: true,
        mfaSatisfiedBy: null,
        mfaVerifiedUntil: null,
        organizationId: "11111111-1111-4111-8111-111111111111",
        platformMfaStatus: {
          activePlatformAdministrator: false,
          enrollmentComplete: false,
          hasPasskey: false,
          requestId: "req-boot",
          twoFactorEnabled: false,
        },
        profileLinked: true,
        requestId: "req-boot",
        role: "administrator",
        twoFactorEnabled: false,
        twoFactorVerified: false,
      });

      render(<App />);

      await screen.findByRole("link", { name: "Test Chorus" });
      await screen.findByRole("heading", { level: 1, name: /Test Admin/i });
      expect(screen.getByText("12")).toBeInTheDocument();
      expect(api.getOrganizationAuthStatus).toHaveBeenCalledTimes(1);
      expect(api.getOrganizationAuthStatus).toHaveBeenCalledWith(expect.any(AbortSignal), {
        bootstrap: "admin-overview",
      });
      expect(api.getCurrentSession).toHaveBeenCalledTimes(1);
      expect(api.getHealth).toHaveBeenCalledTimes(1);
      expect(api.getOrganizationDashboardSummary).not.toHaveBeenCalled();
      expect(api.getOrganizationModuleState).not.toHaveBeenCalled();
      expect(api.getPlatformMfaStatus).not.toHaveBeenCalled();
    } finally {
      hostSpy.mockRestore();
    }
  });
});
