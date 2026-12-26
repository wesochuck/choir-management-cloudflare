import type { OrganizationEvent } from "@choir/contracts";
import { fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as inboundEmailApi from "../../../api/inboundEmail";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { EventInboundEmailAction } from "./EventInboundEmailAction";

vi.mock("../../../api/inboundEmail", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationInboundEmailAliases: vi.fn(),
  };
});

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

const sampleEvent: OrganizationEvent = {
  advancePriceCents: 0,
  callTime: "",
  createdAt: "2026-01-01T00:00:00.000Z",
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
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  rsvpFollowUpLeadHours: null,
  rsvpFollowUpMode: "inherit",
  rsvpSelfServiceOpen: true,
  setList: [],
  setListApproved: false,
  setListDefaultTransitionSeconds: 0,
  startsAt: new Date(Date.now() + 86_400_000 * 14).toISOString(),
  ticketCapacity: null,
  title: "Winter Rehearsal",
  type: "Rehearsal",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId: null,
};

describe("EventInboundEmailAction clipboard handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(inboundEmailApi.listOrganizationInboundEmailAliases).mockResolvedValue({
      aliases: [
        {
          contactListId: null,
          contactListName: null,
          contactListUnavailable: false,
          createdAt: "2026-01-01T00:00:00.000Z",
          createdBy: "user-1",
          emailAddress: "groups+winter@staging.musicsite.org",
          enabled: true,
          eventId: EVENT_ID,
          eventStartsAt: sampleEvent.startsAt,
          eventTitle: sampleEvent.title,
          eventType: "Rehearsal",
          eventUnavailable: false,
          globalStatuses: ["Active"],
          id: "alias-1",
          kind: "event_rsvp",
          label: "Winter Rehearsal",
          lastUsedAt: null,
          routingTag: "winter",
          rsvpFilter: "Yes",
          updatedAt: "2026-01-01T00:00:00.000Z",
          voiceParts: [],
        },
      ],
      configured: true,
      inboundBaseAddress: "groups@staging.musicsite.org",
      recentEvents: [],
      requestId: "req-1",
    });
  });

  it("shows an error alert and keeps button label unchanged when clipboard writeText rejects", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("Clipboard error")) },
    });

    renderWithQueryClient(
      <EventInboundEmailAction
        event={sampleEvent}
        events={[sampleEvent]}
        rosterConfiguration={null}
      />,
    );

    const copyBtn = await screen.findByRole("button", { name: "Copy email-in address" });
    fireEvent.click(copyBtn);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not copy email-in address to clipboard.",
    );
    expect(
      screen.queryByRole("button", { name: "Copied email-in address" }),
    ).not.toBeInTheDocument();
  });
});
