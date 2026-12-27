import { OrganizationFeatureIcon } from "./organizationFeatures/OrganizationFeatureIcon";
import type { SingerEvent, SingerEventsResponse } from "@choir/contracts";
import { normalizeSetListDuration } from "@choir/domain";
import { Dialog, DialogClose, Sheet } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AuthApiError } from "../api/client";
import { getMemberPracticeLink } from "../api/memberDashboard";
import { getMySchedule, setMyEventRsvp, setMySeriesRsvp } from "../api/singer";
import { queryKeys } from "../api/queryKeys";
import { MemberEventCard, MemberRsvpBadge } from "./MemberEventCard";
import { MemberPerformanceSeriesCard } from "./MemberPerformanceSeriesCard";
import { groupEventsByPerformanceSeries } from "./eventSeriesGrouping";
import { missedRsvpMessage } from "./dashboardFormatters";
import { CalendarSubscription } from "./CalendarSubscription";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";
import { useOrganizationTerminology } from "./organizationTerminologyContext";

type ScheduleState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly status: "missing" }
  | ({ readonly status: "ready" } & SingerEventsResponse);

function displayRsvpDeadline(event: SingerEvent, timezone: string): string | null {
  if (!event.rsvpDeadlineAt || !event.rsvpDeadlineDate) return null;
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: timezone,
  }).format(new Date(event.rsvpDeadlineAt));
  return event.rsvpDeadlinePassed
    ? `RSVP deadline was ${date}.`
    : `RSVP by ${date} through 11:59 p.m.`;
}

function performerCredit(
  item: SingerEvent["setList"][number],
  performerLabelPlural: string,
): string | null {
  const credits = item.performerCredits?.map(({ displayName }) => displayName) ?? [];
  if (!item.isFeaturedNumber && !item.soloSmallGroup) return null;
  if (credits.length === 0) return `Featured ${performerLabelPlural.toLowerCase()} TBA`;
  return `Featured: ${credits.join(", ")}`;
}

function OtherEventProgressLine({
  volunteerCount,
  volunteerGoal,
}: {
  readonly volunteerCount?: number | undefined;
  readonly volunteerGoal?: number | null | undefined;
}) {
  if (!volunteerGoal || volunteerGoal <= 0) return null;
  const count = volunteerCount ?? 0;
  if (count >= volunteerGoal) {
    return (
      <p className="schedule-card__staffing-progress notice notice--success" role="status">
        Minimum reached: {String(count)} {count === 1 ? "helper" : "helpers"} committed
      </p>
    );
  }
  const needed = volunteerGoal - count;
  return (
    <p className="schedule-card__staffing-progress notice notice--info" role="status">
      {String(count)} of {String(volunteerGoal)} helpers committed — {String(needed)} more needed
    </p>
  );
}

function ScheduleVolunteerRsvpButtons({
  busy,
  event,
  onRsvp,
  pendingStatus,
}: {
  readonly busy: boolean;
  readonly event: SingerEvent;
  readonly onRsvp: (event: SingerEvent, rsvp: "No" | "Yes") => void;
  readonly pendingStatus?: "No" | "Yes" | null | undefined;
}) {
  if (!event.rsvpSelfServiceOpen) return null;
  const isHelping = event.resolvedRsvp === "Yes";
  return (
    <div className="schedule-rsvp__buttons">
      {isHelping ? (
        <button
          aria-busy={busy && pendingStatus === "No"}
          className="button button--secondary"
          disabled={busy}
          onClick={() => {
            onRsvp(event, "No");
          }}
          type="button"
        >
          {busy && pendingStatus === "No" ? "Saving…" : "Withdraw"}
        </button>
      ) : (
        <button
          aria-busy={busy && pendingStatus === "Yes"}
          className="button button--primary"
          disabled={busy}
          onClick={() => {
            onRsvp(event, "Yes");
          }}
          type="button"
        >
          {busy && pendingStatus === "Yes" ? "Saving…" : "I can help"}
        </button>
      )}
    </div>
  );
}

function ScheduleStandardRsvpButtons({
  busy,
  event,
  onDeclineRehearsal,
  onRsvp,
  pendingStatus,
}: {
  readonly busy: boolean;
  readonly event: SingerEvent;
  readonly onDeclineRehearsal: (event: SingerEvent) => void;
  readonly onRsvp: (event: SingerEvent, rsvp: "No" | "Yes") => void;
  readonly pendingStatus?: "No" | "Yes" | null | undefined;
}) {
  if (!event.rsvpSelfServiceOpen) {
    if (!event.rsvpEmergencyCancelOpen) return null;
    return (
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
    );
  }

  const isSelectedYes = event.resolvedRsvp === "Yes";
  const isSelectedNo = event.resolvedRsvp === "No";

  return (
    <div className="schedule-rsvp__buttons">
      <button
        aria-busy={busy && pendingStatus === "Yes"}
        className={isSelectedYes ? "button button--primary" : "button button--secondary"}
        disabled={busy}
        onClick={() => {
          onRsvp(event, "Yes");
        }}
        type="button"
      >
        {busy && pendingStatus === "Yes" ? "Saving…" : "Yes"}
      </button>
      <button
        aria-busy={busy && pendingStatus === "No"}
        className={isSelectedNo ? "button button--danger" : "button button--secondary"}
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
        {busy && pendingStatus === "No" ? "Saving…" : "No"}
      </button>
    </div>
  );
}

function ScheduleRsvpButtons(props: {
  readonly busy: boolean;
  readonly event: SingerEvent;
  readonly onDeclineRehearsal: (event: SingerEvent) => void;
  readonly onRsvp: (event: SingerEvent, rsvp: "No" | "Yes") => void;
  readonly pendingStatus?: "No" | "Yes" | null | undefined;
}) {
  const { event } = props;
  if (event.type === "Other") {
    if (event.otherEventRsvpMode === "off") {
      return null;
    }
    if (event.otherEventRsvpMode === "optional" || !event.isInvited) {
      return <ScheduleVolunteerRsvpButtons {...props} />;
    }
  }

  return <ScheduleStandardRsvpButtons {...props} />;
}

function ScheduleEventDeadline({
  event,
  timezone,
}: {
  readonly event: SingerEvent;
  readonly timezone: string;
}) {
  if (event.type !== "Performance") {
    return null;
  }
  if (event.exemptFromRsvpProcessing) {
    return (
      <p className="schedule-card__deadline">
        Optional performance · RSVP is optional and remains open until the event starts.
      </p>
    );
  }
  const deadlineText = missedRsvpMessage(event) ?? displayRsvpDeadline(event, timezone);
  if (!deadlineText) {
    return null;
  }
  return <p className="schedule-card__deadline">{deadlineText}</p>;
}

function ScheduleEventSetList({
  event,
  performerLabelPlural,
}: {
  readonly event: SingerEvent;
  readonly performerLabelPlural: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (event.type !== "Performance" && !event.setList.length) return null;
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="button button--secondary member-event-card__set-list"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      >
        <OrganizationFeatureIcon iconId="music" className="member-event-card__action-icon" />
        Set list
      </button>
      <Sheet
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        restoreFocusRef={trigger}
        title="Set list"
        className="sheet--event-details sheet--schedule-set-list"
        presentation="mobile-fullscreen"
      >
        <h2>Set list</h2>
        <p className="schedule-set-list__event">{event.title}</p>
        {open ? (
          <ScheduleSetListContents event={event} performerLabelPlural={performerLabelPlural} />
        ) : null}
      </Sheet>
    </>
  );
}

function ScheduleSetListContents({
  event,
  performerLabelPlural,
}: {
  readonly event: SingerEvent;
  readonly performerLabelPlural: string;
}) {
  if (!event.setList.length) return <p>No set list is available for this performance yet.</p>;
  const hasScores = event.setList.some((item) => Boolean(item.pieceId && item.scoreAvailable));
  return (
    <div className="schedule-set-list">
      {hasScores ? (
        <div className="schedule-set-list__actions">
          <a
            className="button button--secondary button--small"
            download
            href={`/api/singer/events/${encodeURIComponent(event.id)}/scores/bundle`}
          >
            Download score bundle (ZIP)
          </a>
        </div>
      ) : null}
      <ol>
        {event.setList.map((item, index) => {
          const credit = performerCredit(item, performerLabelPlural);
          const duration = normalizeSetListDuration(item.duration);
          return (
            <li key={item.id ?? `${item.title}-${String(index)}`}>
              <div className="schedule-set-list__item-header">
                <strong>{item.title}</strong>
                {duration ? <span>{duration}</span> : null}
              </div>
              {item.composer ? <span>{item.composer}</span> : null}
              {credit ? <span>{credit}</span> : null}
              {item.pieceId && item.scoreAvailable ? (
                <a
                  className="button button--secondary button--small schedule-set-list__score-link"
                  href={`/api/singer/pieces/${encodeURIComponent(item.pieceId)}/score`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Score (PDF)
                </a>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ScheduleCardBadges({
  event,
  isOtherOff,
  isVolunteerMode,
}: {
  readonly event: SingerEvent;
  readonly isOtherOff: boolean;
  readonly isVolunteerMode: boolean;
}) {
  if (isOtherOff) return null;
  if (!isVolunteerMode) return <MemberRsvpBadge event={event} />;
  if (event.resolvedRsvp === "Yes") {
    return (
      <span className="rsvp-status-badge schedule-card__badge rsvp-status-badge--Yes">
        Committed
      </span>
    );
  }
  return event.rsvpSelfServiceOpen ? null : (
    <span className="rsvp-status-badge schedule-card__badge">RSVP closed</span>
  );
}

function SchedulePracticeButton({ event }: { readonly event: SingerEvent }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    function resetBusy(): void {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setBusy(false);
    }
    window.addEventListener("pageshow", resetBusy);
    window.addEventListener("pagehide", resetBusy);
    window.addEventListener("focus", resetBusy);
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
      window.removeEventListener("pageshow", resetBusy);
      window.removeEventListener("pagehide", resetBusy);
      window.removeEventListener("focus", resetBusy);
    };
  }, []);

  if (event.practice.status !== "available" || !event.practice.sourceEventId) return null;
  async function open() {
    const sourceId = event.practice.sourceEventId;
    if (!sourceId) return;
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setBusy(true);
    setError(false);
    try {
      const href = await getMemberPracticeLink(sourceId);
      window.location.assign(href);
      timeoutRef.current = window.setTimeout(() => {
        setBusy(false);
        timeoutRef.current = null;
      }, 3000);
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="button button--secondary member-event-card__practice"
        aria-label="Open practice player"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void open()}
      >
        <OrganizationFeatureIcon iconId="headphones" className="member-event-card__action-icon" />
        {busy ? "Opening…" : "Practice"}
      </button>
      {error ? <span role="alert">The practice player could not be opened.</span> : null}
    </>
  );
}

function ScheduleEventCard({
  busy,
  event,
  navigate,
  onDeclineRehearsal,
  onRsvp,
  pendingStatus,
  performerLabelPlural,
  timezone,
}: {
  readonly busy: boolean;
  readonly event: SingerEvent;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onDeclineRehearsal: (event: SingerEvent) => void;
  readonly onRsvp: (event: SingerEvent, rsvp: "No" | "Yes") => void;
  readonly pendingStatus?: "No" | "Yes" | null | undefined;
  readonly performerLabelPlural: string;
  readonly timezone: string;
}) {
  const isOther = event.type === "Other";
  const isOtherOff = isOther && event.otherEventRsvpMode === "off";
  const isVolunteerMode =
    isOther &&
    (event.otherEventRsvpMode === "optional" ||
      (event.otherEventRsvpMode === "response_requested" && !event.isInvited));

  return (
    <li className="schedule-card-item" key={event.id}>
      <MemberEventCard
        event={event}
        timezone={timezone}
        navigate={navigate}
        className="schedule-rsvp"
        status={
          <div className="schedule-card__legend-badges">
            {event.inheritedFromParent ? (
              <span className="schedule-card__badge schedule-card__badge--inherited">
                Inherited
              </span>
            ) : null}
            <ScheduleCardBadges
              event={event}
              isOtherOff={isOtherOff}
              isVolunteerMode={isVolunteerMode}
            />
          </div>
        }
        footer={
          <>
            <div className="member-event-card__footer-info">
              <ScheduleEventDeadline event={event} timezone={timezone} />
              {event.type === "Rehearsal" && event.directRsvp === "No" && event.rsvpNote ? (
                <p className="schedule-rsvp__note">
                  <strong>Decline note:</strong> {event.rsvpNote}
                </p>
              ) : null}
              {event.inheritedFromParent && !isOtherOff ? (
                <small className="field-help">
                  This rehearsal follows your RSVP for the linked performance.
                </small>
              ) : null}
            </div>
            <div className="member-event-card__buttons">
              <div className="schedule-event-tools">
                <ScheduleEventSetList event={event} performerLabelPlural={performerLabelPlural} />
                <SchedulePracticeButton event={event} />
              </div>
              <ScheduleRsvpButtons
                busy={busy}
                event={event}
                onDeclineRehearsal={onDeclineRehearsal}
                onRsvp={onRsvp}
                pendingStatus={pendingStatus}
              />
            </div>
          </>
        }
      >
        {isOther ? (
          <OtherEventProgressLine
            volunteerCount={event.volunteerCount}
            volunteerGoal={event.volunteerGoal}
          />
        ) : null}
      </MemberEventCard>
    </li>
  );
}

function DeclineRehearsalDialog({
  actionError,
  busy,
  declineEvent,
  declineNote,
  onChangeDeclineNote,
  onClose,
  onDecline,
}: {
  readonly actionError: string | null;
  readonly busy: boolean;
  readonly declineEvent: SingerEvent | null;
  readonly declineNote: string;
  readonly onChangeDeclineNote: (note: string) => void;
  readonly onClose: () => void;
  readonly onDecline: () => void;
}) {
  const isEmergencyCancel = Boolean(
    declineEvent && !declineEvent.rsvpSelfServiceOpen && declineEvent.rsvpEmergencyCancelOpen,
  );
  return (
    <Dialog
      description={
        isEmergencyCancel
          ? "This will change your RSVP to Not attending and immediately notify Organization managers. Once canceled, only a manager can re-add you."
          : "Please add a note so the Organization knows why you cannot attend."
      }
      onClose={onClose}
      open={declineEvent !== null}
      title={isEmergencyCancel ? "Emergency cancellation" : "Decline rehearsal"}
    >
      <form
        className="form-stack"
        onSubmit={(formEvent) => {
          formEvent.preventDefault();
          onDecline();
        }}
      >
        {actionError ? (
          <p className="notice notice--error" role="alert">
            {actionError}
          </p>
        ) : null}
        {busy ? (
          <p className="notice notice--info" role="status">
            Saving your RSVP…
          </p>
        ) : null}
        <div className="field">
          <label htmlFor="decline-rehearsal-note">
            {isEmergencyCancel ? "Reason for emergency cancellation" : "Note"}
          </label>
          <textarea
            aria-describedby="decline-rehearsal-note-help"
            aria-required="true"
            id="decline-rehearsal-note"
            maxLength={2_000}
            onChange={(event) => {
              onChangeDeclineNote(event.target.value);
            }}
            required
            value={declineNote}
          />
          <small className="field-help" id="decline-rehearsal-note-help">
            {isEmergencyCancel
              ? "Required for emergency cancellations."
              : "Required for rehearsals."}{" "}
            {String(declineNote.length)} of 2,000 characters.
          </small>
        </div>
        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--danger"
            disabled={!declineNote.trim() || busy}
            type="submit"
          >
            {busy
              ? "Saving…"
              : isEmergencyCancel
                ? "Confirm emergency cancellation"
                : "Decline rehearsal"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ScheduleStatusNotice({
  accessStatus,
  enabled,
  mfaRequired,
  scheduleState,
}: {
  readonly accessStatus: "error" | "loading" | "none" | "platform-scoped" | "ready";
  readonly enabled: boolean;
  readonly mfaRequired: boolean;
  readonly scheduleState: ScheduleState;
}) {
  if (mfaRequired) {
    return <OrganizationMfaPrompt message="Verify Organization MFA to view your schedule." />;
  }
  if (accessStatus === "loading") {
    return <p role="status">Loading your member workspace…</p>;
  }
  if (accessStatus === "none") {
    return (
      <p className="empty-state">
        Link this Membership to an Organization Profile to manage personal RSVPs.
      </p>
    );
  }
  if (accessStatus === "error") {
    return (
      <p className="notice notice--error" role="alert">
        Your schedule could not be loaded.
      </p>
    );
  }
  if (accessStatus === "ready" && enabled) {
    if (scheduleState.status === "loading") {
      return <p role="status">Loading your member workspace…</p>;
    }
    if (scheduleState.status === "missing") {
      return (
        <p className="empty-state">
          Link this Membership to an Organization Profile to manage personal RSVPs.
        </p>
      );
    }
    if (scheduleState.status === "error") {
      return (
        <p className="notice notice--error" role="alert">
          Your schedule could not be loaded.
        </p>
      );
    }
  }
  return null;
}

function ScheduleFeedbackNotice({
  feedback,
}: {
  readonly feedback: { readonly message: string; readonly type: "error" | "success" } | null;
}) {
  if (!feedback) return null;
  return (
    <p
      className={feedback.type === "success" ? "notice notice--success" : "notice notice--error"}
      role={feedback.type === "error" ? "alert" : "status"}
    >
      {feedback.message}
    </p>
  );
}

function ScheduleDetailDialog({
  busyEventId,
  detailEvent,
  navigate,
  onChangeRsvp,
  onClose,
  onDeclineRehearsal,
  pendingRsvp,
  performerLabelPlural,
  timezone,
}: {
  readonly busyEventId: string | null;
  readonly detailEvent: SingerEvent | null;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onChangeRsvp: (eventId: string, rsvp: "No" | "Yes") => void;
  readonly onClose: () => void;
  readonly onDeclineRehearsal: (event: SingerEvent) => void;
  readonly pendingRsvp: { readonly eventId: string; readonly status: "No" | "Yes" } | null;
  readonly performerLabelPlural: string;
  readonly timezone: string;
}) {
  if (!detailEvent) return null;
  return (
    <Dialog onClose={onClose} open={true} title={detailEvent.title}>
      <ul className="schedule-list">
        <ScheduleEventCard
          busy={busyEventId === detailEvent.id}
          event={detailEvent}
          navigate={navigate}
          onDeclineRehearsal={onDeclineRehearsal}
          onRsvp={(targetEvent, rsvp) => {
            onChangeRsvp(targetEvent.id, rsvp);
          }}
          pendingStatus={pendingRsvp?.eventId === detailEvent.id ? pendingRsvp.status : null}
          performerLabelPlural={performerLabelPlural}
          timezone={timezone}
        />
      </ul>
    </Dialog>
  );
}

export function MySchedule({
  accessStatus = "ready",
  enabled,
  mfaRequired = false,
  navigate,
  showCalendarFirst = false,
}: {
  readonly accessStatus?: "error" | "loading" | "none" | "platform-scoped" | "ready" | undefined;
  readonly enabled: boolean;
  readonly mfaRequired?: boolean | undefined;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly showCalendarFirst?: boolean;
}) {
  const { performerLabelPlural } = useOrganizationTerminology();
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [pendingRsvp, setPendingRsvp] = useState<{
    eventId: string;
    status: "No" | "Yes";
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const [declineEvent, setDeclineEvent] = useState<SingerEvent | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [detailEvent, setDetailEvent] = useState<SingerEvent | null>(null);
  const [showPastEvents, setShowPastEvents] = useState(false);

  const scheduleQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getMySchedule(signal, showPastEvents),
    queryKey: [...queryKeys.organization.mySchedule, showPastEvents] as const,
  });

  const state: ScheduleState = useMemo(() => {
    if (scheduleQuery.isError) {
      return {
        status:
          scheduleQuery.error instanceof AuthApiError && scheduleQuery.error.status === 404
            ? "missing"
            : "error",
      };
    }
    if (scheduleQuery.data !== undefined) {
      return { ...scheduleQuery.data, status: "ready" };
    }
    return { status: "loading" };
  }, [scheduleQuery.data, scheduleQuery.error, scheduleQuery.isError]);

  const loadSchedule = useCallback(
    async (past = showPastEvents): Promise<void> => {
      if (!enabled) return;
      await queryClient.invalidateQueries({
        queryKey: [...queryKeys.organization.mySchedule, past],
      });
    },
    [enabled, queryClient, showPastEvents],
  );

  useEffect(() => {
    if (!enabled) return;
    function resetBusyAndRefresh(): void {
      setBusyEventId(null);
      void loadSchedule(showPastEvents);
    }
    function handlePageHide(): void {
      setBusyEventId(null);
    }
    window.addEventListener("focus", resetBusyAndRefresh);
    window.addEventListener("pageshow", resetBusyAndRefresh);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("focus", resetBusyAndRefresh);
      window.removeEventListener("pageshow", resetBusyAndRefresh);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [enabled, loadSchedule, showPastEvents]);

  function togglePastEvents(includePast: boolean): void {
    setShowPastEvents(includePast);
  }

  const rsvpMutation = useMutation({
    mutationFn: async ({
      emergencyCancel = false,
      eventId,
      rsvp,
      rsvpNote,
    }: {
      readonly emergencyCancel?: boolean;
      readonly eventId: string;
      readonly rsvp: "No" | "Pending" | "Yes";
      readonly rsvpNote: string;
    }) => {
      if (emergencyCancel) {
        await setMyEventRsvp(eventId, rsvp, rsvpNote, true);
      } else {
        await setMyEventRsvp(eventId, rsvp, rsvpNote);
      }
      await loadSchedule(showPastEvents);
    },
    onError: (error: unknown) => {
      setFeedback({
        type: "error",
        message: error instanceof AuthApiError ? error.message : "Your RSVP could not be updated.",
      });
    },
    onMutate: ({ eventId, rsvp }) => {
      if (rsvp === "Yes" || rsvp === "No") {
        setPendingRsvp({ eventId, status: rsvp });
      }
      setBusyEventId(eventId);
      setFeedback(null);
    },
    onSettled: () => {
      setBusyEventId(null);
      setPendingRsvp(null);
    },
    onSuccess: () => {
      setFeedback({ type: "success", message: "Your RSVP was updated." });
    },
  });

  async function changeRsvp(
    eventId: string,
    rsvp: "No" | "Pending" | "Yes",
    rsvpNote: string,
    emergencyCancel = false,
  ): Promise<boolean> {
    try {
      await rsvpMutation.mutateAsync({ emergencyCancel, eventId, rsvp, rsvpNote });
      return true;
    } catch {
      return false;
    }
  }

  const seriesRsvpMutation = useMutation({
    mutationFn: async ({
      eventIds,
      rsvp,
      seriesId,
    }: {
      readonly eventIds: readonly string[];
      readonly rsvp: "No" | "Yes";
      readonly seriesId: string;
    }) => {
      await setMySeriesRsvp(
        seriesId,
        eventIds.map((eventId) => ({ eventId, rsvp, rsvpNote: "" })),
      );
      await loadSchedule(showPastEvents);
    },
    onError: (error: unknown) => {
      setFeedback({
        message:
          error instanceof AuthApiError ? error.message : "Your series RSVP could not be updated.",
        type: "error",
      });
    },
    onMutate: ({ seriesId }) => {
      setBusyEventId(seriesId);
      setFeedback(null);
    },
    onSettled: () => {
      setBusyEventId(null);
    },
    onSuccess: () => {
      setFeedback({ message: "Your responses for the series were updated.", type: "success" });
    },
  });

  const scheduleItems = useMemo(
    () => (state.status === "ready" ? groupEventsByPerformanceSeries(state.events) : []),
    [state],
  );

  async function handleDeclineRehearsal(): Promise<void> {
    if (!declineEvent || !declineNote.trim()) return;
    setActionError(null);
    const emergencyCancel = Boolean(
      !declineEvent.rsvpSelfServiceOpen && declineEvent.rsvpEmergencyCancelOpen,
    );
    const success = await changeRsvp(declineEvent.id, "No", declineNote, emergencyCancel);
    if (success) {
      setDeclineEvent(null);
      setDeclineNote("");
    } else {
      setActionError("Your RSVP could not be updated. Please try again.");
    }
  }

  return (
    <section className="account-section account-section--my-schedule" aria-label="My schedule">
      {showCalendarFirst ? <CalendarSubscription enabled={enabled} /> : null}
      <div className="my-schedule__controls">
        <label className="checkbox-row" htmlFor="my-schedule-show-past">
          <input
            checked={showPastEvents}
            disabled={!enabled}
            id="my-schedule-show-past"
            onChange={(event) => {
              togglePastEvents(event.target.checked);
            }}
            type="checkbox"
          />
          Show past events
        </label>
      </div>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {pendingRsvp ? "Saving your RSVP…" : ""}
      </div>
      <ScheduleStatusNotice
        accessStatus={accessStatus}
        enabled={enabled}
        mfaRequired={mfaRequired}
        scheduleState={state}
      />
      <ScheduleFeedbackNotice feedback={feedback} />
      {enabled && state.status === "ready" ? (
        state.events.length === 0 ? (
          <p className="empty-state">
            {showPastEvents ? "No upcoming or recent events are available." : "No upcoming events."}
          </p>
        ) : (
          <ul className="schedule-list">
            {scheduleItems.map((item) =>
              item.kind === "series" ? (
                <li key={`series:${item.seriesId}`}>
                  <MemberPerformanceSeriesCard
                    busy={
                      busyEventId === item.seriesId || item.events.some((e) => e.id === busyEventId)
                    }
                    group={item}
                    onBulkRsvp={(seriesId, eventIds, rsvp) => {
                      void seriesRsvpMutation.mutateAsync({ eventIds, rsvp, seriesId });
                    }}
                    onOpenDetails={(targetEvent) => {
                      setDetailEvent(targetEvent);
                    }}
                    onSingleRsvp={(targetEvent, rsvp) => {
                      void changeRsvp(targetEvent.id, rsvp, "");
                    }}
                    timezone={state.timezone}
                  />
                </li>
              ) : (
                <ScheduleEventCard
                  busy={busyEventId === item.event.id}
                  event={item.event}
                  key={item.event.id}
                  navigate={navigate}
                  onDeclineRehearsal={(targetEvent) => {
                    setDeclineEvent(targetEvent);
                    setDeclineNote(targetEvent.rsvpNote || "");
                    setActionError(null);
                  }}
                  onRsvp={(targetEvent, rsvp) => {
                    void changeRsvp(targetEvent.id, rsvp, "");
                  }}
                  pendingStatus={pendingRsvp?.eventId === item.event.id ? pendingRsvp.status : null}
                  performerLabelPlural={performerLabelPlural}
                  timezone={state.timezone}
                />
              ),
            )}
          </ul>
        )
      ) : null}
      {showCalendarFirst ? null : <CalendarSubscription enabled={enabled} />}
      <DeclineRehearsalDialog
        actionError={actionError}
        busy={busyEventId === declineEvent?.id}
        declineEvent={declineEvent}
        declineNote={declineNote}
        onChangeDeclineNote={setDeclineNote}
        onClose={() => {
          setDeclineEvent(null);
          setActionError(null);
        }}
        onDecline={() => {
          void handleDeclineRehearsal();
        }}
      />
      {state.status === "ready" ? (
        <ScheduleDetailDialog
          busyEventId={busyEventId}
          detailEvent={detailEvent}
          navigate={navigate}
          onChangeRsvp={(eventId, rsvp) => {
            void changeRsvp(eventId, rsvp, "");
          }}
          onClose={() => {
            setDetailEvent(null);
          }}
          onDeclineRehearsal={(targetEvent) => {
            setDetailEvent(null);
            setDeclineEvent(targetEvent);
            setDeclineNote(targetEvent.rsvpNote || "");
            setActionError(null);
          }}
          pendingRsvp={pendingRsvp}
          performerLabelPlural={performerLabelPlural}
          timezone={state.timezone}
        />
      ) : null}
    </section>
  );
}
