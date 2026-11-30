import type { OrganizationProfile } from "@choir/contracts";
import { getDirectoryListingReason, isProfileDirectoryListed } from "@choir/domain";
import {
  DataTable,
  DropdownMenu,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  useConfirmation,
} from "@choir/ui";
import { VoicePartBalance } from "./shared";
import { parseRosterStatusFilter, statusLabel } from "./utils";
import { RosterCardDetails, RosterCardMetadata, RosterDeliveryStatus } from "./RosterCardDetails";
import { ProfileEditorDialog } from "../ProfileEditor";
import { ProfileAvatarButton } from "../ProfileAvatarButton";
import { ProfilePhotoViewerDialog } from "../ProfilePhotoViewerDialog";
import { RosterImportDialog } from "./RosterImportDialog";
import { RosterAutomationSettings } from "../../RosterAutomationSettings";
import { RosterConfiguration } from "../../RosterConfiguration";
import { OrganizationMfaPrompt } from "../../OrganizationMfaPrompt";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { DeleteProfileDialog } from "./DeleteProfileDialog";
import { RosterConfigurationDraftProvider } from "../../RosterConfigurationDraftProvider";
import { ResolveDuplicateDialog } from "../../ResolveDuplicateDialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { appQueryClient, startOrganizationImpersonation } from "../../../api";
import type { RosterPageModel } from "./hooks";

type RosterSection = "roster" | "settings" | "automation";

// eslint-disable-next-line complexity -- render composition preserves the existing screen's independent states and dialogs.
export function RosterPageView({
  initialSection = "roster",
  model,
}: {
  readonly initialSection?: RosterSection;
  readonly model: RosterPageModel;
}) {
  const { partLabel } = useOrganizationTerminology();
  const [activeTab, setActiveTab] = useState<RosterSection>(initialSection);
  const [resolveDuplicateOpen, setResolveDuplicateOpen] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<{ displayName: string; src: string } | null>(null);
  const {
    baselineFolderNumbers,
    busy,
    bulkBusy,
    bulkUpdateProfiles,
    clearRosterFilters,
    closeDialog,
    dialogOpen,
    editingId,
    editingProfileRecord,
    enabled,
    error,
    filteredProfiles,
    importDialogOpen,
    onPhotoPendingChange,
    onRegisterPhotoSave,
    openCreate,
    openEdit,
    performanceHistory,
    profile,
    profileActivity,
    profileDeliveries,
    profileDues,
    profileEmail,
    profileFolderNumbers,
    profilePhotoFileId,
    profileStatusHistory,
    profileTab,
    query,
    resetFeedback,
    resettingProfileId,
    roster,
    saveProfile,
    selectedProfileIds,
    selectedVoiceFilters,
    sendPasswordReset,
    setError,
    setImportDialogOpen,
    setPerformanceHistory,
    setProfile,
    setProfileActivity,
    setProfileDues,
    setProfileEmail,
    setProfileDeliveries,
    setProfileFolderNumbers,
    setProfilePhotoFileId,
    setProfileTab,
    setQuery,
    setRoster,
    setShowHidden,
    setStatusFilter,
    setSuccess,
    showHidden,
    statusFilter,
    success,
    toggleProfileSelection,
    toggleVisibleProfileSelection,
    toggleVoiceFilter,
  } = model;
  const membershipByProfileId = useMemo<Map<string, { readonly email: string }>>(() => {
    if (roster.status !== "ready") return new Map();
    return new Map(
      roster.memberships.map((membership) => [membership.profileId, { email: membership.email }]),
    );
  }, [roster]);
  const linkedMembership = useMemo(() => {
    if (roster.status !== "ready" || !editingId) return undefined;
    return roster.memberships.find((membership) => membership.profileId === editingId);
  }, [editingId, roster]);
  const adminProfileIds = useMemo(() => {
    if (roster.status !== "ready") return new Set<string>();
    return new Set(
      roster.memberships
        .filter((membership) => membership.role === "administrator" || membership.role === "owner")
        .map((membership) => membership.profileId),
    );
  }, [roster]);
  const isEditingAdmin = useMemo(() => {
    if (roster.status !== "ready" || !editingId) return false;
    return roster.memberships.some(
      (membership) =>
        membership.profileId === editingId &&
        (membership.role === "administrator" || membership.role === "owner"),
    );
  }, [editingId, roster]);

  const { confirm, confirmationDialog } = useConfirmation();

  async function handleArchiveProfile(candidate: OrganizationProfile) {
    const confirmed = await confirm({
      confirmLabel: "Archive Profile",
      description: `Archiving hides ${candidate.displayName} from the active roster while preserving all historical attendance, dues, folder assignments, and voting records. You can restore archived profiles at any time.`,
      destructive: true,
      title: `Archive ${candidate.displayName}?`,
    });
    if (confirmed) {
      await model.archiveProfile(candidate.id);
    }
  }

  const [deleteCandidate, setDeleteCandidate] = useState<OrganizationProfile | null>(null);

  function handleDeleteProfile(candidate: OrganizationProfile) {
    setDeleteCandidate(candidate);
  }

  const selectAllVisibleRef = useRef<HTMLInputElement>(null);
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterPageSize, setRosterPageSize] = useState(50);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset page on filter change
    setRosterPage(1);
  }, [filteredProfiles.length, query, selectedVoiceFilters, showHidden, statusFilter]);

  const visibleProfileIds = filteredProfiles.map((candidate) => candidate.id);
  const selectedVisibleCount = visibleProfileIds.filter((profileId) =>
    selectedProfileIds.includes(profileId),
  ).length;
  const allVisibleSelected =
    visibleProfileIds.length > 0 && selectedVisibleCount === visibleProfileIds.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;
  useEffect(() => {
    if (selectAllVisibleRef.current) {
      selectAllVisibleRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);
  function profileContactEmail(candidate: OrganizationProfile): string {
    return candidate.email || (membershipByProfileId.get(candidate.id)?.email ?? "");
  }

  const heading = (
    <div className="page-heading page-heading--actions roster-page-heading">
      <div>
        <h1>Roster</h1>
        <p className="page-heading__description">
          {roster.status === "ready"
            ? `${String(filteredProfiles.length)} profiles`
            : "Manage profiles, section assignments, and member statuses."}
        </p>
      </div>
      {enabled && activeTab === "roster" ? (
        <button className="button button--primary" onClick={openCreate} type="button">
          Add Profile
        </button>
      ) : null}
    </div>
  );
  if (!enabled) {
    return (
      <>
        {heading}
        <OrganizationMfaPrompt message="Verify Organization MFA to manage the roster." />
      </>
    );
  }
  return (
    <RosterConfigurationDraftProvider
      enabled={enabled}
      onConfigurationSaved={model.applyRosterConfiguration}
    >
      {heading}
      <Tabs onValueChange={setActiveTab} value={activeTab}>
        <TabsList aria-label="Roster sections" as="nav" className="ticketing-tabs roster-page-tabs">
          <TabsTrigger
            aria-controls="roster-directory-panel"
            id="roster-directory-tab"
            value="roster"
          >
            Roster
          </TabsTrigger>
          <TabsTrigger
            aria-controls="roster-settings-panel"
            id="roster-settings-tab"
            value="settings"
          >
            Settings
          </TabsTrigger>
          <TabsTrigger
            aria-controls="roster-automation-panel"
            id="roster-automation-tab"
            value="automation"
          >
            Roster automation
          </TabsTrigger>
        </TabsList>
        <TabsContent
          aria-labelledby="roster-settings-tab"
          id="roster-settings-panel"
          value="settings"
        >
          <RosterConfiguration enabled={enabled} />
        </TabsContent>
        <TabsContent
          aria-labelledby="roster-automation-tab"
          id="roster-automation-panel"
          value="automation"
        >
          <RosterAutomationSettings enabled={enabled} />
        </TabsContent>
        <TabsContent
          aria-labelledby="roster-directory-tab"
          id="roster-directory-panel"
          className="roster-directory-panel"
          value="roster"
        >
          <div className="page-toolbar">
            <div className="page-toolbar__actions">
              <a
                className="button button--secondary"
                download
                href="/api/organization/profiles/export.csv"
              >
                Export CSV
              </a>
              <button
                className="button button--secondary"
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setImportDialogOpen(true);
                }}
                type="button"
              >
                Import CSV
              </button>
            </div>
          </div>

          {error && !dialogOpen && !importDialogOpen ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}
          {success ? (
            <p className="notice notice--success" role="status">
              {success}
            </p>
          ) : null}
          {roster.status === "loading" ? <p role="status">Loading roster…</p> : null}
          {roster.status === "error" ? (
            <p className="notice notice--error" role="alert">
              The Organization roster could not be loaded.
            </p>
          ) : null}
          {roster.status === "ready" ? (
            <>
              <VoicePartBalance
                configuration={roster.configuration}
                onToggle={toggleVoiceFilter}
                partLabel={partLabel}
                profiles={showHidden ? roster.profiles : roster.profiles.filter((p) => !p.hidden)}
                selectedFilters={selectedVoiceFilters}
              />
              <div className="roster-filter-row">
                <label className="search-field">
                  <span className="sr-only">Search Profiles</span>
                  <input
                    onChange={(event) => {
                      setQuery(event.target.value);
                    }}
                    placeholder="Search by name or email"
                    type="search"
                    value={query}
                  />
                </label>
                <label className="field roster-filter-row__status">
                  <span className="sr-only">Filter by status</span>
                  <select
                    aria-label="Filter by status"
                    onChange={(event) => {
                      setStatusFilter(parseRosterStatusFilter(event.target.value));
                    }}
                    value={statusFilter}
                  >
                    <option value="all">All statuses</option>
                    <option value="Active">Active</option>
                    <option value="Idle">On Break</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </label>
                <label className="checkbox-row roster-filter-row__hidden">
                  <input
                    checked={showHidden}
                    onChange={(event) => {
                      setShowHidden(event.target.checked);
                    }}
                    type="checkbox"
                  />
                  Include off-roster profiles
                </label>
                {query ||
                selectedVoiceFilters.length > 0 ||
                statusFilter !== "all" ||
                showHidden ? (
                  <button
                    className="button button--secondary button--control-height"
                    onClick={clearRosterFilters}
                    type="button"
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
              <div className="table-heading">
                <h2>Profiles</h2>
                <span>{filteredProfiles.length} shown</span>
              </div>
              {selectedVisibleCount > 0 ? (
                <div
                  className="roster-bulk-actions"
                  aria-label="Bulk profile actions"
                  role="region"
                >
                  <div>
                    <strong>{selectedVisibleCount} selected</strong>
                    <p>
                      Status actions take manual control. Directory actions only change visibility.
                    </p>
                  </div>
                  <div className="roster-bulk-actions__buttons">
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "status", value: "Active" });
                      }}
                      type="button"
                    >
                      {bulkBusy ? "Updating…" : "Set active"}
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "status", value: "Idle" });
                      }}
                      type="button"
                    >
                      Set On Break
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "status", value: "Inactive" });
                      }}
                      type="button"
                    >
                      Set inactive
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "directory", value: true });
                      }}
                      type="button"
                    >
                      List in directory
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "directory", value: false });
                      }}
                      type="button"
                    >
                      Remove from directory
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "hidden", value: true });
                      }}
                      type="button"
                    >
                      Exclude from roster
                    </button>
                    <button
                      className="button button--secondary"
                      disabled={bulkBusy}
                      onClick={() => {
                        void bulkUpdateProfiles({ kind: "hidden", value: false });
                      }}
                      type="button"
                    >
                      Return to roster
                    </button>
                  </div>
                </div>
              ) : null}
              <DataTable
                columns={[
                  {
                    header: "Select",
                    className: "roster-table__selection",
                    headerContent: (
                      <input
                        aria-label="Select all matching profiles"
                        checked={allVisibleSelected}
                        disabled={visibleProfileIds.length === 0 || bulkBusy}
                        onChange={(event) => {
                          toggleVisibleProfileSelection(visibleProfileIds, event.target.checked);
                        }}
                        ref={selectAllVisibleRef}
                        type="checkbox"
                      />
                    ),
                    id: "selection",
                    mobileLabel: "Select",
                    render: (candidate) => (
                      <label
                        className="roster-profile-select"
                        onClick={(event) => {
                          event.stopPropagation();
                        }}
                      >
                        <input
                          aria-label={`Select ${candidate.displayName}`}
                          checked={selectedProfileIds.includes(candidate.id)}
                          disabled={bulkBusy}
                          onChange={(event) => {
                            toggleProfileSelection(candidate.id, event.target.checked);
                          }}
                          type="checkbox"
                        />
                      </label>
                    ),
                  },
                  {
                    header: "Name",
                    className: "roster-table__identity",
                    id: "name",
                    render: (candidate, { presentation }) => (
                      <span className="roster-profile-name">
                        <ProfileAvatarButton
                          displayName={candidate.displayName}
                          onOpenViewer={(src) => {
                            setViewerPhoto({ displayName: candidate.displayName, src });
                          }}
                          photoFileId={candidate.photoFileId}
                          size={presentation === "card" ? 40 : 32}
                        />
                        <span className="roster-profile-identity">
                          <strong>{candidate.displayName}</strong>
                          {presentation === "card" ? (
                            <RosterCardMetadata profile={candidate} partLabel={partLabel} />
                          ) : null}
                          <span className="roster-profile-identity__email">
                            {profileContactEmail(candidate) ? (
                              <a href={`mailto:${profileContactEmail(candidate)}`}>
                                {profileContactEmail(candidate)}
                              </a>
                            ) : (
                              "No email"
                            )}
                          </span>
                          {presentation === "card" &&
                          (candidate.providerEmailSuppressed || candidate.doNotEmail) ? (
                            <RosterDeliveryStatus profile={candidate} />
                          ) : null}
                          {presentation === "table" && membershipByProfileId.has(candidate.id) ? (
                            <span className="roster-profile-identity__account">
                              Linked login account
                            </span>
                          ) : null}
                        </span>
                        {candidate.isSectionLeader ? (
                          <Tooltip content="Section leader">
                            <span
                              className="roster-section-leader"
                              role="img"
                              aria-label="Section leader"
                              tabIndex={0}
                            >
                              ★
                            </span>
                          </Tooltip>
                        ) : null}
                      </span>
                    ),
                    sortValue: (candidate) => candidate.displayName,
                  },
                  {
                    header: "Email address",
                    id: "email",
                    className: "roster-table__secondary",
                    render: (candidate) => {
                      const email =
                        candidate.email || membershipByProfileId.get(candidate.id)?.email;
                      return email ? <a href={`mailto:${email}`}>{email}</a> : "No email";
                    },
                    sortValue: (candidate) =>
                      candidate.email || (membershipByProfileId.get(candidate.id)?.email ?? ""),
                  },
                  {
                    header: "Login account",
                    id: "account",
                    className: "roster-table__secondary",
                    render: (candidate) =>
                      membershipByProfileId.has(candidate.id) ? "Linked" : "Unlinked",
                    sortValue: (candidate) =>
                      membershipByProfileId.has(candidate.id) ? "Linked" : "Unlinked",
                  },
                  {
                    header: partLabel,
                    id: "voicePart",
                    className: "roster-table__part",
                    render: (candidate) => candidate.voicePart || "Not assigned",
                    sortValue: (candidate) => candidate.voicePart,
                  },
                  {
                    header: "Status",
                    id: "status",
                    className: "roster-table__status",
                    render: (candidate) => (
                      <span className="status-pill-group">
                        <span
                          className={
                            candidate.globalStatus === "Active" ? undefined : "status-pill"
                          }
                        >
                          {statusLabel(candidate.globalStatus)}
                        </span>
                        {candidate.hidden ? (
                          <span className="status-pill status-pill--hidden">Off roster</span>
                        ) : null}
                      </span>
                    ),
                    sortValue: (candidate) =>
                      `${candidate.hidden ? "1" : "0"}-${statusLabel(candidate.globalStatus)}`,
                  },
                  {
                    header: "Email delivery",
                    id: "delivery",
                    className: "roster-table__secondary",
                    render: (candidate) => {
                      if (candidate.providerEmailSuppressed) {
                        return (
                          <span
                            className="status-pill status-pill--suppressed"
                            title="Provider suppression is active. Contact a Platform Administrator to release local provider suppression after the address issue is resolved."
                          >
                            Suppressed
                          </span>
                        );
                      }
                      if (candidate.doNotEmail) {
                        return (
                          <span
                            className="status-pill status-pill--warning"
                            title={`Email delivery disabled${candidate.bounceReason ? `: ${candidate.bounceReason}` : ""}`}
                          >
                            Blocked
                          </span>
                        );
                      }
                      if (candidate.receiveAllCommunications) {
                        return (
                          <span
                            className="status-pill status-pill--info"
                            title="Always copied on organization emails and automatic event reminders (even without a singing part or RSVP)."
                          >
                            Always copied
                          </span>
                        );
                      }
                      return "Allowed";
                    },
                    sortValue: (candidate) =>
                      candidate.providerEmailSuppressed
                        ? "Suppressed"
                        : candidate.doNotEmail
                          ? "Blocked"
                          : candidate.receiveAllCommunications
                            ? "Always copied"
                            : "Allowed",
                  },
                  {
                    header: "Directory listing",
                    id: "directory",
                    className: "roster-table__secondary",
                    render: (candidate) => {
                      const listed = isProfileDirectoryListed(candidate);
                      const reason = getDirectoryListingReason(candidate);
                      return (
                        <span title={reason ?? undefined}>{listed ? "Listed" : "Not listed"}</span>
                      );
                    },
                    sortValue: (candidate) => (isProfileDirectoryListed(candidate) ? 1 : 0),
                  },
                  {
                    header: "Actions",
                    id: "actions",
                    mobileLabel: "Manage",
                    render: (candidate, { presentation }) => {
                      const isCandidateAdmin = adminProfileIds.has(candidate.id);
                      return (
                        <div
                          className="table-actions roster-row-actions"
                          onClick={(event) => {
                            event.stopPropagation();
                          }}
                        >
                          {presentation === "card" ? (
                            <RosterCardDetails
                              profile={candidate}
                              linked={membershipByProfileId.has(candidate.id)}
                            />
                          ) : null}
                          <button
                            title={`Edit profile ${candidate.displayName}`}
                            className="button button--secondary button--small roster-row-actions__edit"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(candidate);
                            }}
                            type="button"
                          >
                            Edit
                          </button>
                          <DropdownMenu
                            accessibleLabel={`More actions for ${candidate.displayName}`}
                            items={[
                              {
                                label: "Edit profile",
                                onSelect: () => {
                                  openEdit(candidate);
                                },
                              },
                              ...(!isCandidateAdmin
                                ? [
                                    {
                                      label: "Impersonate",
                                      onSelect: () => {
                                        void (async () => {
                                          try {
                                            await startOrganizationImpersonation(candidate.id);
                                            appQueryClient.clear();
                                            window.location.href = "/dashboard";
                                          } catch (err: unknown) {
                                            setError(
                                              err instanceof Error
                                                ? err.message
                                                : "Could not begin impersonation.",
                                            );
                                          }
                                        })();
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: candidate.hidden
                                  ? candidate.globalStatus === "Inactive"
                                    ? "Restore"
                                    : "Return to roster"
                                  : "Archive",
                                onSelect: () => {
                                  if (candidate.hidden) {
                                    if (candidate.globalStatus === "Inactive") {
                                      void model.restoreProfile(candidate.id);
                                    } else {
                                      void model.returnProfileToRoster(candidate.id);
                                    }
                                  } else {
                                    void handleArchiveProfile(candidate);
                                  }
                                },
                              },
                              ...(!isCandidateAdmin
                                ? [
                                    {
                                      label: "Delete",
                                      onSelect: () => {
                                        handleDeleteProfile(candidate);
                                      },
                                    },
                                  ]
                                : []),
                            ]}
                            trigger={
                              <button
                                className="button button--secondary button--small"
                                type="button"
                              >
                                <span aria-hidden="true">⋯</span>
                              </button>
                            }
                          />
                        </div>
                      );
                    },
                  },
                ]}
                emptyMessage={query ? "No profiles match your search" : "No profiles yet"}
                initialSort={{ columnId: "name", direction: "asc" }}
                isRowInteractive={(_candidate, { presentation }) => presentation === "table"}
                keySelector={(candidate) => candidate.id}
                onRowClick={openEdit}
                pagination={{
                  onPageChange: setRosterPage,
                  onPageSizeChange: (nextSize) => {
                    setRosterPageSize(nextSize);
                    setRosterPage(1);
                  },
                  page: rosterPage,
                  pageSize: rosterPageSize,
                  pageSizeOptions: [25, 50, 100],
                }}
                rowLabel={(candidate) => `Edit profile ${candidate.displayName}`}
                rows={filteredProfiles}
              />
            </>
          ) : null}
        </TabsContent>
      </Tabs>

      <ProfileEditorDialog
        baselineFolderNumbers={baselineFolderNumbers}
        busy={busy}
        editingId={editingId}
        editingProfileRecord={editingProfileRecord}
        error={error}
        linkedMembership={linkedMembership}
        onArchive={
          editingId && editingProfileRecord
            ? () => {
                void handleArchiveProfile(editingProfileRecord);
              }
            : undefined
        }
        onClose={closeDialog}
        onDeletePermanently={
          editingId && editingProfileRecord && !isEditingAdmin
            ? () => {
                handleDeleteProfile(editingProfileRecord);
              }
            : undefined
        }
        onImpersonate={() => {
          if (!editingId) return;
          void (async () => {
            try {
              await startOrganizationImpersonation(editingId);
              appQueryClient.clear();
              window.location.href = "/dashboard";
            } catch (err: unknown) {
              setError(err instanceof Error ? err.message : "Could not begin impersonation.");
            }
          })();
        }}
        onPhotoChanged={(fileId) => {
          setProfilePhotoFileId(fileId);
          setRoster((current) =>
            current.status === "ready"
              ? {
                  ...current,
                  profiles: current.profiles.map((candidate) =>
                    candidate.id === editingId ? { ...candidate, photoFileId: fileId } : candidate,
                  ),
                }
              : current,
          );
        }}
        onPhotoPendingChange={onPhotoPendingChange}
        onRegisterPhotoSave={onRegisterPhotoSave}
        onResolveDuplicate={() => {
          setResolveDuplicateOpen(true);
        }}
        onRestore={
          editingId
            ? () => {
                void model.restoreProfile(editingId);
              }
            : undefined
        }
        open={dialogOpen}
        performanceHistory={performanceHistory}
        profile={profile}
        profileActivity={profileActivity}
        profileDeliveries={profileDeliveries}
        profileDues={profileDues}
        profileEmail={profileEmail}
        profileFolderNumbers={profileFolderNumbers}
        profilePhotoFileId={profilePhotoFileId}
        profileStatusHistory={profileStatusHistory}
        profileTab={profileTab}
        resetFeedback={resetFeedback}
        resettingProfileId={resettingProfileId}
        rosterConfiguration={roster.status === "ready" ? roster.configuration : undefined}
        rosterMemberships={roster.status === "ready" ? roster.memberships : []}
        rosterReady={roster.status === "ready"}
        saveProfile={saveProfile}
        sendPasswordReset={sendPasswordReset}
        setPerformanceHistory={setPerformanceHistory}
        setProfile={setProfile}
        setProfileActivity={setProfileActivity}
        setProfileDeliveries={setProfileDeliveries}
        setProfileDues={setProfileDues}
        setProfileEmail={setProfileEmail}
        setProfileFolderNumbers={setProfileFolderNumbers}
        setProfilePhotoFileId={setProfilePhotoFileId}
        setProfileTab={setProfileTab}
      />
      {editingId && linkedMembership && roster.status === "ready" ? (
        <ResolveDuplicateDialog
          allProfiles={roster.profiles}
          linkedProfileIds={
            new Set(roster.memberships.flatMap((m) => (m.profileId ? [m.profileId] : [])))
          }
          membershipEmail={linkedMembership.email}
          membershipId={linkedMembership.id}
          membershipName={profile.displayName || linkedMembership.name}
          onClose={() => {
            setResolveDuplicateOpen(false);
          }}
          onReconciled={() => {
            setResolveDuplicateOpen(false);
            closeDialog();
            setSuccess("Duplicate Profile successfully resolved and merged.");
            void model.refreshRoster();
          }}
          open={resolveDuplicateOpen}
          sourceProfileId={editingId}
        />
      ) : null}
      <RosterImportDialog model={model} partLabel={partLabel} />
      <ProfilePhotoViewerDialog
        displayName={viewerPhoto?.displayName ?? ""}
        isOpen={viewerPhoto !== null}
        onClose={() => {
          setViewerPhoto(null);
        }}
        photoSrc={viewerPhoto?.src ?? null}
      />
      <DeleteProfileDialog
        candidate={deleteCandidate}
        onCancel={() => {
          setDeleteCandidate(null);
        }}
        onConfirm={(contacts) => {
          if (!deleteCandidate) return;
          const profileId = deleteCandidate.id;
          setDeleteCandidate(null);
          void model.deleteProfilePermanently(profileId, contacts);
        }}
      />
      {confirmationDialog}
    </RosterConfigurationDraftProvider>
  );
}
