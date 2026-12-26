import { systemCommunicationTemplateIds } from "@choir/domain";
import type { CommunicationTemplate } from "@choir/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as organizationApi_communications from "../../../api/communications";
import { TemplatesPanel } from "./TemplatesPanel";

const systemTemplate: CommunicationTemplate = {
  channel: "Both",
  contentMarkdown: "Legacy announcement wording without current details.",
  createdAt: "2026-01-01T00:00:00Z",
  id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000001",
  isSystem: true,
  subject: "Legacy subject",
  title: "Legacy Announcement Name",
  updatedAt: "2026-01-02T00:00:00Z",
};

const customTemplate: CommunicationTemplate = {
  channel: "Email",
  contentMarkdown: "Custom message body.",
  createdAt: "2026-01-01T00:00:00Z",
  id: "7ad6f60b-d383-4b0c-8fa8-3bc22b0f1432",
  isSystem: false,
  subject: "Custom subject",
  title: "Custom announcement",
  updatedAt: "2026-01-02T00:00:00Z",
};

const resetTemplate: CommunicationTemplate = {
  ...systemTemplate,
  channel: "Email",
  contentMarkdown: "## Your announcement\n\n[Lead with the most important update.]",
  subject: "Choir update: [Key message]",
  title: "General Announcement",
  updatedAt: "2026-01-03T00:00:00Z",
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("TemplatesPanel", () => {
  it("opens the linked template even when it is absent from the displayed page", async () => {
    window.history.replaceState(
      null,
      "",
      `/admin/communications?tab=templates&templateId=${systemTemplate.id}`,
    );
    vi.spyOn(
      organizationApi_communications,
      "listOrganizationCommunicationTemplates",
    ).mockResolvedValue([systemTemplate]);
    vi.spyOn(
      organizationApi_communications,
      "getOrganizationCommunicationTemplatesPage",
    ).mockResolvedValue({
      templates: [customTemplate],
      nextCursor: null,
    });
    render(<TemplatesPanel />);
    const dialog = await screen.findByRole("dialog", { name: "Edit template wording" });
    expect(within(dialog).getByDisplayValue(systemTemplate.subject)).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue(systemTemplate.contentMarkdown)).toBeInTheDocument();
  });

  it("keeps the template list usable when a linked template no longer exists", async () => {
    window.history.replaceState(null, "", "/admin/communications?tab=templates&templateId=missing");
    vi.spyOn(
      organizationApi_communications,
      "listOrganizationCommunicationTemplates",
    ).mockResolvedValue([customTemplate]);
    vi.spyOn(
      organizationApi_communications,
      "getOrganizationCommunicationTemplatesPage",
    ).mockResolvedValue({
      templates: [customTemplate],
      nextCursor: null,
    });
    render(<TemplatesPanel />);
    expect(
      await screen.findByText(
        "This template is unavailable. Choose a template from the list below.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Edit template wording" })).not.toBeInTheDocument();
    expect(await screen.findByRole("article", { name: customTemplate.title })).toBeInTheDocument();
  });

  it("resets system wording in place and omits reset for a custom template", async () => {
    const user = userEvent.setup();
    vi.spyOn(
      organizationApi_communications,
      "listOrganizationCommunicationTemplates",
    ).mockResolvedValue([systemTemplate, customTemplate]);
    const resetSpy = vi
      .spyOn(
        organizationApi_communications,
        "resetOrganizationCommunicationTemplateToSystemDefault",
      )
      .mockResolvedValue(resetTemplate);

    render(<TemplatesPanel />);
    await waitFor(() => {
      expect(screen.getByRole("article", { name: systemTemplate.title })).toBeInTheDocument();
    });

    const systemCard = screen.getByRole("article", { name: systemTemplate.title });
    await user.click(within(systemCard).getByRole("button", { name: "Edit wording" }));
    await user.click(screen.getByRole("button", { name: "Reset to system default" }));
    const confirmation = screen.getByRole("dialog", { name: "Reset template to system default?" });
    await user.click(within(confirmation).getByRole("button", { name: "Reset to system default" }));

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledWith(systemTemplate.id);
      expect(screen.getByRole("article", { name: resetTemplate.title })).toBeInTheDocument();
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "General Announcement reset to the system default.",
    );
    expect(screen.getByRole("article", { name: resetTemplate.title })).toHaveTextContent("Email");
    expect(screen.getByRole("article", { name: resetTemplate.title })).toHaveTextContent(
      "Subject: Choir update: [Key message]",
    );

    const customCard = screen.getByRole("article", { name: customTemplate.title });
    await user.click(within(customCard).getByRole("button", { name: "Edit wording" }));
    expect(
      screen.queryByRole("button", { name: "Reset to system default" }),
    ).not.toBeInTheDocument();
  });

  it("paginates communication templates across pages", async () => {
    const user = userEvent.setup();
    const templatesPageSpy = vi
      .spyOn(organizationApi_communications, "getOrganizationCommunicationTemplatesPage")
      .mockResolvedValueOnce({
        nextCursor: "cursor-page-2",
        templates: [systemTemplate],
      })
      .mockResolvedValueOnce({
        nextCursor: null,
        templates: [customTemplate],
      });

    render(<TemplatesPanel />);
    await waitFor(() => {
      expect(screen.getByRole("article", { name: systemTemplate.title })).toBeInTheDocument();
    });

    const nextButton = screen.getByRole("button", { name: "Next page" });
    expect(nextButton).toBeEnabled();
    const prevButton = screen.getByRole("button", { name: "Previous page" });
    expect(prevButton).toBeDisabled();

    await user.click(nextButton);

    await waitFor(() => {
      expect(screen.getByRole("article", { name: customTemplate.title })).toBeInTheDocument();
    });
    expect(templatesPageSpy).toHaveBeenCalledTimes(2);
    expect(nextButton).toBeDisabled();
    expect(prevButton).toBeEnabled();
  });

  it("displays placeholder guidance when templates contain event-required placeholders", async () => {
    const user = userEvent.setup();
    const eventReminderTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Reminder: we have rehearsal coming up. Don't forget your music!",
      createdAt: "2026-01-01T00:00:00Z",
      id: "7ad6f60b-d383-4b0c-8fa8-3bc22b0f1499",
      isSystem: false,
      subject: "Rehearsal reminder: {eventTitle}",
      title: "Event Reminder Custom",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    vi.spyOn(
      organizationApi_communications,
      "listOrganizationCommunicationTemplates",
    ).mockResolvedValue([eventReminderTemplate]);

    render(<TemplatesPanel />);
    await waitFor(() => {
      expect(
        screen.getByRole("article", { name: eventReminderTemplate.title }),
      ).toBeInTheDocument();
    });

    const card = screen.getByRole("article", { name: eventReminderTemplate.title });
    await user.click(within(card).getByRole("button", { name: "Edit wording" }));

    const guidance = screen.getByRole("note", { name: "Template placeholder guidance" });
    expect(guidance).toBeInTheDocument();
    expect(guidance).toHaveTextContent(
      "Event variables ({eventTitle}) require an associated event and will only resolve during event-related sends or reminders.",
    );
  });

  it("shows clickable ticket placeholders for ticket confirmation templates", async () => {
    const user = userEvent.setup();
    const ticketTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Hi {buyerName},",
      createdAt: "2026-01-01T00:00:00Z",
      id: systemCommunicationTemplateIds.ticketConfirmation,
      isSystem: true,
      subject: "Tickets confirmed: {eventTitle}",
      title: "Ticket Confirmation",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    vi.spyOn(
      organizationApi_communications,
      "getOrganizationCommunicationTemplatesPage",
    ).mockResolvedValue({
      nextCursor: null,
      templates: [ticketTemplate],
    });

    render(<TemplatesPanel />);
    const card = await screen.findByRole("article", { name: ticketTemplate.title });
    await user.click(within(card).getByRole("button", { name: "Edit wording" }));

    expect(screen.getByText("Available placeholders")).toBeInTheDocument();
    expect(screen.getByText("{{TICKET_LINK}}")).toBeInTheDocument();
    expect(screen.getByText("{eventLocation}")).toBeInTheDocument();
    expect(screen.getByText("{recipientName}")).toBeInTheDocument();
    expect(screen.queryByText("{{TICKET_EVENT_LIST}}")).not.toBeInTheDocument();
    expect(screen.queryByText("{refundAmount}")).not.toBeInTheDocument();
    expect(screen.queryByText("{{GIFT_TICKET_LINK}}")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /\{venueName\}/i }));
    expect(screen.getByLabelText("Message")).toHaveValue("Hi {buyerName}, {venueName}");
  });

  it("shows bundle, reminder, and gift-recipient placeholders scoped per templateId", async () => {
    const user = userEvent.setup();
    const bundleTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Bundle confirmation",
      createdAt: "2026-01-01T00:00:00Z",
      id: systemCommunicationTemplateIds.ticketBundleConfirmation,
      isSystem: true,
      subject: "Bundle confirmed: {ticketBundleName}",
      title: "Bundle Ticket Confirmation",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    const reminderTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Reminder body",
      createdAt: "2026-01-01T00:00:00Z",
      id: systemCommunicationTemplateIds.ticketReminder,
      isSystem: true,
      subject: "Reminder: {eventTitle}",
      title: "Ticket Concert Reminder",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    const giftRecipientTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Gift body",
      createdAt: "2026-01-01T00:00:00Z",
      id: systemCommunicationTemplateIds.ticketGiftRecipient,
      isSystem: true,
      subject: "{giftSenderName} sent you concert tickets",
      title: "Gift Ticket Delivery",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    vi.spyOn(
      organizationApi_communications,
      "getOrganizationCommunicationTemplatesPage",
    ).mockResolvedValue({
      nextCursor: null,
      templates: [bundleTemplate, reminderTemplate, giftRecipientTemplate],
    });

    render(<TemplatesPanel />);

    // Bundle confirmation shows {{TICKET_EVENT_LIST}}
    const bundleCard = await screen.findByRole("article", { name: bundleTemplate.title });
    await user.click(within(bundleCard).getByRole("button", { name: "Edit wording" }));
    expect(screen.getByText("{{TICKET_EVENT_LIST}}")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Included concerts in date order, with each title, date and time, venue, and address or event-location fallback",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // Ticket reminder omits fee/discount/refund/gift placeholders
    const reminderCard = screen.getByRole("article", { name: reminderTemplate.title });
    await user.click(within(reminderCard).getByRole("button", { name: "Edit wording" }));
    expect(screen.getByText("{{TICKET_LINK}}")).toBeInTheDocument();
    expect(screen.queryByText("{ticketFee}")).not.toBeInTheDocument();
    expect(screen.queryByText("{ticketDiscount}")).not.toBeInTheDocument();
    expect(screen.queryByText("{refundAmount}")).not.toBeInTheDocument();
    expect(screen.queryByText("{{GIFT_TICKET_LINK}}")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // Gift recipient relabels {buyerName} and shows gift-recipient-only keys
    const giftCard = screen.getByRole("article", { name: giftRecipientTemplate.title });
    await user.click(within(giftCard).getByRole("button", { name: "Edit wording" }));
    expect(
      screen.getByText("Gift recipient name (legacy alias for {recipientName})"),
    ).toBeInTheDocument();
    expect(screen.getByText("{ticketWord}")).toBeInTheDocument();
    expect(screen.getByText("{{GIFT_TICKET_LINK}}")).toBeInTheDocument();
    expect(screen.queryByText("{ticketAmount}")).not.toBeInTheDocument();
  });

  it("shows closeout placeholders only for the ticket closeout template", async () => {
    const user = userEvent.setup();
    const closeoutTemplate: CommunicationTemplate = {
      channel: "Email",
      contentMarkdown: "Closeout summary",
      createdAt: "2026-01-01T00:00:00Z",
      id: systemCommunicationTemplateIds.ticketCloseout,
      isSystem: true,
      subject: "Ticket closeout: {eventTitle}",
      title: "Ticket Closeout",
      updatedAt: "2026-01-02T00:00:00Z",
    };
    vi.spyOn(
      organizationApi_communications,
      "getOrganizationCommunicationTemplatesPage",
    ).mockResolvedValue({
      nextCursor: null,
      templates: [closeoutTemplate],
    });

    render(<TemplatesPanel />);
    const card = await screen.findByRole("article", { name: closeoutTemplate.title });
    await user.click(within(card).getByRole("button", { name: "Edit wording" }));

    expect(screen.getByText("{netProceeds}")).toBeInTheDocument();
    expect(screen.getByText("{ticketOrdersUrl}")).toBeInTheDocument();
    expect(screen.queryByText("{{GIFT_TICKET_LINK}}")).not.toBeInTheDocument();
  });
});
