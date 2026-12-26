import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { UnusualTimeInput } from "../../../../shared/UnusualTimeInput";
import {
  dayOfWeekSchema,
  type DayOfWeek,
  type OrganizationAuditionSettings,
  type OrganizationEvent,
  type OrganizationVenue,
} from "@choir/contracts";
import { timeInputStateValue } from "../utils";
import {
  checkRehearsalScheduleAgainstEvents,
  dayOfWeekForIsoDate,
  formatIsoDateWithWeekday,
  type SuggestedRehearsalPattern,
} from "./rehearsalScheduleCheck";
import { capitalizeDay, formatTime12h } from "./utils";

function RehearsalCalendarCheckRegion({
  canApplySuggestion,
  onApplySuggestedPattern,
  scheduleCheck,
}: {
  readonly canApplySuggestion: boolean;
  readonly onApplySuggestedPattern?: ((pattern: SuggestedRehearsalPattern) => void) | undefined;
  readonly scheduleCheck: ReturnType<typeof checkRehearsalScheduleAgainstEvents>;
}) {
  const suggestedPattern = scheduleCheck.suggestedPattern;
  if (scheduleCheck.findings.length === 0) {
    return (
      <p className="notice notice--success flex items-center gap-2" role="status">
        <CheckCircle2 aria-hidden="true" className="shrink-0" size={18} />
        <span>
          Matches {String(scheduleCheck.matchedEventCount)} rehearsal{" "}
          {scheduleCheck.matchedEventCount === 1 ? "event" : "events"} on the Events calendar.
        </span>
      </p>
    );
  }

  const warningCount = scheduleCheck.findings.filter(
    (finding) => finding.severity === "warning",
  ).length;
  const hasWarnings = warningCount > 0;
  const headingText = hasWarnings
    ? warningCount === 1
      ? "1 mismatch with the Events calendar"
      : `${String(warningCount)} mismatches with the Events calendar`
    : "Events calendar check";

  return (
    <div
      aria-label="Events calendar check"
      className={
        hasWarnings
          ? "notice notice--warning form-stack border-l-4"
          : "notice notice--info form-stack border-l-4"
      }
      role="region"
    >
      <div className="flex items-start gap-2.5">
        {hasWarnings ? (
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[var(--color-accent)]"
            size={20}
          />
        ) : (
          <Info aria-hidden="true" className="mt-0.5 shrink-0" size={20} />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="m-0 font-semibold text-[var(--color-text)]">{headingText}</p>
          {hasWarnings ? (
            <p className="m-0 text-sm text-[var(--color-text-muted)]">
              You can still save these settings, but differences between Auditions and Events can
              confuse prospective members.
            </p>
          ) : null}
        </div>
      </div>

      <ul className="m-0 list-none space-y-2 p-0">
        {scheduleCheck.findings.map((finding) => (
          <li
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-[var(--radius-sm)] bg-[var(--color-surface)]/70 px-3 py-2 text-sm"
            key={finding.id}
            role={finding.severity === "warning" ? "status" : undefined}
          >
            <div className="min-w-0 flex-1">
              <strong className="font-semibold text-[var(--color-text)]">{finding.title}:</strong>{" "}
              <span className="text-[var(--color-text)]">{finding.message}</span>
            </div>
            {finding.actionHref && finding.actionLabel ? (
              <a className="text-button shrink-0" href={finding.actionHref}>
                {finding.actionLabel}
              </a>
            ) : null}
          </li>
        ))}
      </ul>

      {canApplySuggestion && suggestedPattern && onApplySuggestedPattern ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            className="button button--secondary"
            onClick={() => {
              onApplySuggestedPattern(suggestedPattern);
            }}
            type="button"
          >
            Use calendar schedule
          </button>
          <span className="text-sm text-[var(--color-text-muted)]">
            Fills in the start date and regular schedule above from your Events calendar.
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function RegularRehearsalScheduleSection({
  draft,
  events,
  onAddSession,
  onAddVenue,
  onApplySuggestedPattern,
  onRemoveSession,
  onUpdateNotes,
  onUpdateStartDate,
  rehearsalDay,
  rehearsalEnd,
  rehearsalError,
  rehearsalStart,
  rehearsalVenueId,
  setRehearsalDay,
  setRehearsalEnd,
  setRehearsalStart,
  setRehearsalVenueId,
  timezone,
  venues,
}: {
  readonly draft: OrganizationAuditionSettings;
  readonly events: readonly OrganizationEvent[];
  readonly onAddSession: () => void;
  readonly onAddVenue: () => void;
  readonly onApplySuggestedPattern?: (pattern: SuggestedRehearsalPattern) => void;
  readonly onRemoveSession: (index: number) => void;
  readonly onUpdateNotes: (notes: string) => void;
  readonly onUpdateStartDate: (date: string | null) => void;
  readonly rehearsalDay: DayOfWeek;
  readonly rehearsalEnd: string;
  readonly rehearsalError: string | null;
  readonly rehearsalStart: string;
  readonly rehearsalVenueId: string;
  readonly setRehearsalDay: (day: DayOfWeek) => void;
  readonly setRehearsalEnd: (val: string) => void;
  readonly setRehearsalStart: (val: string) => void;
  readonly setRehearsalVenueId: (val: string) => void;
  readonly timezone: string;
  readonly venues: readonly OrganizationVenue[];
}) {
  const venueNamesById = new Map(venues.map(({ id, name }) => [id, name]));
  const startDateWeekdayLabel = draft.startDate ? formatIsoDateWithWeekday(draft.startDate) : null;
  const startDateDay = draft.startDate ? dayOfWeekForIsoDate(draft.startDate) : null;
  const draftDayMismatch =
    startDateDay !== null &&
    draft.rehearsalSchedule.length > 0 &&
    !draft.rehearsalSchedule.some((session) => session.dayOfWeek === startDateDay);
  const scheduleCheck = useMemo(
    () =>
      checkRehearsalScheduleAgainstEvents({
        events,
        rehearsalSchedule: draft.rehearsalSchedule,
        startDate: draft.startDate,
        timezone,
        venues,
      }),
    [draft.rehearsalSchedule, draft.startDate, events, timezone, venues],
  );
  const canApplySuggestion =
    onApplySuggestedPattern !== undefined &&
    scheduleCheck.suggestedPattern !== null &&
    (draft.rehearsalSchedule.length === 0 || scheduleCheck.status === "issues");

  return (
    <fieldset className="surface-card organization-settings-panel form-stack">
      <legend className="sr-only">Regular rehearsal schedule</legend>
      <header className="panel-card-header">
        <h3>Regular rehearsal schedule</h3>
      </header>
      <div className="field">
        <label className="field__label-row" htmlFor="intake-rehearsal-start-date">
          <span>Start Date / First Rehearsal Date</span>{" "}
          <span className="field-help field-help--inline">(Optional)</span>
        </label>
        <input
          aria-describedby="intake-rehearsal-start-date-help"
          id="intake-rehearsal-start-date"
          onChange={(e) => {
            onUpdateStartDate(e.target.value ? e.target.value : null);
          }}
          type="date"
          value={draft.startDate ?? ""}
        />
        <p className="field-help" id="intake-rehearsal-start-date-help">
          Optional date for the group&apos;s first rehearsal or the next open rehearsal.
          {startDateWeekdayLabel ? (
            <>
              {" "}
              <strong>{startDateWeekdayLabel}</strong>
              {draftDayMismatch ? " (does not match the days listed below)." : "."}
            </>
          ) : null}
        </p>
      </div>
      <p className="field-help">
        Set when rehearsals start and end, then choose the official Organization venue where they
        happen.
      </p>
      <div className="form-grid form-grid--compact audition-rehearsal-grid">
        <div className="field">
          <label htmlFor="intake-rehearsal-day">Day of week</label>
          <select
            id="intake-rehearsal-day"
            onChange={(e) => {
              const parsed = dayOfWeekSchema.safeParse(e.target.value);
              if (parsed.success) setRehearsalDay(parsed.data);
            }}
            value={rehearsalDay}
          >
            <option value="monday">Monday</option>
            <option value="tuesday">Tuesday</option>
            <option value="wednesday">Wednesday</option>
            <option value="thursday">Thursday</option>
            <option value="friday">Friday</option>
            <option value="saturday">Saturday</option>
            <option value="sunday">Sunday</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="intake-rehearsal-start">Start time</label>
          <UnusualTimeInput
            id="intake-rehearsal-start"
            onChange={(e) => {
              setRehearsalStart(timeInputStateValue(e.currentTarget));
            }}
            type="time"
            value={rehearsalStart}
          />
        </div>
        <div className="field">
          <label htmlFor="intake-rehearsal-end">End time</label>
          <UnusualTimeInput
            id="intake-rehearsal-end"
            onChange={(e) => {
              setRehearsalEnd(timeInputStateValue(e.currentTarget));
            }}
            type="time"
            value={rehearsalEnd}
          />
        </div>
        <div className="field">
          <label htmlFor="intake-rehearsal-venue">Rehearsal venue</label>
          <select
            aria-describedby="intake-rehearsal-venue-help"
            aria-required="true"
            id="intake-rehearsal-venue"
            onChange={(e) => {
              setRehearsalVenueId(e.target.value);
            }}
            value={rehearsalVenueId}
          >
            <option value="">Choose an Organization venue</option>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name}
                {venue.address ? ` — ${venue.address}` : ""}
              </option>
            ))}
          </select>
          <span className="field-help" id="intake-rehearsal-venue-help">
            Use a venue from the official Organization list.{" "}
            <button className="text-button" onClick={onAddVenue} type="button">
              Add a new venue
            </button>
          </span>
        </div>
      </div>
      {rehearsalError ? (
        <p className="notice notice--error" role="alert">
          {rehearsalError}
        </p>
      ) : null}
      <button className="button button--secondary" onClick={onAddSession} type="button">
        Add regular rehearsal day
      </button>
      {draft.rehearsalSchedule.length > 0 ? (
        <ul className="account-list">
          {draft.rehearsalSchedule.map((session, index) => (
            <li className="flex items-center justify-between gap-2" key={index}>
              <span>
                <strong>Every {capitalizeDay(session.dayOfWeek)}</strong> from{" "}
                {formatTime12h(session.startTime)} to {formatTime12h(session.endTime)}
                {session.venueId
                  ? ` · ${venueNamesById.get(session.venueId) ?? "Selected venue"}`
                  : session.locationName
                    ? ` · ${session.locationName}`
                    : ""}
              </span>
              <button
                className="text-button text-button--danger"
                onClick={() => {
                  onRemoveSession(index);
                }}
                type="button"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notice">No regular rehearsal schedule added yet.</p>
      )}

      <RehearsalCalendarCheckRegion
        canApplySuggestion={canApplySuggestion}
        onApplySuggestedPattern={onApplySuggestedPattern}
        scheduleCheck={scheduleCheck}
      />

      <div className="field">
        <label className="field__label-row" htmlFor="intake-rehearsal-notes">
          <span>Rehearsal &amp; Season Notes</span>{" "}
          <span className="field-help field-help--inline">(optional)</span>
        </label>
        <textarea
          aria-describedby="intake-rehearsal-notes-help"
          id="intake-rehearsal-notes"
          onChange={(e) => {
            onUpdateNotes(e.target.value);
          }}
          placeholder="e.g. Season runs from September through May. We welcome all voice types!"
          rows={3}
          value={draft.rehearsalNotes}
        />
        <p className="field-help" id="intake-rehearsal-notes-help">
          Displayed to prospective members alongside the schedule.
        </p>
      </div>
    </fieldset>
  );
}
