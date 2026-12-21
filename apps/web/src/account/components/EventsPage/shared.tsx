import type {
  OrganizationEvent,
  OrganizationEventRequest,
  OrganizationVenue,
} from "@choir/contracts";
import { isRsvpDeadlinePassed, rsvpDeadlineFromDate } from "@choir/domain";
import { DataTable, DropdownMenu, type DataTableColumn } from "@choir/ui";
import { useEffect, useMemo, useRef } from "react";
import {
  displayEventDate,
  displayEventDateBadge,
  displayEventMobileDateTime,
  displayRsvpDeadline,
  displayRsvpDeadlineAt,
} from "./utils";
import type { EventsState } from "./types";

export function EventRsvpDeadlineNotice({
  deadlineDate,
  eventType,
  state,
}: {
  readonly deadlineDate: string | null;
  readonly eventType: OrganizationEventRequest["type"];
  readonly state: EventsState;
}) {
  if (eventType !== "Performance" || state.status !== "ready") return null;
  if (!deadlineDate) {
    return (
      <p className="notice notice--warning form-grid__wide">
        Choose the member RSVP deadline. Responses stay open through 11:59 p.m. Organization time on
        that date.
      </p>
    );
  }
  const draftDeadline = rsvpDeadlineFromDate(deadlineDate, state.timezone);
  if (!draftDeadline) return null;
  const draftDeadlinePassed = isRsvpDeadlinePassed(draftDeadline, new Date());
  return (
    <p
      className={
        draftDeadlinePassed
          ? "notice notice--warning form-grid__wide"
          : "notice notice--info form-grid__wide"
      }
    >
      {draftDeadlinePassed
        ? `${displayRsvpDeadlineAt(draftDeadline.deadlineAt, true, state.timezone)}. Member self-service RSVP is closed from the start; administrators can still record responses.`
        : `${displayRsvpDeadlineAt(draftDeadline.deadlineAt, false, state.timezone)} through 11:59 p.m.`}{" "}
      Members can respond until this deadline.
    </p>
  );
}

function buildEventOverflowItems(
  candidate: OrganizationEvent,
  {
    onArchive,
    onBulkAddRehearsals,
    onCancel,
    onClone,
  }: {
    readonly onArchive: (event: OrganizationEvent) => void;
    readonly onBulkAddRehearsals?: ((event: OrganizationEvent) => void) | undefined;
    readonly onCancel: (event: OrganizationEvent) => void;
    readonly onClone: (event: OrganizationEvent) => void;
  },
) {
  return [
    ...(candidate.type === "Performance" && onBulkAddRehearsals
      ? [
          {
            id: "bulk-rehearsals",
            label: "Bulk add rehearsals",
            onSelect: () => {
              onBulkAddRehearsals(candidate);
            },
          },
        ]
      : []),
    {
      id: "clone",
      label: "Clone",
      onSelect: () => {
        onClone(candidate);
      },
    },
    {
      disabled: candidate.isCanceled,
      id: "cancel",
      label: "Cancel",
      onSelect: () => {
        onCancel(candidate);
      },
    },
    {
      id: "archive",
      label: "Archive",
      onSelect: () => {
        onArchive(candidate);
      },
      tone: "danger" as const,
    },
  ];
}

function mobileEventMetaParts(candidate: OrganizationEvent, timezone: string): string[] {
  const metaParts: string[] = [];
  if (candidate.type === "Performance" && candidate.exemptFromRsvpProcessing) {
    metaParts.push("RSVP exempt");
  } else if (candidate.type === "Performance") {
    const deadline = displayRsvpDeadline(candidate, timezone);
    if (deadline) metaParts.push(deadline);
  }
  if (candidate.type === "Performance" && candidate.exemptFromDonationsProcessing) {
    metaParts.push("Donations exempt");
  }
  return metaParts;
}

function EventSelectionCheckbox({
  candidate,
  checked,
  className,
  onToggle,
  timezone,
}: {
  readonly candidate: OrganizationEvent;
  readonly checked: boolean;
  readonly className?: string | undefined;
  readonly onToggle: (eventId: string, selected: boolean) => void;
  readonly timezone: string;
}) {
  return (
    <input
      aria-label={`Select ${candidate.title} (${displayEventMobileDateTime(candidate.startsAt, timezone)})`}
      checked={checked}
      className={className}
      onChange={(change) => {
        onToggle(candidate.id, change.target.checked);
      }}
      onClick={(click) => {
        click.stopPropagation();
      }}
      type="checkbox"
    />
  );
}

export function EventList({
  canManageSetLists = true,
  events,
  filteredEvents,
  navigate,
  onArchive,
  onBulkAddRehearsals,
  onCancel,
  onClone,
  onEdit,
  onToggleEventSelection,
  onToggleVisibleSelection,
  selectedEventIds,
  timezone,
  venues,
}: {
  readonly canManageSetLists?: boolean | undefined;
  readonly events: readonly OrganizationEvent[];
  readonly filteredEvents: readonly OrganizationEvent[];
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onArchive: (event: OrganizationEvent) => void;
  readonly onBulkAddRehearsals?: ((event: OrganizationEvent) => void) | undefined;
  readonly onCancel: (event: OrganizationEvent) => void;
  readonly onClone: (event: OrganizationEvent) => void;
  readonly onEdit: (event: OrganizationEvent) => void;
  readonly onToggleEventSelection?: ((eventId: string, selected: boolean) => void) | undefined;
  readonly onToggleVisibleSelection?:
    ((eventIds: readonly string[], selected: boolean) => void) | undefined;
  readonly selectedEventIds?: ReadonlySet<string> | undefined;
  readonly timezone: string;
  readonly venues: readonly OrganizationVenue[];
}) {
  const venueMap = useMemo(() => new Map(venues.map((venue) => [venue.id, venue.name])), [venues]);
  const selectionEnabled =
    selectedEventIds !== undefined &&
    onToggleEventSelection !== undefined &&
    onToggleVisibleSelection !== undefined;

  const displayRows = useMemo(() => {
    const source = filteredEvents.length > 0 ? filteredEvents : events.length > 0 ? [] : events;
    return [...source].sort((left, right) => left.startsAt.localeCompare(right.startsAt));
  }, [events, filteredEvents]);

  const selectedVisibleCount = useMemo(() => {
    if (!selectedEventIds) return 0;
    return displayRows.filter((row) => selectedEventIds.has(row.id)).length;
  }, [displayRows, selectedEventIds]);
  const allVisibleSelected = displayRows.length > 0 && selectedVisibleCount === displayRows.length;
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        selectedVisibleCount > 0 && selectedVisibleCount < displayRows.length;
    }
  }, [displayRows.length, selectedVisibleCount]);

  const columns = useMemo<readonly DataTableColumn<OrganizationEvent>[]>(
    () => [
      ...(selectionEnabled
        ? [
            {
              header: "Select",
              headerContent: (
                <input
                  aria-label="Select all visible events"
                  checked={allVisibleSelected}
                  disabled={displayRows.length === 0}
                  onChange={(change) => {
                    onToggleVisibleSelection(
                      displayRows.map((row) => row.id),
                      change.target.checked,
                    );
                  }}
                  onClick={(click) => {
                    click.stopPropagation();
                  }}
                  ref={selectAllRef}
                  type="checkbox"
                />
              ),
              id: "selection",
              mobileLabel: "Select",
              render: (candidate: OrganizationEvent) => (
                <EventSelectionCheckbox
                  candidate={candidate}
                  checked={selectedEventIds.has(candidate.id)}
                  onToggle={onToggleEventSelection}
                  timezone={timezone}
                />
              ),
            } satisfies DataTableColumn<OrganizationEvent>,
          ]
        : []),
      {
        header: "Event",
        id: "event",
        render: (candidate) => (
          <div className="event-list__identity flex items-center gap-sm">
            <div className="min-w-0 flex-1">
              <strong className="wrap-anywhere">{candidate.title}</strong>
              <small className="table-secondary">{candidate.type}</small>
            </div>
            {candidate.isCanceled ? <span className="status-pill shrink-0">Canceled</span> : null}
          </div>
        ),
        sortValue: (candidate) => candidate.title,
      },
      {
        header: "Date",
        id: "date",
        render: (candidate) => (
          <div>
            {displayEventDate(candidate.startsAt, timezone)}
            {candidate.type === "Performance" && candidate.exemptFromRsvpProcessing ? (
              <small className="table-secondary">RSVP processing exempt</small>
            ) : candidate.type === "Performance" && displayRsvpDeadline(candidate, timezone) ? (
              <small className="table-secondary">{displayRsvpDeadline(candidate, timezone)}</small>
            ) : null}
            {candidate.type === "Performance" && candidate.exemptFromDonationsProcessing ? (
              <small className="table-secondary">Donations processing exempt</small>
            ) : null}
          </div>
        ),
        sortValue: (candidate) => new Date(candidate.startsAt).getTime(),
      },
      {
        header: "Venue",
        id: "venue",
        render: (candidate) => {
          const venueName = candidate.venueId ? venueMap.get(candidate.venueId) : undefined;
          return venueName ?? candidate.location;
        },
        sortValue: (candidate) =>
          (candidate.venueId ? venueMap.get(candidate.venueId) : undefined) ?? candidate.location,
      },
      {
        header: "Visibility",
        id: "visibility",
        render: (candidate) => (
          <span className="status-pill">
            {candidate.publishOnWebsite ? "Published" : "Internal"}
          </span>
        ),
        sortValue: (candidate) => (candidate.publishOnWebsite ? "Published" : "Internal"),
      },
      {
        header: "Actions",
        id: "actions",
        mobileLabel: "Manage",
        render: (candidate) => (
          <div className="table-actions">
            <a
              className="text-button"
              href={`/admin/rsvp?eventId=${encodeURIComponent(candidate.id)}`}
            >
              RSVP
            </a>
            {canManageSetLists && candidate.type === "Performance" ? (
              <a
                className="text-button"
                href={`/admin/setlists?eventId=${encodeURIComponent(candidate.id)}`}
                onClick={(event) => {
                  if (
                    navigate &&
                    event.button === 0 &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                    navigate(`/admin/setlists?eventId=${encodeURIComponent(candidate.id)}`);
                  }
                }}
              >
                Set list →
              </a>
            ) : null}
            <button
              className="text-button"
              onClick={() => {
                onEdit(candidate);
              }}
              type="button"
            >
              Edit
            </button>
            <DropdownMenu
              accessibleLabel={`More actions for ${candidate.title}`}
              items={buildEventOverflowItems(candidate, {
                onArchive,
                onBulkAddRehearsals,
                onCancel,
                onClone,
              })}
              trigger={
                <button className="text-button table-actions__overflow" type="button">
                  <span aria-hidden="true">⋮</span>
                </button>
              }
            />
          </div>
        ),
      },
    ],
    [
      allVisibleSelected,
      canManageSetLists,
      displayRows,
      navigate,
      onArchive,
      onBulkAddRehearsals,
      onCancel,
      onClone,
      onEdit,
      onToggleEventSelection,
      onToggleVisibleSelection,
      selectedEventIds,
      selectionEnabled,
      timezone,
      venueMap,
    ],
  );

  return (
    <DataTable
      columns={columns}
      emptyMessage="No events match your search."
      initialSort={{ columnId: "date", direction: "asc" }}
      keySelector={(candidate) => candidate.id}
      onRowClick={onEdit}
      renderMobileCard={(candidate) => {
        const badge = displayEventDateBadge(candidate.startsAt, timezone);
        const venueName =
          (candidate.venueId ? venueMap.get(candidate.venueId) : undefined) ?? candidate.location;
        const metaParts = mobileEventMetaParts(candidate, timezone);
        return (
          <div className="event-mobile-card">
            <div className="event-mobile-card__top">
              {selectionEnabled ? (
                <EventSelectionCheckbox
                  candidate={candidate}
                  checked={selectedEventIds.has(candidate.id)}
                  className="mt-1 shrink-0"
                  onToggle={onToggleEventSelection}
                  timezone={timezone}
                />
              ) : null}
              <div aria-hidden="true" className="event-mobile-card__date-badge">
                <span className="event-mobile-card__date-month">{badge.month}</span>
                <span className="event-mobile-card__date-day">{badge.day}</span>
              </div>
              <div className="event-mobile-card__summary">
                <div className="event-mobile-card__title-row">
                  <div className="event-list__identity flex items-center gap-xs min-w-0 flex-1">
                    <div className="min-w-0 flex-1">
                      <strong className="event-mobile-card__title">{candidate.title}</strong>
                    </div>
                    {candidate.isCanceled ? (
                      <span className="status-pill shrink-0">Canceled</span>
                    ) : null}
                  </div>
                  <DropdownMenu
                    accessibleLabel={`More actions for ${candidate.title}`}
                    items={buildEventOverflowItems(candidate, {
                      onArchive,
                      onBulkAddRehearsals,
                      onCancel,
                      onClone,
                    })}
                    trigger={
                      <button className="mobile-card__overflow" type="button">
                        <span aria-hidden="true">⋮</span>
                      </button>
                    }
                  />
                </div>
                <div className="event-mobile-card__subrow">
                  <span className="event-mobile-card__datetime">
                    {displayEventMobileDateTime(candidate.startsAt, timezone)}
                  </span>
                  <span
                    className={
                      candidate.publishOnWebsite
                        ? "status-pill event-mobile-card__visibility event-mobile-card__visibility--published"
                        : "status-pill event-mobile-card__visibility"
                    }
                  >
                    {candidate.publishOnWebsite ? "Published" : "Internal"}
                  </span>
                </div>
              </div>
            </div>

            <div className="event-mobile-card__meta">
              <p className="event-mobile-card__venue">
                <svg
                  aria-hidden="true"
                  className="event-mobile-card__pin"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
                  <circle cx="12" cy="11" r="2" />
                </svg>
                <span>{venueName}</span>
              </p>
              <div className="event-mobile-card__tags">
                <span className="event-mobile-card__type">{candidate.type}</span>
                {metaParts.length > 0 ? <span>{metaParts.join(" · ")}</span> : null}
              </div>
            </div>

            <div className="event-mobile-card__actions">
              <a
                className="event-mobile-card__action event-mobile-card__action--primary"
                href={`/admin/rsvp?eventId=${encodeURIComponent(candidate.id)}`}
              >
                RSVP
              </a>
              {canManageSetLists && candidate.type === "Performance" ? (
                <a
                  className="event-mobile-card__action event-mobile-card__action--primary"
                  href={`/admin/setlists?eventId=${encodeURIComponent(candidate.id)}`}
                  onClick={(event) => {
                    if (
                      navigate &&
                      event.button === 0 &&
                      !event.metaKey &&
                      !event.ctrlKey &&
                      !event.shiftKey &&
                      !event.altKey
                    ) {
                      event.preventDefault();
                      navigate(`/admin/setlists?eventId=${encodeURIComponent(candidate.id)}`);
                    }
                  }}
                >
                  Set list →
                </a>
              ) : null}
              <button
                className="event-mobile-card__action"
                onClick={() => {
                  onEdit(candidate);
                }}
                type="button"
              >
                Edit
              </button>
            </div>
          </div>
        );
      }}
      rowLabel={(candidate) => `Edit event ${candidate.title}`}
      rows={displayRows}
    />
  );
}
