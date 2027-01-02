import type { OrganizationMusicPiece, OrganizationRosterConfiguration } from "@choir/contracts";
import { parseSetListDuration } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useMemo, useRef, useState, type ChangeEvent, type SyntheticEvent } from "react";

import { uploadTuttiPracticeTrack } from "../../MusicCatalog/uploadTuttiPracticeTrack";
import type { SetListManagerModel } from "../hooks";
import type { SetListPresentationEntry } from "../presentation";
import { SetListCreditEditor } from "../shared";
import type { SetListItem } from "../types";
import {
  durationFromSeconds,
  itemType,
  musicPieceForSetListItem,
  setListBuilderCredit,
} from "../utils";
import { SetListPositionField } from "./SetListPositionField";

function MusicLibraryLinkPicker({
  existingLinkedPieceIds,
  music,
  onSelect,
  suggestedTitle,
}: {
  readonly existingLinkedPieceIds: ReadonlySet<string>;
  readonly music: readonly OrganizationMusicPiece[];
  readonly onSelect: (piece: OrganizationMusicPiece) => void;
  readonly suggestedTitle: string;
}) {
  const [query, setQuery] = useState("");
  const musicById = useMemo(() => new Map(music.map((piece) => [piece.id, piece])), [music]);

  const matchingPieces = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const normalizedTitle = suggestedTitle.trim().toLocaleLowerCase();
    const filtered = normalizedQuery
      ? music.filter((piece) =>
          `${piece.title} ${piece.composer} ${piece.arranger}`
            .toLocaleLowerCase()
            .includes(normalizedQuery),
        )
      : [...music];
    if (!normalizedQuery && normalizedTitle) {
      filtered.sort((left, right) => {
        const leftMatch = left.title.toLocaleLowerCase().includes(normalizedTitle) ? 0 : 1;
        const rightMatch = right.title.toLocaleLowerCase().includes(normalizedTitle) ? 0 : 1;
        return leftMatch !== rightMatch
          ? leftMatch - rightMatch
          : left.title.localeCompare(right.title);
      });
    }
    return filtered.slice(0, 50);
  }, [music, query, suggestedTitle]);

  return (
    <div className="set-list-link-picker">
      <label className="field">
        <span className="sr-only">Search music library to link</span>
        <input
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          placeholder="Search music library…"
          type="search"
          value={query}
        />
      </label>
      <div aria-label="Music library pieces" className="set-list-link-picker__results" role="list">
        {matchingPieces.length > 0 ? (
          matchingPieces.map((piece) => {
            const alreadyLinked = existingLinkedPieceIds.has(piece.id);
            const parentPiece = piece.parentId ? musicById.get(piece.parentId) : undefined;
            const credit = setListBuilderCredit(piece.composer, piece.arranger);
            const detail = [
              parentPiece ? `Movement of ${parentPiece.title}` : undefined,
              credit ?? "Composer not listed",
              alreadyLinked ? "Already on set list" : undefined,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                className="set-list-link-picker__option"
                disabled={alreadyLinked}
                key={piece.id}
                onClick={() => {
                  onSelect(piece);
                }}
                type="button"
              >
                <strong>{piece.parentId ? `↳ ${piece.title}` : piece.title}</strong>
                <span>{detail}</span>
              </button>
            );
          })
        ) : (
          <p className="set-list-link-picker__empty">No matching music pieces.</p>
        )}
      </div>
    </div>
  );
}

function LinkedMusicPieceBanner({
  linkedMusicHref,
  linkedMusicPiece,
  onTuttiTrackSaved,
  rosterConfiguration,
}: {
  readonly linkedMusicHref: string | undefined;
  readonly linkedMusicPiece: OrganizationMusicPiece;
  readonly onTuttiTrackSaved?:
    ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly rosterConfiguration?: OrganizationRosterConfiguration | null | undefined;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const hasTuttiTrack = Boolean(linkedMusicPiece.trackFileIds.tutti);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);
    setUploadStatus(null);
    try {
      const result = await uploadTuttiPracticeTrack({
        configuration: rosterConfiguration,
        file,
        piece: linkedMusicPiece,
      });
      setUploadStatus("Tutti practice track attached.");
      onTuttiTrackSaved?.(result.piece, result.message);
    } catch (caught: unknown) {
      setUploadError(
        caught instanceof Error
          ? caught.message
          : "The Tutti practice track could not be uploaded.",
      );
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <section
      aria-label="Linked music library piece"
      className="set-list-linked-piece set-list-linked-piece--linked"
    >
      <div>
        <strong>{linkedMusicPiece.title}</strong>
        <p className="field-help">
          Title, composer, and duration are managed in the music library.
          {hasTuttiTrack ? " Tutti practice track attached." : ""}
        </p>
      </div>
      <div className="set-list-linked-piece__actions">
        {onTuttiTrackSaved ? (
          <>
            <input
              accept="audio/*"
              aria-label={`Upload Tutti practice track for ${linkedMusicPiece.title}`}
              className="sr-only"
              disabled={isUploading}
              ref={fileInputRef}
              type="file"
              onChange={(event) => {
                void handleFileChange(event);
              }}
            />
            <button
              className="button button--secondary button--small"
              disabled={isUploading}
              type="button"
              onClick={() => {
                fileInputRef.current?.click();
              }}
            >
              {isUploading
                ? "Uploading Tutti…"
                : hasTuttiTrack
                  ? "Replace Tutti track"
                  : "Add Tutti track"}
            </button>
          </>
        ) : null}
        {linkedMusicHref ? (
          <a className="button button--secondary button--small" href={linkedMusicHref}>
            Edit in music library
          </a>
        ) : null}
      </div>
      {uploadStatus ? (
        <p className="field-help" role="status">
          {uploadStatus}
        </p>
      ) : null}
      {uploadError ? (
        <p className="notice notice--error" role="alert">
          {uploadError}
        </p>
      ) : null}
    </section>
  );
}

function unlinkedSectionCopy(editingItem: SetListItem, isMissing: boolean) {
  return {
    ariaLabel: isMissing ? "Linked music library piece" : "Music library link",
    className: `set-list-linked-piece ${
      isMissing ? "set-list-linked-piece--missing" : "set-list-linked-piece--unlinked"
    }`,
    description: isMissing
      ? "This library piece is no longer available. Add it as a new library piece, link it to an existing piece, or remove it."
      : "Add this song to your music library or link it to an existing piece to sync practice tracks, scores, and program history.",
    heading: isMissing ? editingItem.title : "Not linked to the music library",
  };
}

function MusicLibraryLinkSection({
  convertingToLibrary,
  editingItem,
  existingLinkedPieceIds,
  initialLinkPickerOpen,
  linkedMusicHref,
  linkedMusicPiece,
  music,
  onConvertToLibrary,
  onLinkExistingPiece,
  onTuttiTrackSaved,
  rosterConfiguration,
}: {
  readonly convertingToLibrary: boolean;
  readonly editingItem: SetListItem;
  readonly existingLinkedPieceIds: ReadonlySet<string>;
  readonly initialLinkPickerOpen: boolean;
  readonly linkedMusicHref: string | undefined;
  readonly linkedMusicPiece: OrganizationMusicPiece | undefined;
  readonly music: readonly OrganizationMusicPiece[];
  readonly onConvertToLibrary?: ((item: SetListItem) => Promise<boolean>) | undefined;
  readonly onLinkExistingPiece: (piece: OrganizationMusicPiece) => void;
  readonly onTuttiTrackSaved?:
    ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly rosterConfiguration?: OrganizationRosterConfiguration | null | undefined;
}) {
  const [pickerOpen, setPickerOpen] = useState(initialLinkPickerOpen);
  const isLinked = Boolean(editingItem.pieceId);

  if (itemType(editingItem) !== "song") return null;

  if (isLinked && linkedMusicPiece) {
    return (
      <LinkedMusicPieceBanner
        linkedMusicHref={linkedMusicHref}
        linkedMusicPiece={linkedMusicPiece}
        onTuttiTrackSaved={onTuttiTrackSaved}
        rosterConfiguration={rosterConfiguration}
      />
    );
  }

  const copy = unlinkedSectionCopy(editingItem, isLinked && !linkedMusicPiece);
  const pickerDisabled = convertingToLibrary || music.length === 0;

  return (
    <section aria-label={copy.ariaLabel} className={copy.className}>
      <div>
        <strong>{copy.heading}</strong>
        <p className="field-help">{copy.description}</p>
      </div>
      <div className="set-list-linked-piece__actions">
        {onConvertToLibrary ? (
          <button
            className="button button--secondary button--small"
            disabled={convertingToLibrary}
            onClick={() => {
              void onConvertToLibrary(editingItem);
            }}
            type="button"
          >
            {convertingToLibrary ? "Adding…" : "Add to music library"}
          </button>
        ) : null}
        <button
          aria-expanded={pickerOpen}
          className="button button--secondary button--small"
          disabled={pickerDisabled}
          onClick={() => {
            setPickerOpen((open) => !open);
          }}
          title={
            music.length === 0
              ? "Add a piece to the music library first to link existing pieces."
              : undefined
          }
          type="button"
        >
          {pickerOpen ? "Hide library search" : "Link existing piece"}
        </button>
      </div>
      {pickerOpen ? (
        <MusicLibraryLinkPicker
          existingLinkedPieceIds={existingLinkedPieceIds}
          music={music}
          onSelect={(piece) => {
            onLinkExistingPiece(piece);
            setPickerOpen(false);
          }}
          suggestedTitle={editingItem.title}
        />
      ) : null}
    </section>
  );
}

// eslint-disable-next-line complexity -- item editor dialog handles multiple linked/unlinked piece properties and soloist assignments.
export function EditItemDialog({
  closeItemEditor,
  convertItemToLibraryPiece,
  convertingToLibrary = false,
  editingItem,
  error,
  initialLinkPickerOpen = false,
  items,
  onTuttiTrackSaved,
  performerLabelPlural,
  presentation,
  resources,
  returnEventId,
  rosterConfiguration,
  saveItemEdit,
  setEditingItem,
}: {
  readonly closeItemEditor: () => void;
  readonly convertItemToLibraryPiece?: ((item: SetListItem) => Promise<boolean>) | undefined;
  readonly convertingToLibrary?: boolean | undefined;
  readonly editingItem: SetListItem;
  readonly error: string | null;
  readonly initialLinkPickerOpen?: boolean | undefined;
  readonly items: readonly SetListItem[];
  readonly onTuttiTrackSaved?:
    ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly performerLabelPlural: string;
  readonly presentation: readonly SetListPresentationEntry[];
  readonly resources: SetListManagerModel["resources"];
  readonly returnEventId?: string | undefined;
  readonly rosterConfiguration?: OrganizationRosterConfiguration | null | undefined;
  readonly saveItemEdit: (destination: string) => void;
  readonly setEditingItem: (item: SetListItem) => void;
}) {
  const [destination, setDestination] = useState("");
  const [linkedPieceChanged, setLinkedPieceChanged] = useState(false);

  const linkedMusicPiece = musicPieceForSetListItem(editingItem, resources.music);
  const editingItemIsLinked = Boolean(editingItem.pieceId);
  const existingLinkedPieceIds = useMemo(
    () =>
      new Set(
        items.flatMap((item) => (item.id !== editingItem.id && item.pieceId ? [item.pieceId] : [])),
      ),
    [editingItem.id, items],
  );
  const returnTo = returnEventId
    ? `/admin/setlists?${new URLSearchParams({ eventId: returnEventId }).toString()}`
    : "/admin/setlists";
  const linkedMusicHref = linkedMusicPiece
    ? `/admin/library?${new URLSearchParams({
        pieceId: linkedMusicPiece.id,
        returnTo,
      }).toString()}`
    : undefined;
  const editingTitle = linkedMusicPiece?.title ?? editingItem.title;
  const editingComposer = linkedMusicPiece?.composer ?? editingItem.composer ?? "";
  const editingDuration =
    linkedMusicPiece !== undefined
      ? (durationFromSeconds(linkedMusicPiece.durationSeconds) ?? "")
      : (editingItem.duration ?? "");

  return (
    <Dialog
      className="set-list-item-drawer"
      description={`Update the item details and ${performerLabelPlural.toLowerCase()} assignments, then close when finished.`}
      {...(linkedPieceChanged ? { dirty: true } : {})}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button className="button button--primary" form="set-list-item-drawer-form" type="submit">
            Save item
          </button>
        </>
      }
      onClose={closeItemEditor}
      open={true}
      title="Edit set-list item"
    >
      <form
        className="form-stack set-list-item-dialog"
        id="set-list-item-drawer-form"
        onSubmit={(event: SyntheticEvent<HTMLFormElement>) => {
          event.preventDefault();
          saveItemEdit(destination);
        }}
      >
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <MusicLibraryLinkSection
          convertingToLibrary={convertingToLibrary}
          editingItem={editingItem}
          existingLinkedPieceIds={existingLinkedPieceIds}
          initialLinkPickerOpen={initialLinkPickerOpen}
          linkedMusicHref={linkedMusicHref}
          linkedMusicPiece={linkedMusicPiece}
          music={resources.music}
          onConvertToLibrary={convertItemToLibraryPiece}
          onLinkExistingPiece={(piece) => {
            setEditingItem({
              ...editingItem,
              composer: piece.composer || undefined,
              duration: durationFromSeconds(piece.durationSeconds),
              pieceId: piece.id,
              title: piece.title,
            });
            setLinkedPieceChanged(true);
          }}
          onTuttiTrackSaved={onTuttiTrackSaved}
          rosterConfiguration={rosterConfiguration}
        />
        <SetListPositionField
          destination={destination}
          itemId={editingItem.id}
          items={items}
          music={resources.music}
          onDestinationChange={setDestination}
          presentation={presentation}
        />
        {itemType(editingItem) === "intermission" ? (
          <fieldset className="field set-list-cue-kind-field">
            <legend className="set-list-field-label">Entry style</legend>
            <div className="radio-group-inline">
              <label className="choice-field">
                <input
                  checked={(editingItem.cueKind ?? "timed") === "timed"}
                  name="cueKind"
                  type="radio"
                  value="timed"
                  onChange={() => {
                    setEditingItem({
                      ...editingItem,
                      cueKind: "timed",
                      duration: "",
                      title:
                        editingItem.title === "No Announcements"
                          ? "Intermission"
                          : editingItem.title,
                    });
                  }}
                />
                Timed cue
              </label>
              <label className="choice-field">
                <input
                  checked={editingItem.cueKind === "quick"}
                  name="cueKind"
                  type="radio"
                  value="quick"
                  onChange={() => {
                    setEditingItem({
                      ...editingItem,
                      cueKind: "quick",
                      duration: undefined,
                      title:
                        !editingItem.title.trim() || editingItem.title === "Intermission"
                          ? "No Announcements"
                          : editingItem.title,
                    });
                  }}
                />
                Quick cue
              </label>
            </div>
          </fieldset>
        ) : null}
        <label className="field">
          Title
          <input
            autoFocus={!editingItemIsLinked}
            disabled={editingItemIsLinked}
            maxLength={300}
            required
            value={editingTitle}
            onChange={(event) => {
              if (!editingItemIsLinked) {
                setEditingItem({ ...editingItem, title: event.target.value });
              }
            }}
          />
        </label>
        {itemType(editingItem) === "song" ? (
          <label className="field">
            Composer
            <input
              disabled={editingItemIsLinked}
              maxLength={300}
              placeholder={editingItemIsLinked ? "Not set in library" : undefined}
              value={editingComposer}
              onChange={(event) => {
                if (!editingItemIsLinked) {
                  setEditingItem({ ...editingItem, composer: event.target.value });
                }
              }}
            />
          </label>
        ) : null}
        {itemType(editingItem) === "intermission" && editingItem.cueKind === "quick" ? (
          <label className="field">
            Instruction (optional)
            <input
              maxLength={1_000}
              placeholder="Proceed directly into Silent Night."
              value={editingItem.cueInstruction ?? ""}
              onChange={(event) => {
                setEditingItem({ ...editingItem, cueInstruction: event.target.value });
              }}
            />
          </label>
        ) : (
          <label className="field">
            Duration
            <input
              aria-invalid={
                Boolean(editingItem.duration) && parseSetListDuration(editingItem.duration) === null
              }
              disabled={editingItemIsLinked}
              maxLength={20}
              placeholder={
                editingItemIsLinked
                  ? "Not set in library"
                  : itemType(editingItem) === "song"
                    ? undefined
                    : "4:05"
              }
              value={editingDuration}
              onChange={(event) => {
                if (!editingItemIsLinked) {
                  setEditingItem({ ...editingItem, duration: event.target.value });
                }
              }}
            />
          </label>
        )}
        <label className="field">
          Notes
          <textarea
            maxLength={10_000}
            placeholder={
              linkedMusicPiece?.notes.trim()
                ? linkedMusicPiece.notes.replace(/\s+/g, " ").slice(0, 160)
                : undefined
            }
            rows={3}
            value={editingItem.notes ?? ""}
            onChange={(event) => {
              setEditingItem({ ...editingItem, notes: event.target.value });
            }}
          />
          {editingItemIsLinked && linkedMusicPiece?.notes.trim() ? (
            <p className="field-help">
              Left blank, the music library notes are shown for this item on the set list.
            </p>
          ) : null}
        </label>
        {itemType(editingItem) === "song" ? (
          <label className="checkbox-field">
            <input
              checked={editingItem.isFeaturedNumber ?? editingItem.soloSmallGroup ?? false}
              type="checkbox"
              onChange={(event) => {
                const isFeaturedNumber = event.target.checked;
                const updated = { ...editingItem, isFeaturedNumber };
                delete updated.soloSmallGroup;
                if (!isFeaturedNumber) updated.performerCredits = [];
                setEditingItem(updated);
              }}
            />
            Featured number
          </label>
        ) : null}
        {itemType(editingItem) === "song" &&
        (editingItem.isFeaturedNumber ?? editingItem.soloSmallGroup ?? false) ? (
          <SetListCreditEditor
            item={editingItem}
            profiles={resources.profiles}
            onChange={setEditingItem}
          />
        ) : null}
      </form>
    </Dialog>
  );
}
