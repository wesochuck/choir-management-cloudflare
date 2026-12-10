import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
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
}: {
  readonly events: readonly OrganizationEvent[];
  readonly initialChannel?: CommunicationChannel;
  readonly initialContent: string;
  readonly initialEventId: string | null;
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
});
