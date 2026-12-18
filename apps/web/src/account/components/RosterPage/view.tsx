import type {
  CurrentAuthSession,
  OrganizationAuthStatusResponse,
  OrganizationInvitationSummary,
  OrganizationMembershipSummary,
  OrganizationProfile,
} from "@choir/contracts";
import {
  allowedRoleOptionsForActor,
  getDirectoryListingReason,
  isProfileDirectoryListed,
} from "@choir/domain";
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
import { RosterInviteLinksSection } from "./RosterInviteLinksSection";
import { RosterAutomationSettings } from "../../RosterAutomationSettings";
import { RosterConfiguration } from "../../RosterConfiguration";
import { OrganizationMfaPrompt } from "../../OrganizationMfaPrompt";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { DeleteProfileDialog } from "./DeleteProfileDialog";
import { RosterConfigurationDraftProvider } from "../../RosterConfigurationDraftProvider";
import { ResolveDuplicateDialog } from "../../ResolveDuplicateDialog";
import {
  ChangeMemberRoleDialog,
  InviteMemberDialog,
  LinkMembershipDialog,
  MembershipRoleBadges,
  PendingInvitationsPanel,
  UnlinkedMembershipsPanel,
  displayInvitationDate,
  formatInvitationCreatedMessage,
  isSelfMembership,
  membershipRoleLabel,
  roleSortKey,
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

function buildRosterRowAccessItems({
  actorRole,
  candidate,
  candidateMembership,
  candidatePendingInvite,
  currentUser,
  hasUnlinkedMemberships,
  onCancelInvitation,
  onChangeRole,
  onInvite,
  onLinkLogin,
  onToggleBoxOfficeAccess,
  onToggleWebsiteAccess,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly candidate: OrganizationProfile;
  readonly candidateMembership: OrganizationMembershipSummary | undefined;
  readonly candidatePendingInvite: OrganizationInvitationSummary | undefined;
  readonly currentUser: CurrentAuthSession | null;
  readonly hasUnlinkedMemberships: boolean;
  readonly onCancelInvitation: (invitation: OrganizationInvitationSummary) => void;
  readonly onChangeRole: (membership: OrganizationMembershipSummary) => void;
  readonly onInvite: (profile: OrganizationProfile) => void;
  readonly onLinkLogin: (profile: OrganizationProfile) => void;
  readonly onToggleBoxOfficeAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onToggleWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
}) {
  const items: { label: string; onSelect: () => void }[] = [];
  if (!candidateMembership && !candidatePendingInvite) {
    items.push({
      label: "Invite to portal",
      onSelect: () => {
        onInvite(candidate);
      },
    });
  }
  if (!candidateMembership && hasUnlinkedMemberships) {
    items.push({
      label: "Link existing login",
      onSelect: () => {
        onLinkLogin(candidate);
      },
    });
  }
  if (candidatePendingInvite) {
    items.push({
      label: "Cancel invitation",
      onSelect: () => {
        onCancelInvitation(candidatePendingInvite);
      },
    });
  }
  if (candidateMembership) {
    const canChangeRole =
      !candidateMembership.websiteOnly &&
      !candidateMembership.boxOfficeOnly &&
      allowedRoleOptionsForActor(
        actorRole,
        candidateMembership.role,
        isSelfMembership(candidateMembership, currentUser?.user.id, currentUser?.user.email),
      ).length > 0;
    if (canChangeRole) {
      items.push({
        label: "Change role",
        onSelect: () => {
          onChangeRole(candidateMembership);
        },
      });
    }
    if (candidateMembership.role === "member") {
      items.push({
        label: candidateMembership.websiteEditor ? "Remove website access" : "Grant website access",
        onSelect: () => {
          onToggleWebsiteAccess(candidateMembership);
        },
      });
      items.push({
        label: candidateMembership.boxOffice
          ? "Remove box office access"
          : "Grant box office access",
        onSelect: () => {
          onToggleBoxOfficeAccess(candidateMembership);
        },
      });
    }
  }
  return items;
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

  useEffect(() => {
    if (!roleDialogMembership) return;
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
  }, [roleDialogMembership]);

  const {
    accessFilter,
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
    saveProfile,
    selectedProfileIds,
    selectedVoiceFilters,
    sendPasswordReset,
    setAccessFilter,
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
    unlinkedMemberships,
  } = model;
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
  }, [
    accessFilter,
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
                accessFilter !== "all" ||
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
                    render: (candidate) => {
                      const linked = membershipByProfileId.get(candidate.id);
                      if (linked) {
                        return <MembershipRoleBadges compact membership={linked} />;
                      }
                      const pending = candidate.email
                        ? pendingInvitationByEmail.get(candidate.email.trim().toLowerCase())
                        : undefined;
                      if (pending) {
                        return (
                          <span
                            className="status-pill status-pill--warning"
                            title={`Invitation pending for ${pending.email}. Expires ${displayInvitationDate(pending.expiresAt)}.`}
                          >
                            Invited
                          </span>
                        );
                      }
                      return "No account";
                    },
                    sortValue: (candidate) => {
                      const linked = membershipByProfileId.get(candidate.id);
                      if (linked) return `0-${roleSortKey(linked)}`;
                      const pending = candidate.email
                        ? pendingInvitationByEmail.get(candidate.email.trim().toLowerCase())
                        : undefined;
                      if (pending) return "1-invited";
                      return "2-none";
                    },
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
                      const candidateMembership = membershipByProfileId.get(candidate.id);
                      const candidatePendingInvite =
                        !candidateMembership && candidate.email
                          ? pendingInvitationByEmail.get(candidate.email.trim().toLowerCase())
                          : undefined;
                      const accessItems = buildRosterRowAccessItems({
                        actorRole,
                        candidate,
                        candidateMembership,
                        candidatePendingInvite,
                        currentUser,
                        hasUnlinkedMemberships: unlinkedMemberships.length > 0,
                        onCancelInvitation: (inv) => {
                          void handleCancelInvitation(inv);
                        },
                        onChangeRole: setRoleDialogMembership,
                        onInvite: (prof) => {
                          setInviteDialogState({
                            email: prof.email,
                            title: `Invite ${prof.displayName}`,
                          });
                        },
                        onLinkLogin: setLinkDialogProfile,
                        onToggleBoxOfficeAccess: (mem) => {
                          void handleToggleBoxOfficeAccess(mem);
                        },
                        onToggleWebsiteAccess: (mem) => {
                          void handleToggleWebsiteAccess(mem);
                        },
                      });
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
                              ...accessItems,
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
                void handleArchiveProfile(editingProfileRecord);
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
