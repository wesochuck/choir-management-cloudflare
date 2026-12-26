import type { OrganizationEventRequest, OrganizationProfile } from "@choir/contracts";
import { systemCommunicationTemplateHref } from "@choir/domain";
import { Autocomplete, type AutocompleteOption, NumberInput, TabsContent } from "@choir/ui";
import { useQuery } from "@tanstack/react-query";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";

import {
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "../../../hooks/organizationQueries";
import { useOrganizationTerminology } from "../../../organizationTerminologyContext";
import { EventRsvpDeadlineNotice } from "../shared";
import type { EventsState } from "../types";
import type { SectionErrors } from "../eventSections";
import { readRsvpFollowUpMode } from "../utils";
import { EventRsvpSummary } from "./EventRsvpSummary";

function readOtherEventRsvpMode(value: string): "off" | "optional" | "response_requested" {
  if (value === "optional" || value === "response_requested") {
    return value;
  }
  return "off";
}

interface RsvpSectionProps {
  readonly editingId: string | null;
  readonly event: OrganizationEventRequest;
  readonly followUpEnabled: boolean;
  readonly followUpLeadHours: number | null;
  readonly onNavigate?: ((href: string) => void) | undefined;
  readonly onOpenRsvpDetails?: (() => void) | undefined;
  readonly sectionErrors: SectionErrors;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly showErrorBadges: boolean;
  readonly state: EventsState;
}

function TargetedAudiencePicker({
  activeProfiles,
  availableVoiceParts,
  deduplicatedCount,
  setEvent,
  targetedProfileIds,
  targetedVoiceParts,
}: {
  readonly activeProfiles: readonly OrganizationProfile[];
  readonly availableVoiceParts: readonly string[];
  readonly deduplicatedCount: number;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly targetedProfileIds: readonly string[];
  readonly targetedVoiceParts: readonly string[];
}) {
  const { partLabelPlural } = useOrganizationTerminology();
  const [memberSearchQuery, setMemberSearchQuery] = useState("");

  const profileMap = useMemo(() => {
    return new Map(activeProfiles.map((profile) => [profile.id, profile]));
  }, [activeProfiles]);

  const selectedProfiles = useMemo(() => {
    return targetedProfileIds.map((id) => {
      const match = profileMap.get(id);
      return match ?? { displayName: "Unknown member", id, voicePart: "" };
    });
  }, [targetedProfileIds, profileMap]);

  const searchOptions = useMemo<readonly AutocompleteOption[]>(() => {
    const selectedSet = new Set(targetedProfileIds);
    const unselected = activeProfiles.filter((p) => !selectedSet.has(p.id));
    const query = memberSearchQuery.trim().toLowerCase();
    const matching =
      query === ""
        ? unselected
        : unselected.filter(
            (p) =>
              p.displayName.toLowerCase().includes(query) ||
              p.voicePart.toLowerCase().includes(query),
          );
    const sorted = [...matching].sort((a, b) => a.displayName.localeCompare(b.displayName));
    const limited = query === "" ? sorted.slice(0, 20) : sorted.slice(0, 50);
    return limited.map((p) => ({
      id: p.id,
      label: p.displayName,
    }));
  }, [activeProfiles, memberSearchQuery, targetedProfileIds]);

  const handleSelectMember = (option: AutocompleteOption) => {
    if (!targetedProfileIds.includes(option.id)) {
      setEvent((current) => ({
        ...current,
        otherEventAudience: {
          profileIds: [...targetedProfileIds, option.id],
          type: "targeted",
          voiceParts: [...targetedVoiceParts],
        },
      }));
    }
    setMemberSearchQuery("");
  };

  const handleRemoveMember = (profileId: string) => {
    setEvent((current) => ({
      ...current,
      otherEventAudience: {
        profileIds: targetedProfileIds.filter((id) => id !== profileId),
        type: "targeted",
        voiceParts: [...targetedVoiceParts],
      },
    }));
  };

  const handleClearAllMembers = () => {
    setEvent((current) => ({
      ...current,
      otherEventAudience: {
        profileIds: [],
        type: "targeted",
        voiceParts: [...targetedVoiceParts],
      },
    }));
  };

  return (
    <div className="targeted-audience-picker">
      <fieldset className="field">
        <legend>{partLabelPlural}</legend>
        <div className="checkbox-grid" id="events-page-targeted-voice-parts">
          {availableVoiceParts.map((vp) => (
            <label className="checkbox-row" key={vp}>
              <input
                checked={targetedVoiceParts.includes(vp)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...targetedVoiceParts, vp]
                    : targetedVoiceParts.filter((item) => item !== vp);
                  setEvent((current) => ({
                    ...current,
                    otherEventAudience: {
                      profileIds: [...targetedProfileIds],
                      type: "targeted",
                      voiceParts: next,
                    },
                  }));
                }}
                type="checkbox"
              />
              {vp}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field">
        <legend>Specific members</legend>
        <div className="targeted-members-search">
          <Autocomplete
            ariaLabel="Search specific members"
            id="events-page-targeted-members-search"
            onSelect={handleSelectMember}
            onValueChange={setMemberSearchQuery}
            options={searchOptions}
            placeholder="Search members by name or part..."
            renderOption={(option) => {
              const profile = profileMap.get(option.id);
              return (
                <div className="targeted-member-option">
                  <span>{option.label}</span>
                  {profile?.voicePart ? (
                    <span className="autocomplete__badge">{profile.voicePart}</span>
                  ) : null}
                </div>
              );
            }}
            value={memberSearchQuery}
          />
        </div>
        {selectedProfiles.length > 0 ? (
          <div
            aria-label="Selected specific members"
            className="targeted-members-chips"
            role="list"
          >
            {selectedProfiles.map((p) => (
              <span className="targeted-member-chip" key={p.id} role="listitem">
                <span className="targeted-member-chip__name">{p.displayName}</span>
                {p.voicePart ? (
                  <span className="targeted-member-chip__voice">{p.voicePart}</span>
                ) : null}
                <button
                  aria-label={`Remove ${p.displayName}`}
                  className="targeted-member-chip__remove"
                  onClick={() => {
                    handleRemoveMember(p.id);
                  }}
                  type="button"
                >
                  ×
                </button>
              </span>
            ))}
            {selectedProfiles.length > 1 ? (
              <button
                className="button button--ghost button--xs"
                onClick={() => {
                  handleClearAllMembers();
                }}
                type="button"
              >
                Clear all
              </button>
            ) : null}
          </div>
        ) : null}
      </fieldset>
      <p className="notice notice--info" role="status">
        <strong>{deduplicatedCount}</strong> {deduplicatedCount === 1 ? "member" : "members"}{" "}
        selected in targeted audience
      </p>
    </div>
  );
}

function OtherEventRsvpPanel({
  editingId,
  event,
  onOpenRsvpDetails,
  sectionErrors,
  setEvent,
  showErrorBadges,
  state,
}: RsvpSectionProps) {
  const { partLabelPlural } = useOrganizationTerminology();
  const profilesQuery = useQuery(organizationProfilesQueryOptions());
  const rosterConfigQuery = useQuery(organizationRosterConfigurationQueryOptions());
  const profiles = useMemo(() => profilesQuery.data ?? [], [profilesQuery.data]);
  const configuration = rosterConfigQuery.data ?? null;

  const activeProfiles = useMemo(() => {
    return profiles.filter((p) => p.globalStatus === "Active");
  }, [profiles]);

  const availableVoiceParts = useMemo(() => {
    const set = new Set(configuration?.voiceParts.map(({ label }) => label));
    for (const p of activeProfiles) {
      if (p.voicePart.trim()) set.add(p.voicePart.trim());
    }
    return Array.from(set);
  }, [activeProfiles, configuration]);

  const targetedVoiceParts = useMemo(() => {
    return event.otherEventAudience?.type === "targeted"
      ? (event.otherEventAudience.voiceParts ?? [])
      : [];
  }, [event.otherEventAudience]);

  const targetedProfileIds = useMemo(() => {
    return event.otherEventAudience?.type === "targeted"
      ? (event.otherEventAudience.profileIds ?? [])
      : [];
  }, [event.otherEventAudience]);

  const deduplicatedCount = useMemo(() => {
    if (event.otherEventAudience?.type !== "targeted") {
      return activeProfiles.length;
    }
    const profileIdSet = new Set(targetedProfileIds);
    const voicePartSet = new Set(targetedVoiceParts);
    let count = 0;
    for (const p of activeProfiles) {
      if (profileIdSet.has(p.id) || (p.voicePart && voicePartSet.has(p.voicePart))) {
        count++;
      }
    }
    return count;
  }, [activeProfiles, event.otherEventAudience, targetedProfileIds, targetedVoiceParts]);

  return (
    <TabsContent
      aria-labelledby="event-editor-rsvp-tab"
      className="event-editor-panel"
      id="event-editor-rsvp-panel"
      value="rsvp"
    >
      <div className="event-editor-panel__header">
        <div className="event-editor-panel__title-row">
          <h3 className="event-editor-panel__title">RSVPs &amp; reminders</h3>
          <span className="event-editor__badge event-editor__badge--optional">Optional</span>
        </div>
        <p className="event-editor-panel__description">
          Configure member volunteering, invitations, staffing goals, and reminder emails.
        </p>
      </div>

      <div className="field">
        <label htmlFor="events-page-other-rsvp-mode">RSVP mode</label>
        <select
          id="events-page-other-rsvp-mode"
          onChange={(change) => {
            const mode = readOtherEventRsvpMode(change.target.value);
            setEvent((current) => ({
              ...current,
              otherEventRsvpMode: mode,
              otherEventStaffingGoal: mode === "off" ? null : current.otherEventStaffingGoal,
            }));
          }}
          value={event.otherEventRsvpMode ?? "off"}
        >
          <option value="off">Off (informational only)</option>
          <option value="optional">Optional (open volunteering)</option>
          <option value="response_requested">Response requested (targeted invitations)</option>
        </select>
        <span className="field-help">
          {event.otherEventRsvpMode === "off"
            ? "Event is displayed on calendars with no RSVP or volunteering actions."
            : event.otherEventRsvpMode === "optional"
              ? "Any member can volunteer to help using 'I can help'."
              : "Invited audience will be requested to respond Yes or No. Uninvited members can still volunteer."}
        </span>
      </div>

      {event.otherEventRsvpMode !== "off" ? (
        <div className="field">
          <label htmlFor="events-page-other-staffing-goal">Minimum staffing goal</label>
          <NumberInput
            id="events-page-other-staffing-goal"
            max={10000}
            min={1}
            onChange={(change) => {
              const val = change.target.value;
              const parsed = val === "" ? null : Number.parseInt(val, 10);
              setEvent((current) => ({
                ...current,
                otherEventStaffingGoal: parsed && parsed > 0 ? parsed : null,
              }));
            }}
            placeholder="e.g. 8"
            value={event.otherEventStaffingGoal ?? ""}
          />
          <span className="field-help">
            Optional. When set, singers will see volunteer progress towards this goal (e.g. 6 of 8
            helpers committed).
          </span>
        </div>
      ) : null}

      <fieldset className="field">
        <legend>Audience</legend>
        <div className="radio-group">
          <label className="radio-row" htmlFor="events-page-audience-everyone">
            <input
              checked={event.otherEventAudience?.type !== "targeted"}
              id="events-page-audience-everyone"
              name="otherEventAudienceType"
              onChange={() => {
                setEvent((current) => ({
                  ...current,
                  otherEventAudience: { type: "everyone" },
                }));
              }}
              type="radio"
              value="everyone"
            />
            Everyone (all active members)
          </label>
          <label className="radio-row" htmlFor="events-page-audience-targeted">
            <input
              checked={event.otherEventAudience?.type === "targeted"}
              id="events-page-audience-targeted"
              name="otherEventAudienceType"
              onChange={() => {
                setEvent((current) => ({
                  ...current,
                  otherEventAudience: {
                    profileIds: current.otherEventAudience?.profileIds ?? [],
                    type: "targeted",
                    voiceParts: current.otherEventAudience?.voiceParts ?? [],
                  },
                }));
              }}
              type="radio"
              value="targeted"
            />
            Targeted audience (select {partLabelPlural.toLowerCase()} or specific members)
          </label>
        </div>
      </fieldset>

      {event.otherEventAudience?.type === "targeted" ? (
        <TargetedAudiencePicker
          activeProfiles={activeProfiles}
          availableVoiceParts={availableVoiceParts}
          deduplicatedCount={deduplicatedCount}
          setEvent={setEvent}
          targetedProfileIds={targetedProfileIds}
          targetedVoiceParts={targetedVoiceParts}
        />
      ) : (
        <p className="field-help">All {activeProfiles.length} active members are included.</p>
      )}

      {sectionErrors.rsvp.length > 0 && showErrorBadges ? (
        <p className="notice notice--error" role="alert">
          {sectionErrors.rsvp[0]}
        </p>
      ) : null}

      <OtherEventReminderEmailFieldset event={event} setEvent={setEvent} state={state} />

      {event.otherEventRsvpMode !== "off" ? (
        <EventRsvpSummary
          editingId={editingId}
          eventType={event.type}
          onOpenRsvpDetails={onOpenRsvpDetails}
          staffingGoal={event.otherEventStaffingGoal}
        />
      ) : null}
    </TabsContent>
  );
}

function OtherEventReminderEmailFieldset({
  event,
  setEvent,
  state,
}: {
  readonly event: OrganizationEventRequest;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly state: EventsState;
}) {
  if (event.otherEventRsvpMode !== "response_requested") {
    return null;
  }
  return (
    <fieldset>
      <legend>Automated RSVP reminder email</legend>
      <p className="field-help">
        When enabled, the background scheduler automatically sends an RSVP reminder to invited
        singers who have not responded. Singers who opted out of Other Event reminders will be
        automatically excluded.
      </p>
      <label className="field" htmlFor="events-page-rsvp-follow-up-mode">
        Event setting
        <select
          id="events-page-rsvp-follow-up-mode"
          onChange={(change) => {
            const mode = readRsvpFollowUpMode(change.target.value);
            setEvent((current) => ({
              ...current,
              rsvpFollowUpLeadHours:
                mode === "enabled" ? (current.rsvpFollowUpLeadHours ?? 48) : null,
              rsvpFollowUpMode: mode,
            }));
          }}
          value={event.rsvpFollowUpMode}
        >
          <option value="inherit">
            Use Organization default (
            {state.status === "ready" && state.rsvpFollowUpEnabled ? "enabled" : "disabled"})
          </option>
          <option value="enabled">Enable for this Event</option>
          <option value="disabled">Disable for this Event</option>
        </select>
      </label>
      {event.rsvpFollowUpMode === "enabled" ? (
        <label className="field" htmlFor="events-page-rsvp-follow-up-hours">
          Hours before event start *
          <NumberInput
            id="events-page-rsvp-follow-up-hours"
            max={720}
            min={1}
            onChange={(change) => {
              setEvent((current) => ({
                ...current,
                rsvpFollowUpLeadHours: Math.max(1, Math.min(720, Number(change.target.value) || 1)),
              }));
            }}
            value={event.rsvpFollowUpLeadHours ?? 48}
          />
        </label>
      ) : null}
      <div className="button-row">
        <a
          className="button button--secondary button--small"
          href={systemCommunicationTemplateHref("eventRsvpInvitation")}
        >
          Edit RSVP invitation template
        </a>
        <a
          className="button button--secondary button--small"
          href={systemCommunicationTemplateHref("eventRsvpFollowUp")}
        >
          Edit RSVP follow-up template
        </a>
        <a
          className="button button--secondary button--small"
          href={systemCommunicationTemplateHref("otherEventReminder")}
        >
          Edit other event reminder template
        </a>
      </div>
    </fieldset>
  );
}

function PerformanceRsvpExemptNotice({
  setEvent,
}: {
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
}) {
  return (
    <div className="flex flex-col gap-xs" id="event-editor-rsvp-exempt-notice" tabIndex={-1}>
      <p className="notice notice--info" role="status">
        <strong>Exempt from RSVP processing:</strong> Performers can still optionally RSVP Yes or No
        until this Performance starts, with no required deadline, no automated RSVP follow-up
        emails, no automatic Pending-to-No expiration, and no missed-performance status penalty.
      </p>
      <div>
        <button
          className="button button--secondary button--small"
          onClick={() => {
            setEvent((current) => ({
              ...current,
              exemptFromRsvpProcessing: false,
            }));
          }}
          type="button"
        >
          Restore standard RSVP processing
        </button>
      </div>
    </div>
  );
}

function PerformanceRsvpFollowUpFieldset({
  event,
  followUpEnabled,
  followUpLeadHours,
  setEvent,
  state,
}: {
  readonly event: OrganizationEventRequest;
  readonly followUpEnabled: boolean;
  readonly followUpLeadHours: number | null;
  readonly setEvent: Dispatch<SetStateAction<OrganizationEventRequest>>;
  readonly state: EventsState;
}) {
  return (
    <fieldset>
      <legend>Automated pending RSVP email</legend>
      <p className="field-help">
        This email is not launched by saving the event. When enabled, the background scheduler
        automatically queues one message{" "}
        {followUpLeadHours ? `${String(followUpLeadHours)} hours` : "at the configured lead time"}{" "}
        before the RSVP deadline, only for active Performers who have not replied. Use Request RSVPs
        below to send an earlier request after reviewing the email.
      </p>
      <label className="field" htmlFor="events-page-rsvp-follow-up-mode">
        Event setting
        <select
          id="events-page-rsvp-follow-up-mode"
          onChange={(change) => {
            const mode = readRsvpFollowUpMode(change.target.value);
            setEvent((current) => ({
              ...current,
              rsvpFollowUpLeadHours:
                mode === "enabled" ? (current.rsvpFollowUpLeadHours ?? 48) : null,
              rsvpFollowUpMode: mode,
            }));
          }}
          value={event.rsvpFollowUpMode}
        >
          <option value="inherit">
            Use Organization default (
            {state.status === "ready" && state.rsvpFollowUpEnabled ? "enabled" : "disabled"})
          </option>
          <option value="enabled">Enable for this Performance</option>
          <option value="disabled">Disable for this Performance</option>
        </select>
      </label>
      {event.rsvpFollowUpMode === "enabled" ? (
        <label className="field" htmlFor="events-page-rsvp-follow-up-hours">
          Hours before deadline *
          <NumberInput
            id="events-page-rsvp-follow-up-hours"
            max={720}
            min={1}
            onChange={(change) => {
              setEvent((current) => ({
                ...current,
                rsvpFollowUpLeadHours: Math.max(1, Math.min(720, Number(change.target.value) || 1)),
              }));
            }}
            value={event.rsvpFollowUpLeadHours ?? 48}
          />
        </label>
      ) : null}
      <p className={followUpEnabled ? "notice notice--info" : "notice notice--warning"}>
        <strong>{followUpEnabled ? "Automatic delivery:" : "Automatic delivery is off:"}</strong>{" "}
        {followUpEnabled
          ? "After the next scheduler pass, this send will appear in Communications → Upcoming sends."
          : "Enable this Performance or the Organization default to schedule the follow-up."}
      </p>
      <div className="button-row">
        <a
          className="button button--secondary button--small"
          href={systemCommunicationTemplateHref("eventRsvpInvitation")}
        >
          Edit RSVP invitation template
        </a>
        <a
          className="button button--secondary button--small"
          href={systemCommunicationTemplateHref("eventRsvpFollowUp")}
        >
          Edit RSVP follow-up template
        </a>
        {followUpEnabled ? (
          <a
            className="button button--secondary button--small"
            href="/admin/communications?tab=upcoming"
          >
            View upcoming sends
          </a>
        ) : null}
      </div>
    </fieldset>
  );
}

function PerformanceRsvpPanel({
  editingId,
  event,
  followUpEnabled,
  followUpLeadHours,
  onNavigate,
  onOpenRsvpDetails,
  sectionErrors,
  setEvent,
  showErrorBadges,
  state,
}: RsvpSectionProps) {
  return (
    <TabsContent
      aria-labelledby="event-editor-rsvp-tab"
      className="event-editor-panel"
      id="event-editor-rsvp-panel"
      value="rsvp"
    >
      <div className="event-editor-panel__header">
        <div className="event-editor-panel__title-row">
          <h3 className="event-editor-panel__title">RSVPs &amp; reminders</h3>
          <span
            className={`event-editor__badge ${
              event.exemptFromRsvpProcessing
                ? "event-editor__badge--optional"
                : "event-editor__badge--required"
            }`}
          >
            {event.exemptFromRsvpProcessing ? "Optional section" : "Required section"}
          </span>
        </div>
        <p className="event-editor-panel__description">
          Deadline and automated follow-up for Performances.
        </p>
      </div>
      {event.exemptFromRsvpProcessing ? (
        <PerformanceRsvpExemptNotice setEvent={setEvent} />
      ) : (
        <>
          <div className="field">
            <label htmlFor="events-page-rsvp-deadline">Member RSVP deadline *</label>
            <input
              id="events-page-rsvp-deadline"
              onChange={(change) => {
                setEvent((current) => ({
                  ...current,
                  rsvpDeadlineDate: change.target.value || null,
                }));
              }}
              required
              type="date"
              value={event.rsvpDeadlineDate ?? ""}
            />
          </div>
          <EventRsvpDeadlineNotice
            deadlineDate={event.rsvpDeadlineDate}
            eventType={event.type}
            state={state}
          />
          {sectionErrors.rsvp.length > 0 && showErrorBadges ? (
            <p className="notice notice--error" role="alert">
              {sectionErrors.rsvp[0]}
            </p>
          ) : null}
          <PerformanceRsvpFollowUpFieldset
            event={event}
            followUpEnabled={followUpEnabled}
            followUpLeadHours={followUpLeadHours}
            setEvent={setEvent}
            state={state}
          />
        </>
      )}
      <EventRsvpSummary
        rsvpDeadlinePassed={
          state.status === "ready" &&
          state.events.find((item) => item.id === editingId)?.rsvpDeadlinePassed
        }
        editingId={editingId}
        eventType={event.type}
        onOpenRsvpDetails={onOpenRsvpDetails}
        onNavigate={onNavigate}
      />
    </TabsContent>
  );
}

export function RsvpSection(props: RsvpSectionProps) {
  if (props.event.type === "Other") {
    return <OtherEventRsvpPanel {...props} />;
  }
  return <PerformanceRsvpPanel {...props} />;
}
