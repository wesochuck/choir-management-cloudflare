import type { OrganizationEventRequest } from "@choir/contracts";
import { TabsContent } from "@choir/ui";
import type { Dispatch, SetStateAction } from "react";

import type { SectionErrors } from "../eventSections";
import type { EventsState } from "../types";

export function BasicsSection({
  error,
  event,
  handleTypeChange,
  sectionErrors,
  setEvent,
  showErrorBadges,
  state,
}: {
  readonly error: string | null;
  readonly event: OrganizationEventRequest;
  readonly handleTypeChange: (type: OrganizationEventRequest["type"]) => void;
  readonly sectionErrors: SectionErrors;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly showErrorBadges: boolean;
  readonly state: EventsState;
}) {
  const performanceCandidates =
    event.type === "Rehearsal" && state.status === "ready"
      ? state.events.filter((candidate) => candidate.type === "Performance")
      : [];
  const titleError = sectionErrors.basics.find((message) => message.includes("title"));
  const parentError = sectionErrors.basics.find((message) =>
    message.toLowerCase().includes("parent performance"),
  );

  return (
    <TabsContent
      aria-labelledby="event-editor-basics-tab"
      className="event-editor-panel"
      id="event-editor-basics-panel"
      value="basics"
    >
      <div className="event-editor-panel__header">
        <h3 className="event-editor-panel__title">Basics</h3>
        <p className="event-editor-panel__description">
          Title, type, and internal notes. Required sections must be complete before saving.
        </p>
      </div>
      <div className="field">
        <label htmlFor="events-page-title">Title *</label>
        <input
          aria-describedby={error ? "event-editor-error" : undefined}
          aria-invalid={Boolean(titleError)}
          id="events-page-title"
          maxLength={500}
          onChange={(change) => {
            setEvent((current) => ({ ...current, title: change.target.value }));
          }}
          required
          value={event.title}
        />
        {titleError && showErrorBadges ? (
          <p className="notice notice--error" role="alert">
            {titleError}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="events-page-type">Type *</label>
        <select
          id="events-page-type"
          onChange={(change) => {
            const val = change.target.value;
            const type: OrganizationEventRequest["type"] =
              val === "Performance" ? "Performance" : val === "Other" ? "Other" : "Rehearsal";
            handleTypeChange(type);
          }}
          value={event.type}
        >
          <option value="Rehearsal">Rehearsal</option>
          <option value="Performance">Performance</option>
          <option value="Other">Other</option>
        </select>
      </div>
      {event.type === "Rehearsal" ? (
        <div className="field">
          <label htmlFor="events-page-parent">Parent performance or series</label>
          <select
            aria-describedby={
              parentError && showErrorBadges ? "events-page-parent-error" : undefined
            }
            aria-invalid={Boolean(parentError && showErrorBadges)}
            id="events-page-parent"
            onChange={(change) => {
              const raw = change.target.value;
              if (raw.startsWith("series:")) {
                setEvent((current) => ({
                  ...current,
                  linkedSeriesId: raw.slice("series:".length) || null,
                  parentPerformanceId: null,
                }));
              } else {
                setEvent((current) => ({
                  ...current,
                  linkedSeriesId: null,
                  parentPerformanceId: raw || null,
                }));
              }
            }}
            value={
              event.linkedSeriesId
                ? `series:${event.linkedSeriesId}`
                : (event.parentPerformanceId ?? "")
            }
          >
            <option value="">None</option>
            {(() => {
              const seriesMap = new Map<string, { name: string; count: number }>();
              for (const candidate of performanceCandidates) {
                if (candidate.seriesId) {
                  const existing = seriesMap.get(candidate.seriesId);
                  if (existing) existing.count += 1;
                  else {
                    seriesMap.set(candidate.seriesId, {
                      count: 1,
                      name: candidate.seriesName ?? candidate.title,
                    });
                  }
                }
              }
              const seriesEntries = [...seriesMap.entries()];
              return (
                <>
                  {seriesEntries.length > 0 ? (
                    <optgroup label="Performance series">
                      {seriesEntries.map(([seriesId, info]) => (
                        <option key={`series:${seriesId}`} value={`series:${seriesId}`}>
                          {info.name} ({String(info.count)} nights)
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  <optgroup label="Performances">
                    {performanceCandidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.title}
                      </option>
                    ))}
                  </optgroup>
                </>
              );
            })()}
          </select>
          {parentError && showErrorBadges ? (
            <p className="notice notice--error" id="events-page-parent-error" role="alert">
              {parentError}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="events-page-details">Internal details</label>
        <textarea
          id="events-page-details"
          maxLength={100000}
          onChange={(change) => {
            setEvent((current) => ({ ...current, details: change.target.value }));
          }}
          rows={3}
          value={event.details}
        />
      </div>
      {event.type === "Performance" ? (
        <fieldset>
          <legend>Processing exemptions</legend>
          <div className="field">
            <label className="checkbox-row" htmlFor="events-page-exempt-rsvp">
              <input
                checked={event.exemptFromRsvpProcessing}
                id="events-page-exempt-rsvp"
                onChange={(change) => {
                  const checked = change.target.checked;
                  setEvent((current) => ({
                    ...current,
                    exemptFromRsvpProcessing: checked,
                    ...(checked
                      ? {
                          rsvpDeadlineDate: null,
                          rsvpFollowUpLeadHours: null,
                          rsvpFollowUpMode: "inherit" as const,
                        }
                      : {}),
                  }));
                }}
                type="checkbox"
              />
              Exempt from RSVP processing
            </label>
            <p className="field-help">
              Optional performance: no RSVP deadline, no automated RSVP follow-up emails, no
              Pending-to-No expiration, and missing it will not affect member status automation.
              Performers can still optionally RSVP until the event starts.
            </p>
          </div>
          <div className="field">
            <label className="checkbox-row" htmlFor="events-page-exempt-donations">
              <input
                checked={event.exemptFromDonationsProcessing}
                id="events-page-exempt-donations"
                onChange={(change) => {
                  setEvent((current) => ({
                    ...current,
                    exemptFromDonationsProcessing: change.target.checked,
                  }));
                }}
                type="checkbox"
              />
              Exempt from donations processing
            </label>
            <p className="field-help">
              Skip automated pre-performance donor list reminders for this Performance.
            </p>
          </div>
        </fieldset>
      ) : null}
    </TabsContent>
  );
}
