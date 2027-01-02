import type {
  CurrentAuthSession,
  OrganizationAuthStatusResponse,
  OrganizationInvitationSummary,
  OrganizationMembershipSummary,
  OrganizationProfile,
} from "@choir/contracts";
import { allowedRoleOptionsForActor } from "@choir/domain";
import { DataTable, Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";
import { VoicePartBalance } from "./shared";
import { parseRosterStatusFilter } from "./utils";
import { RosterBulkActionsBar } from "./RosterBulkActionsBar";
import { buildRosterTableColumns } from "./RosterColumns";
import {
  RosterEmailNotificationActiveChips,
  RosterEmailNotificationFilter,
} from "./RosterEmailNotificationFilter";
import { ProfileEditorDialog } from "../ProfileEditor";
import { ProfilePhotoViewerDialog } from "../ProfilePhotoViewerDialog";
import { RosterImportDialog } from "./RosterImportDialog";
import { RosterInviteLinksSection } from "./RosterInviteLinksSection";
import { RosterAutomationSettings } from "../../RosterAutomationSettings";
import { RosterConfiguration } from "../../RosterConfiguration";
import { OrganizationMfaPrompt } from "../../OrganizationMfaPrompt";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { ArchiveProfileDialog } from "./ArchiveProfileDialog";
import { DeleteProfileDialog } from "./DeleteProfileDialog";
import { RosterConfigurationDraftProvider } from "../../RosterConfigurationDraftProvider";
import { ResolveDuplicateDialog } from "../../ResolveDuplicateDialog";
import {
  ChangeMemberRoleDialog,
  InviteMemberDialog,
  LinkMembershipDialog,
  PendingInvitationsPanel,
  UnlinkedMembershipsPanel,
  formatInvitationCreatedMessage,
  isSelfMembership,
  membershipRoleLabel,
} from "../MembershipAccess";
import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentSession } from "../../../api/account";
import { AuthApiError } from "../../../api/client";
import {
  cancelOrganizationInvitation,
  updateOrganizationBoxOfficeAccess,
  updateOrganizationWebsiteAccess,
} from "../../../api/organization";
import { startOrganizationImpersonation } from "../../../api/profiles";
import { appQueryClient } from "../../../api/queryClient";
import type { RosterPageModel } from "./hooks";
import type { RosterAccessFilter, RosterSection } from "./types";

function parseRosterAccessFilter(value: string): RosterAccessFilter {
  if (
    value === "linked" ||
    value === "invited" ||
    value === "unlinked" ||
    value === "admins" ||
    value === "websiteEditors" ||
    value === "boxOffice"
  ) {
    return value;
  }
  return "all";
}

// eslint-disable-next-line complexity -- render composition preserves the existing screen's independent states and dialogs.
export function RosterPageView({
  actorRole = "administrator",
  initialSection = "roster",
  model,
}: {
  readonly actorRole?: OrganizationAuthStatusResponse["role"];
  readonly initialSection?: RosterSection;
  readonly model: RosterPageModel;
}) {
  const { partLabel } = useOrganizationTerminology();
  const [tabOverride, setTabOverride] = useState<{
    readonly base: RosterSection;
    readonly active: RosterSection;
  } | null>(null);
  const activeTab = tabOverride?.base === initialSection ? tabOverride.active : initialSection;
  function setActiveTab(next: RosterSection) {
    setTabOverride({ active: next, base: initialSection });
  }
  const [resolveDuplicateOpen, setResolveDuplicateOpen] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<{ displayName: string; src: string } | null>(null);
  const [inviteDialogState, setInviteDialogState] = useState<{
    readonly email: string;
    readonly title?: string;
  } | null>(null);
  const [roleDialogMembership, setRoleDialogMembership] =
    useState<OrganizationMembershipSummary | null>(null);
  const [linkDialogProfile, setLinkDialogProfile] = useState<OrganizationProfile | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentAuthSession | null>(null);

  const {
    accessFilter,
    baselineFolderNumbers,
    busy,
    bulkBusy,
    bulkUpdateProfiles,
    clearEmailNotificationFilters,
    clearRosterFilters,
    closeDialog,
    dialogOpen,
    editingId,
    editingProfileRecord,
    emailDeliverableOnly,
    emailNotificationCounts,
    emailNotificationFilters,
    emailNotificationMode,
    enabled,
    error,
    filteredProfiles,
    importDialogOpen,
    membershipByProfileId,
    onPhotoPendingChange,
    onRegisterPhotoSave,
    openCreate,
    openEdit,
    pendingInvitationByEmail,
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
    rosterTotalProfilesCount,
    saveProfile,
    selectedProfileIds,
    selectedVoiceFilters,
    sendPasswordReset,
    setAccessFilter,
    setEmailDeliverableOnly,
    setEmailNotificationMode,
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
    toggleEmailNotificationFilter,
    toggleProfileSelection,
    toggleVisibleProfileSelection,
    toggleVoiceFilter,
    unlinkedMemberships,
  } = model;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getCurrentSession(controller.signal)
      .then((session) => {
        setCurrentUser(session);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCurrentUser(null);
      });
    return () => {
      controller.abort();
    };
  }, [enabled]);
  const linkedMembership = useMemo(() => {
    if (roster.status !== "ready" || !editingId) return undefined;
    return membershipByProfileId.get(editingId);
  }, [editingId, membershipByProfileId, roster.status]);
  const editingPendingInvitation = useMemo(() => {
    if (linkedMembership || !editingProfileRecord?.email) return undefined;
    return pendingInvitationByEmail.get(editingProfileRecord.email.trim().toLowerCase());
  }, [editingProfileRecord, linkedMembership, pendingInvitationByEmail]);
  const unlinkedAdminsCount = useMemo(
    () =>
      unlinkedMemberships.filter((m) => m.role === "owner" || m.role === "administrator").length,
    [unlinkedMemberships],
  );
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

  async function handleCancelInvitation(invitation: OrganizationInvitationSummary) {
    const confirmed = await confirm({
      confirmLabel: "Cancel invitation",
      description: `Cancel the pending invitation for ${invitation.email}? They will no longer be able to accept it.`,
      destructive: true,
      title: `Cancel invitation for ${invitation.email}?`,
    });
    if (!confirmed) return;
    setError(null);
    setSuccess(null);
    try {
      await cancelOrganizationInvitation(invitation.id);
      setSuccess(`Invitation for ${invitation.email} canceled.`);
      await model.refreshRoster();
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "The Organization invitation could not be canceled.",
      );
    }
  }

  async function handleToggleWebsiteAccess(membership: OrganizationMembershipSummary) {
    const nextEnabled = membership.websiteEditor !== true;
    setError(null);
    setSuccess(null);
    try {
      await updateOrganizationWebsiteAccess(membership.id, nextEnabled);
      setSuccess(nextEnabled ? "Website Editor access granted." : "Website Editor access removed.");
      await model.refreshRoster();
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError ? err.message : "Website Editor access could not be updated.",
      );
    }
  }

  async function handleToggleBoxOfficeAccess(membership: OrganizationMembershipSummary) {
    const nextEnabled = membership.boxOffice !== true;
    setError(null);
    setSuccess(null);
    try {
      await updateOrganizationBoxOfficeAccess(membership.id, nextEnabled);
      setSuccess(nextEnabled ? "Box Office access granted." : "Box Office access removed.");
      await model.refreshRoster();
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError ? err.message : "Box Office access could not be updated.",
      );
    }
  }

  function handleRoleUpdated(updatedMembership: OrganizationMembershipSummary, wasSelf: boolean) {
    setRoster((current) =>
      current.status === "ready"
        ? {
            ...current,
            memberships: current.memberships.map((candidate) =>
              candidate.id === updatedMembership.id ? updatedMembership : candidate,
            ),
          }
        : current,
    );
    setSuccess(
      `Role updated to ${membershipRoleLabel(updatedMembership.role)} for ${updatedMembership.name}.`,
    );
    if (wasSelf && typeof window !== "undefined" && typeof window.location.reload === "function") {
      window.location.reload();
    }
  }

  const [archiveCandidate, setArchiveCandidate] = useState<OrganizationProfile | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<OrganizationProfile | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function handleArchiveProfile(candidate: OrganizationProfile) {
    setArchiveError(null);
    setArchiveCandidate(candidate);
  }

  function handleDeleteProfile(candidate: OrganizationProfile) {
    setDeleteError(null);
    setDeleteCandidate(candidate);
  }

  const selectAllVisibleRef = useRef<HTMLInputElement>(null);
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterPageSize, setRosterPageSize] = useState(50);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset page on filter change
    setRosterPage(1);
  }, [
    accessFilter,
    emailDeliverableOnly,
    emailNotificationFilters,
    emailNotificationMode,
    filteredProfiles.length,
    query,
    selectedVoiceFilters,
    showHidden,
    statusFilter,
  ]);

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
    <div className="page-heading roster-page-heading">
      <div>
        <h1>Roster</h1>
        <p className="page-heading__description">
          {roster.status === "ready"
            ? `${String(filteredProfiles.length)} profiles`
            : "Manage profiles, section assignments, and member statuses."}
        </p>
      </div>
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
            aria-controls="roster-invitations-panel"
            id="roster-invitations-tab"
            value="invitations"
          >
            Invitations &amp; links
            {unlinkedMemberships.length > 0 ? ` (${String(unlinkedMemberships.length)})` : ""}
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
          aria-labelledby="roster-invitations-tab"
          className="settings-stack"
          id="roster-invitations-panel"
          value="invitations"
        >
          {success ? (
            <p className="notice notice--success" role="status">
              {success}
            </p>
          ) : null}
          <RosterInviteLinksSection mfaBlocked={false} />
          <PendingInvitationsPanel
            actorRole={actorRole}
            enabled={enabled}
            onInviteClick={() => {
              setInviteDialogState({ email: "" });
            }}
          />
          {roster.status === "ready" ? (
            <UnlinkedMembershipsPanel memberships={roster.memberships} profiles={roster.profiles} />
          ) : null}
        </TabsContent>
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
              <button className="button button--primary" onClick={openCreate} type="button">
                Add Profile
              </button>
              <button
                className="button button--secondary"
                onClick={() => {
                  setInviteDialogState({ email: "" });
                }}
                type="button"
              >
                Invite
              </button>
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
              <a
                className="button button--secondary"
                download
                href="/api/organization/profiles/export.csv"
              >
                Export CSV
              </a>
            </div>
          </div>

          {error && !dialogOpen && !importDialogOpen && !archiveCandidate && !deleteCandidate ? (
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
              {unlinkedMemberships.length > 0 ? (
                <aside
                  aria-label="Unlinked portal accounts"
                  className="notice notice--warning"
                  role="status"
                >
                  <div>
                    <strong>
                      {unlinkedMemberships.length === 1
                        ? "1 portal account is not linked to a Roster Profile"
                        : `${String(unlinkedMemberships.length)} portal accounts are not linked to a Roster Profile`}
                      {unlinkedAdminsCount > 0
                        ? ` (${String(unlinkedAdminsCount)} ${unlinkedAdminsCount === 1 ? "administrator" : "administrators"})`
                        : ""}
                    </strong>
                    <p>
                      Link existing logins to their Roster Profiles so members can access
                      personalized schedules and notifications.
                    </p>
                  </div>
                  <button
                    className="button button--secondary button--small"
                    onClick={() => {
                      setActiveTab("invitations");
                    }}
                    type="button"
                  >
                    Review &amp; link
                  </button>
                </aside>
              ) : null}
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
                <label className="field roster-filter-row__status">
                  <span className="sr-only">Filter by portal access</span>
                  <select
                    aria-label="Filter by portal access"
                    onChange={(event) => {
                      setAccessFilter(parseRosterAccessFilter(event.target.value));
                    }}
                    value={accessFilter}
                  >
                    <option value="all">All access</option>
                    <option value="linked">Has portal account</option>
                    <option value="invited">Invited (pending)</option>
                    <option value="unlinked">No account</option>
                    <option value="admins">Admins &amp; Owners</option>
                    <option value="websiteEditors">Website Editors</option>
                    <option value="boxOffice">Box Office</option>
                  </select>
                </label>
                <RosterEmailNotificationFilter
                  counts={emailNotificationCounts}
                  deliverableOnly={emailDeliverableOnly}
                  mode={emailNotificationMode}
                  selected={emailNotificationFilters}
                  shownCount={filteredProfiles.length}
                  totalCount={rosterTotalProfilesCount}
                  onClear={clearEmailNotificationFilters}
                  onDeliverableOnlyChange={setEmailDeliverableOnly}
                  onModeChange={setEmailNotificationMode}
                  onToggle={toggleEmailNotificationFilter}
                />
                <label
                  className="checkbox-row roster-filter-row__hidden"
                  title="Show archived profiles and profiles manually excluded from the roster."
                >
                  <input
                    checked={showHidden}
                    onChange={(event) => {
                      setShowHidden(event.target.checked);
                    }}
                    type="checkbox"
                  />
                  Include archived &amp; hidden profiles
                </label>
                {query ||
                selectedVoiceFilters.length > 0 ||
                statusFilter !== "all" ||
                accessFilter !== "all" ||
                emailNotificationFilters.length > 0 ||
                emailDeliverableOnly ||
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
              <RosterEmailNotificationActiveChips
                deliverableOnly={emailDeliverableOnly}
                mode={emailNotificationMode}
                selected={emailNotificationFilters}
                onRemove={toggleEmailNotificationFilter}
                onRemoveDeliverableOnly={() => {
                  setEmailDeliverableOnly(false);
                }}
              />
              <div className="table-heading">
                <h2>Profiles</h2>
                <span>{filteredProfiles.length} shown</span>
              </div>
              <RosterBulkActionsBar
                bulkBusy={bulkBusy}
                onBulkUpdate={bulkUpdateProfiles}
                selectedVisibleCount={selectedVisibleCount}
              />
              <DataTable
                columns={buildRosterTableColumns({
                  actorRole,
                  adminProfileIds,
                  bulkBusy,
                  currentUser,
                  hasUnlinkedMemberships: unlinkedMemberships.length > 0,
                  membershipByProfileId,
                  onArchiveProfile: (candidate) => {
                    handleArchiveProfile(candidate);
                  },
                  onCancelInvitation: (inv) => {
                    void handleCancelInvitation(inv);
                  },
                  onChangeRole: setRoleDialogMembership,
                  onDeleteProfile: handleDeleteProfile,
                  onEdit: openEdit,
                  onImpersonate: (profileId) => {
                    void (async () => {
                      try {
                        await startOrganizationImpersonation(profileId);
                        appQueryClient.clear();
                        window.location.href = "/dashboard";
                      } catch (err: unknown) {
                        setError(
                          err instanceof Error ? err.message : "Could not begin impersonation.",
                        );
                      }
                    })();
                  },
                  onInvite: (prof) => {
                    setInviteDialogState({
                      email: prof.email,
                      title: `Invite ${prof.displayName}`,
                    });
                  },
                  onLinkLogin: setLinkDialogProfile,
                  onOpenPhotoViewer: setViewerPhoto,
                  onRestoreProfile: (profileId) => {
                    void model.restoreProfile(profileId);
                  },
                  onReturnProfileToRoster: (profileId) => {
                    void model.returnProfileToRoster(profileId);
                  },
                  onToggleBoxOfficeAccess: (mem) => {
                    void handleToggleBoxOfficeAccess(mem);
                  },
                  onToggleProfileSelection: toggleProfileSelection,
                  onToggleWebsiteAccess: (mem) => {
                    void handleToggleWebsiteAccess(mem);
                  },
                  partLabel,
                  pendingInvitationByEmail,
                  profileContactEmail,
                  selectedProfileIds,
                  selectionHeaderContent: (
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
                })}
                emptyMessage={query ? "No profiles match your search" : "No profiles yet"}
                getRowProps={(candidate, { presentation }) =>
                  presentation === "card"
                    ? {
                        className: "roster-mobile-card--clickable",
                        onClick: (event) => {
                          if (
                            event.target instanceof Element &&
                            event.target.closest(
                              "a,button,input,select,textarea,summary,details,label,[role='button'],.table-actions,.data-table-card__field--actions",
                            )
                          ) {
                            return;
                          }
                          if (typeof window !== "undefined" && window.getSelection()?.toString()) {
                            return;
                          }
                          openEdit(candidate);
                        },
                      }
                    : undefined
                }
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
                handleArchiveProfile(editingProfileRecord);
              }
            : undefined
        }
        onCancelInvitation={
          editingPendingInvitation
            ? () => {
                void handleCancelInvitation(editingPendingInvitation);
              }
            : undefined
        }
        onChangeRole={
          linkedMembership &&
          !linkedMembership.websiteOnly &&
          !linkedMembership.boxOfficeOnly &&
          allowedRoleOptionsForActor(
            actorRole,
            linkedMembership.role,
            isSelfMembership(linkedMembership, currentUser?.user.id, currentUser?.user.email),
          ).length > 0
            ? () => {
                setRoleDialogMembership(linkedMembership);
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
        onInviteProfile={
          editingId && editingProfileRecord && !linkedMembership && !editingPendingInvitation
            ? () => {
                setInviteDialogState({
                  email: profileEmail || editingProfileRecord.email,
                  title: `Invite ${profile.displayName || editingProfileRecord.displayName}`,
                });
              }
            : undefined
        }
        onLinkExistingLogin={
          editingId && editingProfileRecord && !linkedMembership && unlinkedMemberships.length > 0
            ? () => {
                setLinkDialogProfile(editingProfileRecord);
              }
            : undefined
        }
        onToggleBoxOfficeAccess={
          linkedMembership?.role === "member"
            ? () => {
                void handleToggleBoxOfficeAccess(linkedMembership);
              }
            : undefined
        }
        onToggleWebsiteAccess={
          linkedMembership?.role === "member"
            ? () => {
                void handleToggleWebsiteAccess(linkedMembership);
              }
            : undefined
        }
        pendingInvitation={editingPendingInvitation}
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
                if (editingProfileRecord?.globalStatus === "Inactive") {
                  void model.restoreProfile(editingId);
                } else {
                  void model.returnProfileToRoster(editingId);
                }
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
      <ArchiveProfileDialog
        busy={busy}
        candidate={archiveCandidate}
        error={archiveError}
        onCancel={() => {
          setArchiveCandidate(null);
          setArchiveError(null);
        }}
        onConfirm={(contacts) => {
          if (!archiveCandidate) return;
          const profileId = archiveCandidate.id;
          setArchiveError(null);
          void model.archiveProfile(profileId, contacts).then((errMsg) => {
            if (errMsg) {
              setArchiveError(errMsg);
            } else {
              setArchiveCandidate(null);
            }
          });
        }}
      />
      <DeleteProfileDialog
        busy={busy}
        candidate={deleteCandidate}
        error={deleteError}
        onCancel={() => {
          setDeleteCandidate(null);
          setDeleteError(null);
        }}
        onConfirm={(contacts) => {
          if (!deleteCandidate) return;
          const profileId = deleteCandidate.id;
          setDeleteError(null);
          void model.deleteProfilePermanently(profileId, contacts).then((errMsg) => {
            if (errMsg) {
              setDeleteError(errMsg);
            } else {
              setDeleteCandidate(null);
            }
          });
        }}
      />
      {inviteDialogState ? (
        <InviteMemberDialog
          actorRole={actorRole}
          defaultRole="member"
          initialEmail={inviteDialogState.email}
          onClose={() => {
            setInviteDialogState(null);
          }}
          onInvited={(invitation, invitedEmail) => {
            setSuccess(formatInvitationCreatedMessage(invitedEmail, invitation.expiresAt));
          }}
          open={true}
          title={inviteDialogState.title ?? "Invite a member"}
        />
      ) : null}
      {roleDialogMembership ? (
        <ChangeMemberRoleDialog
          actorRole={actorRole}
          currentUserEmail={currentUser?.user.email}
          currentUserId={currentUser?.user.id}
          key={roleDialogMembership.id}
          membership={roleDialogMembership}
          onClose={() => {
            setRoleDialogMembership(null);
          }}
          onRoleUpdated={handleRoleUpdated}
        />
      ) : null}
      {linkDialogProfile ? (
        <LinkMembershipDialog
          onClose={() => {
            setLinkDialogProfile(null);
          }}
          onLinked={(membership, linkedProfile) => {
            setSuccess(`Linked ${membership.email} to ${linkedProfile.displayName}.`);
            void model.refreshRoster();
          }}
          open={true}
          profile={linkDialogProfile}
          unlinkedMemberships={unlinkedMemberships}
        />
      ) : null}
      {confirmationDialog}
    </RosterConfigurationDraftProvider>
  );
}
