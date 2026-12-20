import type { OrganizationPollSummary } from "@choir/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  archiveOrganizationPoll,
  createOrganizationPoll,
  listOrganizationPolls,
  saveOrganizationCommunicationDraft,
} from "../api";
import { PollEditDialog } from "./components/PollsPage/PollEditDialog";
import { PollsPage } from "./PollsPage";

vi.mock("../api/polls", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    archiveOrganizationPoll: vi.fn(),
    createOrganizationPoll: vi.fn(),
    getOrganizationPoll: vi.fn(),
    getOrganizationPollResults: vi.fn(),
    listOrganizationPolls: vi.fn(),
    updateOrganizationPoll: vi.fn(),
  };
});

vi.mock("../api/communications", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    saveOrganizationCommunicationDraft: vi.fn(),
  };
});

describe("PollEditDialog UI/UX improvements", () => {
  it("supports dynamic options, choice mode toggle, presets, and live preview", async () => {
    const user = userEvent.setup();
    const onOptionsChange = vi.fn();
    const onAddOption = vi.fn();
    const onMoveOption = vi.fn();
    const onRemoveOption = vi.fn();
    const onMultipleChoiceChange = vi.fn();

    render(
      <PollEditDialog
        description="Pick all dates that work"
        editingPollHasResponses={false}
        editingPollId={null}
        error={null}
        expiresAt="2026-10-20T18:00"
        multipleChoice={false}
        onAddOption={onAddOption}
        onClose={vi.fn()}
        onDescriptionChange={vi.fn()}
        onExpiresAtChange={vi.fn()}
        onMoveOption={onMoveOption}
        onMultipleChoiceChange={onMultipleChoiceChange}
        onOptionsChange={onOptionsChange}
        onRemoveOption={onRemoveOption}
        onSave={vi.fn()}
        onSaveAndShare={vi.fn()}
        onTitleChange={vi.fn()}
        open={true}
        options={["Yes", "Maybe", "No"]}
        saving={false}
        title="Extra rehearsal?"
      />,
    );

    expect(screen.getByRole("dialog", { name: "Create poll" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Ask members a question and choose whether they pick one option or several.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Option 1")).toHaveValue("Yes");
    expect(screen.getByLabelText("Option 2")).toHaveValue("Maybe");
    expect(screen.getByLabelText("Option 3")).toHaveValue("No");

    const preview = screen.getByRole("complementary", { name: "Member voting preview" });
    expect(within(preview).getByText("Extra rehearsal?")).toBeInTheDocument();
    expect(within(preview).getByText("Pick all dates that work")).toBeInTheDocument();
    expect(within(preview).getByText("Single choice")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Allow multiple selections"));
    expect(onMultipleChoiceChange).toHaveBeenCalledWith(true);

    await user.click(screen.getByRole("button", { name: "+ Add option" }));
    expect(onAddOption).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Move Option 2 up" }));
    expect(onMoveOption).toHaveBeenCalledWith(1, -1);

    await user.click(screen.getByRole("button", { name: "Remove Option 3" }));
    expect(onRemoveOption).toHaveBeenCalledWith(2);

    await user.click(screen.getByRole("button", { name: "Use Yes / No" }));
    expect(onOptionsChange).toHaveBeenCalledWith(["Yes", "No"]);

    expect(
      screen.getByRole("button", { name: "Create & prepare email draft" }),
    ).toBeInTheDocument();
  });

  it("surfaces field-level validation errors on the specific invalid fields", () => {
    render(
      <PollEditDialog
        description=""
        editingPollHasResponses={false}
        editingPollId={null}
        expiresAt=""
        fieldErrors={{
          expiresAt: "Choose an expiration date and time.",
          invalidOptionIndices: [0, 1],
          options: "Option labels must be unique so votes aren't ambiguous.",
          title: "Enter a poll title so members know what they're voting on.",
        }}
        onClose={vi.fn()}
        onDescriptionChange={vi.fn()}
        onExpiresAtChange={vi.fn()}
        onOptionsChange={vi.fn()}
        onSave={vi.fn()}
        onTitleChange={vi.fn()}
        open={true}
        options={["Yes", "Yes"]}
        saving={false}
        title=""
      />,
    );

    expect(
      screen.getByText("Enter a poll title so members know what they're voting on."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Option labels must be unique so votes aren't ambiguous."),
    ).toBeInTheDocument();
    expect(screen.getByText("Choose an expiration date and time.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Option 1")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Option 2")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(/Description/)).not.toHaveAttribute("aria-invalid", "true");
  });

  it("locks option inputs, multiple-choice toggle, and hides add/remove controls when poll has responses", () => {
    render(
      <PollEditDialog
        description="Annual banquet attendance"
        editingPollHasResponses={true}
        editingPollId="poll-123"
        error={null}
        expiresAt="2026-10-20T18:00"
        multipleChoice={true}
        onClose={vi.fn()}
        onDescriptionChange={vi.fn()}
        onExpiresAtChange={vi.fn()}
        onMultipleChoiceChange={vi.fn()}
        onOptionsChange={vi.fn()}
        onSave={vi.fn()}
        onTitleChange={vi.fn()}
        open={true}
        options={["Yes", "No"]}
        saving={false}
        title="Attending Banquet?"
      />,
    );

    expect(screen.getByRole("dialog", { name: "Edit poll" })).toBeInTheDocument();
    expect(
      screen.getByText(/This poll has received responses\. Option structure is locked/),
    ).toBeInTheDocument();

    expect(screen.getByLabelText<HTMLInputElement>("Option 1")).toBeDisabled();
    expect(screen.getByLabelText<HTMLInputElement>("Option 2")).toBeDisabled();
    expect(screen.getByLabelText<HTMLInputElement>("Allow multiple selections")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "+ Add option" })).not.toBeInTheDocument();

    // Title and description remain editable
    expect(screen.getByLabelText<HTMLInputElement>("Title")).not.toBeDisabled();
    expect(screen.getByLabelText<HTMLTextAreaElement>(/Description/)).not.toBeDisabled();
  });

  it("calls onOptionsChange when editing option text", async () => {
    const user = userEvent.setup();
    const onOptionsChange = vi.fn();

    render(
      <PollEditDialog
        description=""
        editingPollHasResponses={false}
        editingPollId={null}
        error={null}
        expiresAt="2026-10-20T18:00"
        onClose={vi.fn()}
        onDescriptionChange={vi.fn()}
        onExpiresAtChange={vi.fn()}
        onOptionsChange={onOptionsChange}
        onSave={vi.fn()}
        onTitleChange={vi.fn()}
        open={true}
        options={["Yes", "No"]}
        saving={false}
        title=""
      />,
    );

    const opt1 = screen.getByLabelText<HTMLInputElement>("Option 1");
    await user.clear(opt1);
    await user.type(opt1, "Definitely");

    expect(onOptionsChange).toHaveBeenCalled();
  });

  it("shows archive button and requires 2-step inline confirmation (#170)", async () => {
    const user = userEvent.setup();
    const onArchive = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <PollEditDialog
        archivedAt=""
        description="Active poll"
        editingPollHasResponses={true}
        editingPollId="a0000000-0000-4000-8000-000000000001"
        error={null}
        expiresAt="2026-10-20T18:00"
        onArchive={onArchive}
        onClose={onClose}
        onDescriptionChange={vi.fn()}
        onExpiresAtChange={vi.fn()}
        onOptionsChange={vi.fn()}
        onSave={vi.fn()}
        onTitleChange={vi.fn()}
        open={true}
        options={["Yes", "No"]}
        saving={false}
        title="Active Poll"
      />,
    );

    const archiveBtn = screen.getByRole("button", { name: "Archive poll" });
    expect(archiveBtn).toBeInTheDocument();

    // Click Archive poll -> shows 2-step confirmation
    await user.click(archiveBtn);
    const confirmGroup = screen.getByRole("group", { name: "Confirm archiving poll" });
    expect(
      within(confirmGroup).getByText(
        /Archive this poll\? Voting will close immediately while preserving all responses\./,
      ),
    ).toBeInTheDocument();

    const cancelBtn = within(confirmGroup).getByRole("button", { name: "Cancel" });
    const confirmBtn = within(confirmGroup).getByRole("button", { name: "Confirm archive" });
    expect(confirmBtn).toBeInTheDocument();

    // Cancel dismisses confirmation
    await user.click(cancelBtn);
    expect(screen.queryByRole("group", { name: "Confirm archiving poll" })).not.toBeInTheDocument();
    expect(onArchive).not.toHaveBeenCalled();

    // Click again and confirm
    await user.click(screen.getByRole("button", { name: "Archive poll" }));
    const activeConfirmGroup = screen.getByRole("group", { name: "Confirm archiving poll" });
    await user.click(within(activeConfirmGroup).getByRole("button", { name: "Confirm archive" }));

    expect(onArchive).toHaveBeenCalledWith("a0000000-0000-4000-8000-000000000001");
  });
});

const mockPollSummary: OrganizationPollSummary = {
  archivedAt: "",
  createdAt: "2026-10-10T12:00:00.000Z",
  expiresAt: "2026-10-20T18:00:00.000Z",
  id: "a0000000-0000-4000-8000-000000000001",
  optionTallies: [
    { count: 5, id: "b0000000-0000-4000-8000-000000000001", label: "Yes" },
    { count: 2, id: "b0000000-0000-4000-8000-000000000002", label: "No" },
  ],
  responseCount: 7,
  title: "Fall Concert Participation",
};

describe("PollsPage archive controls and safeguards (#170)", () => {
  function renderPollsPage() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <PollsPage enabled={true} />
      </QueryClientProvider>,
    );
  }

  it("renders active polls with Archive action, enforces 2-step confirmation, and disallows permanent deletion", async () => {
    const user = userEvent.setup();
    vi.mocked(listOrganizationPolls).mockResolvedValue([mockPollSummary]);
    vi.mocked(archiveOrganizationPoll).mockResolvedValue({
      archivedAt: "2026-10-14T12:00:00.000Z",
      id: mockPollSummary.id,
    });

    renderPollsPage();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Fall Concert Participation")).toBeInTheDocument();

    // Permanent delete must not exist anywhere on the page
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();

    // Archive button exists on the active row in table
    const archiveBtn = within(table).getByRole("button", { name: "Archive" });
    await user.click(archiveBtn);

    // 2-step confirmation prompt appears
    expect(within(table).getByText("Archive this poll?")).toBeInTheDocument();
    const cancelBtn = within(table).getByRole("button", { name: "Cancel" });
    const confirmBtn = within(table).getByRole("button", { name: "Confirm archive" });
    expect(confirmBtn).toBeInTheDocument();

    // Cancel dismisses without archiving
    await user.click(cancelBtn);
    expect(within(table).queryByText("Archive this poll?")).not.toBeInTheDocument();
    expect(archiveOrganizationPoll).not.toHaveBeenCalled();

    // Click Archive again and confirm
    await user.click(within(table).getByRole("button", { name: "Archive" }));
    await user.click(within(table).getByRole("button", { name: "Confirm archive" }));

    expect(archiveOrganizationPoll).toHaveBeenCalledWith(mockPollSummary.id);
    expect(await screen.findByText("Poll archived.")).toBeInTheDocument();
  });

  it("renders archived badge and no Archive button when poll is already archived", async () => {
    vi.mocked(listOrganizationPolls).mockResolvedValue([
      {
        ...mockPollSummary,
        archivedAt: "2026-10-14T12:00:00.000Z",
      },
    ]);

    renderPollsPage();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Fall Concert Participation")).toBeInTheDocument();
    expect(within(table).getByText("Archived")).toBeInTheDocument();
    expect(within(table).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });

  it("validates fields and supports Create & prepare email draft flow", async () => {
    const user = userEvent.setup();
    vi.mocked(listOrganizationPolls).mockResolvedValue([]);
    vi.mocked(createOrganizationPoll).mockResolvedValue({
      archivedAt: "",
      createdAt: "2026-12-19T12:00:00.000Z",
      createdBy: "admin",
      description: "",
      expiresAt: "2027-01-20T18:00:00.000Z",
      id: "a0000000-0000-4000-8000-000000000099",
      multipleChoice: true,
      options: [],
      title: "Spring retreat dates",
      updatedAt: "2026-12-19T12:00:00.000Z",
    });
    vi.mocked(saveOrganizationCommunicationDraft).mockResolvedValue({
      audience: {
        contactEmailStatus: null,
        contactIds: [],
        contactListIds: [],
        contactSmsStatus: null,
        contactSource: null,
        eventId: null,
        globalStatuses: ["Active", "Idle"],
        profileIds: [],
        rsvp: "All",
        targetAudiences: ["Members"],
        ticketBuyerMode: "marketing",
        voiceParts: [],
      },
      channel: "Email",
      contentMarkdown: "",
      createdAt: "2026-12-19T12:00:00.000Z",
      draftRevision: 1,
      eventPromotion: null,
      id: "draft-123",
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
      subject: "Poll: Spring retreat dates",
      updatedAt: "2026-12-19T12:00:00.000Z",
    });

    renderPollsPage();

    await user.click(await screen.findByRole("button", { name: "Create poll" }));
    const dialog = screen.getByRole("dialog", { name: "Create poll" });

    // Submit empty title -> shows field-level error
    await user.click(within(dialog).getByRole("button", { name: "Create & prepare email draft" }));
    expect(
      within(dialog).getByText("Enter a poll title so members know what they're voting on."),
    ).toBeInTheDocument();
    expect(createOrganizationPoll).not.toHaveBeenCalled();

    // Fill title, add 3rd option, enable multiple choice, pick future preset
    await user.type(within(dialog).getByLabelText(/Title/), "Spring retreat dates");
    await user.click(within(dialog).getByRole("button", { name: "Use Yes / Maybe / No" }));
    await user.click(within(dialog).getByLabelText("Allow multiple selections"));
    await user.click(within(dialog).getByRole("button", { name: "+1 week" }));

    await user.click(within(dialog).getByRole("button", { name: "Create & prepare email draft" }));

    expect(createOrganizationPoll).toHaveBeenCalledWith(
      expect.objectContaining({
        multipleChoice: true,
        options: expect.arrayContaining([
          expect.objectContaining({ label: "Yes", sortOrder: 0 }),
          expect.objectContaining({ label: "Maybe", sortOrder: 1 }),
          expect.objectContaining({ label: "No", sortOrder: 2 }),
        ]),
        title: "Spring retreat dates",
      }),
    );
    expect(saveOrganizationCommunicationDraft).toHaveBeenCalled();
    expect(await screen.findByText(/A personalized email draft is ready/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the draft in Communications" })).toHaveAttribute(
      "href",
      "/admin/communications?draftId=draft-123",
    );
  });
});
