import type {
  CommunicationMessage,
  OrganizationEmailSettings,
  OrganizationProviderStatusResponse,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { act, renderHook as rtlRenderHook, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as apiModule_communications from "../../../api/communications";
import * as apiModule_events from "../../../api/events";
import * as apiModule_organization from "../../../api/organization";
import * as apiModule_platform from "../../../api/platform";
import "../../../api/queryClient";
import { createQueryClientWrapper } from "../../../shared/queryTestUtils";
import { useCommunicationCenterController } from "./hooks";
import { defaultAudience } from "./utils";

function renderHook<TResult, TProps>(
  callback: (initialProps: TProps) => TResult,
  options?: Parameters<typeof rtlRenderHook<TResult, TProps>>[1],
) {
  return rtlRenderHook(callback, {
    wrapper: createQueryClientWrapper(),
    ...options,
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/admin/communications?tab=messages");
});
const promotionEventId = "77777777-7777-4777-8777-777777777777";
const promotionMessageId = "88888888-8888-4888-8888-888888888888";
const promotionAudience: CommunicationMessage["audience"] = {
  contactEmailStatus: "subscribed",
  contactIds: ["99999999-9999-4999-8999-999999999999"],
  contactListIds: ["66666666-6666-4666-8666-666666666666"],
  contactSmsStatus: null,
  contactSource: "newsletter import",
  eventId: null,
  excludeTicketBuyersForEventId: promotionEventId,
  globalStatuses: ["Active"],
  profileIds: [],
  rsvp: "All",
  targetAudiences: ["Ticket Buyers", "Contacts"],
  ticketBuyerMode: "marketing",
  ticketBuyerPastEventsOnly: true,
  voiceParts: [],
};

function promotionDraft(
  draftRevision: number,
  status: CommunicationMessage["status"],
): CommunicationMessage {
  return {
    audience: promotionAudience,
    channel: "Email",
    contentMarkdown: "Hello {recipientName}, come to {eventTitle}.",
    createdAt: "2026-08-01T10:00:00.000Z",
    draftRevision,
    eventPromotion: {
      announcementKind: "initial",
      eventId: promotionEventId,
      parentMessageId: null,
    },
    id: promotionMessageId,
    queuedByName: null,
    queuedByUserId: null,
    reach: {
      audienceOverLimit: false,
      both: 0,
      email: 4,
      sms: 0,
      ticketBuyerPurchasesOverLimit: 0,
      total: 4,
      undeliverableTicketBuyerPurchases: 0,
      unreachable: 0,
    },
    sentAt: null,
    status,
    subject: "Join us for {eventTitle}",
    updatedAt: "2026-08-01T10:00:00.000Z",
  };
}

const mockProviderStatus: OrganizationProviderStatusResponse = {
  brevo: { detail: "ok", status: "ok" },
  emailSender: { fromEmail: null, fromName: null },
  environment: "production",
  externalEffectsMode: "sandbox",
  requestId: "req-1",
  stripe: { detail: "ok", status: "ok" },
};

const mockEmailSettings: OrganizationEmailSettings = {
  customDomain: null,
  customDomainStatus: "none",
  dnsRecords: [],
  fromName: "Choir Admin",
  lastCheckedAt: null,
  replyToEmail: "admin@example.test",
  verifiedAt: null,
};

const mockRosterConfig: OrganizationRosterConfiguration = {
  attendanceReportWarningThreshold: 1,
  onBreakTimeoutDays: 30,
  onBreakTimeoutEnabled: false,
  performerLabel: "Singer",
  rehearsalAttendanceReportsEnabled: true,
  rsvpEmergencyCancelEnabled: true,
  rsvpExpiryEnabled: false,
  rsvpFollowUpEnabled: false,
  rsvpFollowUpLeadHours: 24,
  sections: [{ code: "S", color: "#000000", name: "Soprano", trackOnly: false }],
  statusAutomationEnabled: false,
  statusAutomationMissThreshold: 3,
  statusAutomationRecoveryEnabled: false,
  voiceParts: [{ fullName: "Soprano 1", label: "S1", sectionCode: "S" }],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useCommunicationCenterController filters", () => {
  it("opens a blank attendee email and clears its audience when starting another message", () => {
    const originalUrl = window.location.href;
    window.history.replaceState(
      null,
      "",
      "/admin/communications?tab=compose&attendeeEventId=event-1",
    );
    try {
      const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
      expect(result.current.messageMode).toBe("compose");
      expect(result.current.channel).toBe("Email");
      expect(result.current.recipientsExpanded).toBe(true);
      expect(result.current.audience).toMatchObject({
        eventId: "event-1",
        rsvp: "Yes",
        targetAudiences: ["Members"],
        globalStatuses: ["Active"],
        voiceParts: [],
        profileIds: [],
      });
      expect(result.current.subject).toBe("");
      expect(result.current.contentMarkdown).toBe("");
      act(() => {
        result.current.openNewMessage();
      });
      expect(result.current.audience.eventId).toBeNull();
      expect(result.current.audience.rsvp).toBe("All");
    } finally {
      window.history.replaceState(null, "", originalUrl);
    }
  });

  it("applies attendeeRsvp from the URL when opening an attendee email", () => {
    const originalUrl = window.location.href;
    window.history.replaceState(
      null,
      "",
      "/admin/communications?tab=compose&attendeeEventId=event-1&attendeeRsvp=Pending",
    );
    try {
      const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
      expect(result.current.audience).toMatchObject({
        eventId: "event-1",
        rsvp: "Pending",
      });
    } finally {
      window.history.replaceState(null, "", originalUrl);
    }
  });
  it.each([
    { query: "", statuses: ["Active"] },
    { query: "&rsvpStatus=Idle", statuses: ["Idle"] },
    { query: "&rsvpStatus=Inactive", statuses: ["Inactive"] },
    {
      query: "&rsvpStatus=Active&rsvpStatus=Idle&rsvpStatus=Inactive",
      statuses: ["Active", "Idle", "Inactive"],
    },
  ])("prepares a nonresponder-only RSVP request for $statuses", ({ query, statuses }) => {
    const originalUrl = window.location.href;
    window.history.replaceState(
      null,
      "",
      `/admin/communications?tab=compose&rsvpEventId=event-1&rsvpPart=S1&rsvpPart=A1${query}`,
    );
    try {
      const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
      expect(result.current.messageMode).toBe("compose");
      expect(result.current.audience).toMatchObject({
        eventId: "event-1",
        globalStatuses: statuses,
        rsvp: "Pending",
        targetAudiences: ["Members"],
        voiceParts: ["S1", "A1"],
      });
      expect(result.current.channel).toBe("Email");
      expect(result.current.subject).toBe("Please RSVP: {eventTitle}");
      expect(result.current.contentMarkdown).toContain("{{RSVP_LINKS}}");
      expect(result.current.contentMarkdown).toContain("{eventInternalDetails}");
      act(() => {
        result.current.openNewMessage();
      });
      expect(result.current.audience.eventId).toBeNull();
      expect(result.current.contentMarkdown).toBe("");
    } finally {
      window.history.replaceState(null, "", originalUrl);
    }
  });

  it("opens a new message addressed only to the linked contact list", () => {
    const originalUrl = window.location.href;
    window.history.replaceState(
      null,
      "",
      "/admin/communications?tab=compose&contactListId=33333333-3333-4333-8333-333333333333",
    );
    try {
      const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
      expect(result.current.messageMode).toBe("compose");
      expect(result.current.audience.targetAudiences).toEqual(["Contacts"]);
      expect(result.current.audience.contactListIds).toEqual([
        "33333333-3333-4333-8333-333333333333",
      ]);
      expect(result.current.subject).toBe("");
      act(() => {
        result.current.openNewMessage();
      });
      expect(result.current.audience.targetAudiences).toEqual(["Members"]);
      expect(result.current.audience.contactListIds).toEqual([]);
    } finally {
      window.history.replaceState(null, "", originalUrl);
    }
  });

  it("initializes Messages with default filters and queries recorded history", async () => {
    const historySpy = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockResolvedValue({
        items: [],
        nextCursor: null,
        requestId: "req-1",
      });
    vi.spyOn(apiModule_events, "getOrganizationCalendarSettings").mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.spyOn(apiModule_events, "listOrganizationEvents").mockResolvedValue([]);
    vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates").mockResolvedValue(
      [],
    );
    vi.spyOn(apiModule_platform, "getOrganizationProviderStatus").mockResolvedValue(
      mockProviderStatus,
    );
    vi.spyOn(apiModule_communications, "getOrganizationEmailSettings").mockResolvedValue(
      mockEmailSettings,
    );
    vi.spyOn(apiModule_organization, "getOrganizationRosterConfiguration").mockResolvedValue(
      mockRosterConfig,
    );

    const { result } = renderHook(() => useCommunicationCenterController({ enabled: true }));

    await waitFor(() => {
      expect(historySpy).toHaveBeenCalledWith(
        { cursor: null, includePreviews: false, limit: 50 },
        expect.any(AbortSignal),
      );
    });

    expect(result.current.statusFilter).toBe("all");
    expect(result.current.originFilter).toBe("all");
  });

  it("blocks sending {{UPCOMING_PERFORMANCES}} when loaded events contain no matching upcoming performances", async () => {
    vi.spyOn(apiModule_communications, "getOrganizationCommunicationHistory").mockResolvedValue({
      items: [],
      nextCursor: null,
      requestId: "req-1",
    });
    vi.spyOn(apiModule_events, "getOrganizationCalendarSettings").mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.spyOn(apiModule_events, "listOrganizationEvents").mockResolvedValue([]);
    vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates").mockResolvedValue(
      [],
    );
    vi.spyOn(apiModule_platform, "getOrganizationProviderStatus").mockResolvedValue(
      mockProviderStatus,
    );
    vi.spyOn(apiModule_communications, "getOrganizationEmailSettings").mockResolvedValue(
      mockEmailSettings,
    );
    vi.spyOn(apiModule_organization, "getOrganizationRosterConfiguration").mockResolvedValue(
      mockRosterConfig,
    );
    vi.spyOn(apiModule_events, "listOrganizationVenues").mockResolvedValue([]);

    const { result } = renderHook(() => useCommunicationCenterController({ enabled: true }));

    await waitFor(() => {
      expect(result.current.timezone).toBe("America/New_York");
    });

    act(() => {
      result.current.setSubject("Season update");
      result.current.setContentMarkdown("Lineup:\n\n{{UPCOMING_PERFORMANCES}}");
    });

    expect(result.current.contextIssues).toEqual([
      expect.objectContaining({
        code: "no_upcoming_performances",
        placeholder: "{{UPCOMING_PERFORMANCES}}",
      }),
    ]);
  });

  it("changing status filter preserves origin and resets pagination", async () => {
    const historySpy = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockResolvedValue({
        items: [],
        nextCursor: "cursor-2",
        requestId: "req-1",
      });
    vi.spyOn(apiModule_events, "getOrganizationCalendarSettings").mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.spyOn(apiModule_events, "listOrganizationEvents").mockResolvedValue([]);
    vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates").mockResolvedValue(
      [],
    );
    vi.spyOn(apiModule_platform, "getOrganizationProviderStatus").mockResolvedValue(
      mockProviderStatus,
    );
    vi.spyOn(apiModule_communications, "getOrganizationEmailSettings").mockResolvedValue(
      mockEmailSettings,
    );
    vi.spyOn(apiModule_organization, "getOrganizationRosterConfiguration").mockResolvedValue(
      mockRosterConfig,
    );

    const { result } = renderHook(() => useCommunicationCenterController({ enabled: true }));

    await waitFor(() => {
      expect(historySpy).toHaveBeenCalled();
    });

    // Change status to sent
    act(() => {
      result.current.setStatusFilter("sent");
    });

    expect(result.current.statusFilter).toBe("sent");
    expect(result.current.originFilter).toBe("all");
    expect(result.current.pageNumber).toBe(1);

    await waitFor(() => {
      expect(historySpy).toHaveBeenLastCalledWith(
        { cursor: null, includePreviews: false, limit: 50, status: "sent" },
        expect.any(AbortSignal),
      );
    });

    // Change origin to manual while status is sent
    act(() => {
      result.current.setOriginFilter("manual");
    });

    expect(result.current.statusFilter).toBe("sent");
    expect(result.current.originFilter).toBe("manual");
    expect(result.current.pageNumber).toBe(1);

    await waitFor(() => {
      expect(historySpy).toHaveBeenLastCalledWith(
        { cursor: null, includePreviews: false, limit: 50, origin: "manual", status: "sent" },
        expect.any(AbortSignal),
      );
    });
  });

  it("saves and verifies a 10,000-recipient Contact message before sending", async () => {
    vi.spyOn(apiModule_communications, "getOrganizationCommunicationHistory").mockResolvedValue({
      items: [],
      nextCursor: null,
      requestId: "req-1",
    });
    const audience: CommunicationMessage["audience"] = {
      ...promotionAudience,
      excludeTicketBuyersForEventId: null,
      targetAudiences: ["Contacts"],
      ticketBuyerPastEventsOnly: false,
    };
    const draft: CommunicationMessage = {
      ...promotionDraft(1, "Draft"),
      audience,
      eventPromotion: null,
      contentMarkdown: "Hello {recipientName}.",
      subject: "Invitation",
      reach: { ...promotionDraft(1, "Draft").reach, email: 10_000, total: 10_000 },
    };
    const saveSpy = vi
      .spyOn(apiModule_communications, "saveOrganizationCommunicationDraft")
      .mockResolvedValue({ ...draft, draftRevision: 2 });
    const previewSpy = vi
      .spyOn(apiModule_communications, "previewOrganizationCommunicationReach")
      .mockResolvedValue({
        ...draft.reach,
        reviewSnapshot: "verified-large-campaign",
      });
    const sendSpy = vi
      .spyOn(apiModule_communications, "sendOrganizationCommunication")
      .mockResolvedValue({ ...draft, status: "Queued" });
    vi.spyOn(apiModule_events, "getOrganizationCalendarSettings").mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.spyOn(apiModule_events, "listOrganizationEvents").mockResolvedValue([]);
    vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates").mockResolvedValue(
      [],
    );
    vi.spyOn(apiModule_platform, "getOrganizationProviderStatus").mockResolvedValue(
      mockProviderStatus,
    );
    vi.spyOn(apiModule_communications, "getOrganizationEmailSettings").mockResolvedValue(
      mockEmailSettings,
    );
    vi.spyOn(apiModule_organization, "getOrganizationRosterConfiguration").mockResolvedValue(
      mockRosterConfig,
    );
    const { result } = renderHook(() => useCommunicationCenterController({ enabled: true }));
    act(() => {
      result.current.resumeDraft(draft);
    });
    await waitFor(() => {
      expect(result.current.reachState.data?.total).toBe(10_000);
    });
    await act(async () => result.current.openReviewAndSend());
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({ expectedRevision: 1, messageId: draft.id }),
    );
    expect(previewSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        draftRevision: 2,
        messageId: draft.id,
        contentMarkdown: draft.contentMarkdown,
      }),
    );
    expect(result.current.isReviewOpen).toBe(true);
    await act(async () => result.current.sendCommunication());
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRevision: 2,
        messageId: draft.id,
        reviewSnapshot: "verified-large-campaign",
      }),
      expect.any(String),
    );
  });

  it("resumes and sends an event promotion with its complete audience and persisted revision", async () => {
    const historySpy = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockResolvedValue({ items: [], nextCursor: null, requestId: "req-1" });
    const saveSpy = vi
      .spyOn(apiModule_communications, "saveOrganizationCommunicationDraft")
      .mockResolvedValue(promotionDraft(8, "Draft"));
    const sendSpy = vi
      .spyOn(apiModule_communications, "sendOrganizationCommunication")
      .mockResolvedValue(promotionDraft(9, "Queued"));
    const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));

    act(() => {
      result.current.resumeDraft(promotionDraft(7, "Draft"));
    });
    expect(result.current.audience).toMatchObject({
      contactEmailStatus: "subscribed",
      contactIds: promotionAudience.contactIds,
      contactListIds: promotionAudience.contactListIds,
      excludeTicketBuyersForEventId: promotionEventId,
      targetAudiences: ["Ticket Buyers", "Contacts"],
      ticketBuyerPastEventsOnly: true,
    });
    expect(result.current.eventPromotion?.eventId).toBe(promotionEventId);

    await act(async () => result.current.saveDraft());
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: promotionAudience,
        eventPromotion: promotionDraft(7, "Draft").eventPromotion,
        expectedRevision: 7,
        messageId: promotionMessageId,
      }),
    );

    await act(async () => result.current.sendCommunication());
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: promotionAudience,
        eventPromotion: promotionDraft(8, "Draft").eventPromotion,
        expectedRevision: 8,
        messageId: promotionMessageId,
      }),
      expect.any(String),
    );
    expect(historySpy).toHaveBeenCalled();
  });

  it("resumes and sends a standard draft with messageId and expectedRevision", async () => {
    const regularDraft: CommunicationMessage = {
      audience: defaultAudience,
      channel: "Email",
      contentMarkdown: "Draft body text",
      createdAt: "2026-08-01T10:00:00.000Z",
      draftRevision: 3,
      eventPromotion: null,
      id: "33333333-3333-3333-3333-333333333333",
      queuedByName: null,
      queuedByUserId: null,
      reach: {
        audienceOverLimit: false,
        both: 0,
        email: 10,
        sms: 0,
        ticketBuyerPurchasesOverLimit: 0,
        total: 10,
        undeliverableTicketBuyerPurchases: 0,
        unreachable: 0,
      },
      sentAt: null,
      status: "Draft",
      subject: "Standard Draft",
      updatedAt: "2026-08-01T10:00:00.000Z",
    };

    const sendSpy = vi
      .spyOn(apiModule_communications, "sendOrganizationCommunication")
      .mockResolvedValue({ ...regularDraft, status: "Queued", draftRevision: 4 });
    const historySpy = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockResolvedValue({ items: [], nextCursor: null, requestId: "req-1" });

    const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));

    act(() => {
      result.current.resumeDraft(regularDraft);
    });

    await act(async () => result.current.sendCommunication());

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRevision: 3,
        messageId: "33333333-3333-3333-3333-333333333333",
        subject: "Standard Draft",
      }),
      expect.any(String),
    );
    expect(historySpy).toHaveBeenCalled();
  });

  it("refetches events when a draft is resumed and when window gains focus", async () => {
    const listEventsSpy = vi
      .spyOn(apiModule_events, "listOrganizationEvents")
      .mockResolvedValue([]);
    vi.spyOn(apiModule_events, "getOrganizationCalendarSettings").mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.spyOn(apiModule_communications, "listOrganizationCommunicationTemplates").mockResolvedValue(
      [],
    );
    vi.spyOn(apiModule_platform, "getOrganizationProviderStatus").mockResolvedValue(
      mockProviderStatus,
    );
    vi.spyOn(apiModule_communications, "getOrganizationEmailSettings").mockResolvedValue(
      mockEmailSettings,
    );
    vi.spyOn(apiModule_organization, "getOrganizationRosterConfiguration").mockResolvedValue(
      mockRosterConfig,
    );
    vi.spyOn(apiModule_communications, "listOrganizationCommunications").mockResolvedValue([]);

    const { result } = renderHook(() => useCommunicationCenterController({ enabled: true }));
    await waitFor(() => {
      expect(listEventsSpy).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current.resumeDraft(promotionDraft(1, "Draft"));
    });

    await waitFor(() => {
      expect(listEventsSpy).toHaveBeenCalledTimes(2);
    });

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(listEventsSpy).toHaveBeenCalledTimes(3);
    });
  });
});

describe("filtered history pagination", () => {
  it("preserves search across Next/Previous and resets paging when filters change", async () => {
    const history = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockImplementation((options) =>
        Promise.resolve({
          items: [],
          nextCursor: options?.cursor ? null : "matching-page-2",
          requestId: "req-1",
        }),
      );
    const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
    act(() => {
      result.current.setMessageFilters("sent", "automated", "Christmas");
    });
    await waitFor(() => {
      expect(result.current.hasNextPage).toBe(true);
    });
    await act(async () => {
      await result.current.nextPage();
    });
    expect(result.current.pageNumber).toBe(2);
    expect(history).toHaveBeenLastCalledWith(
      {
        search: "Christmas",
        cursor: "matching-page-2",
        includePreviews: false,
        limit: 50,
        status: "sent",
        origin: "automated",
      },
      expect.any(AbortSignal),
    );
    expect(result.current.hasPreviousPage).toBe(true);
    await act(async () => {
      await result.current.previousPage();
    });
    expect(result.current.pageNumber).toBe(1);
    expect(history).toHaveBeenLastCalledWith(
      {
        search: "Christmas",
        cursor: null,
        includePreviews: false,
        limit: 50,
        status: "sent",
        origin: "automated",
      },
      expect.any(AbortSignal),
    );
    await act(async () => {
      await result.current.nextPage();
    });
    act(() => {
      result.current.setMessageFilters("failed", "manual", "reminder");
    });
    expect(result.current.pageNumber).toBe(1);
    expect(result.current.hasPreviousPage).toBe(false);
    expect(window.location.search).toContain("q=reminder");
    await waitFor(() => {
      expect(history).toHaveBeenLastCalledWith(
        {
          search: "reminder",
          cursor: null,
          includePreviews: false,
          limit: 50,
          status: "failed",
          origin: "manual",
        },
        expect.any(AbortSignal),
      );
    });
    act(() => {
      result.current.setMessageFilters("all", "all", "");
    });
    expect(window.location.search).not.toContain("q=");
  });

  it("cancels old queries, ignores late responses, and retries search errors without a truncated fallback", async () => {
    let resolveSlow: (value: { items: []; nextCursor: null; requestId: string }) => void = () => {
      throw new Error("Resolver not initialized");
    };
    const slow = new Promise<{ items: []; nextCursor: null; requestId: string }>((resolve) => {
      resolveSlow = resolve;
    });
    let oldSignal: AbortSignal | undefined;
    const history = vi
      .spyOn(apiModule_communications, "getOrganizationCommunicationHistory")
      .mockImplementation((options, signal) => {
        if (options?.search === "slow") {
          oldSignal = signal;
          return slow;
        }
        return Promise.resolve({ items: [], nextCursor: "fast-next", requestId: "req-1" });
      });
    const fallback = vi.spyOn(apiModule_communications, "listOrganizationCommunications");
    const { result } = renderHook(() => useCommunicationCenterController({ enabled: false }));
    act(() => {
      result.current.setMessageFilters("all", "all", "slow");
    });
    act(() => {
      result.current.setMessageFilters("all", "all", "fast");
    });
    await waitFor(() => {
      expect(result.current.hasNextPage).toBe(true);
    });
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => {
      resolveSlow({ items: [], nextCursor: null, requestId: "req-1" });
      await slow;
    });
    expect(result.current.hasNextPage).toBe(true);
    expect(result.current.searchQuery).toBe("fast");
    history.mockRejectedValueOnce(new Error("offline"));
    act(() => {
      result.current.setMessageFilters("all", "all", "offline");
    });
    await waitFor(() => {
      expect(result.current.historyError).not.toBeNull();
    });
    expect(fallback).not.toHaveBeenCalled();
    act(() => {
      result.current.retryHistory();
    });
    await waitFor(() => {
      expect(result.current.historyError).toBeNull();
    });
    expect(history).toHaveBeenLastCalledWith(
      { search: "offline", cursor: null, includePreviews: false, limit: 50 },
      expect.any(AbortSignal),
    );
  });
});
