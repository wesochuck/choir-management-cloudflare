import { pendingRsvpLabel } from "./components/RsvpManager/rsvpFormat";
import { NumberInput } from "@choir/ui";
import type { OrganizationProfile } from "@choir/contracts";
import { useMemo, useState } from "react";

import { useRosterConfigurationDraft } from "./rosterConfigurationDraftContext";
import {
  previewSummary,
  useRosterAutomationPreview,
  type RosterPreviewState,
} from "./rosterAutomationPreview";

interface Props {
  readonly enabled: boolean;
}

function statusLabel(status: OrganizationProfile["globalStatus"]): string {
  return status === "Idle" ? "On Break" : status;
}

function formatDate(value: string | null): string {
  if (!value) return "No automatic transition scheduled";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00.000Z` : value);
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  }).format(date);
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

interface LivePreviewProps {
  readonly effectiveProfileId: string | null;
  readonly onProfileSelect: (id: string | null) => void;
  readonly onRetry: () => void;
  readonly previewState: RosterPreviewState;
  readonly profiles: readonly OrganizationProfile[];
}

function RosterAutomationLivePreview({
  effectiveProfileId,
  onProfileSelect,
  onRetry,
  previewState,
  profiles,
}: LivePreviewProps) {
  const selectedProfile = useMemo(
    () => ("preview" in previewState ? (previewState.preview?.selectedProfile ?? null) : null),
    [previewState],
  );

  return (
    <fieldset className="automation-settings__row">
      <legend className="sr-only">Live preview</legend>
      <div className="automation-settings__row-grid">
        <div className="automation-settings__row-heading">
          <h2 className="automation-settings__title">Live preview</h2>
          <p className="automation-settings__stage">Draft impact</p>
        </div>
        <div className="automation-settings__row-body">
          <div className="roster-automation__preview-header">
            <p className="section-description" role="status">
              {previewSummary(previewState)}
            </p>
            <label className="field" htmlFor="roster-automation-profile">
              <span>Preview Profile</span>
              <select
                id="roster-automation-profile"
                onChange={(event) => {
                  onProfileSelect(event.target.value || null);
                }}
                value={effectiveProfileId ?? ""}
              >
                <option value="">Choose a Profile</option>
                {profiles
                  .filter((profile) => profile.voicePart.trim() !== "")
                  .map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.displayName}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {previewState.status === "error" ? (
            <div className="notice notice--error roster-automation__preview-alert" role="alert">
              <span>{previewState.error}</span>
              <button
                className="button button--secondary button--small"
                onClick={onRetry}
                type="button"
              >
                Retry preview
              </button>
            </div>
          ) : null}
          {previewState.status === "loading" && previewState.isSlow ? (
            <div className="notice notice--warning roster-automation__preview-alert" role="status">
              <span>Preview is taking longer than expected.</span>
              <button
                className="button button--secondary button--small"
                onClick={onRetry}
                type="button"
              >
                Retry preview
              </button>
            </div>
          ) : null}
          {selectedProfile ? (
            <div className="roster-automation__profile-preview">
              <div className="roster-automation__profile-summary">
                <strong>{selectedProfile.displayName}</strong>
                <p className="field-help">
                  {statusLabel(selectedProfile.currentStatus)} →{" "}
                  {statusLabel(selectedProfile.nextStatus)} · {selectedProfile.nextStatusReason}
                </p>
              </div>
              <p className="field-help">
                {selectedProfile.currentStatus === "Idle"
                  ? `On Break transition: ${formatDate(selectedProfile.onBreakInactiveDate)}`
                  : "No On Break transition scheduled."}
              </p>
              {selectedProfile.recentPerformances.length > 0 ? (
                <div className="roster-automation__recent">
                  {selectedProfile.recentPerformances.slice(0, 3).map((performance) => (
                    <span key={performance.id} className="status-pill">
                      {formatDateTime(performance.startsAt)} ·{" "}
                      {performance.rsvp === "Pending"
                        ? pendingRsvpLabel(performance.rsvpDeadlinePassed)
                        : performance.rsvp}{" "}
                      / {performance.attendance}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="field-help">No Performance roster history yet.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}

export function RosterAutomationSettings({ enabled }: Props) {
  const {
    draft: configuration,
    draftReturn,
    error: contextError,
    loading,
    profiles,
  } = useRosterConfigurationDraft();

  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  const error = contextError ?? draftReturn.error;
  const setConfiguration = draftReturn.setDraft;

  const candidateProfileId = useMemo(
    () =>
      profiles.find((profile) => profile.voicePart.trim() !== "")?.id ?? profiles[0]?.id ?? null,
    [profiles],
  );
  const effectiveProfileId = selectedProfileId ?? candidateProfileId;

  const { handleRetry, previewState } = useRosterAutomationPreview(
    configuration,
    effectiveProfileId,
    enabled,
  );

  if (!enabled) return null;

  return (
    <section className="automation-settings" aria-label="Roster status automation">
      {loading ? <p role="status">Loading roster automation settings…</p> : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {draftReturn.lastSavedAt && !draftReturn.dirty ? (
        <p className="notice notice--success" role="status">
          Roster automation settings saved.
        </p>
      ) : null}
      {configuration ? (
        <div className="automation-settings__panel">
          <fieldset className="automation-settings__row">
            <legend className="sr-only">Profile Status Automation</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">Profile Status Automation</h2>
                <p className="automation-settings__stage">Active &amp; Inactive</p>
              </div>
              <div className="automation-settings__row-body">
                <label className="choice-field">
                  <input
                    checked={configuration.statusAutomationEnabled}
                    onChange={(event) => {
                      setConfiguration({
                        ...configuration,
                        statusAutomationEnabled: event.target.checked,
                      });
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">Automatically manage Profile Status</span>
                </label>
                <div className="automation-settings__details">
                  <label
                    className="automation-settings__inline-field"
                    htmlFor="status-automation-threshold"
                  >
                    <span>Missed Performances before changing Active to Inactive</span>
                    <NumberInput
                      aria-describedby="status-automation-threshold-help"
                      className="automation-settings__number-input"
                      id="status-automation-threshold"
                      max="10"
                      min="1"
                      onChange={(event) => {
                        setConfiguration({
                          ...configuration,
                          statusAutomationMissThreshold: Math.max(
                            1,
                            Math.min(10, Number(event.target.value) || 1),
                          ),
                        });
                      }}
                      value={configuration.statusAutomationMissThreshold}
                    />
                  </label>
                  <p
                    className="field-help automation-settings__help"
                    id="status-automation-threshold-help"
                  >
                    When enabled, an automatically managed Active performer becomes Inactive after{" "}
                    {configuration.statusAutomationMissThreshold} consecutive missed Performance
                    {configuration.statusAutomationMissThreshold === 1 ? "" : "s"}. A miss means
                    Absent attendance, or an RSVP of No unless attendance is Present. Only ended
                    Performances count; canceled and archived Performances are excluded. Manually
                    managed Profiles are exempt.
                  </p>
                  <label className="choice-field">
                    <input
                      checked={configuration.statusAutomationRecoveryEnabled}
                      onChange={(event) => {
                        setConfiguration({
                          ...configuration,
                          statusAutomationRecoveryEnabled: event.target.checked,
                        });
                      }}
                      type="checkbox"
                    />
                    <span className="choice-field__content">
                      Restore to Active when a future Performance RSVP is Yes
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="automation-settings__row">
            <legend className="sr-only">On Break Timeout</legend>
            <div className="automation-settings__row-grid">
              <div className="automation-settings__row-heading">
                <h2 className="automation-settings__title">On Break Timeout</h2>
                <p className="automation-settings__stage">On Break aging</p>
              </div>
              <div className="automation-settings__row-body">
                <label className="choice-field">
                  <input
                    checked={configuration.onBreakTimeoutEnabled}
                    onChange={(event) => {
                      setConfiguration({
                        ...configuration,
                        onBreakTimeoutEnabled: event.target.checked,
                      });
                    }}
                    type="checkbox"
                  />
                  <span className="choice-field__content">
                    Automatically age out On Break Profiles
                  </span>
                </label>
                <div className="automation-settings__details">
                  <label
                    className="automation-settings__inline-field"
                    htmlFor="on-break-timeout-days"
                  >
                    <span>Days on Break before Inactive</span>
                    <NumberInput
                      className="automation-settings__number-input"
                      id="on-break-timeout-days"
                      max="3650"
                      min="1"
                      onChange={(event) => {
                        setConfiguration({
                          ...configuration,
                          onBreakTimeoutDays: Math.max(
                            1,
                            Math.min(3650, Number(event.target.value) || 1),
                          ),
                        });
                      }}
                      value={configuration.onBreakTimeoutDays}
                    />
                  </label>
                </div>
              </div>
            </div>
          </fieldset>

          <RosterAutomationLivePreview
            effectiveProfileId={effectiveProfileId}
            onProfileSelect={setSelectedProfileId}
            onRetry={handleRetry}
            previewState={previewState}
            profiles={profiles}
          />
        </div>
      ) : null}
    </section>
  );
}
