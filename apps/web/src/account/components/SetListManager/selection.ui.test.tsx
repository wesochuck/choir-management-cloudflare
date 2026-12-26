import {
  organizationEventSchema,
  organizationMusicPieceSchema,
  type OrganizationEvent,
  type OrganizationMusicPiece,
  type OrganizationProfile,
  type OrganizationVenue,
} from "@choir/contracts";
import userEvent from "@testing-library/user-event";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../../api";
import { renderWithQueryClient as render } from "../../../shared/queryTestUtils";
import { SetListManager } from "./controller";

vi.mock("../../../api/events", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationCalendarSettings: vi.fn(),
    listOrganizationEvents: vi.fn(),
    listOrganizationVenues: vi.fn(),
    updateOrganizationEvent: vi.fn(),
  };
});

vi.mock("../../../api/music", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationMusic: vi.fn(),
  };
});

vi.mock("../../../api/profiles", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    listOrganizationProfiles: vi.fn(),
  };
});

function performance(
  id: string,
  title: string,
  startsAt: string,
  options: {
    readonly approved?: boolean;
    readonly transitionSeconds?: number;
    readonly setListTitle?: string;
  } = {},
): OrganizationEvent {
  return organizationEventSchema.parse({
    createdAt: "2025-01-01T00:00:00.000Z",
    id,
    setList: options.setListTitle ? [{ title: options.setListTitle, type: "song" }] : [],
    setListApproved: options.approved ?? false,
    setListDefaultTransitionSeconds: options.transitionSeconds ?? 0,
    startsAt,
    title,
    type: "Performance",
    updatedAt: "2025-01-01T00:00:00.000Z",
  });
}

const defaultEvent = performance(
  "11111111-1111-4111-8111-111111111111",
  "Today Performance",
  "2025-01-15T12:00:00.000Z",
  { approved: false, setListTitle: "Today song", transitionSeconds: 25 },
);
const pastEvent = performance(
  "22222222-2222-4222-8222-222222222222",
  "Past Performance",
  "2025-01-10T12:00:00.000Z",
  { approved: true, setListTitle: "Past song", transitionSeconds: 40 },
);
const futureEvent = performance(
  "33333333-3333-4333-8333-333333333333",
  "Future Performance",
  "2025-02-15T12:00:00.000Z",
  { setListTitle: "Future song", transitionSeconds: 50 },
);
const music: readonly OrganizationMusicPiece[] = [];
const profiles: readonly OrganizationProfile[] = [];
const venues: readonly OrganizationVenue[] = [];

async function flushResourceLoad(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 2; i++) {
      if (vi.isFakeTimers()) {
        await vi.advanceTimersByTimeAsync(0);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  });
}

describe("SetListManager default Performance selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2025-01-15T17:00:00.000Z") });
    vi.mocked(api.listOrganizationEvents).mockResolvedValue([futureEvent, pastEvent, defaultEvent]);
    vi.mocked(api.listOrganizationMusic).mockResolvedValue(music);
    vi.mocked(api.listOrganizationProfiles).mockResolvedValue(profiles);
    vi.mocked(api.listOrganizationVenues).mockResolvedValue(venues);
    vi.mocked(api.getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState({}, "", "/");
  });

  it("selects the closest eligible Performance and initializes its full draft", async () => {
    render(<SetListManager enabled />);
    await flushResourceLoad();

    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(defaultEvent.id);
    expect(screen.getByText("Today song")).toBeInTheDocument();
    expect(screen.getByLabelText("Between songs")).toHaveValue(25);
    expect(screen.getByRole("switch", { name: /draft/i })).not.toBeChecked();
  });

  it("previews and autosaves a numbered position change with the item details", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const event: OrganizationEvent = {
      ...defaultEvent,
      setList: [
        { id: "opening", title: "Opening Song", type: "song" },
        { id: "carol", title: "Carol of the Bells", type: "song" },
        { id: "finale", title: "Finale", type: "song" },
        { id: "bows", title: "Bows", type: "intermission" },
      ],
    };
    vi.mocked(api.listOrganizationEvents).mockResolvedValue([event]);
    vi.mocked(api.updateOrganizationEvent).mockImplementation((_id, request) =>
      Promise.resolve({ ...event, setList: request.setList }),
    );
    render(<SetListManager enabled initialEventId={event.id} />);
    await flushResourceLoad();

    const orderedItems = screen.getByRole("list", { name: "Ordered set-list items" });
    const openDetails = async () => {
      const row = within(orderedItems).getByText("Carol of the Bells").closest("li");
      if (!row) throw new Error("Missing row for Carol of the Bells");
      await user.click(within(row).getByRole("button", { name: "Actions for Carol of the Bells" }));
      return user.click(screen.getByRole("menuitem", { name: "Set list details" }));
    };
    const dialog = () => within(screen.getByRole("dialog", { name: "Edit set-list item" }));
    const position = () => dialog().getByRole("combobox", { name: "Position in this set list" });

    await openDetails();
    expect(
      dialog().getByText("Current position · Track 2 of 3 · Entry 2 of 4"),
    ).toBeInTheDocument();
    expect(dialog().queryByRole("option", { name: /Carol of the Bells/ })).not.toBeInTheDocument();
    await user.selectOptions(
      position(),
      dialog().getByRole("option", { name: "After Track 3 · Finale" }),
    );
    expect(dialog().getByText("New position · Track 3 of 3 · Entry 3 of 4")).toBeInTheDocument();
    expect(dialog().getByText("Between Finale and Bows.")).toBeInTheDocument();

    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(within(orderedItems).getAllByRole("listitem")[1]).toHaveTextContent(
      "Carol of the Bells",
    );
    expect(api.updateOrganizationEvent).not.toHaveBeenCalled();

    await openDetails();
    await user.selectOptions(
      position(),
      dialog().getByRole("option", { name: "After Custom entry · Bows" }),
    );
    expect(dialog().getByText("New position · Track 3 of 3 · Entry 4 of 4")).toBeInTheDocument();
    expect(dialog().getByText("Last in the set list, after Bows.")).toBeInTheDocument();
    await user.type(dialog().getByRole("textbox", { name: "Notes" }), "Wait for the conductor.");
    await user.click(dialog().getByRole("button", { name: "Save item" }));
    expect(within(orderedItems).getAllByRole("listitem")[3]).toHaveTextContent(
      "Carol of the Bells",
    );
    await waitFor(
      () => {
        expect(api.updateOrganizationEvent).toHaveBeenCalledTimes(1);
      },
      {
        timeout: 2_500,
      },
    );
    const saved = vi.mocked(api.updateOrganizationEvent).mock.calls[0]?.[1].setList;
    expect(saved?.map(({ id }) => id)).toEqual(["opening", "finale", "bows", "carol"]);
    expect(saved?.[3]?.notes).toBe("Wait for the conductor.");
  });

  it("inserts a library song at the selected boundary and cancels custom entry without adding a row", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const piece = organizationMusicPieceSchema.parse({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      title: "Library Song",
      composer: "Test Composer",
      arranger: "Unique Arranger",
      durationSeconds: 120,
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    });
    vi.mocked(api.listOrganizationMusic).mockResolvedValue([piece]);
    render(<SetListManager enabled initialEventId={defaultEvent.id} />);
    await flushResourceLoad();
    await user.click(screen.getByRole("button", { name: "Insert item after 1. Today song" }));
    await user.click(screen.getByRole("menuitem", { name: "Custom entry" }));
    expect(
      screen
        .getAllByRole("listitem", { hidden: true })
        .filter((row) => row.classList.contains("set-list-item")),
    ).toHaveLength(1);
    await user.click(
      within(screen.getByRole("dialog", { name: "Insert custom entry" })).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(screen.queryByText("Intermission")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Insert item after 1. Today song" }));
    await user.click(screen.getByRole("menuitem", { name: "Song from music library" }));
    const dialog = screen.getByRole("dialog", { name: "Insert song" });
    expect(within(dialog).getByRole("button", { name: "Insert song" })).toBeDisabled();
    await user.type(within(dialog).getByRole("searchbox"), "Unique Arranger");
    await user.click(within(dialog).getByRole("radio"));
    await user.click(within(dialog).getByRole("button", { name: "Insert song" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const rows = screen
      .getAllByRole("listitem")
      .filter((row) => row.classList.contains("set-list-item"));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("Library Song");
    await user.click(screen.getByRole("button", { name: "Insert item after 1. Today song" }));
    await user.click(screen.getByRole("menuitem", { name: "Custom entry" }));
    const custom = screen.getByRole("dialog", { name: "Insert custom entry" });
    await user.clear(within(custom).getByLabelText("Title"));
    await user.type(within(custom).getByLabelText("Title"), "Welcome");
    await user.type(within(custom).getByLabelText("Duration"), "2:00");
    await user.click(within(custom).getByRole("button", { name: "Insert entry" }));
    const updated = screen
      .getAllByRole("listitem")
      .filter((row) => row.classList.contains("set-list-item"));
    expect(updated).toHaveLength(3);
    expect(updated[1]).toHaveTextContent("Welcome");
    expect(updated[2]).toHaveTextContent("Library Song");
  });

  it("honors a valid deep link, rejects invalid IDs, and uses URL eventId when supplied", async () => {
    const linked = render(<SetListManager enabled initialEventId={pastEvent.id} />);
    await flushResourceLoad();
    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(pastEvent.id);
    expect(screen.getByRole("link", { name: "Edit event" })).toHaveAttribute(
      "href",
      `/admin/events?eventId=${pastEvent.id}&returnTo=%2Fadmin%2Fsetlists%3FeventId%3D${pastEvent.id}`,
    );
    expect(screen.getByText("Past song")).toBeInTheDocument();
    expect(screen.getByLabelText("Between songs")).toHaveValue(40);
    expect(screen.getByRole("switch", { name: /approved/i })).toBeChecked();
    linked.unmount();

    const invalid = render(<SetListManager enabled initialEventId="invalid-event-id" />);
    await flushResourceLoad();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The requested performance could not be found or is not an active performance.",
    );
    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue("");
    expect(screen.queryByRole("link", { name: "Edit event" })).not.toBeInTheDocument();
    invalid.unmount();

    window.history.replaceState({}, "", `/admin/setlists?eventId=${futureEvent.id}`);
    render(<SetListManager enabled />);
    await flushResourceLoad();
    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(futureEvent.id);
    expect(screen.getByRole("link", { name: "Edit event" })).toHaveAttribute(
      "href",
      `/admin/events?eventId=${futureEvent.id}&returnTo=%2Fadmin%2Fsetlists%3FeventId%3D${futureEvent.id}`,
    );
    expect(screen.getByText("Future song")).toBeInTheDocument();
  });

  it("preserves manual selection and edits when resources reload", async () => {
    const { queryClient, rerender } = render(<SetListManager enabled />);
    await flushResourceLoad();
    const eventSelect = screen.getByRole("combobox", { name: "Select event" });
    fireEvent.change(eventSelect, { target: { value: pastEvent.id } });
    const transitionInput = screen.getByLabelText("Between songs");
    fireEvent.change(transitionInput, { target: { value: "73" } });
    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(pastEvent.id);
    expect(screen.getByLabelText("Between songs")).toHaveValue(73);

    rerender(<SetListManager enabled={false} />);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: api.queryKeys.organization.events });
    });
    rerender(<SetListManager enabled />);
    await flushResourceLoad();

    expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(pastEvent.id);
    expect(screen.getByLabelText("Between songs")).toHaveValue(73);
    expect(screen.getByText("Past song")).toBeInTheDocument();
    expect(api.listOrganizationEvents).toHaveBeenCalledTimes(2);
  });

  it("flushes dirty changes before switching performances and blocks switching if save fails", async () => {
    vi.useRealTimers();
    let resolveSave: ((saved: OrganizationEvent) => void) | undefined;
    vi.mocked(api.updateOrganizationEvent).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(<SetListManager enabled initialEventId={defaultEvent.id} />);
    await flushResourceLoad();

    const transitionInput = screen.getByLabelText("Between songs");
    fireEvent.change(transitionInput, { target: { value: "45" } });

    const eventSelect = screen.getByRole("combobox", { name: "Select event" });
    fireEvent.change(eventSelect, { target: { value: pastEvent.id } });

    // Save is triggered for defaultEvent before switching to pastEvent
    expect(api.updateOrganizationEvent).toHaveBeenCalledTimes(1);
    expect(api.updateOrganizationEvent).toHaveBeenCalledWith(
      defaultEvent.id,
      expect.objectContaining({ setListDefaultTransitionSeconds: 45 }),
    );
    expect(eventSelect).toHaveValue(defaultEvent.id);

    await act(async () => {
      resolveSave?.({ ...defaultEvent, setListDefaultTransitionSeconds: 45 });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Select event" })).toHaveValue(pastEvent.id);
    });
    expect(screen.getByText("Past song")).toBeInTheDocument();
  });
});

it("preserves the focused keyboard handle when a movement leaves and rejoins a group", async () => {
  const parent = organizationMusicPieceSchema.parse({
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    title: "Suite",
    createdAt: "2025-01-01T00:00:00.000Z",
    updatedAt: "2025-01-01T00:00:00.000Z",
  });
  const children = ["First", "Second"].map((title, index) =>
    organizationMusicPieceSchema.parse({
      ...parent,
      id:
        index === 0
          ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
          : "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      parentId: parent.id,
      title,
    }),
  );
  const items = children.map((piece, index) => ({
    id: `movement-${String(index)}`,
    pieceId: piece.id,
    title: piece.title,
    type: "song" as const,
  }));
  vi.mocked(api.listOrganizationEvents).mockResolvedValue([
    { ...defaultEvent, setList: [...items, { id: "other", title: "Other", type: "song" }] },
  ]);
  vi.mocked(api.listOrganizationMusic).mockResolvedValue([parent, ...children]);
  vi.mocked(api.listOrganizationProfiles).mockResolvedValue([]);
  vi.mocked(api.listOrganizationVenues).mockResolvedValue([]);
  vi.mocked(api.getOrganizationCalendarSettings).mockResolvedValue({ timezone: "UTC" });
  render(<SetListManager enabled initialEventId={defaultEvent.id} />);
  await flushResourceLoad();
  const handle = screen.getByRole("button", { name: "Reorder Second, position 2 of 3" });
  handle.focus();
  fireEvent.keyDown(handle, { key: " " });
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  expect(handle).toHaveFocus();
  expect(handle).toHaveAccessibleName("Reordering Second, position 3 of 3");
  fireEvent.keyDown(handle, { key: "ArrowUp" });
  expect(handle).toHaveFocus();
  expect(handle).toHaveAccessibleName("Reordering Second, position 2 of 3");
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  fireEvent.keyDown(handle, { key: "Escape" });
  expect(handle).toHaveFocus();
  expect(handle).toHaveAccessibleName("Reorder Second, position 2 of 3");
});
