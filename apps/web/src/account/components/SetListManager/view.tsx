import type { OrganizationMusicPiece } from "@choir/contracts";
import { OrganizationTimezoneStatus } from "../OrganizationTimezoneStatus";
import { Dialog, DialogClose } from "@choir/ui";
import { canInsertSetListCustomEntryAt } from "@choir/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { queryKeys } from "../../../api/queryKeys";
import { organizationRosterConfigurationQueryOptions } from "../../hooks/organizationQueries";
import { BulkPracticeTrackImportDialog } from "../MusicCatalog/bulkTrackImport";
import {
  displayEvent,
  groupSetListForPresentation,
  normalizeItems,
  printTimeOnly,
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

import { SetListAddPanel } from "./SetListAddPanel";
import { SetListFilterBar, type SetListActiveFilter } from "./SetListFilterBar";
import { SetListHeaderCard } from "./SetListHeaderCard";
import { SetListItemRow, SetListItemSummaryText } from "./SetListItemRow";
import { useSetListReorder } from "./useSetListReorder";

export { SetListItemSummaryText };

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
  const [activeFilter, setActiveFilter] = useState<SetListActiveFilter>("all");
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
  const selectedReturnTo = selectedEventId
    ? `/admin/setlists?${new URLSearchParams({ eventId: selectedEventId }).toString()}`
    : "/admin/setlists";
  const editEventHref = selectedEventId
    ? `/admin/events?${new URLSearchParams({
        eventId: selectedEventId,
        returnTo: selectedReturnTo,
      }).toString()}`
    : null;
  const managePerformancesHref = `/admin/events?${new URLSearchParams({
    type: "Performance",
    returnTo: selectedReturnTo,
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

  const canSharePracticePlayer =
    practicePlayerUnavailableReason === undefined && linkStatus?.status !== "expired";

  const shareMenuItems = [
    {
      disabled: busy || playerAction !== null || !canSharePracticePlayer,
      id: "copy-link",
      label: playerAction === "copy" ? "Copying link…" : "Copy player link",
      onSelect: () => {
        void copyPracticePlayerLink();
      },
    },
    {
      disabled: busy || playerAction !== null || !canSharePracticePlayer,
      id: "qr-code",
      label: playerAction === "qr" ? "Preparing QR code…" : "Player QR code",
      onSelect: () => {
        void openPlayerQrCode();
      },
    },
    {
      disabled: busy || playerAction !== null || !canSharePracticePlayer,
      id: "open-player",
      label: playerAction === "open" ? "Opening player…" : "Preview practice player",
      onSelect: () => {
        void openPracticePlayer();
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
          <SetListHeaderCard
            approved={approved}
            busy={busy}
            canSharePracticePlayer={canSharePracticePlayer}
            dirty={dirty}
            editEventHref={editEventHref}
            error={error}
            linkStatus={linkStatus}
            linkStatusError={linkStatusError}
            message={message}
            moreMenuItems={moreMenuItems}
            navigate={navigate}
            onOpenPrintDialog={() => {
              setPrintDialogOpen(true);
            }}
            onSelectEvent={(eventId) => {
              const nextEvent = performances.find(({ id }) => id === eventId);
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
            onToggleApproved={() => {
              setApproved(!approved);
              markDraftDirty();
            }}
            performances={performances}
            performerLabelPlural={performerLabelPlural}
            practicePlayerUnavailableReason={practicePlayerUnavailableReason}
            selectedEvent={selectedEvent}
            selectedEventId={selectedEventId}
            shareMenuItems={shareMenuItems}
            timezone={timezone}
          />

          {!selectedEvent ? (
            <div className="empty-state">
              <p>Select a performance above to view or edit its set list.</p>
            </div>
          ) : (
            <>
              <div className="set-list-workspace">
                <div className="set-list-workspace__main">
                  <SetListAddPanel
                    childCountByParentId={childCountByParentId}
                    filteredMusic={filteredMusic}
                    items={items}
                    musicById={musicById}
                    musicCount={resources.music.length}
                    musicQuery={musicQuery}
                    onAddMusicPiece={addMusicPiece}
                    onAddNewSong={() => {
                      openCustomItem(musicQuery.trim(), customDuration.trim(), "song");
                    }}
                    onInsertCustomEntry={insertCustomItem}
                    onMusicQueryChange={setMusicQuery}
                  />

                  {items.length === 0 ? (
                    <p className="empty-state">
                      This Performance does not have set-list items yet.
                    </p>
                  ) : (
                    <>
                      <SetListFilterBar
                        activeFilter={activeFilter}
                        customEntryCount={customEntryCount}
                        hasEventStart={Boolean(selectedEvent.startsAt)}
                        isFiltered={isFiltered}
                        itemsCount={items.length}
                        missingRecordingCount={coverage.songsMissingRecording}
                        onSetFilter={setActiveFilter}
                        onToggleClockTimes={setShowClockTimes}
                        onToggleNotes={setShowNotes}
                        quickCueCount={quickCueCount}
                        showClockTimes={showClockTimes}
                        showNotes={showNotes}
                        songItemCount={songItemCount}
                        unlinkedCount={libraryCoverage.unlinkedOrMissingCount}
                      />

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
