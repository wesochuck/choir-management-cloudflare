import type { MemberDashboardResponse } from "@choir/contracts";

import { MemberEventCard } from "../../MemberEventCard";
import { formatRsvpDeadline } from "../../dashboardFormatters";
import { OrganizationFeatureIcon } from "../../organizationFeatures/OrganizationFeatureIcon";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

type DashboardEvent = MemberDashboardResponse["events"][number];

function rsvpLabel(value: DashboardEvent["resolvedRsvp"]): string {
  if (value === "Yes") return "Attending";
  if (value === "No") return "Declined";
  return "Needs response";
}

function closedRsvpBadgeLabel(value: DashboardEvent["resolvedRsvp"]): string {
  if (value === "Yes") return "RSVP: Attending (closed)";
  if (value === "No") return "RSVP: Declined (closed)";
  return "RSVP: Pending (closed)";
}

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

function DashboardEventSetList({ event }: { readonly event: DashboardEvent }) {
  if (event.setList.length === 0) return null;
  const hasScores = event.setList.some((item) => Boolean(item.pieceId && item.scoreAvailable));
  return (
    <details className="member-dashboard__set-list">
      <summary>View set list ({String(event.setList.length)} items)</summary>
      <ul>
        {event.setList.map((item, index) => (
          <li key={`${item.title}-${String(index)}`}>
            <span>{item.title}</span>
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
          <span className={`rsvp-status-badge rsvp-status-badge--${event.resolvedRsvp}`}>
            {closedRsvpBadgeLabel(event.resolvedRsvp)}
          </span>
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
    return <small className="field-help">RSVP changes are closed for this event.</small>;
  }
  return null;
}

function DashboardEventCard({
  busyEventId,
  event,
  isNextUp = false,
  navigate,
  onDeclineRehearsal,
  onOpenPractice,
  onRsvp,
  timezone,
  userVoicePart,
}: {
  readonly busyEventId: string | null;
  readonly event: DashboardEvent;
  readonly isNextUp?: boolean;
  readonly navigate: (href: string) => void;
  readonly onDeclineRehearsal: (event: DashboardEvent) => void;
  readonly onOpenPractice: (event: DashboardEvent) => void;
  readonly onRsvp: (event: DashboardEvent, rsvp: "No" | "Yes") => void;
  readonly timezone: string;
  readonly userVoicePart?: string | null | undefined;
}) {
  const rsvpDeadlineFormatted = formatRsvpDeadline(event.rsvpDeadlineDate);
  return (
    <MemberEventCard
      event={event}
      timezone={timezone}
      navigate={navigate}
      status={
        <>
          {isNextUp ? <span className="member-dashboard__next-badge">Next up</span> : null}
          {event.type === "Other" && event.otherEventRsvpMode === "off" ? null : (
            <span className={`rsvp-status-badge rsvp-status-badge--${event.resolvedRsvp}`}>
              {rsvpLabel(event.resolvedRsvp)}
            </span>
          )}
        </>
      }
      footer={
        <>
          <div className="member-event-card__footer-info">
            {rsvpDeadlineFormatted ? <span>RSVP by {rsvpDeadlineFormatted}</span> : null}
            {event.type === "Rehearsal" && event.directRsvp === "No" && event.rsvpNote ? (
              <p className="schedule-rsvp__note">
                <strong>Decline note:</strong> {event.rsvpNote}
              </p>
            ) : null}
            <DashboardEventFooter event={event} />
          </div>
          <div className="member-event-card__buttons">
            {event.practice.status === "available" && event.practice.sourceEventId ? (
              <DashboardEventPracticeStrip
                busy={busyEventId === event.id}
                event={event}
                onOpenPractice={onOpenPractice}
                userVoicePart={userVoicePart}
              />
            ) : null}
            <DashboardEventActions
              busyEventId={busyEventId}
              event={event}
              onDeclineRehearsal={onDeclineRehearsal}
              onRsvp={onRsvp}
            />
          </div>
        </>
      }
    >
      <DashboardEventHighlights event={event} />
      <DashboardEventSetList event={event} />
    </MemberEventCard>
  );
}

export function DashboardSchedule({
  busyEventId,
  dashboard,
  navigate,
  onDeclineRehearsal,
  onOpenPractice,
  onRsvp,
}: {
  readonly busyEventId: string | null;
  readonly dashboard: MemberDashboardResponse;
  readonly navigate: (href: string) => void;
  readonly onDeclineRehearsal: (event: DashboardEvent) => void;
  readonly onOpenPractice: (event: DashboardEvent) => void;
  readonly onRsvp: (event: DashboardEvent, rsvp: "No" | "Yes") => void;
}) {
  const nextEvent = dashboard.events[0] ?? null;
  const remainingEvents = dashboard.events.slice(1);
  const userVoicePart = dashboard.profile?.voicePart ?? null;
  return (
    <fieldset className="member-dashboard__events">
      <legend className="member-dashboard__section-legend">Upcoming events</legend>
      {dashboard.events.length === 0 ? (
        <p className="empty-state">No upcoming events.</p>
      ) : (
        <div className="member-dashboard__event-list">
          {nextEvent ? (
            <DashboardEventCard
              busyEventId={busyEventId}
              event={nextEvent}
              isNextUp
              navigate={navigate}
              onDeclineRehearsal={onDeclineRehearsal}
              onOpenPractice={onOpenPractice}
              onRsvp={onRsvp}
              timezone={dashboard.timezone}
              userVoicePart={userVoicePart}
            />
          ) : null}
          {remainingEvents.map((event) => (
            <DashboardEventCard
              busyEventId={busyEventId}
              event={event}
              key={event.id}
              navigate={navigate}
              onDeclineRehearsal={onDeclineRehearsal}
              onOpenPractice={onOpenPractice}
              onRsvp={onRsvp}
              timezone={dashboard.timezone}
              userVoicePart={userVoicePart}
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}
