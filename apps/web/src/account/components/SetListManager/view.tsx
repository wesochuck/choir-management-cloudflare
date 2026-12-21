import type { OrganizationMusicPiece } from "@choir/contracts";
import { OrganizationTimezoneStatus } from "../OrganizationTimezoneStatus";
import { Dialog, DialogClose, DropdownMenu } from "@choir/ui";
import { canInsertSetListCustomEntryAt } from "@choir/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { queryKeys } from "../../../api/queryKeys";
import { organizationRosterConfigurationQueryOptions } from "../../hooks/organizationQueries";
import { BulkPracticeTrackImportDialog } from "../MusicCatalog/bulkTrackImport";
import {
  displayEvent,
  formatPracticePlayerExpiration,
  groupSetListForPresentation,
  normalizeItems,
  printTimeOnly,
  setListBuilderCredit,
  setListHasLearningTrack,
  setListItemLinkStatus,
  setListItemRecordingStatus,
  setListItemStartOffsets,
  setListLibraryCoverage,
  setListRecordingCoverage,
} from "./utils";
import { SetListPrintView } from "./shared";
import { SetListSummaryPanel } from "./SetListSummaryPanel";
import type { SetListItem } from "./types";
import type { SetListManagerModel } from "./hooks";
import { InsertMusicDialog } from "./dialogs/InsertMusicDialog";
import { CustomItemDialog } from "./dialogs/CustomItemDialog";
import { EditItemDialog } from "./dialogs/EditItemDialog";
import { PracticePlayerShareDialog } from "./dialogs/PracticePlayerShareDialog";
import { PrintPreviewDialog } from "./dialogs/PrintPreviewDialog";
import { AppLink } from "../AuthenticatedShell/navigation";

import { SetListItemRow, SetListItemSummaryText } from "./SetListItemRow";
import { useSetListReorder } from "./useSetListReorder";

export { SetListItemSummaryText };

function MenuChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="14"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="14"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

// eslint-disable-next-line complexity -- render composition preserves the existing screen's independent states and dialogs.
export function SetListManagerView({
  model,
  navigate,
}: {
  readonly model: SetListManagerModel;
  readonly navigate?: ((href: string) => void) | undefined;
}) {
  const [musicInsertTarget, setMusicInsertTarget] = useState<{
    eventId: string;
    afterId: string;
  } | null>(null);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [bulkTrackImportOpen, setBulkTrackImportOpen] = useState(false);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [showClockTimes, setShowClockTimes] = useState(true);
  const [expirationHintDismissed, setExpirationHintDismissed] = useState(false);
  const [activeFilter, setActiveFilter] = useState<
    "all" | "songs" | "custom" | "missing" | "unlinked" | "quick"
  >("all");
  const [openEditorWithLinkPicker, setOpenEditorWithLinkPicker] = useState(false);
  const queryClient = useQueryClient();
  const rosterQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled: bulkTrackImportOpen,
  });
  const {
    addCustomItem,
    addMusicPiece,
    approved,
    busy,
    closeItemEditor,
    convertItemToLibraryPiece,
    convertingToLibrary,
    copyEventId,
    copyListText,
    copyMissingItems,
    customComposer,
    customCueInstruction,
    customCueKind,
    customDialogOpen,
    customInsertionIndex,
    customDuration,
    customNotes,
    customTitle,
    customType,
    defaultTransitionCount,
    defaultTransitionDuration,
    defaultTransitionSeconds,
    dirty,
    dragIndex,
    editingItem,
    enabled,
    error,
    estimatedRuntime,
    filteredMusic,
    insertCustomItem,
    intermissionsDuration,
    items,
    loaded,
    markDraftDirty,
    message,
    missingDurationCustomCount,
    moveDraggedItem,
    musicQuery,
    openCustomItem,
    openItemEditor,
    copyPracticePlayerLink,
    linkStatus,
    linkStatusError,
    openPlayerQrCode,
    openPracticePlayer,
    performances,
    performerLabelPlural,
    playerAction,
    qrDialogOpen,
    qrUrl,
    quickCueCount,
    renewPracticePlayerLink,
    resources,
    setQrDialogOpen,
    save,
    saveItemEdit,
    selectedEvent,
    selectedEventId,
    setApproved,
    setCopyEventId,
    setCustomComposer,
    setCustomCueInstruction,
    setCustomCueKind,
    setCustomDialogOpen,
    setCustomDuration,
    setCustomNotes,
    setCustomTitle,
    setCustomType,
    setDefaultTransitionSeconds,
    setDirty,
    setDragIndex,
    setEditingItem,
    setError,
    setItems,
    setMessage,
    setMusicQuery,
    setSelectedEventId,
    setShowNotes,
    showNotes,
    songsDuration,
    timezone,
    updateDefaultTransitionSeconds,
    updateDraftItems,
  } = model;
  const reorder = useSetListReorder({
    dragIndex,
    items,
    moveDraggedItem,
    setDragIndex,
    setMessage,
    updateDraftItems,
  });
  const coverage = useMemo(
    () => setListRecordingCoverage(items, resources.music),
    [items, resources.music],
  );
  const libraryCoverage = useMemo(
    () => setListLibraryCoverage(items, resources.music),
    [items, resources.music],
  );
  const musicById = useMemo(
    () => new Map(resources.music.map((p) => [p.id, p])),
    [resources.music],
  );
  const itemStartOffsets = useMemo(
    () => setListItemStartOffsets(items, resources.music, defaultTransitionSeconds),
    [defaultTransitionSeconds, items, resources.music],
  );
  const songItemCount = useMemo(
    () => items.filter((item) => item.type !== "intermission").length,
    [items],
  );
  const customEntryCount = useMemo(
    () => items.filter((item) => item.type === "intermission" && item.cueKind !== "quick").length,
    [items],
  );
  const filteredRows = useMemo(() => {
    if (activeFilter === "all") return [];
    return items.flatMap((item, index) => {
      if (activeFilter === "songs") {
        return item.type !== "intermission" ? [{ index, item }] : [];
      }
      if (activeFilter === "custom") {
        return item.type === "intermission" && item.cueKind !== "quick" ? [{ index, item }] : [];
      }
      if (activeFilter === "unlinked") {
        const status = setListItemLinkStatus(item, musicById);
        return status === "unlinked" || status === "missing" ? [{ index, item }] : [];
      }
      if (activeFilter === "missing") {
        const rec = setListItemRecordingStatus(item, resources.music);
        return rec.status === "missing" ? [{ index, item }] : [];
      }
      return item.type === "intermission" && item.cueKind === "quick" ? [{ index, item }] : [];
    });
  }, [activeFilter, items, musicById, resources.music]);
  const childCountByParentId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of resources.music) {
      if (p.parentId) {
        map.set(p.parentId, (map.get(p.parentId) ?? 0) + 1);
      }
    }
    return map;
  }, [resources.music]);
  const presentation = useMemo(
    () => groupSetListForPresentation(items, resources.music, { includeQuickCues: true }),
    [items, resources.music],
  );
  const musicInsertIndex =
    musicInsertTarget?.eventId === selectedEventId
      ? items.findIndex((item) => item.id === musicInsertTarget.afterId)
      : -1;
  if (!enabled) return null;
  if (!timezone) {
    return (
      <OrganizationTimezoneStatus
        failed={Boolean(error)}
        onRetry={model.retryResources}
        errorMessage={error ?? undefined}
      />
    );
  }
  const practicePlayerUnavailableReason = !approved
    ? "Approve this set list before opening the Practice Player."
    : !setListHasLearningTrack(items, resources.music)
      ? "Add at least one learning track to a set-list piece before opening the Practice Player."
      : undefined;
  const isFiltered = activeFilter !== "all";
  const showStartColumn = showClockTimes && Boolean(selectedEvent?.startsAt);
  const eventStartMs = selectedEvent?.startsAt ? new Date(selectedEvent.startsAt).getTime() : null;
  const managePerformancesHref = selectedEventId
    ? `/admin/events?${new URLSearchParams({
        type: "Performance",
        returnTo: `/admin/setlists?eventId=${encodeURIComponent(selectedEventId)}`,
      }).toString()}`
    : `/admin/events?${new URLSearchParams({
        type: "Performance",
        returnTo: "/admin/setlists",
      }).toString()}`;

  function formatStartLabel(index: number): string | undefined {
    if (!showStartColumn || eventStartMs === null || Number.isNaN(eventStartMs)) return undefined;
    const offsetSeconds = itemStartOffsets[index] ?? 0;
    return printTimeOnly(new Date(eventStartMs + offsetSeconds * 1000).toISOString(), timezone);
  }

  function renderItemRow({
    displayCredit,
    index,
    isMovement = false,
    item,
    movementCount,
    parentTitle,
    parentWorkTitle,
    programNumber,
    reorderingDisabled = false,
  }: {
    readonly displayCredit?: string | undefined;
    readonly index: number;
    readonly isMovement?: boolean;
    readonly item: SetListItem;
    readonly movementCount?: number | undefined;
    readonly parentTitle?: string | undefined;
    readonly parentWorkTitle?: string | undefined;
    readonly programNumber?: number | undefined;
    readonly reorderingDisabled?: boolean | undefined;
  }) {
    const linkStatus = setListItemLinkStatus(item, musicById);
    return (
      <SetListItemRow
        canInsertCustomEntryAfter={canInsertSetListCustomEntryAt(items, index + 1)}
        displayCredit={displayCredit}
        dragIndex={dragIndex}
        dragOverBoundary={reorder.dragOverBoundary}
        index={index}
        isMovement={isMovement}
        item={item}
        itemsLength={items.length}
        key={item.id}
        keyboardDragIndex={reorder.keyboardDragIndex}
        linkStatus={linkStatus}
        movementCount={movementCount}
        music={resources.music}
        onDropDraggedItem={reorder.dropDraggedItem}
        onInsertMusic={(boundary) => {
          const after = items[boundary - 1];
          if (after?.id) {
            setError(null);
            setMusicInsertTarget({ eventId: selectedEventId, afterId: after.id });
          }
        }}
        onInsertCustom={insertCustomItem}
        onKeyboardReorderKeyDown={reorder.handleKeyboardReorderKeyDown}
        onLinkToLibrary={() => {
          setOpenEditorWithLinkPicker(true);
          openItemEditor(index);
        }}
        onOpenItemEditor={(itemIndex) => {
          setOpenEditorWithLinkPicker(false);
          openItemEditor(itemIndex);
        }}
        onRemoveItem={(itemIndex) => {
          updateDraftItems((current) => current.filter((_, idx) => idx !== itemIndex));
        }}
        onRowDragEnd={reorder.handleRowDragEnd}
        onRowDragOver={reorder.handleRowDragOver}
        onRowDragStart={reorder.handleRowDragStart}
        onRowDrop={reorder.handleRowDrop}
        onRowPointerCancel={reorder.handleRowPointerCancel}
        onRowPointerDown={reorder.handleRowPointerDown}
        onRowPointerUp={reorder.handleRowPointerUp}
        onSetDragOverBoundary={reorder.setDragOverBoundary}
        parentTitle={parentTitle}
        parentWorkTitle={parentWorkTitle}
        programNumber={programNumber}
        recentlyMovedItemId={reorder.recentlyMovedItemId}
        reorderingDisabled={reorderingDisabled}
        showNotes={showNotes}
        startTimeLabel={formatStartLabel(index)}
      />
    );
  }

  const shareMenuItems = [
    {
      disabled:
        busy ||
        playerAction !== null ||
        practicePlayerUnavailableReason !== undefined ||
        linkStatus?.status === "expired",
      id: "copy-link",
      label: playerAction === "copy" ? "Copying link…" : "Copy player link",
      onSelect: () => {
        void copyPracticePlayerLink();
      },
    },
    {
      disabled:
        busy ||
        playerAction !== null ||
        practicePlayerUnavailableReason !== undefined ||
        linkStatus?.status === "expired",
      id: "qr-code",
      label: playerAction === "qr" ? "Preparing QR code…" : "Player QR code",
      onSelect: () => {
        void openPlayerQrCode();
      },
    },
    ...(linkStatus?.status === "expired"
      ? [
          {
            disabled:
              busy || playerAction !== null || practicePlayerUnavailableReason !== undefined,
            id: "renew-link",
            label: playerAction === "renew" ? "Generating link…" : "Renew player link",
            onSelect: () => {
              void renewPracticePlayerLink();
            },
          },
        ]
      : []),
  ];

  const moreMenuItems = [
    ...(performances.length > 1
      ? [
          {
            disabled: busy,
            id: "copy-previous",
            label: "Copy from previous…",
            onSelect: () => {
              setCopyDialogOpen(true);
            },
          },
        ]
      : []),
    {
      disabled: busy || resources.music.length === 0,
      id: "bulk-upload",
      label: "Bulk upload tracks",
      onSelect: () => {
        setBulkTrackImportOpen(true);
      },
    },
    {
      id: "manage-performances",
      label: "Manage Performances →",
      onSelect: () => {
        if (navigate) {
          navigate(managePerformancesHref);
        } else {
          window.location.assign(managePerformancesHref);
        }
      },
    },
  ];

  const filterEmptyLabel =
    activeFilter === "songs"
      ? "No songs on this set list."
      : activeFilter === "custom"
        ? "No custom entries on this set list."
        : activeFilter === "missing"
          ? "All songs on this set list have practice recordings."
          : activeFilter === "quick"
            ? "No quick cues on this set list."
            : "All songs on this set list are linked to the music library.";

  return (
    <section className="account-section set-list-section" aria-label="Set list editor">
      {!loaded ? <p>Loading set lists…</p> : null}
      {loaded && performances.length === 0 ? (
        <div className="empty-state">
          <h2>Create an event first</h2>
          <p>Set lists belong to active Performance events.</p>
          <div className="button-row">
            <AppLink
              className="button button--primary"
              href="/admin/events?action=create&type=Performance&returnTo=/admin/setlists"
              onNavigate={
                navigate ??
                ((href) => {
                  window.location.assign(href);
                })
              }
            >
              Create Performance
            </AppLink>
          </div>
        </div>
      ) : null}
      {performances.length > 0 ? (
        <div className="set-list-layout">
          <div className="set-list-header-card">
            <div className="set-list-header-row">
              <div className="set-list-header-identity">
                <label className="set-list-event-picker">
                  <span className="sr-only">Select event</span>
                  <select
                    disabled={busy}
                    value={selectedEventId}
                    onChange={(event) => {
                      const nextEvent = performances.find(({ id }) => id === event.target.value);
                      setSelectedEventId(nextEvent?.id ?? "");
                      setItems(normalizeItems(nextEvent?.setList ?? []));
                      setApproved(nextEvent?.setListApproved ?? false);
                      setDefaultTransitionSeconds(nextEvent?.setListDefaultTransitionSeconds ?? 0);
                      setDirty(false);
                      setMusicQuery("");
                      setCopyEventId("");
                      setActiveFilter("all");
                      setError(null);
                      setMessage(null);
                    }}
                  >
                    {!selectedEvent ? <option value="">Choose a Performance…</option> : null}
                    {performances.map((performance) => (
                      <option
                        key={performance.id}
                        title={displayEvent(performance, timezone)}
                        value={performance.id}
                      >
                        {displayEvent(performance, timezone)}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedEvent ? (
                  <button
                    aria-checked={approved}
                    className={
                      approved
                        ? "set-list-approval-pill set-list-approval-pill--approved"
                        : "set-list-approval-pill set-list-approval-pill--draft"
                    }
                    disabled={busy}
                    onClick={() => {
                      setApproved(!approved);
                      markDraftDirty();
                    }}
                    role="switch"
                    type="button"
                  >
                    <span aria-hidden="true" className="set-list-approval-switch">
                      <span className="set-list-approval-switch__thumb" />
                    </span>
                    <span>
                      {approved
                        ? `Approved for ${performerLabelPlural.toLowerCase()}`
                        : `Draft (hidden from ${performerLabelPlural.toLowerCase()})`}
                    </span>
                  </button>
                ) : null}
              </div>

              {selectedEvent ? (
                <div className="set-list-header-actions" aria-label="Set-list tools">
                  <button
                    className="button button--primary button--control-height"
                    disabled={
                      busy ||
                      playerAction !== null ||
                      practicePlayerUnavailableReason !== undefined ||
                      linkStatus?.status === "expired"
                    }
                    onClick={() => {
                      void openPracticePlayer();
                    }}
                    title={practicePlayerUnavailableReason}
                    type="button"
                  >
                    {playerAction === "open" ? "Opening player…" : "Practice Player"}
                  </button>
                  <DropdownMenu
                    accessibleLabel="Share practice player"
                    items={shareMenuItems}
                    trigger={
                      <button
                        className="button button--secondary button--control-height set-list-menu-trigger"
                        type="button"
                      >
                        Share
                        <MenuChevronIcon />
                      </button>
                    }
                  />
                  <button
                    className="button button--secondary button--control-height"
                    onClick={() => {
                      setPrintDialogOpen(true);
                    }}
                    type="button"
                  >
                    Print &amp; Copy
                  </button>
                  <DropdownMenu
                    accessibleLabel="More set-list actions"
                    items={moreMenuItems}
                    trigger={
                      <button
                        className="button button--secondary button--control-height set-list-menu-trigger"
                        type="button"
                      >
                        More
                        <MenuChevronIcon />
                      </button>
                    }
                  />
                </div>
              ) : null}
            </div>

            <div className="set-list-header-status">
              <div aria-live="polite" className="set-list-save-status">
                {error ? (
                  <p
                    className="set-list-save-status__message set-list-save-status__message--error"
                    role="alert"
                  >
                    {error}
                  </p>
                ) : message ? (
                  <p
                    className="set-list-save-status__message set-list-save-status__message--success"
                    role="status"
                  >
                    {message}
                  </p>
                ) : selectedEvent ? (
                  <span className="field-help set-list-save-status__idle">
                    {busy
                      ? "Saving automatically…"
                      : dirty
                        ? "Changes save automatically."
                        : "All changes saved."}
                  </span>
                ) : null}
              </div>

              {selectedEvent ? (
                <div className="set-list-header-status__right">
                  {practicePlayerUnavailableReason || linkStatusError ? (
                    <span className="field-help set-list-player-help">
                      {practicePlayerUnavailableReason ?? linkStatusError}
                    </span>
                  ) : linkStatus?.expiresAt ? (
                    <span
                      className="set-list-player-expiration"
                      tabIndex={0}
                      aria-describedby="set-list-player-expiration-detail"
                      data-dismissed={expirationHintDismissed}
                      onFocus={() => {
                        setExpirationHintDismissed(false);
                      }}
                      onMouseEnter={() => {
                        setExpirationHintDismissed(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setExpirationHintDismissed(true);
                      }}
                    >
                      {formatPracticePlayerExpiration(linkStatus, undefined, "date")}
                      <span
                        className="set-list-player-expiration__detail"
                        id="set-list-player-expiration-detail"
                        role="tooltip"
                      >
                        {formatPracticePlayerExpiration(linkStatus)}
                      </span>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {!selectedEvent ? (
            <div className="empty-state">
              <p>Select a performance above to view or edit its set list.</p>
            </div>
          ) : (
            <>
              <div className="set-list-workspace">
                <div className="set-list-workspace__main">
                  <div className="set-list-add-panel">
                    <div className="set-list-add-bar set-list-add-bar--slim">
                      <div className="field set-list-music-search">
                        <label className="sr-only" htmlFor="set-list-music-search">
                          Search music library or enter a title
                        </label>
                        <input
                          aria-controls="set-list-music-results"
                          aria-expanded={Boolean(musicQuery.trim())}
                          aria-autocomplete="list"
                          id="set-list-music-search"
                          onChange={(event) => {
                            setMusicQuery(event.target.value);
                          }}
                          placeholder={`Search ${String(resources.music.length)} pieces to add, or enter a title…`}
                          type="search"
                          value={musicQuery}
                        />
                        {musicQuery.trim() ? (
                          <div
                            aria-label="Matching music"
                            className="set-list-music-results"
                            id="set-list-music-results"
                            role="listbox"
                          >
                            {filteredMusic.length > 0 ? (
                              filteredMusic.slice(0, 50).map((piece) => {
                                const parentPiece = piece.parentId
                                  ? musicById.get(piece.parentId)
                                  : undefined;
                                const childCount = piece.parentId
                                  ? 0
                                  : (childCountByParentId.get(piece.id) ?? 0);
                                return (
                                  <button
                                    className="set-list-music-result"
                                    key={piece.id}
                                    onClick={() => {
                                      addMusicPiece(piece);
                                    }}
                                    role="option"
                                    type="button"
                                  >
                                    <strong>
                                      {piece.parentId ? `↳ ${piece.title}` : piece.title}
                                    </strong>
                                    {parentPiece ? (
                                      <span className="set-list-music-result__parent">
                                        Movement of {parentPiece.title}
                                      </span>
                                    ) : null}
                                    {childCount > 0 ? (
                                      <span className="set-list-music-result__movement-count">
                                        {String(childCount)}{" "}
                                        {childCount === 1 ? "movement" : "movements"}
                                      </span>
                                    ) : null}
                                    <span>
                                      {setListBuilderCredit(piece.composer, piece.arranger) ??
                                        "Composer not listed"}
                                    </span>
                                  </button>
                                );
                              })
                            ) : (
                              <p className="set-list-music-results__empty">
                                No matching music pieces.
                              </p>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <div className="set-list-add-actions">
                        <button
                          className="button button--primary button--small button--control-height"
                          type="button"
                          onClick={() => {
                            openCustomItem(musicQuery.trim(), customDuration.trim(), "song");
                          }}
                        >
                          + Add new song
                        </button>
                        {canInsertSetListCustomEntryAt(items, items.length) ? (
                          <button
                            className="button button--secondary button--small button--control-height"
                            type="button"
                            onClick={() => {
                              insertCustomItem(items.length);
                            }}
                          >
                            + Custom entry
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {musicQuery.trim() ? (
                      <p className="field-help set-list-add-tip" aria-live="polite">
                        {`${String(filteredMusic.length)} matching piece${filteredMusic.length === 1 ? "" : "s"}${filteredMusic.length > 50 ? " · showing first 50" : ""} · Select a result or add a new song.`}
                      </p>
                    ) : null}
                  </div>

                  {items.length === 0 ? (
                    <p className="empty-state">
                      This Performance does not have set-list items yet.
                    </p>
                  ) : (
                    <>
                      <div className="set-list-reorder-help field-help">
                        <div
                          className="set-list-filter-pills"
                          role="group"
                          aria-label="Filter items"
                        >
                          <button
                            aria-pressed={activeFilter === "all"}
                            className="set-list-filter-toggle"
                            onClick={() => {
                              setActiveFilter("all");
                            }}
                            type="button"
                          >
                            All ({String(items.length)})
                          </button>
                          {songItemCount > 0 || activeFilter === "songs" ? (
                            <button
                              aria-pressed={activeFilter === "songs"}
                              className="set-list-filter-toggle"
                              onClick={() => {
                                setActiveFilter((cur) => (cur === "songs" ? "all" : "songs"));
                              }}
                              type="button"
                            >
                              Songs ({String(songItemCount)})
                            </button>
                          ) : null}
                          {customEntryCount > 0 || activeFilter === "custom" ? (
                            <button
                              aria-pressed={activeFilter === "custom"}
                              className="set-list-filter-toggle"
                              onClick={() => {
                                setActiveFilter((cur) => (cur === "custom" ? "all" : "custom"));
                              }}
                              type="button"
                            >
                              Custom ({String(customEntryCount)})
                            </button>
                          ) : null}
                          {coverage.songsMissingRecording > 0 || activeFilter === "missing" ? (
                            <button
                              aria-pressed={activeFilter === "missing"}
                              className="set-list-filter-toggle"
                              onClick={() => {
                                setActiveFilter((cur) => (cur === "missing" ? "all" : "missing"));
                              }}
                              type="button"
                            >
                              Missing track ({String(coverage.songsMissingRecording)})
                            </button>
                          ) : null}
                          {libraryCoverage.unlinkedOrMissingCount > 0 ||
                          activeFilter === "unlinked" ? (
                            <button
                              aria-pressed={activeFilter === "unlinked"}
                              className="set-list-filter-toggle"
                              onClick={() => {
                                setActiveFilter((cur) => (cur === "unlinked" ? "all" : "unlinked"));
                              }}
                              type="button"
                            >
                              Unlinked ({String(libraryCoverage.unlinkedOrMissingCount)})
                            </button>
                          ) : null}
                          {quickCueCount > 0 || activeFilter === "quick" ? (
                            <button
                              aria-pressed={activeFilter === "quick"}
                              className="set-list-filter-toggle"
                              onClick={() => {
                                setActiveFilter((cur) => (cur === "quick" ? "all" : "quick"));
                              }}
                              type="button"
                            >
                              Quick cues ({String(quickCueCount)})
                            </button>
                          ) : null}
                        </div>

                        <div className="set-list-view-toggles">
                          {selectedEvent.startsAt ? (
                            <label className="set-list-view-toggle checkbox-row">
                              <input
                                checked={showClockTimes}
                                type="checkbox"
                                onChange={(event) => {
                                  setShowClockTimes(event.target.checked);
                                }}
                              />
                              Clock times
                            </label>
                          ) : null}
                          <label className="set-list-view-toggle checkbox-row">
                            <input
                              checked={showNotes}
                              type="checkbox"
                              onChange={(event) => {
                                setShowNotes(event.target.checked);
                              }}
                            />
                            Announcer notes
                          </label>
                          {!isFiltered ? (
                            <details className="set-list-help-disclosure">
                              <summary>Reorder keys</summary>
                              <p>Space/Enter: pick up or drop · ↑/↓: move · Esc: cancel.</p>
                            </details>
                          ) : (
                            <button
                              className="text-button"
                              onClick={() => {
                                setActiveFilter("all");
                              }}
                              type="button"
                            >
                              Clear filter to reorder
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="sr-only" id="set-list-keyboard-reorder-help">
                        Press Space or Enter to pick up this item. Use Arrow Up or Arrow Down to
                        move it. Press Space or Enter to drop it, or Escape to cancel.
                      </p>

                      {isFiltered && filteredRows.length === 0 ? (
                        <div className="empty-state set-list-filter-empty" role="status">
                          <span>{filterEmptyLabel}</span>
                          <button
                            className="button button--secondary button--small"
                            onClick={() => {
                              setActiveFilter("all");
                            }}
                            type="button"
                          >
                            Show all items
                          </button>
                        </div>
                      ) : (
                        <ol
                          className="set-list-items"
                          aria-label={
                            isFiltered ? "Filtered set-list items" : "Ordered set-list items"
                          }
                          id="set-list-items"
                        >
                          {isFiltered
                            ? filteredRows.map(({ index, item }) =>
                                renderItemRow({
                                  index,
                                  item,
                                  reorderingDisabled: true,
                                }),
                              )
                            : presentation.flatMap((entry) => {
                                if (entry.kind === "intermission") {
                                  return renderItemRow({
                                    index: entry.flatIndex,
                                    item: entry.item,
                                  });
                                }
                                if (entry.kind === "standalone") {
                                  return renderItemRow({
                                    index: entry.flatIndex,
                                    item: entry.item,
                                    parentWorkTitle: entry.parentPiece?.title,
                                    programNumber: entry.programNumber,
                                  });
                                }

                                const parentTitle =
                                  entry.parentItem?.title ?? entry.parentPiece.title;
                                return [
                                  entry.parentItem && entry.parentFlatIndex !== undefined ? (
                                    renderItemRow({
                                      index: entry.parentFlatIndex,
                                      item: entry.parentItem,
                                      movementCount: entry.movements.length,
                                      programNumber: entry.programNumber,
                                    })
                                  ) : (
                                    <li
                                      aria-label={`Grouped work: ${parentTitle}`}
                                      className="set-list-group-header"
                                      key={`group-header-${entry.parentPiece.id}-${String(entry.movements[0]?.item.id)}`}
                                    >
                                      <div className="set-list-group-header__content">
                                        <strong className="set-list-item-position">
                                          {String(entry.programNumber)}.
                                        </strong>
                                        <strong>{parentTitle}</strong>
                                        <span className="set-list-item-type">
                                          {String(entry.movements.length)}{" "}
                                          {entry.movements.length === 1 ? "movement" : "movements"}
                                        </span>
                                        {entry.builderCredit ? (
                                          <span className="set-list-group-header__credit">
                                            · {entry.builderCredit}
                                          </span>
                                        ) : null}
                                      </div>
                                    </li>
                                  ),
                                  ...entry.movements.map((movement) =>
                                    renderItemRow({
                                      displayCredit: movement.builderCredit,
                                      index: movement.flatIndex,
                                      isMovement: true,
                                      item: movement.item,
                                      parentTitle,
                                    }),
                                  ),
                                ];
                              })}
                        </ol>
                      )}
                    </>
                  )}
                </div>

                <SetListSummaryPanel
                  approved={approved}
                  busy={busy}
                  coverage={coverage}
                  defaultTransitionCount={defaultTransitionCount}
                  defaultTransitionDuration={defaultTransitionDuration}
                  defaultTransitionSeconds={defaultTransitionSeconds}
                  estimatedRuntime={estimatedRuntime}
                  filterMissingActive={activeFilter === "missing"}
                  filterUnlinkedActive={activeFilter === "unlinked"}
                  intermissionsDuration={intermissionsDuration}
                  itemsCount={items.length}
                  libraryCoverage={libraryCoverage}
                  linkStatus={linkStatus}
                  missingDurationCustomCount={missingDurationCustomCount}
                  onToggleApproved={() => {
                    setApproved(!approved);
                    markDraftDirty();
                  }}
                  onToggleFilterMissing={() => {
                    setActiveFilter((cur) => (cur === "missing" ? "all" : "missing"));
                  }}
                  onToggleFilterUnlinked={() => {
                    setActiveFilter((cur) => (cur === "unlinked" ? "all" : "unlinked"));
                  }}
                  onTransitionSecondsChange={updateDefaultTransitionSeconds}
                  performerLabelPlural={performerLabelPlural}
                  quickCueCount={quickCueCount}
                  selectedEvent={selectedEvent}
                  songsDuration={songsDuration}
                  timezone={timezone}
                />
              </div>

              <Dialog
                description="Append items from another Performance that are not already on this set list."
                footer={
                  <>
                    <DialogClose asChild>
                      <button className="button button--secondary" type="button">
                        Cancel
                      </button>
                    </DialogClose>
                    <button
                      className="button button--primary"
                      disabled={!copyEventId}
                      onClick={() => {
                        copyMissingItems();
                        setCopyDialogOpen(false);
                      }}
                      type="button"
                    >
                      Copy items
                    </button>
                  </>
                }
                onClose={() => {
                  setCopyDialogOpen(false);
                }}
                open={copyDialogOpen}
                title="Copy from previous Performance"
              >
                <label className="field">
                  <span className="set-list-field-label">Source Performance</span>
                  <select
                    value={copyEventId}
                    onChange={(event) => {
                      setCopyEventId(event.target.value);
                    }}
                  >
                    <option value="">Choose another Performance…</option>
                    {performances
                      .filter(({ id }) => id !== selectedEvent.id)
                      .map((performance) => (
                        <option
                          key={performance.id}
                          title={displayEvent(performance, timezone)}
                          value={performance.id}
                        >
                          {displayEvent(performance, timezone)}
                        </option>
                      ))}
                  </select>
                </label>
              </Dialog>

              {musicInsertTarget?.eventId === selectedEventId &&
              items.some((item) => item.id === musicInsertTarget.afterId) ? (
                <InsertMusicDialog
                  music={resources.music}
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    const index = items.findIndex((item) => item.id === musicInsertTarget.afterId);
                    document.getElementById(`set-list-insert-${String(index)}`)?.focus();
                  }}
                  description={`After ${items[musicInsertIndex]?.title ?? ""}${items[musicInsertIndex + 1] ? ` · Before ${items[musicInsertIndex + 1]?.title ?? ""}` : ""}`}
                  error={error}
                  onClose={() => {
                    setMusicInsertTarget(null);
                    setError(null);
                  }}
                  onInsert={(piece) => {
                    const index = items.findIndex((item) => item.id === musicInsertTarget.afterId);
                    if (index >= 0 && addMusicPiece(piece, index + 1)) setMusicInsertTarget(null);
                  }}
                />
              ) : null}
              <CustomItemDialog
                onCloseAutoFocus={
                  customInsertionIndex === null
                    ? undefined
                    : (event) => {
                        event.preventDefault();
                        document
                          .getElementById(`set-list-insert-${String(customInsertionIndex - 1)}`)
                          ?.focus();
                      }
                }
                addCustomItem={addCustomItem}
                canAddCustomEntry={canInsertSetListCustomEntryAt(
                  items,
                  customInsertionIndex ?? items.length,
                )}
                insertionDescription={
                  customInsertionIndex === null
                    ? undefined
                    : `After ${items[customInsertionIndex - 1]?.title ?? "start"}${items[customInsertionIndex] ? ` · Before ${items[customInsertionIndex].title}` : ""}`
                }
                error={error}
                customComposer={customComposer}
                customCueInstruction={customCueInstruction}
                customCueKind={customCueKind}
                customDuration={customDuration}
                customNotes={customNotes}
                customTitle={customTitle}
                customType={customType}
                onClose={() => {
                  setCustomDialogOpen(false);
                }}
                open={customDialogOpen}
                setCustomComposer={setCustomComposer}
                setCustomCueInstruction={setCustomCueInstruction}
                setCustomCueKind={setCustomCueKind}
                setCustomDuration={setCustomDuration}
                setCustomNotes={setCustomNotes}
                setCustomTitle={setCustomTitle}
                setCustomType={setCustomType}
              />

              <PrintPreviewDialog
                copyListText={copyListText}
                defaultTransitionSeconds={defaultTransitionSeconds}
                event={selectedEvent}
                items={items}
                music={resources.music}
                onClose={() => {
                  setPrintDialogOpen(false);
                }}
                open={printDialogOpen}
                showNotes={showNotes}
                timezone={timezone}
                venues={resources.venues}
              />

              <PracticePlayerShareDialog
                event={selectedEvent}
                linkStatus={linkStatus}
                onClose={() => {
                  setQrDialogOpen(false);
                }}
                onCopyLink={copyPracticePlayerLink}
                open={qrDialogOpen}
                url={qrUrl}
              />

              <BulkPracticeTrackImportDialog
                events={resources.events}
                initialSelectedEventId={selectedEvent.id}
                key={
                  bulkTrackImportOpen ? `bulk-track-open-${selectedEvent.id}` : "bulk-track-closed"
                }
                onClose={() => {
                  setBulkTrackImportOpen(false);
                }}
                onTracksAttached={() => {
                  void queryClient.invalidateQueries({ queryKey: queryKeys.organization.music });
                }}
                open={bulkTrackImportOpen}
                pieces={resources.music}
                roster={rosterQuery.data ?? null}
              />

              {editingItem ? (
                <EditItemDialog
                  key={editingItem.id}
                  closeItemEditor={() => {
                    setOpenEditorWithLinkPicker(false);
                    closeItemEditor();
                  }}
                  convertItemToLibraryPiece={convertItemToLibraryPiece}
                  convertingToLibrary={convertingToLibrary}
                  editingItem={editingItem}
                  error={error}
                  initialLinkPickerOpen={openEditorWithLinkPicker}
                  items={items}
                  onTuttiTrackSaved={(savedPiece) => {
                    queryClient.setQueryData<readonly OrganizationMusicPiece[]>(
                      queryKeys.organization.music,
                      (current) =>
                        [
                          ...(current ?? []).filter((piece) => piece.id !== savedPiece.id),
                          savedPiece,
                        ].toSorted((a, b) => a.title.localeCompare(b.title)),
                    );
                    void queryClient.invalidateQueries({ queryKey: queryKeys.organization.music });
                  }}
                  performerLabelPlural={performerLabelPlural}
                  presentation={presentation}
                  resources={resources}
                  returnEventId={selectedEvent.id}
                  rosterConfiguration={rosterQuery.data ?? null}
                  saveItemEdit={saveItemEdit}
                  setEditingItem={setEditingItem}
                />
              ) : null}

              <div className="set-list-save-row">
                <span className="field-help" role="status">
                  {busy
                    ? "Saving automatically…"
                    : dirty
                      ? "Changes save automatically."
                      : "All changes saved."}
                </span>
                <button
                  className="button button--primary"
                  disabled={busy || items.some((item) => !item.title.trim())}
                  type="button"
                  onClick={() => void save()}
                >
                  {busy ? "Saving…" : "Save now"}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
      {selectedEvent ? (
        <SetListPrintView
          defaultTransitionSeconds={defaultTransitionSeconds}
          event={selectedEvent}
          items={items}
          music={resources.music}
          showNotes={showNotes}
          timezone={timezone}
          venues={resources.venues}
        />
      ) : null}
    </section>
  );
}
