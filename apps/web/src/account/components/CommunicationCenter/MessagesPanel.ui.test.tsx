import type { CommunicationMessage, CommunicationScheduledMessage } from "@choir/contracts";
import { futureIsoDate } from "@choir/testkit";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { renderWithQueryClient as render } from "../../../shared/queryTestUtils";
import { MessagesPanel } from "./MessagesPanel";
import type { UnifiedCommunicationItem } from "./types";
import { defaultAudience } from "./utils";

const manualDraftMsg: CommunicationMessage = {
  audience: defaultAudience,
  channel: "Email",
  contentMarkdown: "Draft content",
  createdAt: "2026-08-01T10:00:00Z",
  draftRevision: 1,
  eventPromotion: null,
  id: "10000000-0000-0000-0000-000000000001",
  queuedByName: null,
  queuedByUserId: null,
  reach: {
    audienceOverLimit: false,
    both: 0,
    email: 1,
    sms: 0,
    ticketBuyerPurchasesOverLimit: 0,
    total: 1,
    undeliverableTicketBuyerPurchases: 0,
    unreachable: 0,
  },
  sentAt: null,
  status: "Draft",
  subject: "Annual Gala Draft",
  updatedAt: "2026-08-01T10:00:00Z",
};

const manualSentMsg: CommunicationMessage = {
  ...manualDraftMsg,
  id: "10000000-0000-0000-0000-000000000002",
  sentAt: "2026-08-02T10:00:00Z",
  status: "Sent",
  subject: "Rehearsal Update",
};

const manualFailedMsg: CommunicationMessage = {
  ...manualDraftMsg,
  id: "10000000-0000-0000-0000-000000000003",
  sentAt: "2026-08-03T10:00:00Z",
  status: "Failed",
  subject: "Urgent Alert Failed",
};

const manualCanceledMsg: CommunicationMessage = {
  ...manualDraftMsg,
  id: "10000000-0000-0000-0000-000000000004",
  sentAt: null,
  status: "Canceled",
  subject: "Weather Notice Canceled",
};

const automatedScheduledMsg: CommunicationScheduledMessage = {
  eventId: null,
  eventTitle: "Fall Concert",
  id: "20000000-0000-0000-0000-000000000001",
  kind: "ticket_reminder",
  recipientCount: 15,
  scheduledAt: "2026-08-10T12:00:00Z",
  status: "Scheduled",
  subject: "Automated Ticket Reminder",
};

const automatedSentMsg: CommunicationScheduledMessage = {
  ...automatedScheduledMsg,
  id: "20000000-0000-0000-0000-000000000002",
  status: "Sent",
  subject: "Automated Audition Confirmation",
};

const automatedFailedMsg: CommunicationScheduledMessage = {
  ...automatedScheduledMsg,
  id: "20000000-0000-0000-0000-000000000003",
  status: "Failed",
  subject: "Automated Attendance Report",
};

const allUnifiedMessages: readonly UnifiedCommunicationItem[] = [
  {
    automated: false,
    channel: "Email",
    id: manualDraftMsg.id,
    kind: "manual",
    message: manualDraftMsg,
    recipientCount: 1,
    status: "Draft",
    timestamp: manualDraftMsg.createdAt,
    title: manualDraftMsg.subject,
  },
  {
    automated: false,
    channel: "Email",
    id: manualSentMsg.id,
    kind: "manual",
    message: manualSentMsg,
    recipientCount: 1,
    status: "Sent",
    timestamp: manualSentMsg.sentAt ?? "",
    title: manualSentMsg.subject,
  },
  {
    automated: false,
    channel: "Email",
    id: manualFailedMsg.id,
    kind: "manual",
    message: manualFailedMsg,
    recipientCount: 1,
    status: "Failed",
    timestamp: manualFailedMsg.sentAt ?? "",
    title: manualFailedMsg.subject,
  },
  {
    automated: false,
    channel: "Email",
    id: manualCanceledMsg.id,
    kind: "manual",
    message: manualCanceledMsg,
    recipientCount: 1,
    status: "Canceled",
    timestamp: manualCanceledMsg.createdAt,
    title: manualCanceledMsg.subject,
  },
  {
    automated: true,
    channel: "Email",
    id: automatedScheduledMsg.id,
    kind: "scheduled",
    recipientCount: 15,
    scheduledMessage: automatedScheduledMsg,
    status: "Scheduled",
    timestamp: automatedScheduledMsg.scheduledAt,
    title: automatedScheduledMsg.subject,
  },
  {
    automated: true,
    channel: "Email",
    id: automatedSentMsg.id,
    kind: "scheduled",
    recipientCount: 15,
    scheduledMessage: automatedSentMsg,
    status: "Sent",
    timestamp: automatedSentMsg.scheduledAt,
    title: automatedSentMsg.subject,
  },
  {
    automated: true,
    channel: "Email",
    id: automatedFailedMsg.id,
    kind: "scheduled",
    recipientCount: 15,
    scheduledMessage: automatedFailedMsg,
    status: "Failed",
    timestamp: automatedFailedMsg.scheduledAt,
    title: automatedFailedMsg.subject,
  },
];

describe("MessagesPanel UI", () => {
  it("renders a search box and labeled Status and Type dropdowns", () => {
    render(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="all"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={vi.fn()}
        unifiedMessages={allUnifiedMessages}
      />,
    );

    // Group labels
    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getByText("Type")).toBeInTheDocument();

    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("all");
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("all");
    expect(screen.getByRole("searchbox", { name: "Search messages" })).toBeInTheDocument();
    // All messages visible
    expect(screen.getByText("Annual Gala Draft")).toBeInTheDocument();
    expect(screen.getByText("Rehearsal Update")).toBeInTheDocument();
    expect(screen.getByText("Urgent Alert Failed")).toBeInTheDocument();
    expect(screen.getByText("Weather Notice Canceled")).toBeInTheDocument();
    expect(screen.getByText("Automated Ticket Reminder")).toBeInTheDocument();
    expect(screen.getByText("Automated Audition Confirmation")).toBeInTheDocument();
    expect(screen.getByText("Automated Attendance Report")).toBeInTheDocument();
  });

  it("handles dropdown changes independently and preserves counterpart filter", async () => {
    const user = userEvent.setup();
    const onStatusFilterChange = vi.fn();
    const onOriginFilterChange = vi.fn();

    render(
      <MessagesPanel
        busy={false}
        currentOrigin="manual"
        currentStatus="sent"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={onOriginFilterChange}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={onStatusFilterChange}
        unifiedMessages={[]}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("sent");
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("manual");
    await user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "scheduled");
    expect(onStatusFilterChange).toHaveBeenCalledWith("scheduled");
    await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "automated");
    expect(onOriginFilterChange).toHaveBeenCalledWith("automated");
  });

  it("keeps the draft shortcut visible beside the Messages heading", async () => {
    const user = userEvent.setup();
    const onStatusFilterChange = vi.fn();

    const { rerender } = render(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="all"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        draftCount={1}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={onStatusFilterChange}
        unifiedMessages={[]}
      />,
    );

    const draftBtn = screen.getByRole("button", { name: "1 draft" });

    await user.click(draftBtn);
    expect(onStatusFilterChange).toHaveBeenCalledWith("draft");

    // Multiple pending drafts test
    rerender(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="all"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        draftCount={3}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={onStatusFilterChange}
        unifiedMessages={[]}
      />,
    );

    expect(screen.getByRole("button", { name: "3 drafts" })).toBeVisible();

    // No draft shortcut when the known draft count is zero.
    rerender(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="all"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        draftCount={0}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={onStatusFilterChange}
        unifiedMessages={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: /\d+ drafts?/ })).toBeNull();
  });

  it("displays customized empty state for combinations", () => {
    const { rerender } = render(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="all"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={vi.fn()}
        unifiedMessages={[]}
      />,
    );

    expect(screen.getByText("No messages found.")).toBeInTheDocument();

    rerender(
      <MessagesPanel
        busy={false}
        currentOrigin="automated"
        currentStatus="sent"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={vi.fn()}
        unifiedMessages={[]}
      />,
    );
    expect(screen.getByText("No sent automated messages found.")).toBeInTheDocument();

    rerender(
      <MessagesPanel
        busy={false}
        currentOrigin="manual"
        currentStatus="failed"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={vi.fn()}
        unifiedMessages={[]}
      />,
    );
    expect(screen.getByText("No failed manual messages found.")).toBeInTheDocument();

    rerender(
      <MessagesPanel
        busy={false}
        currentOrigin="all"
        currentStatus="draft"
        deliveryDetailsMessage={null}
        deliverySummary={null}
        loadingDeliveryId={null}
        onCancelQueued={vi.fn()}
        onDeleteDraft={vi.fn()}
        onNewMessage={vi.fn()}
        onOpenDeliveryDetails={vi.fn()}
        onOriginFilterChange={vi.fn()}
        onResumeDraft={vi.fn()}
        onRetryDeliveries={vi.fn()}
        onStatusFilterChange={vi.fn()}
        unifiedMessages={[]}
      />,
    );
    expect(screen.getByText("No drafts found.")).toBeInTheDocument();
  });
});

it("labels upcoming ticket reminder previews with the Organization timezone and ticketing navigation", () => {
  const scheduledMessage: CommunicationScheduledMessage = {
    ...automatedScheduledMsg,
    id: `planned:ticket-reminder:${automatedScheduledMsg.id}`,
    scheduledAt: futureIsoDate({ days: 10 }),
    projected: true,
    timezone: "America/New_York",
    eventId: "12345678-1234-4234-8234-123456789012",
  };
  render(
    <MessagesPanel
      busy={false}
      currentOrigin="all"
      currentStatus="scheduled"
      deliveryDetailsMessage={null}
      deliverySummary={null}
      loadingDeliveryId={null}
      onCancelQueued={vi.fn()}
      onDeleteDraft={vi.fn()}
      onNewMessage={vi.fn()}
      onOpenDeliveryDetails={vi.fn()}
      onOriginFilterChange={vi.fn()}
      onResumeDraft={vi.fn()}
      onRetryDeliveries={vi.fn()}
      onStatusFilterChange={vi.fn()}
      unifiedMessages={[
        {
          automated: true,
          channel: "Email",
          id: scheduledMessage.id,
          kind: "scheduled",
          recipientCount: null,
          scheduledMessage,
          status: "Scheduled",
          timestamp: scheduledMessage.scheduledAt,
          title: scheduledMessage.subject,
        },
      ]}
    />,
  );
  expect(screen.getByText(/Scheduled for.*Eastern (Standard|Daylight) Time/)).toBeVisible();
  expect(screen.getByText(/Automation preview. Recipients/)).toBeVisible();
  expect(screen.getByText(/15 ticket purchases/)).toBeVisible();
  expect(screen.getByText(/next 90 days/)).toBeVisible();
  expect(screen.getByRole("link", { name: "View ticketing" })).toHaveAttribute(
    "href",
    "/admin/tickets?eventId=12345678-1234-4234-8234-123456789012",
  );
});

it("renders ticketing link for ticket confirmation without an eventId and never links to auditions", () => {
  const scheduledMessage: CommunicationScheduledMessage = {
    eventId: null,
    eventTitle: "LCC 2026 - 2027 Season",
    id: "30000000-0000-0000-0000-000000000001",
    kind: "ticket_confirmation",
    recipientCount: 1,
    scheduledAt: "2026-10-17T17:48:00Z",
    status: "Sent",
    subject: "Ticket bundle confirmed: LCC 2026 - 2027 Season",
  };
  render(
    <MessagesPanel
      busy={false}
      currentOrigin="all"
      currentStatus="sent"
      deliveryDetailsMessage={null}
      deliverySummary={null}
      loadingDeliveryId={null}
      onCancelQueued={vi.fn()}
      onDeleteDraft={vi.fn()}
      onNewMessage={vi.fn()}
      onOpenDeliveryDetails={vi.fn()}
      onOriginFilterChange={vi.fn()}
      onResumeDraft={vi.fn()}
      onRetryDeliveries={vi.fn()}
      onStatusFilterChange={vi.fn()}
      unifiedMessages={[
        {
          automated: true,
          channel: "Email",
          id: scheduledMessage.id,
          kind: "scheduled",
          recipientCount: 1,
          scheduledMessage,
          status: "Sent",
          timestamp: scheduledMessage.scheduledAt,
          title: scheduledMessage.subject,
        },
      ]}
    />,
  );
  expect(screen.getByRole("link", { name: "View ticketing" })).toHaveAttribute(
    "href",
    "/admin/tickets",
  );
  expect(screen.queryByRole("link", { name: "View auditions" })).not.toBeInTheDocument();
});

it("renders event navigation for event reminders", () => {
  const scheduledMessage: CommunicationScheduledMessage = {
    eventId: "12345678-1234-4234-8234-123456789012",
    eventTitle: "Upcoming concert",
    id: "planned:event-reminder:12345678-1234-4234-8234-123456789012",
    kind: "event_reminder",
    recipientCount: 0,
    scheduledAt: futureIsoDate({ days: 10 }),
    status: "Scheduled",
    subject: "Event reminder: Upcoming concert",
    projected: true,
    timezone: "America/New_York",
  };
  render(
    <MessagesPanel
      busy={false}
      currentOrigin="all"
      currentStatus="scheduled"
      deliveryDetailsMessage={null}
      deliverySummary={null}
      loadingDeliveryId={null}
      onCancelQueued={vi.fn()}
      onDeleteDraft={vi.fn()}
      onNewMessage={vi.fn()}
      onOpenDeliveryDetails={vi.fn()}
      onOriginFilterChange={vi.fn()}
      onResumeDraft={vi.fn()}
      onRetryDeliveries={vi.fn()}
      onStatusFilterChange={vi.fn()}
      unifiedMessages={[
        {
          automated: true,
          channel: "Email",
          id: scheduledMessage.id,
          kind: "scheduled",
          recipientCount: null,
          scheduledMessage,
          status: "Scheduled",
          timestamp: scheduledMessage.scheduledAt,
          title: scheduledMessage.subject,
        },
      ]}
    />,
  );
  expect(screen.getByRole("link", { name: "View event" })).toHaveAttribute(
    "href",
    "/admin/rsvp?eventId=12345678-1234-4234-8234-123456789012",
  );
});

it("renders View delivery details for Sent, Failed, and Canceled manual messages", () => {
  render(
    <MessagesPanel
      busy={false}
      currentOrigin="all"
      currentStatus="all"
      deliveryDetailsMessage={null}
      deliverySummary={null}
      loadingDeliveryId={null}
      onCancelQueued={vi.fn()}
      onDeleteDraft={vi.fn()}
      onNewMessage={vi.fn()}
      onOpenDeliveryDetails={vi.fn()}
      onOriginFilterChange={vi.fn()}
      onResumeDraft={vi.fn()}
      onRetryDeliveries={vi.fn()}
      onStatusFilterChange={vi.fn()}
      unifiedMessages={allUnifiedMessages}
    />,
  );

  const deliveryButtons = screen.getAllByRole("button", { name: "View delivery details" });
  // Sent, Failed, and Canceled each have "View delivery details"
  expect(deliveryButtons).toHaveLength(3);
});

it("renders expanded delivery details with message snapshot open by default when deliveryDetailsMessage matches", async () => {
  render(
    <MessagesPanel
      busy={false}
      currentOrigin="all"
      currentStatus="sent"
      deliveryDetailsMessage={manualSentMsg}
      deliverySummary={{
        email: { failed: 0, processing: 0, queued: 0, sent: 1, suppressed: 0, total: 1 },
        failures: [],
        hasMoreFailures: false,
        lastActivity: "2026-08-02T10:00:00Z",
        messageId: manualSentMsg.id,
        provider: {
          accepted: 1,
          bounced: 0,
          complained: 0,
          deferred: 0,
          delivered: 1,
          failed: 0,
          rejected: 0,
          total: 1,
        },
        recipients: [
          {
            channel: "email",
            providerStatus: "delivered",
            recipientName: "Ada Lovelace",
            status: "sent",
          },
        ],
        sms: { failed: 0, processing: 0, queued: 0, sent: 0, suppressed: 0, total: 0 },
        state: "sent",
        total: { failed: 0, processing: 0, queued: 0, sent: 1, suppressed: 0, total: 1 },
      }}
      loadingDeliveryId={null}
      onCancelQueued={vi.fn()}
      onDeleteDraft={vi.fn()}
      onNewMessage={vi.fn()}
      onOpenDeliveryDetails={vi.fn()}
      onOriginFilterChange={vi.fn()}
      onResumeDraft={vi.fn()}
      onRetryDeliveries={vi.fn()}
      onStatusFilterChange={vi.fn()}
      unifiedMessages={[
        {
          automated: false,
          channel: "Email",
          id: manualSentMsg.id,
          kind: "manual",
          message: manualSentMsg,
          recipientCount: 1,
          status: "Sent",
          timestamp: manualSentMsg.sentAt ?? "",
          title: manualSentMsg.subject,
        },
      ]}
    />,
  );

  const region = screen.getByRole("region", {
    name: `Delivery details for ${manualSentMsg.subject}`,
  });
  expect(region).toBeVisible();

  // Snapshot section is present and open by default
  const snapshotSummary = screen.getByText("Message snapshot");
  expect(snapshotSummary).toBeVisible();
  expect(snapshotSummary.closest("details")).toHaveAttribute("open");

  // Subject and snapshot content are rendered
  expect(screen.getByText("Subject:")).toBeVisible();
  expect(screen.getByText("Preview snapshot based on Ada Lovelace.")).toBeVisible();
  expect(screen.getByText("Draft content")).toBeVisible();

  await waitFor(() => {
    expect(screen.getByText("Ada Lovelace", { selector: "strong" })).toBeVisible();
  });
});
