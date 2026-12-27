import type { SingerEvent } from "@choir/contracts";

import { getEventVenueDetails } from "../shared/venueDetails";
import { formatSeriesAggregateLabel, type PerformanceSeriesGroup } from "./eventSeriesGrouping";

interface MemberPerformanceSeriesCardProps {
  readonly busy: boolean;
  readonly group: PerformanceSeriesGroup;
  readonly onBulkRsvp: (seriesId: string, eventIds: readonly string[], rsvp: "No" | "Yes") => void;
  readonly onOpenDetails: (event: SingerEvent) => void;
  readonly onSingleRsvp: (event: SingerEvent, rsvp: "No" | "Yes") => void;
  readonly timezone: string;
}

function formatEventStartDate(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    weekday: "short",
  }).format(new Date(iso));
}

function formatEventStartTime(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  }).format(new Date(iso));
}

function formatCallTime(callTime: string): string {
  const trimmed = callTime.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match?.[1] || !match[2]) return trimmed;
  const hours = Number.parseInt(match[1], 10);
  const minutes = match[2];
  const hour12 = hours % 12 || 12;
  const amPm = hours >= 12 ? "PM" : "AM";
  return `${String(hour12)}:${minutes} ${amPm}`;
}

function StatusDot({ tone }: { readonly tone: "danger" | "success" | "warning" }) {
  const color =
    tone === "success"
      ? "var(--color-success)"
      : tone === "danger"
        ? "var(--color-danger)"
        : "var(--color-warning)";
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  );
}

export function MemberPerformanceSeriesCard({
  busy,
  group,
  onBulkRsvp,
  onOpenDetails,
  onSingleRsvp,
  timezone,
}: MemberPerformanceSeriesCardProps) {
  const totalCount = group.events.length;
  const openCount = group.openEventIds.length;
  const allOpen = openCount === totalCount;
  const allAttending = group.yesCount === totalCount;
  const allDeclined = group.noCount === totalCount;
  const attendLabel = allAttending
    ? `✓ Attending all ${String(totalCount)}`
    : allOpen
      ? `Attend all ${String(totalCount)}`
      : `Attend remaining ${String(openCount)}`;
  const declineLabel = allDeclined
    ? "✓ Declined all"
    : allOpen
      ? "Decline all"
      : `Decline remaining ${String(openCount)}`;

  const firstEvent = group.events[0];
  const lastEvent = group.events[group.events.length - 1];
  const dateRange =
    firstEvent && lastEvent
      ? `${formatEventStartDate(firstEvent.startsAt, timezone)} – ${formatEventStartDate(lastEvent.startsAt, timezone)}`
      : "";

  const sharedVenueDetails =
    group.sharedVenueName !== null && firstEvent ? getEventVenueDetails(firstEvent) : null;

  const sharedDeadlineLabel =
    group.sharedRsvpDeadlineAt && group.sharedRsvpDeadlineDate
      ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: timezone }).format(
          new Date(group.sharedRsvpDeadlineAt),
        )
      : null;

  const aggregateTone = allAttending ? "success" : allDeclined ? "danger" : "warning";

  return (
    <article
      aria-label={`${group.seriesName} performance series`}
      className="panel flex flex-col rounded-xl border border-border bg-surface overflow-hidden p-0"
    >
      {/* Shared Header matching sequential-rsvp-mockup.html */}
      <div className="flex flex-col gap-3 p-4 border-b border-border sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-base font-bold tracking-tight text-foreground">
              {group.seriesName}
            </h3>
            <span className="pill pill--neutral">{String(totalCount)} performances</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <svg
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <rect height="18" rx="2" width="18" x="3" y="4" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              <span>{dateRange}</span>
            </span>
            {group.sharedDurationMinutes ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{String(group.sharedDurationMinutes)} minutes each</span>
              </>
            ) : null}
          </div>

          {group.sharedVenueName ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  viewBox="0 0 24 24"
                >
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                <span>{group.sharedVenueName}</span>
              </span>
              {sharedVenueDetails?.googleMapsUrl ? (
                <a
                  aria-label={`Get directions to ${group.sharedVenueName} (opens in a new tab)`}
                  className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                  href={sharedVenueDetails.googleMapsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  Get directions ↗
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Aggregate Status & Bulk Actions */}
        <div className="flex flex-col gap-2 shrink-0 sm:items-end">
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <span
              className={`pill inline-flex items-center gap-1.5 ${
                aggregateTone === "success"
                  ? "pill--success"
                  : aggregateTone === "danger"
                    ? "pill--danger"
                    : "pill--warning"
              }`}
            >
              <StatusDot tone={aggregateTone} />
              <span>{formatSeriesAggregateLabel(group)}</span>
            </span>
            {sharedDeadlineLabel ? (
              <span className="text-xs text-muted">
                {group.sharedRsvpDeadlinePassed
                  ? `Closed ${sharedDeadlineLabel}`
                  : `RSVP by ${sharedDeadlineLabel}`}
              </span>
            ) : null}
          </div>

          {openCount > 0 ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                aria-pressed={allAttending}
                className={`button button--control-height flex-1 sm:flex-none ${
                  allAttending ? "button--primary" : "button--primary"
                }`}
                disabled={busy}
                onClick={() => {
                  onBulkRsvp(group.seriesId, group.openEventIds, "Yes");
                }}
                style={
                  allAttending
                    ? {
                        backgroundColor: "var(--color-success)",
                        borderColor: "var(--color-success)",
                      }
                    : undefined
                }
                type="button"
              >
                {attendLabel}
              </button>
              <button
                aria-pressed={allDeclined}
                className={`button button--control-height flex-1 sm:flex-none ${
                  allDeclined ? "button--danger" : "button--secondary"
                }`}
                disabled={busy}
                onClick={() => {
                  onBulkRsvp(group.seriesId, group.openEventIds, "No");
                }}
                type="button"
              >
                {declineLabel}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Night-by-Night List */}
      <div className="flex flex-col divide-y divide-border">
        {group.events.map((event) => {
          const venueInline =
            group.sharedVenueName === null ? event.venueName || event.location : null;
          const deadlineInline =
            group.sharedRsvpDeadlineDate === null && event.rsvpDeadlineAt
              ? new Intl.DateTimeFormat(undefined, {
                  dateStyle: "medium",
                  timeZone: timezone,
                }).format(new Date(event.rsvpDeadlineAt))
              : null;
          const rowTone =
            event.resolvedRsvp === "Yes"
              ? "success"
              : event.resolvedRsvp === "No"
                ? "danger"
                : "warning";
          const rowStatusLabel =
            event.resolvedRsvp === "Yes"
              ? "Attending"
              : event.resolvedRsvp === "No"
                ? "Declined"
                : "Pending";
          return (
            <div
              className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between bg-surface"
              key={event.id}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <span className="text-sm font-semibold text-foreground sm:w-28 shrink-0">
                  {formatEventStartDate(event.startsAt, timezone)}
                </span>
                {event.callTime ? (
                  <span className="text-xs font-semibold" style={{ color: "var(--color-warning)" }}>
                    Arrive {formatCallTime(event.callTime)}
                  </span>
                ) : null}
                <span className="text-xs font-medium text-foreground">
                  Starts {formatEventStartTime(event.startsAt, timezone)}
                </span>
                {venueInline ? <span className="text-xs text-muted">{venueInline}</span> : null}
                {deadlineInline ? (
                  <span className="text-xs text-muted">RSVP by {deadlineInline}</span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 sm:justify-end">
                <span
                  className={`pill inline-flex items-center gap-1.5 ${
                    rowTone === "success"
                      ? "pill--success"
                      : rowTone === "danger"
                        ? "pill--danger"
                        : "pill--warning"
                  }`}
                >
                  <StatusDot tone={rowTone} />
                  <span>{rowStatusLabel}</span>
                </span>
                {event.rsvpSelfServiceOpen ? (
                  <div
                    aria-label={`RSVP for ${formatEventStartDate(event.startsAt, timezone)}`}
                    className="inline-flex items-center gap-1"
                    role="group"
                  >
                    <button
                      aria-pressed={event.resolvedRsvp === "Yes"}
                      className={`button button--control-height ${
                        event.resolvedRsvp === "Yes" ? "button--primary" : "button--secondary"
                      }`}
                      disabled={busy}
                      onClick={() => {
                        onSingleRsvp(event, "Yes");
                      }}
                      type="button"
                    >
                      Attend
                    </button>
                    <button
                      aria-pressed={event.resolvedRsvp === "No"}
                      className={`button button--control-height ${
                        event.resolvedRsvp === "No" ? "button--danger" : "button--secondary"
                      }`}
                      disabled={busy}
                      onClick={() => {
                        onSingleRsvp(event, "No");
                      }}
                      type="button"
                    >
                      Decline
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-muted">RSVP closed</span>
                )}
                <button
                  className="px-2 py-1 rounded-md text-xs font-medium text-primary hover:underline"
                  onClick={() => {
                    onOpenDetails(event);
                  }}
                  type="button"
                >
                  Details
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
}
