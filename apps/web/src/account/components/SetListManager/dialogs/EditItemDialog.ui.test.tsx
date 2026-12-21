import type { OrganizationMusicPiece } from "@choir/contracts";
import { PortalContainerHost, PortalContainerProvider } from "@choir/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadTuttiPracticeTrack } from "../../MusicCatalog/uploadTuttiPracticeTrack";
import type { SetListItem } from "../types";
import { EditItemDialog } from "./EditItemDialog";

vi.mock("../../MusicCatalog/uploadTuttiPracticeTrack", () => ({
  uploadTuttiPracticeTrack: vi.fn(),
}));

const mockedUploadTutti = vi.mocked(uploadTuttiPracticeTrack);

function createPiece(overrides: Partial<OrganizationMusicPiece> = {}): OrganizationMusicPiece {
  return {
    arranger: "Arr. Greg Gilpin",
    catalogId: "",
    composer: "",
    copies: 10,
    createdAt: "2026-08-01T00:00:00Z",
    durationSeconds: null,
    genres: [],
    id: "piece-1",
    lastPerformedAt: null,
    notes: "",
    parentId: null,
    performanceCount: 0,
    purchaseDate: null,
    scoreFileIds: {},
    sectionBuckets: [],
    title: "Put a Little Love in Your Heart",
    trackFileIds: {},
    updatedAt: "2026-08-01T00:00:00Z",
    ...overrides,
  };
}

describe("EditItemDialog linked piece Tutti practice track upload", () => {
  beforeEach(() => {
    mockedUploadTutti.mockReset();
  });

  it("shows Add Tutti track for a linked piece without a Tutti track and uploads on file selection", async () => {
    const piece = createPiece();
    const savedPiece = createPiece({
      durationSeconds: 195,
      trackFileIds: { tutti: "file-tutti-1" },
    });
    mockedUploadTutti.mockResolvedValue({
      message: "Tutti practice track attached for “Put a Little Love in Your Heart”.",
      piece: savedPiece,
    });
    const onTuttiTrackSaved = vi.fn();
    const editingItem: SetListItem = {
      id: "item-1",
      pieceId: piece.id,
      title: piece.title,
      type: "song",
    };

    render(
      <PortalContainerProvider>
        <EditItemDialog
          closeItemEditor={vi.fn()}
          editingItem={editingItem}
          error={null}
          items={[editingItem]}
          onTuttiTrackSaved={onTuttiTrackSaved}
          performerLabelPlural="Singers"
          presentation={[]}
          resources={{ events: [], music: [piece], profiles: [], venues: [] }}
          returnEventId="event-abc"
          saveItemEdit={vi.fn()}
          setEditingItem={vi.fn()}
        />
        <PortalContainerHost />
      </PortalContainerProvider>,
    );

    const banner = screen.getByRole("region", { name: "Linked music library piece" });
    expect(within(banner).getByRole("button", { name: "Add Tutti track" })).toBeInTheDocument();
    expect(within(banner).getByRole("link", { name: "Edit in music library" })).toHaveAttribute(
      "href",
      "/admin/library?pieceId=piece-1&returnTo=%2Fadmin%2Fsetlists%3FeventId%3Devent-abc",
    );

    const fileInput = within(banner).getByLabelText(
      "Upload Tutti practice track for Put a Little Love in Your Heart",
    );
    const file = new File(["audio"], "love-tutti.mp3", { type: "audio/mpeg" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(mockedUploadTutti).toHaveBeenCalledWith({
        configuration: undefined,
        file,
        piece,
      });
    });
    expect(onTuttiTrackSaved).toHaveBeenCalledWith(
      savedPiece,
      "Tutti practice track attached for “Put a Little Love in Your Heart”.",
    );
    expect(within(banner).getByRole("status")).toHaveTextContent("Tutti practice track attached.");
  });

  it("shows Replace Tutti track and attached hint when a Tutti track already exists", () => {
    const piece = createPiece({ trackFileIds: { tutti: "file-tutti-existing" } });
    const editingItem: SetListItem = {
      id: "item-1",
      pieceId: piece.id,
      title: piece.title,
      type: "song",
    };

    render(
      <PortalContainerProvider>
        <EditItemDialog
          closeItemEditor={vi.fn()}
          editingItem={editingItem}
          error={null}
          items={[editingItem]}
          onTuttiTrackSaved={vi.fn()}
          performerLabelPlural="Singers"
          presentation={[]}
          resources={{ events: [], music: [piece], profiles: [], venues: [] }}
          saveItemEdit={vi.fn()}
          setEditingItem={vi.fn()}
        />
        <PortalContainerHost />
      </PortalContainerProvider>,
    );

    const banner = screen.getByRole("region", { name: "Linked music library piece" });
    expect(within(banner).getByRole("button", { name: "Replace Tutti track" })).toBeInTheDocument();
    expect(within(banner).getByText(/Tutti practice track attached\./i)).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeDisabled();
    expect(screen.getByLabelText("Composer")).toBeDisabled();
    expect(screen.getByLabelText("Composer")).toHaveAttribute("placeholder", "Not set in library");
    expect(screen.getByLabelText("Duration")).toBeDisabled();
    expect(screen.getByLabelText("Duration")).toHaveAttribute("placeholder", "Not set in library");
  });

  it("shows an inline error when uploading a Tutti track fails", async () => {
    const piece = createPiece();
    mockedUploadTutti.mockRejectedValue(new Error("Please upload a supported audio file."));
    const editingItem: SetListItem = {
      id: "item-1",
      pieceId: piece.id,
      title: piece.title,
      type: "song",
    };

    render(
      <PortalContainerProvider>
        <EditItemDialog
          closeItemEditor={vi.fn()}
          editingItem={editingItem}
          error={null}
          items={[editingItem]}
          onTuttiTrackSaved={vi.fn()}
          performerLabelPlural="Singers"
          presentation={[]}
          resources={{ events: [], music: [piece], profiles: [], venues: [] }}
          saveItemEdit={vi.fn()}
          setEditingItem={vi.fn()}
        />
        <PortalContainerHost />
      </PortalContainerProvider>,
    );

    const banner = screen.getByRole("region", { name: "Linked music library piece" });
    const fileInput = within(banner).getByLabelText(
      "Upload Tutti practice track for Put a Little Love in Your Heart",
    );
    const file = new File(["nope"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(within(banner).getByRole("alert")).toHaveTextContent(
        "Please upload a supported audio file.",
      );
    });
  });

  it("does not show Tutti upload controls for an unlinked song", () => {
    const editingItem: SetListItem = {
      id: "item-1",
      title: "Unlinked Song",
      type: "song",
    };

    render(
      <PortalContainerProvider>
        <EditItemDialog
          closeItemEditor={vi.fn()}
          editingItem={editingItem}
          error={null}
          items={[editingItem]}
          onTuttiTrackSaved={vi.fn()}
          performerLabelPlural="Singers"
          presentation={[]}
          resources={{ events: [], music: [], profiles: [], venues: [] }}
          saveItemEdit={vi.fn()}
          setEditingItem={vi.fn()}
        />
        <PortalContainerHost />
      </PortalContainerProvider>,
    );

    expect(screen.queryByRole("button", { name: /Tutti track/i })).not.toBeInTheDocument();
  });
});
