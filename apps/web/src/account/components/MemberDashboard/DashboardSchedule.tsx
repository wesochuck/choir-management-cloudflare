import type { MemberDashboardResponse } from "@choir/contracts";

import { normalizeSetListDuration } from "@choir/domain";
import { Sheet } from "@choir/ui";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { appQueryClient } from "../../../api/queryClient";
import { setMySeriesRsvp } from "../../../api/singer";
import { queryKeys } from "../../../api/queryKeys";
import { MemberConcertHero } from "../MemberConcertHero";
import { AppLink } from "../AuthenticatedShell/navigation";
import { EventTiming, EventVenue, MemberEventCard, MemberRsvpBadge } from "../../MemberEventCard";
import { MemberPerformanceSeriesCard } from "../../MemberPerformanceSeriesCard";
import {
  groupEventsByPerformanceSeries,
  type PerformanceSeriesGroup,
  type ScheduleListItem,
} from "../../eventSeriesGrouping";
import {
  formatEventDateTile,
  formatRsvpDeadline,
  missedRsvpMessage,
} from "../../dashboardFormatters";
import { OrganizationFeatureIcon } from "../../organizationFeatures/OrganizationFeatureIcon";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

type DashboardEvent = MemberDashboardResponse["events"][number];

function DashboardEventHighlights({ event }: { readonly event: DashboardEvent }) {
  return (
    <>
      {event.attendanceWarning?.status === "warning" ? (
        <p className="notice notice--warning" role="status">
          You have missed {String(event.attendanceWarning.missedRehearsals)} of{" "}
          {String(event.attendanceWarning.totalRehearsals)} linked rehearsals for this performance.
        </p>
      ) : null}
      {event.featuredAssignments.length > 0 ? (
        <div className="member-dashboard__featured">
          <strong>Featured assignment</strong>
          <span>{event.featuredAssignments.map(({ title }) => title).join(", ")}</span>
        </div>
      ) : null}
    </>
  );
}

function DashboardEventSetList({
  event,
  navigate,
  featured = false,
}: {
  readonly event: DashboardEvent;
  readonly navigate: (href: string) => void;
  readonly featured?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const preview = featured && event.setList.length > 4;
  const visibleItems = preview && !expanded ? event.setList.slice(0, 4) : event.setList;
  if (event.setList.length === 0) return null;
  const hasScores = event.setList.some((item) => Boolean(item.pieceId && item.scoreAvailable));
  const source = event.practice.status === "available" ? event.practice.sourceEventId : null;
  const items = (
    <>
      <ul>
        {visibleItems.map((item, index) => (
          <li key={`${item.title}-${String(index)}`}>
            {item.type === "song" && source && item.pieceId ? (
              <AppLink
                onNavigate={navigate}
                ariaLabel={`Practice ${item.title}`}
                href={`/practice?eventId=${encodeURIComponent(source)}&pieceId=${encodeURIComponent(item.pieceId)}`}
              >
                <span aria-hidden="true">▷ </span>
                {item.title}
              </AppLink>
            ) : (
              <span>{item.title}</span>
            )}
            <span>{normalizeSetListDuration(item.duration)}</span>
            {item.pieceId && item.scoreAvailable ? (
              <a
                className="member-dashboard__score-link"
                href={`/api/singer/pieces/${encodeURIComponent(item.pieceId)}/score`}
                rel="noreferrer"
                target="_blank"
              >
                Score (PDF)
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      {preview ? (
        <button
          type="button"
          className="button button--secondary button--small"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded ? "Show fewer" : `Show all ${String(event.setList.length)} items`}
        </button>
      ) : null}
      {hasScores ? (
        <div className="member-dashboard__set-list-actions">
          <a
            className="button button--secondary button--small"
            download
            href={`/api/singer/events/${encodeURIComponent(event.id)}/scores/bundle`}
          >
            Download all scores (ZIP)
          </a>
        </div>
      ) : null}
    </>
  );
  return featured ? (
    <section className="member-dashboard__set-list">
      <h2>Set list</h2>
      {items}
    </section>
  ) : (
    <details className="member-dashboard__set-list">
      <summary>View set list ({String(event.setList.length)} items)</summary>
      {items}
    </details>
  );
}

function DashboardEventPracticeStrip({
  busy,
  event,
  onOpenPractice,
  userVoicePart,
}: {
  readonly busy: boolean;
  readonly event: DashboardEvent;
  readonly onOpenPractice: (event: DashboardEvent) => void;
  readonly userVoicePart?: string | null | undefined;
}) {
  const trimmedPart = userVoicePart?.trim();
  const { partLabel } = useOrganizationTerminology();
  return (
    <button
      aria-label="Open practice player"
      aria-busy={busy}
      className="button button--secondary member-event-card__practice"
      disabled={busy}
      title={`${String(event.practice.trackCount)} tracks available${trimmedPart ? ` · Your ${partLabel.toLowerCase()}: ${trimmedPart}` : ""}`}
      onClick={() => {
        onOpenPractice(event);
      }}
      type="button"
    >
      <OrganizationFeatureIcon iconId="headphones" className="member-event-card__action-icon" />
      {busy ? "Opening…" : "Practice"}
    </button>
  );
}

function DashboardEventActions({
  event,
  busyEventId,
  onDeclineRehearsal,
  onRsvp,
}: {
  readonly event: DashboardEvent;
  readonly busyEventId: string | null;
  readonly onDeclineRehearsal: (event: DashboardEvent) => void;
  readonly onRsvp: (event: DashboardEvent, rsvp: "No" | "Yes") => void;
}) {
  if (event.type === "Other" && event.otherEventRsvpMode === "off") {
    return null;
  }
  const busy = busyEventId === event.id;
  if (!event.rsvpSelfServiceOpen) {
    return (
      <div className="member-dashboard__event-actions">
        <div
          className="member-dashboard__rsvp-actions member-dashboard__rsvp-actions--closed"
          aria-label={`${event.title} RSVP`}
        >
          <MemberRsvpBadge event={event} />
          {event.rsvpEmergencyCancelOpen === true ? (
            <button
              className="button button--secondary schedule-rsvp__emergency-button"
              disabled={busy}
              onClick={() => {
                onDeclineRehearsal(event);
              }}
              type="button"
            >
              Emergency cancellation
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="member-dashboard__event-actions">
      <div className="member-dashboard__rsvp-actions" aria-label={`${event.title} RSVP`}>
        <button
          className={
            event.resolvedRsvp === "Yes" ? "button button--primary" : "button button--secondary"
          }
          aria-busy={busy}
          disabled={busy}
          onClick={() => {
            onRsvp(event, "Yes");
          }}
          type="button"
        >
          {busy ? "Updating…" : "Attend"}
        </button>
        <button
          className={
            event.resolvedRsvp === "No" ? "button button--danger" : "button button--secondary"
          }
          aria-busy={busy}
          disabled={busy}
          onClick={() => {
            if (event.type === "Rehearsal") {
              onDeclineRehearsal(event);
            } else {
              onRsvp(event, "No");
            }
          }}
          type="button"
        >
          {busy ? "Updating…" : "Decline"}
        </button>
      </div>
    </div>
  );
}

function DashboardEventFooter({ event }: { readonly event: DashboardEvent }) {
  if (event.type === "Other" && event.otherEventRsvpMode === "off") {
    return null;
  }
  if (event.inheritedFromParent) {
    return (
      <small className="field-help">
        This rehearsal follows your RSVP for the linked performance.
      </small>
    );
  }
  if (!event.rsvpSelfServiceOpen) {
    return (
      <small className="field-help">
        {missedRsvpMessage(event) ?? "RSVP changes are closed for this event."}
      </small>
    );
  }
  return null;
}

interface EventControls {
  readonly busyEventId: string | null;
  readonly navigate: (href: string) => void;
  readonly onDeclineRehearsal: (event: DashboardEvent) => void;
  readonly onOpenPractice: (event: DashboardEvent) => void;
  readonly onRsvp: (event: DashboardEvent, rsvp: "No" | "Yes") => void;
}

function EventResponse({
  event,
  controls,
}: {
  readonly event: DashboardEvent;
  readonly controls: EventControls;
}) {
  if (event.type === "Other" && event.otherEventRsvpMode === "off") return null;
  const deadline = event.rsvpSelfServiceOpen && formatRsvpDeadline(event.rsvpDeadlineDate);
  return (
    <>
      <div className="member-event-card__footer-info">
        {event.rsvpSelfServiceOpen ? <MemberRsvpBadge event={event} /> : null}
        {deadline ? <span>RSVP by {deadline}</span> : null}
        {event.type === "Rehearsal" && event.directRsvp === "No" && event.rsvpNote ? (
          <p className="schedule-rsvp__note">
            <strong>Decline note:</strong> {event.rsvpNote}
          </p>
        ) : null}
        <DashboardEventFooter event={event} />
      </div>
      <DashboardEventActions event={event} {...controls} />
    </>
  );
}

function selectFeaturedPerformance(groupedItems: readonly ScheduleListItem[]) {
  const nextPerformanceItem = groupedItems.find(
    (item) => item.kind === "series" || item.event.type === "Performance",
  );
  return {
    concert: nextPerformanceItem?.kind === "event" ? nextPerformanceItem.event : undefined,
    featuredSeries: nextPerformanceItem?.kind === "series" ? nextPerformanceItem : undefined,
    hasFeaturedPerformance: nextPerformanceItem !== undefined,
    upcoming: groupedItems.filter((item) => item !== nextPerformanceItem),
  };
}

export function DashboardSchedule({
  dashboard,
  children,
  ...controls
}: EventControls & {
  readonly dashboard: MemberDashboardResponse;
  readonly children: ReactNode;
}) {
  const { timezone, events } = dashboard;
  const { busyEventId, navigate, onOpenPractice } = controls;
  const [busySeriesId, setBusySeriesId] = useState<string | null>(null);
  const { concert, featuredSeries, hasFeaturedPerformance, upcoming } = useMemo(
    () => selectFeaturedPerformance(groupEventsByPerformanceSeries(events)),
    [events],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = events.find((event) => event.id === selectedId);
  const trigger = useRef<HTMLButtonElement>(null);

  async function handleBulkSeriesRsvp(
    seriesId: string,
    eventIds: readonly string[],
    rsvp: "No" | "Yes",
  ) {
    setBusySeriesId(seriesId);
    try {
      await setMySeriesRsvp(
        seriesId,
        eventIds.map((eventId) => ({ eventId, rsvp, rsvpNote: "" })),
      );
      await appQueryClient.invalidateQueries({ queryKey: queryKeys.organization.dashboardSummary });
      await appQueryClient.invalidateQueries({ queryKey: queryKeys.organization.mySchedule });
    } finally {
      setBusySeriesId(null);
    }
  }
  const detailsButton = (event: DashboardEvent) => (
    <button
      type="button"
      className="button button--secondary"
      aria-haspopup="dialog"
      onClick={(e) => {
        trigger.current = e.currentTarget;
        setSelectedId(event.id);
      }}
    >
      View details
    </button>
  );
  const renderSeriesCard = (group: PerformanceSeriesGroup) => (
    <MemberPerformanceSeriesCard
      busy={
        busySeriesId === group.seriesId || group.events.some((event) => event.id === busyEventId)
      }
      group={group}
      key={`series:${group.seriesId}`}
      onBulkRsvp={(seriesId, eventIds, rsvp) => {
        void handleBulkSeriesRsvp(seriesId, eventIds, rsvp);
      }}
      onOpenDetails={(event) => {
        setSelectedId(event.id);
      }}
      onSingleRsvp={(event, rsvp) => {
        controls.onRsvp(event, rsvp);
      }}
      timezone={timezone}
    />
  );
  return (
    <>
      {concert ? (
        <MemberConcertHero
          concert={concert}
          busyEventId={busyEventId}
          onOpenPractice={onOpenPractice}
          timezone={timezone}
          details={detailsButton(concert)}
        >
          <DashboardEventHighlights event={concert} />
          <EventResponse event={concert} controls={controls} />
        </MemberConcertHero>
      ) : featuredSeries ? (
        <div className="mb-[var(--spacing-md)]">{renderSeriesCard(featuredSeries)}</div>
      ) : null}
      <div className="member-dashboard__layout">
        <div className="member-dashboard__events">
          {concert ? (
            <DashboardEventSetList key={concert.id} event={concert} navigate={navigate} featured />
          ) : null}
          {upcoming.length || !hasFeaturedPerformance ? (
            <section>
              <h2>Upcoming events</h2>
              {!upcoming.length ? <p className="empty-state">No upcoming events.</p> : null}
              <div className="member-dashboard__event-list">
                {upcoming.map((item) =>
                  item.kind === "series" ? (
                    renderSeriesCard(item)
                  ) : (
                    <MemberEventCard
                      key={item.event.id}
                      compact
                      event={item.event}
                      timezone={timezone}
                      navigate={navigate}
                      status={
                        item.event === events[0] ? (
                          <span className="member-dashboard__next-badge">Next up</span>
                        ) : null
                      }
                      footer={
                        <>
                          <div className="member-event-card__buttons">
                            {detailsButton(item.event)}
                            {item.event.practice.status === "available" &&
                            item.event.practice.sourceEventId ? (
                              <DashboardEventPracticeStrip
                                busy={busyEventId === item.event.id}
                                event={item.event}
                                onOpenPractice={onOpenPractice}
                                userVoicePart={dashboard.profile?.voicePart}
                              />
                            ) : null}
                          </div>
                          <EventResponse event={item.event} controls={controls} />
                        </>
                      }
                    >
                      <DashboardEventHighlights event={item.event} />
                      <DashboardEventSetList event={item.event} navigate={navigate} />
                    </MemberEventCard>
                  ),
                )}
              </div>
            </section>
          ) : null}
          {events.length ? (
            <AppLink href="/schedule" onNavigate={navigate}>
              View full schedule →
            </AppLink>
          ) : null}
        </div>
        {children}
      </div>
      <Sheet
        open={Boolean(selected)}
        title="Event details"
        presentation="mobile-fullscreen"
        className="sheet--event-details"
        restoreFocusRef={trigger}
        onClose={() => {
          setSelectedId(null);
        }}
      >
        {selected ? (
          <>
            <h2>{selected.title}</h2>
            <time dateTime={selected.startsAt}>
              {formatEventDateTile(selected.startsAt, timezone).fullLabel}
            </time>
            <EventTiming event={selected} timezone={timezone} />
            <EventVenue event={selected} />
            {selected.details ? (
              <section>
                <h3>Notes &amp; attire</h3>
                <p>{selected.details}</p>
              </section>
            ) : null}
            <DashboardEventHighlights event={selected} />
            {selected.type === "Performance" && selected.seating.status === "available" ? (
              <AppLink href={`/seating/${selected.id}`} onNavigate={navigate}>
                View assigned seat
              </AppLink>
            ) : null}
            <EventResponse
              event={selected}
              controls={{
                ...controls,
                onDeclineRehearsal: (event) => {
                  setSelectedId(null);
                  controls.onDeclineRehearsal(event);
                },
                onRsvp: (event, rsvp) => {
                  setSelectedId(null);
                  controls.onRsvp(event, rsvp);
                },
              }}
            />
          </>
        ) : null}
      </Sheet>
    </>
  );
}
