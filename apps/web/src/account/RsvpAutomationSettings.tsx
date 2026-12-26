import { systemCommunicationTemplateHref } from "@choir/domain";
import { NumberInput } from "@choir/ui";
import { useContext } from "react";

import { RosterConfigurationDraftProvider } from "./RosterConfigurationDraftProvider";
import {
  rosterConfigurationDraftContext,
  useRosterConfigurationDraft,
} from "./rosterConfigurationDraftContext";

interface Props {
  readonly enabled: boolean;
}

function RsvpAutomationSettingsContent() {
  const {
    draft: configuration,
    draftReturn,
    error: contextError,
    loading,
  } = useRosterConfigurationDraft();

  const error = contextError ?? draftReturn.error;
  const setConfiguration = draftReturn.setDraft;

  return (
    <section className="automation-settings" aria-label="RSVP automation settings">
      {loading ? <p role="status">Loading RSVP automation settings…</p> : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {draftReturn.lastSavedAt && !draftReturn.dirty ? (
        <p className="notice notice--success" role="status">
          RSVP automation settings saved.
        </p>
      ) : null}
      {configuration ? (
        <div className="automation-settings__panel">
          <fieldset className="automation-settings__row">
            <legend className="sr-only">RSVP follow-up</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">RSVP follow-up</h2>
                <p className="automation-settings__stage">Before the deadline</p>
              </div>
              <div className="automation-settings__row-body">
                <label className="choice-field">
                  <input
                    checked={configuration.rsvpFollowUpEnabled}
                    onChange={(event) => {
                      setConfiguration({
                        ...configuration,
                        rsvpFollowUpEnabled: event.target.checked,
                      });
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">
                    Send the pending RSVP follow-up email
                  </span>
                </label>
                <div className="automation-settings__details">
                  <label
                    className="automation-settings__inline-field"
                    htmlFor="rsvp-follow-up-lead-hours"
                  >
                    <span>Hours before the RSVP deadline</span>
                    <NumberInput
                      className="automation-settings__number-input"
                      id="rsvp-follow-up-lead-hours"
                      max="720"
                      min="1"
                      onChange={(event) => {
                        setConfiguration({
                          ...configuration,
                          rsvpFollowUpLeadHours: Math.max(
                            1,
                            Math.min(720, Number(event.target.value) || 1),
                          ),
                        });
                      }}
                      value={configuration.rsvpFollowUpLeadHours}
                    />
                  </label>
                  <p className="field-help automation-settings__help">
                    <a
                      className="text-primary-strong underline underline-offset-2"
                      href={systemCommunicationTemplateHref("eventRsvpFollowUp")}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Edit pending RSVP follow-up template
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </p>
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="automation-settings__row">
            <legend className="sr-only">RSVP Expiry</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">RSVP Expiry</h2>
                <p className="automation-settings__stage">At the deadline</p>
              </div>
              <div className="automation-settings__row-body">
                <label className="choice-field">
                  <input
                    checked={configuration.rsvpExpiryEnabled}
                    onChange={(event) => {
                      setConfiguration({
                        ...configuration,
                        rsvpExpiryEnabled: event.target.checked,
                      });
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">
                    Convert Pending responses to No at the deadline
                  </span>
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset className="automation-settings__row">
            <legend className="sr-only">Emergency cancellations</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">Emergency cancellations</h2>
                <p className="automation-settings__stage">After the deadline</p>
              </div>
              <div className="automation-settings__row-body">
                <label className="choice-field">
                  <input
                    checked={configuration.rsvpEmergencyCancelEnabled}
                    onChange={(event) => {
                      setConfiguration({
                        ...configuration,
                        rsvpEmergencyCancelEnabled: event.target.checked,
                      });
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">
                    Allow performers who RSVP&apos;d Yes to submit an emergency cancellation after
                    the RSVP deadline
                    <small className="field-help">
                      Available until the end of the performance day. Requires a reason and
                      immediately alerts Organization managers.
                    </small>
                  </span>
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset className="automation-settings__row">
            <legend className="sr-only">Event reminder templates</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">Event reminder templates</h2>
                <p className="automation-settings__stage">Before each event</p>
              </div>
              <div className="automation-settings__row-body">
                <div className="button-row">
                  <a
                    className="text-primary-strong underline underline-offset-2"
                    href={systemCommunicationTemplateHref("rehearsalReminder")}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Rehearsal Reminder
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <a
                    className="text-primary-strong underline underline-offset-2"
                    href={systemCommunicationTemplateHref("performanceReminder")}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Performance Reminder
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <a
                    className="text-primary-strong underline underline-offset-2"
                    href={systemCommunicationTemplateHref("otherEventReminder")}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Other Event Reminder
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </div>
              </div>
            </div>
          </fieldset>
        </div>
      ) : null}
    </section>
  );
}

export function RsvpAutomationSettings({ enabled }: Props) {
  const existingContext = useContext(rosterConfigurationDraftContext);
  if (!enabled) return null;
  if (existingContext) {
    return <RsvpAutomationSettingsContent />;
  }
  return (
    <RosterConfigurationDraftProvider enabled={enabled}>
      <RsvpAutomationSettingsContent />
    </RosterConfigurationDraftProvider>
  );
}
