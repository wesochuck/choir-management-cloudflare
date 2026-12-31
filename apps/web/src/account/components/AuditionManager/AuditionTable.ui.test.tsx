import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { CommunicationTemplate, OrganizationAudition } from "@choir/contracts";
import { AuditionDialogs, AuditionTable } from "./tableAndDialogs";

const SAMPLE_AUDITIONS: readonly OrganizationAudition[] = [
  {
    createdAt: "2026-09-01T10:00:00Z",
    email: "alice@example.com",
    id: "aud-1",
    name: "Alice Smith",
    phone: "555-0101",
    requestedSlots: ["2026-09-10T14:00:00Z", "2026-09-10T15:00:00Z"],
    scheduledTimeSlot: null,
    slots: [],
    status: "pending",
    updatedAt: "2026-09-01T10:00:00Z",
    voicePart: "Soprano",
  },
  {
    createdAt: "2026-09-02T11:00:00Z",
    email: "bob@example.com",
    id: "aud-2",
    name: "Bob Jones",
    phone: "555-0102",
    requestedSlots: [],
    scheduledTimeSlot: "2026-09-15T18:00:00Z",
    slots: [],
    status: "scheduled",
    updatedAt: "2026-09-02T11:00:00Z",
    voicePart: "Tenor",
  },
];

describe("AuditionTable", () => {
  it("renders through shared DataTable with sortable headers and rows", () => {
    render(
      <AuditionTable
        auditions={SAMPLE_AUDITIONS}
        onConvert={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onMessage={vi.fn()}
        onSchedule={vi.fn()}
      />,
    );

    // Verify container and table structure
    expect(document.querySelector(".data-table-container")).toBeInTheDocument();
    expect(document.querySelector("table.data-table")).toBeInTheDocument();
    expect(document.querySelector(".data-table-cards")).toBeInTheDocument();

    // Verify sort buttons exist on data columns
    expect(screen.getByRole("button", { name: "Sort by Name / contact" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort by Preferred times" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort by Status" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort by Submitted" })).toBeInTheDocument();

    // Verify status badges use shared status-pill styling
    const pendingRow = screen.getByRole("row", { name: "Schedule audition for Alice Smith" });
    expect(within(pendingRow).getByText("Pending Review")).toHaveClass(
      "status-pill",
      "status-pill--warning",
    );
    const scheduledRow = screen.getByRole("row", { name: /Bob Jones/ });
    expect(within(scheduledRow).getAllByRole("cell")[2]?.firstElementChild).toHaveClass(
      "status-pill",
      "status-pill--info",
    );
  });

  it("preserves mouse and keyboard scheduling behavior for pending rows only", async () => {
    const user = userEvent.setup();
    const onSchedule = vi.fn();

    render(
      <AuditionTable
        auditions={SAMPLE_AUDITIONS}
        onConvert={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onMessage={vi.fn()}
        onSchedule={onSchedule}
      />,
    );

    const pendingRow = screen.getByRole("row", {
      name: "Schedule audition for Alice Smith",
    });
    expect(pendingRow).toHaveClass("data-table__row--interactive");
    expect(pendingRow).toHaveAttribute("tabindex", "0");

    // Click on cell of pending row triggers onSchedule
    const nameCell = within(pendingRow).getByText("Alice Smith");
    await user.click(nameCell);
    expect(onSchedule).toHaveBeenCalledWith(SAMPLE_AUDITIONS[0]);
    onSchedule.mockClear();

    // Keyboard Enter on pending row triggers onSchedule
    pendingRow.focus();
    await user.keyboard("{Enter}");
    expect(onSchedule).toHaveBeenCalledWith(SAMPLE_AUDITIONS[0]);
    onSchedule.mockClear();

    // Scheduled row is not interactive
    const scheduledRow = screen.getByRole("row", { name: /Bob Jones/ });
    expect(scheduledRow).not.toHaveClass("data-table__row--interactive");
    expect(scheduledRow).not.toHaveAttribute("tabindex");

    const scheduledNameCell = within(scheduledRow).getByText("Bob Jones");
    await user.click(scheduledNameCell);
    expect(onSchedule).not.toHaveBeenCalled();
  });

  it("does not trigger row scheduling when clicking action buttons or dropdowns", async () => {
    const user = userEvent.setup();
    const onSchedule = vi.fn();
    const onEdit = vi.fn();

    render(
      <AuditionTable
        auditions={SAMPLE_AUDITIONS}
        onConvert={vi.fn()}
        onDelete={vi.fn()}
        onEdit={onEdit}
        onMessage={vi.fn()}
        onSchedule={onSchedule}
      />,
    );

    const pendingRow = screen.getByRole("row", {
      name: "Schedule audition for Alice Smith",
    });

    // Clicking Edit inside the action cell calls onEdit, NOT onSchedule
    const editButton = within(pendingRow).getByRole("button", { name: "Edit" });
    await user.click(editButton);
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_AUDITIONS[0]);
    expect(onSchedule).not.toHaveBeenCalled();

    // Clicking dropdown menu trigger does NOT trigger row scheduling
    const overflowButton = within(pendingRow).getByRole("button", {
      name: "More actions for Alice Smith",
    });
    await user.click(overflowButton);
    expect(onSchedule).not.toHaveBeenCalled();
  });

  it("adapts columns, row clicks, and primary actions for open_inquiry mode", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onMessage = vi.fn();
    const onConvert = vi.fn();
    const onSchedule = vi.fn();
    const inquiries: readonly OrganizationAudition[] = [
      {
        createdAt: "2026-12-22T11:00:00Z",
        email: "carter@example.com",
        id: "inq-1",
        lastContactedAt: null,
        name: "Carter Mitchell",
        requestedSlots: [],
        scheduledTimeSlot: null,
        slots: [],
        status: "pending",
        updatedAt: "2026-12-22T11:00:00Z",
        voicePart: "Tenors",
      },
      {
        createdAt: "2026-12-20T11:00:00Z",
        email: "dana@example.com",
        id: "inq-2",
        lastContactedAt: "2026-12-21T15:00:00Z",
        name: "Dana Lee",
        requestedSlots: [],
        scheduledTimeSlot: null,
        slots: [],
        status: "contacted",
        updatedAt: "2026-12-21T15:00:00Z",
        voicePart: "Altos",
      },
    ];

    render(
      <AuditionTable
        auditions={inquiries}
        mode="open_inquiry"
        onConvert={onConvert}
        onDelete={vi.fn()}
        onEdit={onEdit}
        onMessage={onMessage}
        onSchedule={onSchedule}
      />,
    );

    expect(screen.getByRole("button", { name: "Sort by Outreach" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sort by Preferred times" }),
    ).not.toBeInTheDocument();

    const pendingRow = screen.getByRole("row", { name: "Review inquiry from Carter Mitchell" });
    expect(within(pendingRow).getByText("Not contacted yet")).toBeInTheDocument();
    await user.click(within(pendingRow).getByRole("button", { name: "Message" }));
    expect(onMessage).toHaveBeenCalledWith(inquiries[0]);
    expect(onSchedule).not.toHaveBeenCalled();

    await user.click(within(pendingRow).getByText("Carter Mitchell"));
    expect(onEdit).toHaveBeenCalledWith(inquiries[0]);
    expect(onSchedule).not.toHaveBeenCalled();

    const contactedRow = screen.getByRole("row", { name: /Dana Lee/ });
    expect(within(contactedRow).getByText("Contacted")).toBeInTheDocument();
    expect(within(contactedRow).getByText("Last messaged")).toBeInTheDocument();
    await user.click(within(contactedRow).getByRole("button", { name: "Convert to Profile" }));
    expect(onConvert).toHaveBeenCalledWith(inquiries[1]);
  });

  it("populates the Send message dialog when selecting a communication template", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    const inquiry = SAMPLE_AUDITIONS[0];
    if (!inquiry) throw new Error("Expected a sample audition.");
    const templates: readonly CommunicationTemplate[] = [
      {
        channel: "Email",
        contentMarkdown: "Hi {recipientName},\n\nCome join us on Tuesday nights!",
        createdAt: "2026-09-01T10:00:00Z",
        id: "5f0ca4a5-7e4c-4e1a-9a1c-000000000099",
        isSystem: false,
        subject: "Welcome {recipientName}",
        title: "Open Rehearsal Invite",
        updatedAt: "2026-09-01T10:00:00Z",
      },
    ];

    render(
      <AuditionDialogs
        confirm={null}
        convertAudition={vi.fn()}
        convertTarget={null}
        createAudition={vi.fn()}
        createOpen={false}
        customScheduleTime=""
        editing={null}
        executeConfirm={vi.fn()}
        message={inquiry}
        messageDefaults={{
          contentMarkdown: "Default body",
          subject: "Default subject",
        }}
        mode="open_inquiry"
        onCancelConfirm={vi.fn()}
        onCancelConvert={vi.fn()}
        onCancelCreate={vi.fn()}
        onCancelEdit={vi.fn()}
        onCancelMessage={vi.fn()}
        onCancelSchedule={vi.fn()}
        onCustomScheduleTimeChange={vi.fn()}
        onRetryRosterConfig={vi.fn()}
        onScheduleTimeChange={vi.fn()}
        rosterConfigError={false}
        rosterConfigPending={false}
        rosterConfiguration={null}
        saveEdit={vi.fn()}
        schedule={null}
        scheduleAudition={vi.fn()}
        scheduleOpen={false}
        scheduleTime=""
        sendMessage={onSend}
        templates={templates}
        timezone="America/New_York"
      />,
    );

    const templateSelect = screen.getByRole("combobox", { name: "Template (optional)" });
    await user.selectOptions(templateSelect, "5f0ca4a5-7e4c-4e1a-9a1c-000000000099");

    expect(screen.getByRole("textbox", { name: "Subject" })).toHaveValue("Welcome Alice Smith");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue(
      "Hi Alice Smith,\n\nCome join us on Tuesday nights!",
    );

    await user.click(screen.getByRole("button", { name: "Send email" }));
    expect(onSend).toHaveBeenCalledWith({
      contentMarkdown: "Hi Alice Smith,\n\nCome join us on Tuesday nights!",
      markContacted: true,
      subject: "Welcome Alice Smith",
    });
  });

  it("shows where replies go when replyToEmail is provided and links to email settings", () => {
    const inquiry = SAMPLE_AUDITIONS[0];
    if (!inquiry) throw new Error("Expected a sample audition.");

    render(
      <AuditionDialogs
        confirm={null}
        convertAudition={vi.fn()}
        convertTarget={null}
        createAudition={vi.fn()}
        createOpen={false}
        customScheduleTime=""
        editing={null}
        executeConfirm={vi.fn()}
        message={inquiry}
        messageDefaults={{
          contentMarkdown: "Default body",
          subject: "Default subject",
        }}
        mode="open_inquiry"
        onCancelConfirm={vi.fn()}
        onCancelConvert={vi.fn()}
        onCancelCreate={vi.fn()}
        onCancelEdit={vi.fn()}
        onCancelMessage={vi.fn()}
        onCancelSchedule={vi.fn()}
        onCustomScheduleTimeChange={vi.fn()}
        onRetryRosterConfig={vi.fn()}
        onScheduleTimeChange={vi.fn()}
        replyToEmail="director@choir.example.com"
        rosterConfigError={false}
        rosterConfigPending={false}
        rosterConfiguration={null}
        saveEdit={vi.fn()}
        schedule={null}
        scheduleAudition={vi.fn()}
        scheduleOpen={false}
        scheduleTime=""
        sendMessage={vi.fn()}
        timezone="America/New_York"
      />,
    );

    expect(screen.getByText("director@choir.example.com")).toBeInTheDocument();
    expect(screen.getByText(/Replies go to/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Email settings" })).toHaveAttribute(
      "href",
      "/admin/settings?tab=email",
    );
  });
});
