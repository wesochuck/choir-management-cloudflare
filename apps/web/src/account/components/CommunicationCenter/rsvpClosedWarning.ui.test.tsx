import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationRsvpIneligibility,
  OrganizationEvent,
} from "@choir/contracts";
import { removeCommunicationPlaceholder, validateCommunicationContext } from "@choir/domain";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageComposer } from "./MessageComposer";
import { defaultAudience } from "./utils";

function makeEvent(
  overrides: Partial<OrganizationEvent> & { readonly id: string },
): OrganizationEvent {
  return {
    advancePriceCents: 0,
    callTime: "",
    createdAt: pastIsoDate({ days: 10 }),
    dayOfPriceCents: 0,
    details: "",
    doorsOpenTime: "",
    durationMinutes: 90,
    exemptFromDonationsProcessing: false,
    exemptFromRsvpProcessing: false,
    isCanceled: false,
    isTicketingEnabled: false,
    location: "Grand Hall",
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
    startsAt: futureIsoDate({ days: 3 }),
    ticketCapacity: null,
    ticketSlug: null,
    title: "Winter Concert",
    type: "Performance",
    updatedAt: pastIsoDate({ days: 5 }),
    venueId: null,
    ...overrides,
  };
}

const closedRsvpPerformance = makeEvent({
  id: "11111111-1111-4111-8111-111111111111",
  rsvpDeadlineAt: pastIsoDate({ days: 2 }),
  rsvpDeadlineDate: "2026-11-28",
  rsvpDeadlinePassed: true,
  rsvpSelfServiceOpen: false,
  title: "Winter Concert",
});

const openRsvpPerformance = makeEvent({
  id: "22222222-2222-4222-8222-222222222222",
  rsvpDeadlineAt: futureIsoDate({ days: 10 }),
  rsvpDeadlineDate: "2026-12-10",
  rsvpDeadlinePassed: false,
  rsvpSelfServiceOpen: true,
  title: "Spring Concert",
});

function ComposerHarness({
  events,
  initialChannel = "Email",
  initialContent,
  initialEventId,
  rsvpIneligible,
}: {
  readonly events: readonly OrganizationEvent[];
  readonly initialChannel?: CommunicationChannel;
  readonly initialContent: string;
  readonly initialEventId: string | null;
  readonly rsvpIneligible?: CommunicationRsvpIneligibility;
}) {
  const [audience, setAudience] = useState<CommunicationAudienceRequest>({
    ...defaultAudience,
    eventId: initialEventId,
  });
  const [channel, setChannel] = useState<CommunicationChannel>(initialChannel);
  const [subject, setSubject] = useState("Performance reminder");
  const [contentMarkdown, setContentMarkdown] = useState(initialContent);
  const [expanded, setExpanded] = useState(false);

  const selectedEvent = events.find((event) => event.id === audience.eventId) ?? null;
  const contextIssues = validateCommunicationContext({
    audience,
    channel,
    contentMarkdown,
    subject,
  });

  return (
    <MessageComposer
      audience={audience}
      audienceOptions={["Members", "Contacts", "Ticket Buyers", "Donors"]}
      busy={false}
      channel={channel}
      contactLists={[]}
      contentMarkdown={contentMarkdown}
      contextIssues={contextIssues}
      eventPromotion={null}
      events={events}
      onChannelChange={setChannel}
      onContentChange={setContentMarkdown}
      onOpenReview={vi.fn()}
      onOpenSaveTemplate={vi.fn()}
      onRemoveConflictingPlaceholder={(tag) => {
        setContentMarkdown((prev) => removeCommunicationPlaceholder(prev, tag));
        setSubject((prev) => removeCommunicationPlaceholder(prev, tag));
      }}
      onSaveDraft={vi.fn()}
      onSubjectChange={setSubject}
      onToggleRecipientsExpanded={setExpanded}
      onUpdateAudience={(updater) => {
        setAudience((current) => updater(current));
      }}
      reachState={{
        data: {
          audienceOverLimit: false,
          both: 0,
          email: 12,
          ...(rsvpIneligible ? { rsvpIneligible } : {}),
          sms: 12,
          ticketBuyerPurchasesOverLimit: 0,
          total: 12,
          undeliverableTicketBuyerPurchases: 0,
          unreachable: 0,
        },
        error: null,
        loading: false,
      }}
      recipientsExpanded={expanded}
      rosterConfiguration={null}
      selectedEvent={selectedEvent}
      subject={subject}
      templates={[]}
      timezone="America/New_York"
    />
  );
}

describe("Closed RSVP link warning in MessageComposer", () => {
  it("warns without blocking send and lets the admin remove {{RSVP_LINKS}}", async () => {
    const user = userEvent.setup();
    render(
      <ComposerHarness
        events={[closedRsvpPerformance]}
        initialContent={"Hello {recipientName},\n\n{{RSVP_LINKS}}\n\nSee you there!"}
        initialEventId={closedRsvpPerformance.id}
      />,
    );

    const warning = screen.getByRole("status", { name: "Closed RSVP link warning" });
    expect(warning).toHaveTextContent("RSVP responses are closed");
    expect(warning).toHaveTextContent("deadline was 2026-11-28");
    expect(screen.getByRole("button", { name: "Review & send" })).toBeEnabled();

    await user.click(within(warning).getByRole("button", { name: "Remove {{RSVP_LINKS}}" }));

    expect(screen.queryByRole("status", { name: "Closed RSVP link warning" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show Markdown" }));
    expect(screen.getByRole("textbox", { name: "Message body" })).toHaveValue(
      "Hello {recipientName},\n\nSee you there!",
    );
  });

  it("does not show the warning when self-service RSVP is still open", () => {
    render(
      <ComposerHarness
        events={[openRsvpPerformance]}
        initialContent="Please respond: {{RSVP_LINKS}}"
        initialEventId={openRsvpPerformance.id}
      />,
    );

    expect(screen.queryByRole("status", { name: "Closed RSVP link warning" })).toBeNull();
  });

  it("suppresses the warning when a blocking conflict already applies to {{RSVP_LINKS}}", () => {
    render(
      <ComposerHarness
        events={[closedRsvpPerformance]}
        initialChannel="SMS"
        initialContent="Please respond: {{RSVP_LINKS}}"
        initialEventId={closedRsvpPerformance.id}
      />,
    );

    expect(screen.getByRole("alert", { name: "Message personalization conflict" })).toBeVisible();
    expect(screen.queryByRole("status", { name: "Closed RSVP link warning" })).toBeNull();
    expect(screen.getByRole("button", { name: "Review & send" })).toBeDisabled();
  });

  it("shows a canceled-event message when the selected event is canceled", () => {
    const canceledEvent = makeEvent({
      id: "33333333-3333-4333-8333-333333333333",
      isCanceled: true,
      rsvpSelfServiceOpen: false,
      title: "Canceled Concert",
    });

    render(
      <ComposerHarness
        events={[canceledEvent]}
        initialContent="Please respond: {{RSVP_LINKS}}"
        initialEventId={canceledEvent.id}
      />,
    );

    expect(screen.getByRole("status", { name: "Closed RSVP link warning" })).toHaveTextContent(
      "Canceled Concert has been canceled, so RSVP responses are closed.",
    );
  });

  it("shows a turned-off message for Other events when otherEventRsvpMode is off", () => {
    const otherOffEvent = makeEvent({
      id: "44444444-4444-4444-8444-444444444444",
      otherEventRsvpMode: "off",
      rsvpSelfServiceOpen: false,
      title: "Uniform Fitting",
      type: "Other",
    });

    render(
      <ComposerHarness
        events={[otherOffEvent]}
        initialContent="Please respond: {{RSVP_LINKS}}"
        initialEventId={otherOffEvent.id}
      />,
    );

    expect(screen.getByRole("status", { name: "Closed RSVP link warning" })).toHaveTextContent(
      "RSVPs are turned off for Uniform Fitting.",
    );
  });
});

describe("RSVP eligibility warning in MessageComposer", () => {
  const twoIneligible: CommunicationRsvpIneligibility = {
    missingVoicePartCount: 2,
    recipients: [
      {
        displayName: "Alex Rivera",
        profileId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
        reason: "missing_voice_part",
      },
      {
        displayName: "Jordan Lee",
        profileId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
        reason: "missing_voice_part",
      },
    ],
  };

  it("lists affected recipients without blocking send and lets the admin edit recipients or remove {{RSVP_LINKS}}", async () => {
    const user = userEvent.setup();
    render(
      <ComposerHarness
        events={[openRsvpPerformance]}
        initialContent="Hello! Please RSVP: {{RSVP_LINKS}}"
        initialEventId={openRsvpPerformance.id}
        rsvpIneligible={twoIneligible}
      />,
    );

    const warning = screen.getByRole("status", { name: "RSVP eligibility warning" });
    expect(warning).toHaveTextContent("2 recipients cannot reply via RSVP");
    expect(warning).toHaveTextContent("Alex Rivera");
    expect(warning).toHaveTextContent("Jordan Lee");
    expect(within(warning).getByRole("button", { name: "Edit recipients" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Review & send" })).toBeEnabled();

    await user.click(within(warning).getByRole("button", { name: "Remove {{RSVP_LINKS}}" }));
    expect(screen.queryByRole("status", { name: "RSVP eligibility warning" })).toBeNull();
  });

  it("expands to show all affected recipients when more than 8 are blocked", () => {
    const tenRecipients = Array.from({ length: 10 }, (_, index) => ({
      displayName: `Member ${String(index + 1)}`,
      profileId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index + 1).padStart(12, "0")}`,
      reason: "missing_voice_part" as const,
    }));

    render(
      <ComposerHarness
        events={[openRsvpPerformance]}
        initialContent="Please RSVP: {{RSVP_LINKS}}"
        initialEventId={openRsvpPerformance.id}
        rsvpIneligible={{ missingVoicePartCount: 12, recipients: tenRecipients }}
      />,
    );

    const warning = screen.getByRole("status", { name: "RSVP eligibility warning" });
    expect(warning).toHaveTextContent("12 recipients cannot reply via RSVP");
    expect(within(warning).getByText("Show all 12 affected recipients")).toBeInTheDocument();
    expect(warning).toHaveTextContent("Member 10");
    expect(warning).toHaveTextContent("…and 2 more.");
  });

  it("hides the warning for Other events, messages without {{RSVP_LINKS}}, or SMS conflict", () => {
    const otherEvent = makeEvent({
      id: "55555555-5555-4555-8555-555555555555",
      otherEventRsvpMode: "optional",
      rsvpSelfServiceOpen: true,
      title: "Board Social",
      type: "Other",
    });

    const { rerender } = render(
      <ComposerHarness
        events={[otherEvent]}
        initialContent="Please RSVP: {{RSVP_LINKS}}"
        initialEventId={otherEvent.id}
        key="other-event"
        rsvpIneligible={twoIneligible}
      />,
    );
    expect(screen.queryByRole("status", { name: "RSVP eligibility warning" })).toBeNull();

    rerender(
      <ComposerHarness
        events={[openRsvpPerformance]}
        initialContent="Just a reminder with no RSVP link."
        initialEventId={openRsvpPerformance.id}
        key="no-placeholder"
        rsvpIneligible={twoIneligible}
      />,
    );
    expect(screen.queryByRole("status", { name: "RSVP eligibility warning" })).toBeNull();

    rerender(
      <ComposerHarness
        events={[openRsvpPerformance]}
        initialChannel="SMS"
        initialContent="Please RSVP: {{RSVP_LINKS}}"
        initialEventId={openRsvpPerformance.id}
        key="sms-conflict"
        rsvpIneligible={twoIneligible}
      />,
    );
    expect(screen.getByRole("alert", { name: "Message personalization conflict" })).toBeVisible();
    expect(screen.queryByRole("status", { name: "RSVP eligibility warning" })).toBeNull();
  });
});
