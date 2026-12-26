import type { OrganizationProfile } from "@choir/contracts";
import { getAssignableVoiceParts } from "@choir/domain";
import { Dialog } from "@choir/ui";
import { useMemo, useState } from "react";

import { updateOrganizationProfile } from "../api/profiles";
import { useOrganizationTerminology } from "./organizationTerminologyContext";
import { useRosterConfigurationDraft } from "./rosterConfigurationDraftContext";

interface Props {
  readonly enabled: boolean;
}

function nextUniqueLabel(prefix: string, used: ReadonlySet<string>): string {
  let candidate = prefix;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${prefix}${String(suffix)}`;
    suffix += 1;
  }
  return candidate;
}

function profileRequestFrom(profile: OrganizationProfile) {
  return {
    displayName: profile.displayName,
    doNotEmail: profile.doNotEmail,
    globalStatus: profile.globalStatus,
    isSectionLeader: profile.isSectionLeader,
    notes: profile.notes,
    phone: profile.phone,
    receiveAdminNotifications: profile.receiveAdminNotifications,
    receiveAllCommunications: profile.receiveAllCommunications,
    receiveAttendanceReports: profile.receiveAttendanceReports,
    receiveAuditionNotifications: profile.receiveAuditionNotifications,
    receiveFinancialAlerts: profile.receiveFinancialAlerts,
    receiveRsvpDeclineNotices: profile.receiveRsvpDeclineNotices,
    showInDirectory: profile.showInDirectory,
    hidden: profile.hidden,
    statusIsManual: profile.statusIsManual,
    voicePart: profile.voicePart,
  };
}

// eslint-disable-next-line complexity -- this editor coordinates sections, part assignments, and reassignment dialogs.
export function RosterConfiguration({ enabled }: Props) {
  const { performerLabel } = useOrganizationTerminology();
  const {
    draft: configuration,
    draftReturn,
    error: contextError,
    loading,
    profiles,
    refreshProfiles,
    setProfiles,
  } = useRosterConfigurationDraft();
  const partLabel = configuration?.rosterStructure === "sections_only" ? "Section" : "Part";
  const partTerm = partLabel.toLowerCase();

  const [reassigningLabel, setReassigningLabel] = useState<string | null>(null);
  const [replacementVoicePart, setReplacementVoicePart] = useState("");
  const [reassignmentError, setReassignmentError] = useState<string | null>(null);
  const [assignmentMessage, setAssignmentMessage] = useState<string | null>(null);
  const [reassignBusy, setReassignBusy] = useState(false);

  const busy = draftReturn.saving || reassignBusy;
  const error = contextError ?? draftReturn.error;
  const setConfiguration = draftReturn.setDraft;
  const savedConfiguration = draftReturn.persisted;

  const assignedProfilesByLabel = useMemo(() => {
    const grouped = new Map<string, OrganizationProfile[]>();
    profiles.forEach((profile) => {
      if (!profile.voicePart) return;
      const current = grouped.get(profile.voicePart) ?? [];
      current.push(profile);
      grouped.set(profile.voicePart, current);
    });
    return grouped;
  }, [profiles]);

  const assignedSectionCodes = useMemo(() => {
    const sectionByPart = new Map(
      configuration?.voiceParts.map(({ label, sectionCode }) => [label, sectionCode]),
    );
    return new Set(
      profiles
        .filter(({ voicePart }) => voicePart !== "")
        .map(({ voicePart }) => sectionByPart.get(voicePart) ?? voicePart),
    );
  }, [configuration, profiles]);

  function openReassignment(label: string): void {
    setReassignmentError(null);
    setReplacementVoicePart("");
    setReassigningLabel(label);
  }

  async function reassignProfiles(): Promise<void> {
    if (!reassigningLabel) return;
    const affectedProfiles = assignedProfilesByLabel.get(reassigningLabel) ?? [];
    if (affectedProfiles.length === 0) {
      setReassigningLabel(null);
      return;
    }
    setReassignBusy(true);
    setReassignmentError(null);
    try {
      const updatedProfiles = await Promise.all(
        affectedProfiles.map((profile) =>
          updateOrganizationProfile(profile.id, {
            ...profileRequestFrom(profile),
            voicePart: replacementVoicePart,
          }),
        ),
      );
      const updatedById = new Map(updatedProfiles.map((profile) => [profile.id, profile]));
      setProfiles((current) => current.map((profile) => updatedById.get(profile.id) ?? profile));
      setAssignmentMessage(
        replacementVoicePart
          ? `Updated ${String(affectedProfiles.length)} profiles to ${replacementVoicePart}.`
          : `Cleared the ${partTerm} assignment for ${String(affectedProfiles.length)} Profiles.`,
      );
      setReassigningLabel(null);
    } catch (caught: unknown) {
      await refreshProfiles();
      setReassignmentError(
        caught instanceof Error
          ? `${caught.message} Some assignments may have changed; the roster was refreshed where possible.`
          : "Some Profile assignments could not be updated. The roster was refreshed where possible.",
      );
    } finally {
      setReassignBusy(false);
    }
  }

  const reassigningProfileCount = reassigningLabel
    ? (assignedProfilesByLabel.get(reassigningLabel)?.length ?? 0)
    : 0;

  if (!enabled) return null;

  return (
    <section
      className="account-section account-section--roster-configuration"
      aria-labelledby="roster-configuration-title"
    >
      <div className="section-heading">
        <div>
          <h2 id="roster-configuration-title">
            {configuration?.rosterStructure === "sections_only" ? "Sections" : "Sections and parts"}
          </h2>
        </div>
      </div>
      <p className="section-description">
        Configure the sections and optional parts used by roster assignments, exports, and seating.
        Assignments used by Profiles are protected until they are moved or cleared.
      </p>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {assignmentMessage ? (
        <p className="notice notice--success" role="status">
          {assignmentMessage}
        </p>
      ) : null}
      {loading || !configuration ? (
        <p role="status">Loading roster configuration…</p>
      ) : (
        <div className="settings-stack">
          <fieldset className="surface-card organization-settings-panel" disabled={busy}>
            <legend className="sr-only">Roster structure</legend>
            <header className="panel-card-header">
              <h3>Roster structure</h3>
            </header>
            <label className="field">
              Assign members by
              <select
                value={configuration.rosterStructure ?? "sections_with_parts"}
                onChange={(event) => {
                  const rosterStructure =
                    event.target.value === "sections_only"
                      ? "sections_only"
                      : "sections_with_parts";
                  setConfiguration((current) => ({ ...current, rosterStructure }));
                }}
              >
                <option value="sections_only">Sections only</option>
                <option value="sections_with_parts">Sections with parts</option>
              </select>
            </label>
            <p className="field-help">
              Sections only assigns members directly to sections, such as Flute or Trumpet. Sections
              with parts adds subdivisions, such as Trumpet 1 and Trumpet 2. Both structures support
              performer RSVPs, attendance, seating, and practice.
            </p>
            {configuration.rosterStructure === "sections_only" &&
            savedConfiguration?.rosterStructure !== "sections_only" ? (
              <p className="notice notice--warning" role="status">
                On save, members assigned to parts will move to their parent sections. Part
                subdivisions will be replaced by section assignments. Switching back starts with one
                part per section; previous subdivisions are not restored. Targeted audiences and
                seating groups will also use sections.
              </p>
            ) : null}
          </fieldset>
          <fieldset className="surface-card organization-settings-panel" disabled={busy}>
            <legend className="sr-only">{performerLabel} terminology</legend>
            <header className="panel-card-header">
              <h3>{performerLabel} terminology</h3>
            </header>
            <div className="field">
              <label htmlFor="roster-performer-label">{performerLabel} label</label>
              <input
                id="roster-performer-label"
                maxLength={50}
                required
                value={configuration.performerLabel}
                onChange={(event) => {
                  const performerLabelValue = event.target.value;
                  setConfiguration((current) => ({
                    ...current,
                    performerLabel: performerLabelValue,
                  }));
                }}
              />
              <span className="field-help">
                The name used for performing members throughout the Organization. For example:
                Singer, Musician, or Performer.
              </span>
            </div>
          </fieldset>
          <fieldset className="surface-card organization-settings-panel" disabled={busy}>
            <legend className="sr-only">Sections</legend>
            <header className="panel-card-header">
              <h3>Sections</h3>
            </header>
            <div className="roster-configuration-list">
              {configuration.sections.map((section, index) => {
                const hasAssignedMembers = assignedSectionCodes.has(section.code);
                const canManageAssignments =
                  savedConfiguration?.rosterStructure === "sections_only" &&
                  assignedProfilesByLabel.has(section.code);
                const referenced =
                  configuration.rosterStructure === "sections_only"
                    ? hasAssignedMembers
                    : configuration.voiceParts.some(
                        ({ sectionCode }) => sectionCode === section.code,
                      );
                return (
                  <div className="roster-configuration-row" key={`section-row-${String(index)}`}>
                    <label>
                      Code
                      <input
                        aria-label={`Section ${String(index + 1)} code`}
                        disabled={canManageAssignments}
                        maxLength={20}
                        required
                        value={section.code}
                        onChange={(event) => {
                          const previousCode = section.code;
                          const code = event.target.value;
                          setConfiguration((current) => {
                            const siblingSharesCode =
                              previousCode !== "" &&
                              current.sections.some(
                                (item, itemIndex) =>
                                  itemIndex !== index && item.code === previousCode,
                              );
                            return {
                              ...current,
                              sections: current.sections.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, code } : item,
                              ),
                              voiceParts:
                                siblingSharesCode || previousCode === ""
                                  ? current.voiceParts
                                  : current.voiceParts.map((item) =>
                                      item.sectionCode === previousCode
                                        ? { ...item, sectionCode: code }
                                        : item,
                                    ),
                            };
                          });
                        }}
                      />
                    </label>
                    <label>
                      Name
                      <input
                        aria-label={`Section ${String(index + 1)} name`}
                        maxLength={100}
                        required
                        value={section.name}
                        onChange={(event) => {
                          const name = event.target.value;
                          setConfiguration((current) => ({
                            ...current,
                            sections: current.sections.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, name } : item,
                            ),
                          }));
                        }}
                      />
                    </label>
                    <label>
                      Color
                      <input
                        aria-label={`Section ${String(index + 1)} color`}
                        type="color"
                        value={section.color}
                        onChange={(event) => {
                          const color = event.target.value;
                          setConfiguration((current) => ({
                            ...current,
                            sections: current.sections.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, color } : item,
                            ),
                          }));
                        }}
                      />
                    </label>
                    <label className="checkbox-row">
                      <input
                        checked={section.trackOnly}
                        disabled={
                          canManageAssignments || (!section.trackOnly && hasAssignedMembers)
                        }
                        title={
                          !section.trackOnly && hasAssignedMembers
                            ? `Reassign members in this section before marking it track-only.`
                            : undefined
                        }
                        type="checkbox"
                        onChange={(event) => {
                          const trackOnly = event.target.checked;
                          if (trackOnly && hasAssignedMembers) return;
                          setConfiguration((current) => ({
                            ...current,
                            sections: current.sections.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, trackOnly } : item,
                            ),
                          }));
                        }}
                      />
                      Track only
                    </label>
                    <button
                      className="button button--secondary button--control-height"
                      disabled={
                        !canManageAssignments && (configuration.sections.length === 1 || referenced)
                      }
                      title={referenced ? `Remove its ${partTerm} assignments first.` : undefined}
                      type="button"
                      onClick={() => {
                        if (canManageAssignments) {
                          openReassignment(section.code);
                          return;
                        }
                        setConfiguration((current) => ({
                          ...current,
                          sections: current.sections.filter((_, itemIndex) => itemIndex !== index),
                        }));
                      }}
                    >
                      {canManageAssignments ? "Manage assignments" : "Remove"}
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              className="button button--secondary"
              type="button"
              onClick={() => {
                setConfiguration((current) => {
                  const code = nextUniqueLabel(
                    "NEW",
                    new Set(current.sections.map((section) => section.code)),
                  );
                  return {
                    ...current,
                    sections: [
                      ...current.sections,
                      { code, color: "#475569", name: "New section", trackOnly: false },
                    ],
                  };
                });
              }}
            >
              Add section
            </button>
          </fieldset>

          {configuration.rosterStructure !== "sections_only" ? (
            <fieldset className="surface-card organization-settings-panel" disabled={busy}>
              <legend className="sr-only">Parts</legend>
              <header className="panel-card-header">
                <h3>Parts</h3>
              </header>
              <div className="roster-performer-list">
                {configuration.voiceParts.map((voicePart, index) => {
                  const assignedProfiles = assignedProfilesByLabel.get(voicePart.label) ?? [];
                  const assigned = assignedProfiles.length > 0;
                  return (
                    <fieldset
                      className="roster-performer-card"
                      key={`voice-part-row-${String(index)}`}
                    >
                      <legend className="roster-performer-card__legend">
                        <strong>{voicePart.fullName || voicePart.label}</strong>
                        <span
                          className={`status-pill roster-performer-card__status${assigned ? " roster-performer-card__status--assigned" : ""}`}
                        >
                          {assigned
                            ? `${String(assignedProfiles.length)} Profile${assignedProfiles.length === 1 ? "" : "s"} assigned`
                            : "No Profiles assigned"}
                        </span>
                      </legend>
                      <div className="roster-performer-card__fields">
                        <label>
                          Label
                          <input
                            aria-label={`${partLabel} ${String(index + 1)} label`}
                            disabled={assigned}
                            maxLength={50}
                            required
                            value={voicePart.label}
                            onChange={(event) => {
                              const label = event.target.value;
                              setConfiguration((current) => ({
                                ...current,
                                voiceParts: current.voiceParts.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, label } : item,
                                ),
                              }));
                            }}
                          />
                        </label>
                        <label>
                          Full name
                          <input
                            aria-label={`${partLabel} ${String(index + 1)} full name`}
                            maxLength={100}
                            required
                            value={voicePart.fullName}
                            onChange={(event) => {
                              const fullName = event.target.value;
                              setConfiguration((current) => ({
                                ...current,
                                voiceParts: current.voiceParts.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, fullName } : item,
                                ),
                              }));
                            }}
                          />
                        </label>
                        <label>
                          Section
                          <select
                            aria-label={`${partLabel} ${String(index + 1)} section`}
                            value={voicePart.sectionCode}
                            onChange={(event) => {
                              const sectionCode = event.target.value;
                              const targetSection = configuration.sections.find(
                                (item) => item.code === sectionCode,
                              );
                              if (assigned && targetSection?.trackOnly) return;
                              setConfiguration((current) => ({
                                ...current,
                                voiceParts: current.voiceParts.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, sectionCode } : item,
                                ),
                              }));
                            }}
                          >
                            {configuration.sections.map(({ code, name, trackOnly }) => (
                              <option
                                key={code}
                                value={code}
                                disabled={assigned && trackOnly}
                                title={
                                  assigned && trackOnly
                                    ? `Cannot move an assigned part into a track-only section.`
                                    : undefined
                                }
                              >
                                {name} {assigned && trackOnly ? "(Track-only)" : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="roster-performer-card__footer">
                        <p>
                          {assigned
                            ? `Move or clear assigned Profiles before removing this ${partTerm}.`
                            : configuration.voiceParts.length === 1
                              ? `This is the last ${partTerm}. Switch to Sections only to remove the final part.`
                              : `This ${partTerm} can be removed because it has no assigned Profiles.`}
                        </p>
                        <button
                          className="button button--secondary button--control-height"
                          type="button"
                          onClick={() => {
                            if (assigned) {
                              openReassignment(voicePart.label);
                              return;
                            }
                            if (configuration.voiceParts.length === 1) {
                              setConfiguration((current) => ({
                                ...current,
                                rosterStructure: "sections_only",
                              }));
                              return;
                            }
                            setConfiguration((current) => ({
                              ...current,
                              voiceParts: current.voiceParts.filter(
                                (_, itemIndex) => itemIndex !== index,
                              ),
                            }));
                          }}
                        >
                          {assigned
                            ? "Manage assignments"
                            : configuration.voiceParts.length === 1
                              ? "Use sections only"
                              : `Remove ${partTerm}`}
                        </button>
                      </div>
                    </fieldset>
                  );
                })}
              </div>
              <button
                className="button button--secondary"
                type="button"
                onClick={() => {
                  const firstSection = configuration.sections[0];
                  if (!firstSection) return;
                  setConfiguration((current) => {
                    const label = nextUniqueLabel(
                      "NEW",
                      new Set(current.voiceParts.map((voicePart) => voicePart.label)),
                    );
                    return {
                      ...current,
                      voiceParts: [
                        ...current.voiceParts,
                        { fullName: `New ${partTerm}`, label, sectionCode: firstSection.code },
                      ],
                    };
                  });
                }}
              >
                Add {partTerm}
              </button>
            </fieldset>
          ) : null}
        </div>
      )}
      <Dialog
        description={`Choose a new ${partTerm} assignment for these Profiles, or clear their assignments so this assignment can be removed.`}
        footer={
          <>
            <button
              className="button button--secondary"
              disabled={busy}
              onClick={() => {
                setReassigningLabel(null);
              }}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button--primary"
              disabled={busy || reassigningLabel === null}
              onClick={() => void reassignProfiles()}
              type="button"
            >
              {busy ? "Updating…" : "Apply assignments"}
            </button>
          </>
        }
        onClose={() => {
          if (!busy) setReassigningLabel(null);
        }}
        open={reassigningLabel !== null}
        title={reassigningLabel ? `Review ${reassigningLabel} assignments` : "Review assignments"}
      >
        {reassignmentError ? (
          <p className="notice notice--error" role="alert">
            {reassignmentError}
          </p>
        ) : null}
        <p>
          {reassigningLabel
            ? `${String(reassigningProfileCount)} Profile${reassigningProfileCount === 1 ? "" : "s"} currently ${reassigningProfileCount === 1 ? "uses" : "use"} ${reassigningLabel}. This change is saved immediately; the configuration save bar is only for section and ${partTerm} setup.`
            : "Review the affected Profiles before changing their assignments."}
        </p>
        <div className="field">
          <label htmlFor="roster-replacement-voice-part">Move assignments to</label>
          <select
            disabled={busy}
            id="roster-replacement-voice-part"
            value={replacementVoicePart}
            onChange={(event) => {
              setReplacementVoicePart(event.target.value);
            }}
          >
            <option value="">No {partTerm} (clear assignment)</option>
            {(() => {
              const activeConfig = savedConfiguration ?? configuration;
              const allParts = savedConfiguration?.voiceParts ?? configuration?.voiceParts ?? [];
              const assignableParts = activeConfig
                ? getAssignableVoiceParts(activeConfig.sections, allParts)
                : allParts;
              return assignableParts
                .filter(({ label }) => label !== reassigningLabel)
                .map(({ label, fullName }) => (
                  <option key={label} value={label}>
                    {label} — {fullName}
                  </option>
                ));
            })()}
          </select>
        </div>
        <ul className="account-list">
          {(reassigningLabel ? (assignedProfilesByLabel.get(reassigningLabel) ?? []) : []).map(
            (profile) => (
              <li key={profile.id}>
                <strong>{profile.displayName}</strong>
                <span>{profile.globalStatus === "Idle" ? "On Break" : profile.globalStatus}</span>
              </li>
            ),
          )}
        </ul>
      </Dialog>
    </section>
  );
}
