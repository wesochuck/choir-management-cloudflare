import { DropdownMenu } from "@choir/ui";
import { InlinePracticeTrackPlayer } from "../../InlinePracticeTrackPlayer";
import type { SetListManagerModel } from "./hooks";
import { SetListInsertZone } from "./SetListInsertZone";
import type { SetListItem } from "./types";
import { dropStateForItem, reorderHandleLabel, setListItemIsDragging } from "./useSetListReorder";
import {
  effectiveSetListItemArranger,
  effectiveSetListItemComposer,
  effectiveSetListItemDuration,
  effectiveSetListItemNotes,
  itemType,
  setListBuilderCredit,
  setListItemRecordingStatus,
  type SetListItemLinkStatus,
  type SetListItemRecordingStatus,
} from "./utils";
import type { DragEvent, KeyboardEvent, PointerEvent } from "react";

function SetListItemNotes({
  notes,
  showNotes,
}: {
  readonly notes: string;
  readonly showNotes: boolean;
}) {
  if (!showNotes || !notes) return null;
  return <p className="set-list-item-notes">{notes}</p>;
}

export function SetListItemSummaryText({
  arranger,
  composer,
  displayCredit,
  duration,
  isSong,
  itemNotes,
  movementCount,
  parentWorkTitle,
}: {
  readonly arranger?: string | undefined;
  readonly composer: string | undefined;
  readonly displayCredit?: string | undefined;
  readonly duration: string | undefined;
  readonly isSong: boolean;
  readonly itemNotes: string;
  readonly movementCount?: number | undefined;
  readonly parentWorkTitle?: string | undefined;
}) {
  const credit = isSong ? (displayCredit ?? setListBuilderCredit(composer, arranger)) : undefined;
  const parentText = parentWorkTitle ? `Movement of ${parentWorkTitle}` : undefined;
  const movementSummary =
    movementCount !== undefined
      ? `${String(movementCount)} movement${movementCount === 1 ? "" : "s"}`
      : undefined;
  const details = [parentText, movementSummary, credit, duration].filter(Boolean).join(" · ");
  const hasDetails = Boolean(details);

  return (
    <span>
      {details}
      {!hasDetails && (itemNotes ? "Notes added" : "No additional details")}
    </span>
  );
}

function MoreActionsIcon() {
  return (
    <svg aria-hidden="true" fill="currentColor" height="16" viewBox="0 0 24 24" width="16">
      <circle cx="12" cy="5" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="12" cy="19" r="1.75" />
    </svg>
  );
}

function SetListItemRowActions({
  item,
  linkStatus,
  onEdit,
  onLinkToLibrary,
  onRemove,
  recordingStatus,
}: {
  readonly item: SetListItem;
  readonly linkStatus?: SetListItemLinkStatus | undefined;
  readonly onEdit: () => void;
  readonly onLinkToLibrary?: (() => void) | undefined;
  readonly onRemove: () => void;
  readonly recordingStatus: SetListItemRecordingStatus;
}) {
  const menuItems = [
    ...((linkStatus === "unlinked" || linkStatus === "missing") && onLinkToLibrary
      ? [{ id: "link", label: "Link to library", onSelect: onLinkToLibrary }]
      : []),
    { id: "details", label: "Set list details", onSelect: onEdit },
    ...((recordingStatus.status === "available" || recordingStatus.status === "multiple") &&
    item.pieceId
      ? [
          {
            href: `/practice?pieceId=${encodeURIComponent(item.pieceId)}`,
            id: "practice",
            label: "Open practice",
          },
        ]
      : []),
    { id: "remove", label: "Remove", onSelect: onRemove, tone: "danger" as const },
  ];

  return (
    <div className="set-list-item-actions">
      <div className="set-list-item-actions__play">
        {recordingStatus.status === "available" ? (
          <InlinePracticeTrackPlayer
            fileId={recordingStatus.track.fileId}
            measurement={recordingStatus.track.measurement}
            label={recordingStatus.track.trackLabel}
            pieceTitle={recordingStatus.track.sourcePieceTitle || item.title}
            showLabelInButton
          />
        ) : null}
      </div>
      <DropdownMenu
        accessibleLabel={`Actions for ${item.title}`}
        items={menuItems}
        trigger={
          <button
            className="set-list-row-menu-trigger"
            onClick={(event) => {
              event.stopPropagation();
            }}
            title="More actions"
            type="button"
          >
            <MoreActionsIcon />
          </button>
        }
      />
    </div>
  );
}

function buildItemRowClassName({
  dropAfter,
  dropBefore,
  isDragging,
  isIntermission,
  isMovement,
  isParent,
  isQuickCue,
  isRecentlyMoved,
}: {
  readonly dropAfter: boolean;
  readonly dropBefore: boolean;
  readonly isDragging: boolean;
  readonly isIntermission: boolean;
  readonly isMovement: boolean;
  readonly isParent: boolean;
  readonly isQuickCue?: boolean | undefined;
  readonly isRecentlyMoved: boolean;
}): string {
  const classes = ["set-list-item"];
  if (isMovement) classes.push("set-list-item--movement");
  if (isParent) classes.push("set-list-item--group-parent");
  if (isDragging) classes.push("set-list-item--dragging");
  if (isIntermission) classes.push("set-list-item--intermission");
  if (isQuickCue) classes.push("set-list-item--quick-cue");
  if (dropBefore) classes.push("set-list-item--drop-before");
  if (dropAfter) classes.push("set-list-item--drop-after");
  if (isRecentlyMoved) classes.push("set-list-item--moved");
  return classes.join(" ");
}

function renderItemLeadingIndicator(isMovement: boolean, programNumber?: number) {
  if (isMovement) {
    return (
      <span aria-hidden="true" className="set-list-item-movement-indicator">
        ↳
      </span>
    );
  }
  if (programNumber !== undefined) {
    return <strong className="set-list-item-position">{String(programNumber)}.</strong>;
  }
  return null;
}

function QuickCueRowContent({
  index,
  item,
  keyboardDragging,
  onKeyboardReorderKeyDown,
  onOpenItemEditor,
  onRemoveItem,
  startTimeLabel,
  totalItems,
}: {
  readonly index: number;
  readonly item: SetListItem;
  readonly keyboardDragging: boolean;
  readonly onKeyboardReorderKeyDown: (
    index: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => void;
  readonly onOpenItemEditor: (index: number) => void;
  readonly onRemoveItem: (index: number) => void;
  readonly startTimeLabel?: string | undefined;
  readonly totalItems: number;
}) {
  return (
    <div className="set-list-row-grid set-list-row-grid--quick-cue">
      <button
        aria-controls="set-list-items"
        aria-describedby="set-list-keyboard-reorder-help"
        aria-label={reorderHandleLabel(item.title, index, totalItems, keyboardDragging)}
        aria-pressed={keyboardDragging}
        className="set-list-drag-handle"
        onKeyDown={(event) => {
          onKeyboardReorderKeyDown(index, event);
        }}
        title="Drag to reorder, or press Space or Enter for keyboard control"
        type="button"
      >
        <span aria-hidden="true" />
      </button>
      <span aria-hidden="true" className="set-list-item-movement-indicator">
        ↳
      </span>
      <div className="set-list-item-main">
        <div className="set-list-item-title-line">
          <strong>{item.title}</strong>
          <span className="set-list-item-type set-list-item-type--quick-cue">Quick cue</span>
          {item.cueInstruction ? (
            <span className="set-list-item-instruction">{item.cueInstruction}</span>
          ) : null}
        </div>
      </div>
      <span className="set-list-item-start">{startTimeLabel ?? ""}</span>
      <span className="set-list-item-duration">0:00</span>
      <div className="set-list-item-actions set-list-item-actions--quick-cue">
        <DropdownMenu
          accessibleLabel={`Actions for ${item.title}`}
          items={[
            {
              id: "edit",
              label: "Edit",
              onSelect: () => {
                onOpenItemEditor(index);
              },
            },
            {
              id: "remove",
              label: "Remove",
              onSelect: () => {
                onRemoveItem(index);
              },
              tone: "danger",
            },
          ]}
          trigger={
            <button
              className="set-list-row-menu-trigger"
              onClick={(event) => {
                event.stopPropagation();
              }}
              title="More actions"
              type="button"
            >
              <MoreActionsIcon />
            </button>
          }
        />
      </div>
    </div>
  );
}

export interface SetListItemRowProps {
  readonly canInsertCustomEntryAfter?: boolean | undefined;
  readonly displayCredit?: string | undefined;
  readonly dragIndex: number | null;
  readonly dragOverBoundary: number | null;
  readonly index: number;
  readonly isMovement?: boolean;
  readonly item: SetListItem;
  readonly itemsLength: number;
  readonly keyboardDragIndex: number | null;
  readonly linkStatus?: SetListItemLinkStatus | undefined;
  readonly movementCount?: number | undefined;
  readonly music: SetListManagerModel["resources"]["music"];
  readonly onDropDraggedItem: (boundary: number) => void;
  readonly onInsertMusic?: ((index: number) => void) | undefined;
  readonly onInsertCustom: (index: number) => void;
  readonly onKeyboardReorderKeyDown: (
    index: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => void;
  readonly onLinkToLibrary?: (() => void) | undefined;
  readonly onOpenItemEditor: (index: number) => void;
  readonly onRemoveItem: (index: number) => void;
  readonly onRowDragEnd: () => void;
  readonly onRowDragOver: (index: number, event: DragEvent<HTMLElement>) => void;
  readonly onRowDragStart: (index: number) => void;
  readonly onRowDrop: (index: number, event: DragEvent<HTMLElement>) => void;
  readonly onRowPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  readonly onRowPointerDown: (index: number, event: PointerEvent<HTMLElement>) => void;
  readonly onRowPointerUp: (index: number, event: PointerEvent<HTMLElement>) => void;
  readonly onSetDragOverBoundary: (boundary: number | null) => void;
  readonly parentTitle?: string | undefined;
  readonly parentWorkTitle?: string | undefined;
  readonly programNumber?: number | undefined;
  readonly recentlyMovedItemId: string | null;
  readonly reorderingDisabled?: boolean | undefined;
  readonly showNotes: boolean;
  readonly startTimeLabel?: string | undefined;
}

function SetListItemSummaryBadges({
  isFeaturedNumber,
  linkStatus,
  missingRecording = false,
}: {
  readonly isFeaturedNumber?: boolean | undefined;
  readonly linkStatus?: SetListItemLinkStatus | undefined;
  readonly missingRecording?: boolean | undefined;
}) {
  const showUnlinked = linkStatus === "unlinked";
  const showMissing = linkStatus === "missing";
  if (!showUnlinked && !showMissing && !isFeaturedNumber && !missingRecording) return null;
  return (
    <span className="set-list-item-summary-badges">
      {showUnlinked ? (
        <span className="status-pill status-pill--warning">Not in library</span>
      ) : null}
      {showMissing ? (
        <span className="status-pill set-list-item-link-status--missing">Missing from library</span>
      ) : null}
      {missingRecording ? <span className="status-pill status-pill--warning">No track</span> : null}
      {isFeaturedNumber ? <span className="status-pill">Featured</span> : null}
    </span>
  );
}

function buildRowDragHandlers({
  index,
  onRowDragEnd,
  onRowDragOver,
  onRowDragStart,
  onRowDrop,
  onRowPointerCancel,
  onRowPointerDown,
  onRowPointerUp,
  reorderingDisabled,
}: {
  readonly index: number;
  readonly onRowDragEnd: () => void;
  readonly onRowDragOver: (index: number, event: DragEvent<HTMLElement>) => void;
  readonly onRowDragStart: (index: number) => void;
  readonly onRowDrop: (index: number, event: DragEvent<HTMLElement>) => void;
  readonly onRowPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  readonly onRowPointerDown: (index: number, event: PointerEvent<HTMLElement>) => void;
  readonly onRowPointerUp: (index: number, event: PointerEvent<HTMLElement>) => void;
  readonly reorderingDisabled: boolean;
}) {
  if (reorderingDisabled) return {};
  return {
    onDragEnd: onRowDragEnd,
    onDragOver: (event: DragEvent<HTMLElement>) => {
      onRowDragOver(index, event);
    },
    onDragStart: () => {
      onRowDragStart(index);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      onRowDrop(index, event);
    },
    onPointerCancel: onRowPointerCancel,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      onRowPointerDown(index, event);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      onRowPointerUp(index, event);
    },
  };
}

function StandardSetListRowGrid({
  displayCredit,
  durationLabel,
  index,
  isMovement,
  isSong,
  item,
  itemNotes,
  itemsLength,
  keyboardDragging,
  linkStatus,
  missingRecording,
  movementCount,
  music,
  onKeyboardReorderKeyDown,
  onLinkToLibrary,
  onOpenItemEditor,
  onRemoveItem,
  parentWorkTitle,
  programNumber,
  recordingStatus,
  reorderingDisabled,
  startTimeLabel,
}: {
  readonly displayCredit: string | undefined;
  readonly durationLabel: string | undefined;
  readonly index: number;
  readonly isMovement: boolean;
  readonly isSong: boolean;
  readonly item: SetListItem;
  readonly itemNotes: string;
  readonly itemsLength: number;
  readonly keyboardDragging: boolean;
  readonly linkStatus: SetListItemLinkStatus | undefined;
  readonly missingRecording: boolean;
  readonly movementCount: number | undefined;
  readonly music: SetListManagerModel["resources"]["music"];
  readonly onKeyboardReorderKeyDown: (
    index: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => void;
  readonly onLinkToLibrary?: (() => void) | undefined;
  readonly onOpenItemEditor: (index: number) => void;
  readonly onRemoveItem: (index: number) => void;
  readonly parentWorkTitle: string | undefined;
  readonly programNumber: number | undefined;
  readonly recordingStatus: SetListItemRecordingStatus;
  readonly reorderingDisabled: boolean;
  readonly startTimeLabel: string | undefined;
}) {
  return (
    <div className="set-list-row-grid">
      <button
        aria-controls="set-list-items"
        aria-describedby="set-list-keyboard-reorder-help"
        aria-label={reorderHandleLabel(item.title, index, itemsLength, keyboardDragging)}
        aria-pressed={keyboardDragging}
        className="set-list-drag-handle"
        disabled={reorderingDisabled}
        onKeyDown={
          reorderingDisabled
            ? undefined
            : (event) => {
                onKeyboardReorderKeyDown(index, event);
              }
        }
        title={
          reorderingDisabled
            ? "Clear filter to reorder"
            : "Drag to reorder, or press Space or Enter for keyboard control"
        }
        type="button"
      >
        <span aria-hidden="true" />
      </button>
      <span className="set-list-row-position">
        {renderItemLeadingIndicator(isMovement, programNumber)}
      </span>
      <div className="set-list-item-main">
        <div className="set-list-item-title-line">
          <strong>{item.title}</strong>
          {item.type === "intermission" ? (
            <span className="set-list-item-type">Custom entry</span>
          ) : null}
          <SetListItemSummaryBadges
            isFeaturedNumber={item.isFeaturedNumber}
            linkStatus={linkStatus}
            missingRecording={missingRecording}
          />
          <span className="set-list-item-inline-meta">
            <SetListItemSummaryText
              arranger={effectiveSetListItemArranger(item, music)}
              composer={effectiveSetListItemComposer(item, music)}
              displayCredit={displayCredit}
              duration={undefined}
              isSong={isSong}
              itemNotes={itemNotes}
              movementCount={movementCount}
              parentWorkTitle={parentWorkTitle}
            />
          </span>
        </div>
        <div className="set-list-item-mobile-meta">
          {startTimeLabel ? <span>{startTimeLabel}</span> : null}
          {durationLabel ? <strong>{durationLabel}</strong> : null}
        </div>
      </div>
      <span className="set-list-item-start">{startTimeLabel ?? ""}</span>
      <span className="set-list-item-duration">{durationLabel ?? ""}</span>
      <SetListItemRowActions
        item={item}
        linkStatus={linkStatus}
        onEdit={() => {
          onOpenItemEditor(index);
        }}
        onLinkToLibrary={onLinkToLibrary}
        onRemove={() => {
          onRemoveItem(index);
        }}
        recordingStatus={recordingStatus}
      />
    </div>
  );
}

export function SetListItemRow({
  canInsertCustomEntryAfter,
  displayCredit,
  dragIndex,
  dragOverBoundary,
  index,
  isMovement = false,
  item,
  itemsLength,
  keyboardDragIndex,
  linkStatus,
  movementCount,
  music,
  onDropDraggedItem,
  onInsertMusic,
  onInsertCustom,
  onKeyboardReorderKeyDown,
  onLinkToLibrary,
  onOpenItemEditor,
  onRemoveItem,
  onRowDragEnd,
  onRowDragOver,
  onRowDragStart,
  onRowDrop,
  onRowPointerCancel,
  onRowPointerDown,
  onRowPointerUp,
  onSetDragOverBoundary,
  parentTitle,
  parentWorkTitle,
  programNumber,
  recentlyMovedItemId,
  reorderingDisabled = false,
  showNotes,
  startTimeLabel,
}: SetListItemRowProps) {
  const itemNotes = effectiveSetListItemNotes(item, music);
  const durationLabel = effectiveSetListItemDuration(item, music);
  const isSong = itemType(item) === "song";
  const dropState = dropStateForItem(index, dragIndex, dragOverBoundary);
  const keyboardDragging = keyboardDragIndex === index;
  const itemDragging = setListItemIsDragging(index, dragIndex, keyboardDragIndex);
  const recordingStatus = setListItemRecordingStatus(item, music);
  const missingRecording = isSong && Boolean(item.pieceId) && recordingStatus.status === "missing";

  const isQuickCue = item.type === "intermission" && item.cueKind === "quick";
  const className = buildItemRowClassName({
    dropAfter: dropState.after,
    dropBefore: dropState.before,
    isDragging: itemDragging,
    isIntermission: item.type === "intermission",
    isMovement,
    isParent: movementCount !== undefined,
    isQuickCue,
    isRecentlyMoved: recentlyMovedItemId === item.id,
  });
  const ariaLabel =
    isMovement && parentTitle ? `Movement: ${item.title} of ${parentTitle}` : undefined;
  const dragHandlers = buildRowDragHandlers({
    index,
    onRowDragEnd,
    onRowDragOver,
    onRowDragStart,
    onRowDrop,
    onRowPointerCancel,
    onRowPointerDown,
    onRowPointerUp,
    reorderingDisabled,
  });

  return (
    <>
      <li
        aria-label={ariaLabel}
        className={className}
        draggable={!reorderingDisabled}
        onClick={(event) => {
          const target = event.target;
          if (
            !(target instanceof HTMLElement) ||
            target.closest("button, a, .set-list-drag-handle, .dropdown-menu")
          ) {
            return;
          }
          onOpenItemEditor(index);
        }}
        {...dragHandlers}
      >
        {isQuickCue ? (
          <QuickCueRowContent
            index={index}
            item={item}
            keyboardDragging={keyboardDragging}
            onKeyboardReorderKeyDown={onKeyboardReorderKeyDown}
            onOpenItemEditor={onOpenItemEditor}
            onRemoveItem={onRemoveItem}
            startTimeLabel={startTimeLabel}
            totalItems={itemsLength}
          />
        ) : (
          <StandardSetListRowGrid
            displayCredit={displayCredit}
            durationLabel={durationLabel}
            index={index}
            isMovement={isMovement}
            isSong={isSong}
            item={item}
            itemNotes={itemNotes}
            itemsLength={itemsLength}
            keyboardDragging={keyboardDragging}
            linkStatus={linkStatus}
            missingRecording={missingRecording}
            movementCount={movementCount}
            music={music}
            onKeyboardReorderKeyDown={onKeyboardReorderKeyDown}
            onLinkToLibrary={onLinkToLibrary}
            onOpenItemEditor={onOpenItemEditor}
            onRemoveItem={onRemoveItem}
            parentWorkTitle={parentWorkTitle}
            programNumber={programNumber}
            recordingStatus={recordingStatus}
            reorderingDisabled={reorderingDisabled}
            startTimeLabel={startTimeLabel}
          />
        )}
        <SetListItemNotes notes={itemNotes} showNotes={showNotes} />
      </li>
      {!reorderingDisabled && index < itemsLength ? (
        <SetListInsertZone
          canInsertCustom={canInsertCustomEntryAfter}
          onInsertMusic={onInsertMusic}
          dragIndex={dragIndex}
          dropAfter={dropState.after}
          index={index}
          itemTitle={item.title}
          onDrop={onDropDraggedItem}
          onInsertCustom={onInsertCustom}
          onSetDragOverBoundary={onSetDragOverBoundary}
          programNumber={programNumber}
        />
      ) : null}
    </>
  );
}
