import type { CommunicationAudienceRequest, OrganizationEvent } from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { CommunicationReviewDialog } from "./CommunicationReviewDialog";

const testAudience: CommunicationAudienceRequest = {
  contactEmailStatus: "subscribed",
  contactIds: [],
  contactListIds: [],
  contactSmsStatus: null,
  contactSource: "all",
  eventId: null,
  excludeTicketBuyersForEventId: "77777777-7777-4777-8777-777777777777",
  globalStatuses: ["Active"],
  profileIds: [],
  rsvp: "All",
  targetAudiences: ["Ticket Buyers"],
  ticketBuyerMode: "marketing",
  ticketBuyerPastEventsOnly: true,
  voiceParts: [],
};

describe("CommunicationReviewDialog", () => {
  it("renders recipient summary, reach, and triggers onSend", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const onClose = vi.fn();

    render(
      <CommunicationReviewDialog
        audience={testAudience}
        busy={false}
        channel="Email"
        contactLists={[]}
        contentMarkdown="Hello world"
        error={null}
        onClose={onClose}
        onSend={onSend}
        open={true}
        reachState={{
          data: {
            audienceOverLimit: false,
            both: 0,
            email: 357,
            sms: 0,
            ticketBuyerPurchasesOverLimit: 0,
            total: 357,
            undeliverableTicketBuyerPurchases: 2,
            unreachable: 2,
          },
          error: null,
          loading: false,
        }}
        rosterConfiguration={null}
        selectedEvent={null}
        subject="Concert announcement"
        timezone="America/New_York"
      />,
    );

    expect(screen.getByRole("dialog", { name: "Review message" })).toBeInTheDocument();
    expect(screen.getByText("357 people can receive this email · 2 cannot")).toBeInTheDocument();
    const sendButton = screen.getByRole("button", { name: "Send to 357 recipients" });
    expect(sendButton).toBeEnabled();

    await user.click(sendButton);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("renders error alert and scrolls it into view when error prop is provided", () => {
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;

    const { rerender } = render(
      <CommunicationReviewDialog
        audience={testAudience}
        busy={false}
        channel="Email"
        contactLists={[]}
        contentMarkdown="Hello world"
        error={null}
        onClose={vi.fn()}
        onSend={vi.fn()}
        open={true}
        reachState={{
          data: {
            audienceOverLimit: false,
            both: 0,
            email: 357,
            sms: 0,
            ticketBuyerPurchasesOverLimit: 0,
            total: 357,
            undeliverableTicketBuyerPurchases: 0,
            unreachable: 0,
          },
          error: null,
          loading: false,
        }}
        rosterConfiguration={null}
        selectedEvent={null}
        subject="Concert announcement"
        timezone="America/New_York"
      />,
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(
      <CommunicationReviewDialog
        audience={testAudience}
        busy={false}
        channel="Email"
        contactLists={[]}
        contentMarkdown="Hello world"
        error="Invalid communication context."
        onClose={vi.fn()}
        onSend={vi.fn()}
        open={true}
        reachState={{
          data: {
            audienceOverLimit: false,
            both: 0,
            email: 357,
            sms: 0,
            ticketBuyerPurchasesOverLimit: 0,
            total: 357,
            undeliverableTicketBuyerPurchases: 0,
            unreachable: 0,
          },
          error: null,
          loading: false,
        }}
        rosterConfiguration={null}
        selectedEvent={null}
        subject="Concert announcement"
        timezone="America/New_York"
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Invalid communication context.");
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("shows RSVP closed and missing-voice-part warnings with recipient names without disabling send", () => {
    const selectedEvent: OrganizationEvent = {
      advancePriceCents: 0,
      callTime: "",
      createdAt: pastIsoDate({ days: 10 }),
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: 90,
      exemptFromDonationsProcessing: false,
      exemptFromRsvpProcessing: false,
      id: "22222222-2222-4222-8222-222222222222",
      isCanceled: false,
      isTicketingEnabled: false,
      location: "Grand Hall",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      rsvpDeadlineAt: pastIsoDate({ days: 1 }),
      rsvpDeadlineDate: "2026-11-28",
      rsvpDeadlinePassed: true,
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      rsvpSelfServiceOpen: false,
      setList: [],
      setListApproved: false,
      setListDefaultTransitionSeconds: 0,
      startsAt: futureIsoDate({ days: 3 }),
      ticketCapacity: null,
      ticketSlug: null,
      title: "Winter Concert",
      type: "Performance",
      updatedAt: pastIsoDate({ days: 5 }),
      venueId: null,
    };

    render(
      <CommunicationReviewDialog
        audience={{ ...testAudience, eventId: selectedEvent.id, targetAudiences: ["Members"] }}
        busy={false}
        channel="Email"
        contactLists={[]}
        contentMarkdown="Please respond: {{RSVP_LINKS}}"
        error={null}
        onClose={vi.fn()}
        onSend={vi.fn()}
        open={true}
        reachState={{
          data: {
            audienceOverLimit: false,
            both: 0,
            email: 12,
            rsvpIneligible: {
              missingVoicePartCount: 1,
              recipients: [
                {
                  displayName: "Alex Rivera",
                  profileId: "11111111-1111-4111-8111-111111111111",
                  reason: "missing_voice_part",
                },
              ],
            },
            sms: 0,
            ticketBuyerPurchasesOverLimit: 0,
            total: 12,
            undeliverableTicketBuyerPurchases: 0,
            unreachable: 0,
          },
          error: null,
          loading: false,
        }}
        rosterConfiguration={null}
        selectedEvent={selectedEvent}
        subject="Concert reminder"
        timezone="America/New_York"
      />,
    );

    expect(screen.getByRole("status", { name: "Closed RSVP link warning" })).toHaveTextContent(
      "Self-service RSVP is closed for Winter Concert",
    );
    const eligibilityWarning = screen.getByRole("status", { name: "RSVP eligibility warning" });
    expect(eligibilityWarning).toHaveTextContent("1 recipient cannot reply via RSVP");
    expect(eligibilityWarning).toHaveTextContent("Alex Rivera");
    expect(screen.getByRole("button", { name: "Send to 12 recipients" })).toBeEnabled();
  });
});
