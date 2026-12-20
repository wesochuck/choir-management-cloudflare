import {
  organizationEventSchema,
  organizationMusicPieceSchema,
  type OrganizationEvent,
  type OrganizationMusicPiece,
} from "@choir/contracts";
import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError } from "../../../api/client";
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
    createOrganizationMusicPiece: vi.fn(),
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

vi.mock("../../../api/player", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPublicPlayerLinkStatus: vi.fn(),
  };
});

const eventId = "11111111-1111-4111-8111-111111111111";
const linkedPieceId = "22222222-2222-4222-8222-222222222222";
const existingLibraryPieceId = "33333333-3333-4333-8333-333333333333";
const missingPieceId = "44444444-4444-4444-8444-444444444444";
const createdPieceId = "55555555-5555-4555-8555-555555555555";

const linkedPiece: OrganizationMusicPiece = organizationMusicPieceSchema.parse({
  arranger: "",
  catalogId: "",
  composer: "Linked Composer",
  copies: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  durationSeconds: 180,
  genres: [],
  id: linkedPieceId,
  notes: "",
  parentId: null,
  purchaseDate: null,
  sectionBuckets: [],
  title: "Already Linked Song",
  trackFileIds: {},
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const existingLibraryPiece: OrganizationMusicPiece = organizationMusicPieceSchema.parse({
  arranger: "Arr. Name",
  catalogId: "",
  composer: "Existing Composer",
  copies: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  durationSeconds: 240,
  genres: [],
  id: existingLibraryPieceId,
  notes: "",
  parentId: null,
  purchaseDate: null,
  sectionBuckets: [],
  title: "Catalog Match Song",
  trackFileIds: {},
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const testEvent: OrganizationEvent = organizationEventSchema.parse({
  createdAt: "2026-01-01T00:00:00.000Z",
  id: eventId,
  setList: [
    { id: "row-linked", pieceId: linkedPieceId, title: "Already Linked Song", type: "song" },
    { id: "row-intermission", title: "Intermission", type: "intermission" },
    {
      composer: "Custom Composer",
      duration: "3:15",
      id: "row-unlinked",
      notes: "Enter from stage left.",
      title: "Custom Unlinked Song",
      type: "song",
    },
    {
      id: "row-missing",
      pieceId: missingPieceId,
      title: "Deleted Library Song",
      type: "song",
    },
  ],
  setListApproved: false,
  setListDefaultTransitionSeconds: 0,
  startsAt: "2026-12-25T19:00:00.000Z",
  title: "Winter Concert",
  type: "Performance",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("SetListManager unlinked songs and library conversion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listOrganizationEvents).mockResolvedValue([testEvent]);
    vi.mocked(api.listOrganizationMusic).mockResolvedValue([linkedPiece, existingLibraryPiece]);
    vi.mocked(api.listOrganizationProfiles).mockResolvedValue([]);
    vi.mocked(api.listOrganizationVenues).mockResolvedValue([]);
    vi.mocked(api.getOrganizationCalendarSettings).mockResolvedValue({
      timezone: "America/New_York",
    });
    vi.mocked(api.getPublicPlayerLinkStatus).mockResolvedValue({
      active: false,
      eventId,
      expiresAt: null,
      issuedAt: null,
      status: "none",
    });
    vi.mocked(api.updateOrganizationEvent).mockImplementation((_id, request) =>
      Promise.resolve(
        organizationEventSchema.parse({
          ...testEvent,
          ...request,
          updatedAt: "2026-01-02T00:00:00.000Z",
        }),
      ),
    );
  });

  it("shows summary counts, badges, and filters to unlinked/missing songs only", async () => {
    const user = userEvent.setup();
    render(<SetListManager enabled />);

    await screen.findByText("Custom Unlinked Song");

    expect(screen.getByText(/1 not in library · 1 missing from library/i)).toBeInTheDocument();
    expect(screen.getByText("Not in library")).toBeInTheDocument();
    expect(screen.getByText("Missing from library")).toBeInTheDocument();

    const filterButton = screen.getByRole("button", { name: "Unlinked (2)" });
    await user.click(filterButton);

    const list = screen.getByRole("list", { name: "Filtered set-list items" });
    expect(within(list).getByText("Custom Unlinked Song")).toBeInTheDocument();
    expect(within(list).getByText("Deleted Library Song")).toBeInTheDocument();
    expect(within(list).queryByText("Already Linked Song")).not.toBeInTheDocument();
    expect(within(list).queryByText("Intermission")).not.toBeInTheDocument();
    expect(screen.getByText("Clear filter to reorder")).toBeInTheDocument();
  });

  it("converts an unlinked song into a new music library piece and saves the link", async () => {
    const user = userEvent.setup();
    const createdPiece: OrganizationMusicPiece = organizationMusicPieceSchema.parse({
      arranger: "",
      catalogId: "",
      composer: "Custom Composer",
      copies: null,
      createdAt: "2026-01-02T00:00:00.000Z",
      durationSeconds: 195,
      genres: [],
      id: createdPieceId,
      notes: "Enter from stage left.",
      parentId: null,
      purchaseDate: null,
      sectionBuckets: [],
      title: "Custom Unlinked Song",
      trackFileIds: {},
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
    vi.mocked(api.createOrganizationMusicPiece).mockResolvedValue(createdPiece);

    render(<SetListManager enabled />);
    await screen.findByText("Custom Unlinked Song");

    const unlinkedRow = screen.getByText("Custom Unlinked Song").closest("li");
    if (!unlinkedRow) throw new Error("Expected unlinked row.");
    await user.click(
      within(unlinkedRow).getByRole("button", { name: "Actions for Custom Unlinked Song" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Set list details" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit set-list item" });
    await user.click(within(dialog).getByRole("button", { name: "Add to music library" }));

    await waitFor(() => {
      expect(api.createOrganizationMusicPiece).toHaveBeenCalledWith(
        expect.objectContaining({
          composer: "Custom Composer",
          durationSeconds: 195,
          notes: "Enter from stage left.",
          title: "Custom Unlinked Song",
        }),
      );
    });

    await waitFor(() => {
      expect(api.updateOrganizationEvent).toHaveBeenCalledWith(
        eventId,
        expect.objectContaining({
          setList: expect.arrayContaining([
            expect.objectContaining({
              id: "row-unlinked",
              pieceId: createdPieceId,
              title: "Custom Unlinked Song",
            }),
          ]),
        }),
      );
    });

    expect(
      await screen.findByText('Added "Custom Unlinked Song" to the music library and linked it.'),
    ).toBeInTheDocument();
  });

  it("keeps the dialog open and shows an error when library creation fails", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createOrganizationMusicPiece).mockRejectedValue(
      new AuthApiError("Music library is temporarily unavailable.", 503, "service_unavailable"),
    );

    render(<SetListManager enabled />);
    await screen.findByText("Custom Unlinked Song");

    const unlinkedRow = screen.getByText("Custom Unlinked Song").closest("li");
    if (!unlinkedRow) throw new Error("Expected unlinked row.");
    await user.click(
      within(unlinkedRow).getByRole("button", { name: "Actions for Custom Unlinked Song" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Set list details" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit set-list item" });
    await user.click(within(dialog).getByRole("button", { name: "Add to music library" }));

    expect(
      await within(dialog).findByText("Music library is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(api.updateOrganizationEvent).not.toHaveBeenCalled();
  });

  it("links an unlinked song to an existing library piece and disables already-linked pieces", async () => {
    const user = userEvent.setup();
    render(<SetListManager enabled />);
    await screen.findByText("Custom Unlinked Song");

    const unlinkedRow = screen.getByText("Custom Unlinked Song").closest("li");
    if (!unlinkedRow) throw new Error("Expected unlinked row.");
    await user.click(
      within(unlinkedRow).getByRole("button", { name: "Actions for Custom Unlinked Song" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Link to library" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit set-list item" });
    const pickerList = within(dialog).getByRole("list", { name: "Music library pieces" });
    expect(within(pickerList).getByRole("button", { name: /Already Linked Song/i })).toBeDisabled();

    await user.click(within(pickerList).getByRole("button", { name: /Catalog Match Song/i }));

    expect(
      within(dialog).getByText("Title, composer, and duration are managed in the music library."),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Save item" }));

    await waitFor(() => {
      expect(api.updateOrganizationEvent).toHaveBeenCalledWith(
        eventId,
        expect.objectContaining({
          setList: expect.arrayContaining([
            expect.objectContaining({
              id: "row-unlinked",
              pieceId: existingLibraryPieceId,
              title: "Catalog Match Song",
            }),
          ]),
        }),
      );
    });
  });

  it("shows an empty-filter confirmation when the last unlinked item is linked while filtered", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listOrganizationEvents).mockResolvedValue([
      organizationEventSchema.parse({
        ...testEvent,
        setList: [
          { id: "row-linked", pieceId: linkedPieceId, title: "Already Linked Song", type: "song" },
          { id: "row-unlinked", title: "Custom Unlinked Song", type: "song" },
        ],
      }),
    ]);

    render(<SetListManager enabled />);
    await screen.findByText("Custom Unlinked Song");

    await user.click(screen.getByRole("button", { name: "Unlinked (1)" }));
    const list = screen.getByRole("list", { name: "Filtered set-list items" });
    await user.click(
      within(list).getByRole("button", { name: "Actions for Custom Unlinked Song" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Link to library" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit set-list item" });
    await user.click(within(dialog).getByRole("button", { name: /Catalog Match Song/i }));
    await user.click(within(dialog).getByRole("button", { name: "Save item" }));

    expect(
      await screen.findByText("All songs on this set list are linked to the music library."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show all items" }));
    expect(screen.getByText("Already Linked Song")).toBeInTheDocument();
  });
});
