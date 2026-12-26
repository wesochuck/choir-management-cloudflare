import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { InboundEmailAliasesPanel } from "./InboundEmailAliasesPanel";

const apiMocks = vi.hoisted(() => ({
  createOrganizationInboundEmailAlias: vi.fn(),
  deleteOrganizationInboundEmailAlias: vi.fn(),
  listOrganizationInboundEmailAliases: vi.fn(),
  previewOrganizationCommunicationReach: vi.fn(),
  rotateOrganizationInboundEmailAlias: vi.fn(),
  updateOrganizationInboundEmailAlias: vi.fn(),
}));

vi.mock("../../../api/communications", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    previewOrganizationCommunicationReach: apiMocks.previewOrganizationCommunicationReach,
  };
});

vi.mock("../../../api/inboundEmail", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createOrganizationInboundEmailAlias: apiMocks.createOrganizationInboundEmailAlias,
    deleteOrganizationInboundEmailAlias: apiMocks.deleteOrganizationInboundEmailAlias,
    listOrganizationInboundEmailAliases: apiMocks.listOrganizationInboundEmailAliases,
    rotateOrganizationInboundEmailAlias: apiMocks.rotateOrganizationInboundEmailAlias,
    updateOrganizationInboundEmailAlias: apiMocks.updateOrganizationInboundEmailAlias,
  };
});

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const ALIAS_ID = "22222222-2222-4222-8222-222222222222";

const SAMPLE_ALIAS = {
  createdAt: "2026-12-13T12:00:00.000Z",
  createdBy: "user-1",
  emailAddress: "groups+winter-concert-k7m2x9pq@staging.musicsite.org",
  enabled: true,
  eventId: EVENT_ID,
  eventStartsAt: "2027-01-15T19:00:00.000Z",
  eventTitle: "Winter Concert",
  eventType: "Performance" as const,
  eventUnavailable: false,
  globalStatuses: ["Active" as const],
  id: ALIAS_ID,
  kind: "event_rsvp" as const,
  label: "Winter Concert — Attending",
  lastUsedAt: null,
  routingTag: "winter-concert-k7m2x9pq",
  rsvpFilter: "Yes" as const,
  updatedAt: "2026-12-13T12:00:00.000Z",
  voiceParts: [],
};

describe("InboundEmailAliasesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.listOrganizationInboundEmailAliases.mockResolvedValue({
      aliases: [SAMPLE_ALIAS],
      configured: true,
      inboundBaseAddress: "groups@staging.musicsite.org",
      recentEvents: [
        {
          aliasId: ALIAS_ID,
          aliasLabel: "Winter Concert — Attending",
          attachmentCount: 1,
          id: "33333333-3333-4333-8333-333333333333",
          messageId: "44444444-4444-4444-8444-444444444444",
          receivedAt: "2026-12-13T18:00:00.000Z",
          recipientCount: 24,
          rejectionReason: "",
          routingTag: "winter-concert-k7m2x9pq",
          senderEmail: "director@example.org",
          senderName: "Jane Director",
          status: "queued",
          subject: "Call time update",
        },
      ],
      requestId: "55555555-5555-4555-8555-555555555555",
    });
    apiMocks.previewOrganizationCommunicationReach.mockResolvedValue({
      email: 24,
      sms: 0,
      total: 24,
    });
    apiMocks.createOrganizationInboundEmailAlias.mockResolvedValue({
      ...SAMPLE_ALIAS,
      id: "66666666-6666-4666-8666-666666666666",
      kind: "roster_group",
      label: "All Active Members",
      rsvpFilter: "All",
    });
    apiMocks.updateOrganizationInboundEmailAlias.mockResolvedValue({
      ...SAMPLE_ALIAS,
      enabled: false,
    });
  });

  it("renders existing aliases, recent activity, and allows creating a roster group alias", async () => {
    renderWithQueryClient(
      <InboundEmailAliasesPanel
        enabled
        events={[
          {
            advancePriceCents: 0,
            callTime: "",
            createdAt: "2026-12-01T00:00:00.000Z",
            dayOfPriceCents: 0,
            details: "",
            doorsOpenTime: "",
            durationMinutes: 90,
            exemptFromDonationsProcessing: false,
            exemptFromRsvpProcessing: false,
            id: EVENT_ID,
            isCanceled: false,
            isTicketingEnabled: false,
            location: "Main Hall",
            parentPerformanceId: null,
            publicDetails: "",
            publicGraphicFileId: null,
            publishOnWebsite: false,
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: "2027-01-10",
            rsvpDeadlinePassed: false,
            rsvpFollowUpLeadHours: null,
            rsvpFollowUpMode: "inherit",
            rsvpSelfServiceOpen: true,
            setList: [],
            setListApproved: false,
            setListDefaultTransitionSeconds: 0,
            startsAt: "2027-01-15T19:00:00.000Z",
            ticketCapacity: null,
            title: "Winter Concert",
            type: "Performance",
            updatedAt: "2026-12-01T00:00:00.000Z",
            venueId: null,
          },
        ]}
        formatVoiceParts={(parts) => parts.join(", ")}
        rosterConfiguration={null}
      />,
    );

    expect(
      (await screen.findAllByText("groups+winter-concert-k7m2x9pq@staging.musicsite.org")).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Call time update").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/24 recipients · 1 attachment/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "New email-in address" }));
    fireEvent.click(screen.getByRole("radio", { name: "Roster group" }));
    fireEvent.click(screen.getByRole("button", { name: "Create email-in address" }));

    await waitFor(() => {
      expect(apiMocks.createOrganizationInboundEmailAlias).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: null,
          kind: "roster_group",
          label: "All Active Members",
          rsvpFilter: "All",
        }),
      );
    });
  });

  it("shows an error notice and avoids Copied state when clipboard writeText rejects", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("Clipboard blocked")) },
    });

    renderWithQueryClient(
      <InboundEmailAliasesPanel
        enabled
        events={[]}
        formatVoiceParts={(parts) => parts.join(", ")}
        rosterConfiguration={null}
      />,
    );

    const copyButton = (await screen.findAllByRole("button", { name: "Copy" }))[0];
    if (!copyButton) throw new Error("Missing copy button");
    fireEvent.click(copyButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not copy address to clipboard.",
    );
    expect(screen.queryByRole("button", { name: "Copied" })).not.toBeInTheDocument();
  });
});
