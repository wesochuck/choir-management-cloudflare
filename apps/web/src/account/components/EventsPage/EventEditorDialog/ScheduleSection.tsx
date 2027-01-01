import { UnusualTimeInput } from "../../../../shared/UnusualTimeInput";
import type { OrganizationEventRequest, OrganizationVenue } from "@choir/contracts";
import { formatTimezoneName } from "@choir/domain";
import { TabsContent } from "@choir/ui";
import type { Dispatch, SetStateAction } from "react";

import { optionalInteger } from "../utils";
import type { EventsState } from "../types";
import { callTimeError, doorsOpenTimeError, type SectionErrors } from "../eventSections";

function VenueTbdHelper({
  busy,
  existingTbd,
  handleEnsureTbd,
  hasVenue,
  tbdBusy,
  tbdError,
  tbdInfo,
}: {
  readonly busy: boolean;
  readonly existingTbd: OrganizationVenue | null;
  readonly handleEnsureTbd: () => Promise<void>;
  readonly hasVenue: boolean;
  readonly tbdBusy: boolean;
  readonly tbdError: string | null;
  readonly tbdInfo: { readonly isTbd: boolean };
}) {
  if (hasVenue) {
    if (tbdInfo.isTbd) {
      return (
        <p className="notice notice--info" id="venue-tbd-notice" role="status">
          <strong>Venue to be confirmed:</strong> replace TBD on this event when its location is
          known. This reminder does not block saving.
        </p>
      );
    }
    return null;
  }

  return (
    <>
      <div className="event-editor-tbd" id="venue-tbd-helper">
        <div className="event-editor-tbd__text">
          <strong>Location not yet confirmed?</strong>
          <p>
            Select an existing TBD venue, or create a shared TBD venue with no address. Later,
            change this event&apos;s venue; do not rename the shared TBD record.
          </p>
        </div>
        <button
          className="button button--secondary"
          disabled={tbdBusy || busy}
          onClick={() => {
            void handleEnsureTbd();
          }}
          type="button"
        >
          {tbdBusy ? "Working…" : "Create or select TBD"}
        </button>
      </div>
      {existingTbd ? (
        <p className="field-help">
          Prefer to pick manually? Choose “{existingTbd.name}” in the venue list.
        </p>
      ) : null}
      {tbdError ? (
        <p className="notice notice--error" role="alert">
          {tbdError}
        </p>
      ) : null}
    </>
  );
}

function ScheduleTimingFields({
  invalidCallTime,
  invalidDoorsOpenTime,
  event,
  eventStart,
  setEvent,
  setEventStart,
  showErrorBadges,
  showPastEventNotice,
  startError,
}: {
  readonly invalidCallTime: boolean;
  readonly invalidDoorsOpenTime: boolean;
  readonly event: OrganizationEventRequest;
  readonly eventStart: string;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly setEventStart: (value: string) => void;
  readonly showErrorBadges: boolean;
  readonly showPastEventNotice: boolean;
  readonly startError: string | undefined;
}) {
  const describedBy =
    startError && showErrorBadges
      ? "events-page-start-error"
      : showPastEventNotice
        ? "events-page-past-event-notice"
        : undefined;
  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor="events-page-start">Start date &amp; time *</label>
        <UnusualTimeInput
          aria-describedby={describedBy}
          aria-invalid={Boolean(startError && showErrorBadges)}
          id="events-page-start"
          onChange={(change) => {
            setEventStart(change.target.value);
          }}
          required
          type="datetime-local"
          value={eventStart}
        />
        {startError && showErrorBadges ? (
          <p className="notice notice--error" id="events-page-start-error" role="alert">
            {startError}
          </p>
        ) : showPastEventNotice ? (
          <p className="notice notice--info" id="events-page-past-event-notice" role="status">
            Automated reminders and post-event emails won&apos;t be sent for past events.
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="events-page-call">Call time</label>
        <UnusualTimeInput
          aria-describedby={invalidCallTime ? "events-page-call-error" : undefined}
          aria-invalid={invalidCallTime}
          max={eventStart.slice(11, 16) || undefined}
          id="events-page-call"
          onChange={(change) => {
            setEvent((current) => ({ ...current, callTime: change.target.value }));
          }}
          type="time"
          value={event.callTime}
        />
        {invalidCallTime ? (
          <p className="notice notice--error" id="events-page-call-error" role="alert">
            {callTimeError}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="events-page-doors-open">Doors open time (optional)</label>
        <UnusualTimeInput
          aria-describedby={invalidDoorsOpenTime ? "events-page-doors-open-error" : undefined}
          aria-invalid={invalidDoorsOpenTime}
          id="events-page-doors-open"
          max={eventStart.slice(11, 16) || undefined}
          onChange={(change) => {
            setEvent((current) => ({ ...current, doorsOpenTime: change.target.value }));
          }}
          type="time"
          value={event.doorsOpenTime}
        />
        {invalidDoorsOpenTime ? (
          <p className="notice notice--error" id="events-page-doors-open-error" role="alert">
            {doorsOpenTimeError}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="events-page-duration">Duration (minutes)</label>
        <input
          id="events-page-duration"
          min={1}
          onChange={(change) => {
            setEvent((current) => ({
              ...current,
              durationMinutes: optionalInteger(change.target.value),
            }));
          }}
          type="number"
          value={event.durationMinutes ?? ""}
        />
      </div>
    </div>
  );
}

function schedulePanelDescription(timezoneLabel: string | null, eventStart: string): string {
  if (!timezoneLabel) return "Configure the event's timing and location.";
  return `Configure the event's timing and location. Times use ${formatTimezoneName(timezoneLabel, eventStart)}.`;
}

export function ScheduleSection({
  busy,
  event,
  eventStart,
  existingTbd,
  handleEnsureTbd,
  onAddNewVenue,
  sectionErrors,
  setEvent,
  setEventStart,
  setTbdError,
  showErrorBadges,
  showPastEventNotice,
  state,
  tbdBusy,
  tbdError,
  tbdInfo,
  timezoneLabel,
}: {
  readonly busy: boolean;
  readonly event: OrganizationEventRequest;
  readonly eventStart: string;
  readonly existingTbd: OrganizationVenue | null;
  readonly handleEnsureTbd: () => Promise<void>;
  readonly onAddNewVenue?: (() => void) | undefined;
  readonly sectionErrors: SectionErrors;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly setEventStart: (value: string) => void;
  readonly setTbdError: (error: string | null) => void;
  readonly showErrorBadges: boolean;
  readonly showPastEventNotice: boolean;
  readonly state: EventsState;
  readonly tbdBusy: boolean;
  readonly tbdError: string | null;
  readonly tbdInfo: { readonly isTbd: boolean };
  readonly timezoneLabel: string | null;
}) {
  const startError = sectionErrors.schedule.find((err) =>
    err.toLowerCase().includes("start date and time"),
  );
  const venueError = sectionErrors.schedule.find(
    (err) => err.toLowerCase().includes("venue") || err.toLowerCase().includes("location"),
  );
  const otherError = sectionErrors.schedule.find(
    (err) =>
      err !== startError &&
      err !== venueError &&
      err !== callTimeError &&
      err !== doorsOpenTimeError,
  );

  return (
    <TabsContent
      aria-labelledby="event-editor-schedule-tab"
      className="event-editor-panel"
      id="event-editor-schedule-panel"
      value="schedule"
    >
      <div className="event-editor-panel__header">
        <div className="event-editor-panel__title-row">
          <h3 className="event-editor-panel__title">Schedule &amp; venue</h3>
          <span className="event-editor__badge event-editor__badge--required">
            Required section
          </span>
        </div>
        <p className="event-editor-panel__description">
          {schedulePanelDescription(timezoneLabel, eventStart)}
        </p>
      </div>
      <ScheduleTimingFields
        invalidCallTime={sectionErrors.schedule.includes(callTimeError)}
        invalidDoorsOpenTime={sectionErrors.schedule.includes(doorsOpenTimeError)}
        event={event}
        eventStart={eventStart}
        setEvent={setEvent}
        setEventStart={setEventStart}
        showErrorBadges={showErrorBadges}
        showPastEventNotice={showPastEventNotice}
        startError={startError}
      />
      <div className="field">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor="events-page-venue">Venue *</label>
          {onAddNewVenue ? (
            <button
              className="text-button"
              disabled={busy || tbdBusy}
              onClick={onAddNewVenue}
              type="button"
            >
              Add new venue →
            </button>
          ) : null}
        </div>
        <select
          aria-describedby={
            venueError && showErrorBadges
              ? "events-page-venue-error"
              : !event.venueId
                ? "venue-tbd-helper"
                : tbdInfo.isTbd
                  ? "venue-tbd-notice"
                  : undefined
          }
          aria-invalid={Boolean(venueError && showErrorBadges)}
          id="events-page-venue"
          onChange={(change) => {
            setEvent((current) => ({
              ...current,
              venueId: change.target.value || null,
            }));
            setTbdError(null);
          }}
          required
          value={event.venueId ?? ""}
        >
          <option disabled value="">
            Select a venue…
          </option>
          {state.status === "ready"
            ? state.venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))
            : null}
        </select>
        {venueError && showErrorBadges ? (
          <p className="notice notice--error" id="events-page-venue-error" role="alert">
            {venueError}
          </p>
        ) : null}
      </div>
      <VenueTbdHelper
        busy={busy}
        existingTbd={existingTbd}
        handleEnsureTbd={handleEnsureTbd}
        hasVenue={Boolean(event.venueId)}
        tbdBusy={tbdBusy}
        tbdError={tbdError}
        tbdInfo={tbdInfo}
      />
      {otherError && showErrorBadges ? (
        <p className="notice notice--error" role="alert">
          {otherError}
        </p>
      ) : null}
    </TabsContent>
  );
}
