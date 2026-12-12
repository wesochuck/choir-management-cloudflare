import type { OrganizationAttendanceRow, OrganizationAttendanceStatus } from "@choir/contracts";
import { useRef, useState } from "react";

const SWIPE_OPEN_OFFSET_PX = -96;
const SWIPE_MAX_DRAG_PX = -108;
const SWIPE_SNAP_THRESHOLD_PX = -44;
const DRAG_SLOP_PX = 8;

function attendanceLabel(status: OrganizationAttendanceStatus): string {
  if (status === "Present") return "Present";
  if (status === "Absent") return "Absent";
  return "Tap to check in";
}

function AttendanceRsvp({
  rsvp,
  deadlinePassed,
}: {
  readonly rsvp: OrganizationAttendanceRow["rsvp"];
  readonly deadlinePassed?: boolean | undefined;
}) {
  if (rsvp === "Yes") return null;
  if (rsvp === "No")
    return <span className="attendance-row__rsvp attendance-row__rsvp--no">Declined</span>;
  return deadlinePassed ? (
    <span className="attendance-row__rsvp attendance-row__rsvp--unanswered">No response</span>
  ) : (
    <span className="attendance-row__rsvp attendance-row__rsvp--pending">
      Not currently RSVP&apos;d
    </span>
  );
}

function indicatorSymbol(status: OrganizationAttendanceStatus): string {
  if (status === "Present") return "✓";
  if (status === "Absent") return "×";
  return "";
}

interface DragState {
  active: boolean;
  baseOffset: number;
  horizontal: boolean;
  pointerId: number;
  startX: number;
  startY: number;
}

function useRowSwipeDrag({
  canMarkAbsent,
  effectiveOpen,
  isSaving,
  onOpenChange,
  profileId,
}: {
  readonly canMarkAbsent: boolean;
  readonly effectiveOpen: boolean;
  readonly isSaving: boolean;
  readonly onOpenChange: (profileId: string | null) => void;
  readonly profileId: string;
}) {
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressNextClickRef = useRef(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canMarkAbsent || isSaving || !event.isPrimary || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest("[data-swipe-handle]") !== null) {
      return;
    }
    dragRef.current = {
      active: true,
      baseOffset: effectiveOpen ? SWIPE_OPEN_OFFSET_PX : 0,
      horizontal: false,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag?.active || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.horizontal) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > DRAG_SLOP_PX) {
        drag.active = false;
        return;
      }
      if (Math.abs(dx) <= DRAG_SLOP_PX || Math.abs(dx) < Math.abs(dy)) return;
      if (dx >= 0 && drag.baseOffset >= 0) return;
      drag.horizontal = true;
      if (typeof event.currentTarget.setPointerCapture === "function") {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Ignore synthetic pointer events without an active pointer ID
        }
      }
    }
    setDragOffset(Math.max(SWIPE_MAX_DRAG_PX, Math.min(0, drag.baseOffset + dx)));
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.horizontal) {
      suppressNextClickRef.current = true;
      if (!cancelled) {
        const dx = event.clientX - drag.startX;
        const finalOffset = Math.max(SWIPE_MAX_DRAG_PX, Math.min(0, drag.baseOffset + dx));
        onOpenChange(finalOffset < SWIPE_SNAP_THRESHOLD_PX ? profileId : null);
      }
    }
    setDragOffset(null);
  };

  const consumeSuppressedClick = () => {
    if (!suppressNextClickRef.current) return false;
    suppressNextClickRef.current = false;
    return true;
  };

  return {
    consumeSuppressedClick,
    dragOffset,
    finishDrag,
    onPointerDown,
    onPointerMove,
  };
}

function AbsentTray({
  displayName,
  isOpen,
  isSaving,
  onMarkAbsent,
}: {
  readonly displayName: string;
  readonly isOpen: boolean;
  readonly isSaving: boolean;
  readonly onMarkAbsent: () => void;
}) {
  return (
    <div className="attendance-row__absent-tray">
      <button
        aria-hidden={!isOpen}
        aria-label={`Mark ${displayName} absent`}
        className="attendance-row__absent-action"
        disabled={isSaving}
        onClick={onMarkAbsent}
        tabIndex={isOpen ? 0 : -1}
        type="button"
      >
        <span aria-hidden="true">×</span>
        <span>Absent</span>
      </button>
    </div>
  );
}

function SwipeHandle({
  displayName,
  handleRef,
  isOpen,
  isSaving,
  onToggle,
}: {
  readonly displayName: string;
  readonly handleRef: React.RefObject<HTMLButtonElement | null>;
  readonly isOpen: boolean;
  readonly isSaving: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      aria-expanded={isOpen}
      aria-label={
        isOpen ? `Hide absent option for ${displayName}` : `Reveal absent option for ${displayName}`
      }
      className="attendance-row__swipe-handle"
      data-swipe-handle="true"
      disabled={isSaving}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      ref={handleRef}
      type="button"
    >
      <span aria-hidden="true">{isOpen ? "›" : "‹"}</span>
    </button>
  );
}

export interface AttendanceRowProps {
  readonly isOpen: boolean;
  readonly isSaving: boolean;
  readonly onChange: (profileId: string) => void;
  readonly onMarkAbsent: (profileId: string) => void;
  readonly onOpenChange: (profileId: string | null) => void;
  readonly partLabel: string;
  readonly rsvpDeadlinePassed?: boolean;
  readonly row: OrganizationAttendanceRow;
}

export function AttendanceRow({
  isOpen,
  isSaving,
  onChange,
  onMarkAbsent,
  onOpenChange,
  partLabel,
  row,
  rsvpDeadlinePassed,
}: AttendanceRowProps) {
  const canMarkAbsent = row.rsvp === "Yes" && row.attendance !== "Absent";
  const effectiveOpen = canMarkAbsent && isOpen;
  const handleRef = useRef<HTMLButtonElement | null>(null);

  const { consumeSuppressedClick, dragOffset, finishDrag, onPointerDown, onPointerMove } =
    useRowSwipeDrag({
      canMarkAbsent,
      effectiveOpen,
      isSaving,
      onOpenChange,
      profileId: row.profileId,
    });

  const translateX = dragOffset ?? (effectiveOpen ? SWIPE_OPEN_OFFSET_PX : 0);
  const isDragging = dragOffset !== null;
  const surfaceStyle =
    canMarkAbsent && (translateX !== 0 || isDragging)
      ? { transform: `translateX(${String(translateX)}px)` }
      : undefined;

  const rowClasses = [
    "attendance-row",
    `attendance-row--${row.attendance.toLowerCase()}`,
    canMarkAbsent ? "attendance-row--swipeable" : "",
    effectiveOpen ? "attendance-row--swipe-open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rowClasses}
      onKeyDown={(event) => {
        if (event.key === "Escape" && effectiveOpen) {
          event.preventDefault();
          onOpenChange(null);
          handleRef.current?.focus();
        }
      }}
    >
      {canMarkAbsent ? (
        <AbsentTray
          displayName={row.displayName}
          isOpen={effectiveOpen}
          isSaving={isSaving}
          onMarkAbsent={() => {
            onMarkAbsent(row.profileId);
          }}
        />
      ) : null}
      <div
        className={`attendance-row__surface${isDragging ? " attendance-row__surface--dragging" : ""}`}
        onPointerCancel={(event) => {
          finishDrag(event, true);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => {
          finishDrag(event, false);
        }}
        style={surfaceStyle}
      >
        <button
          aria-label={`${row.displayName}: ${attendanceLabel(row.attendance)}. Tap to change.`}
          className="attendance-row__toggle"
          data-profile-id={row.profileId}
          disabled={isSaving}
          onClick={() => {
            if (consumeSuppressedClick()) return;
            if (effectiveOpen) {
              onOpenChange(null);
              return;
            }
            onChange(row.profileId);
          }}
          type="button"
        >
          <span className="attendance-row__indicator" aria-hidden="true">
            {indicatorSymbol(row.attendance)}
          </span>
          <span className="attendance-row__identity">
            <strong>{row.displayName}</strong>
            <span>
              {row.voicePart || `${partLabel} not set`}
              <span className="attendance-row__inline-status">
                {" "}
                · {attendanceLabel(row.attendance)}
              </span>
            </span>
          </span>
          <span className="attendance-row__compact-status">{row.attendance}</span>
          <AttendanceRsvp rsvp={row.rsvp} deadlinePassed={rsvpDeadlinePassed} />
        </button>
        {canMarkAbsent ? (
          <SwipeHandle
            displayName={row.displayName}
            handleRef={handleRef}
            isOpen={effectiveOpen}
            isSaving={isSaving}
            onToggle={() => {
              onOpenChange(effectiveOpen ? null : row.profileId);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
