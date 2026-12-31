import {
  organizationProfileRequestSchema,
  type CurrentAuthSession,
  type OrganizationAuthStatusResponse,
  type OrganizationMembershipSummary,
  type OrganizationProfile,
} from "@choir/contracts";
import { allowedRoleOptionsForActor } from "@choir/domain";
import { DataTable, DropdownMenu, useConfirmation, type DataTableColumn } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { getCurrentSession } from "../../../api/account";
import { AuthApiError } from "../../../api/client";
import {
  updateOrganizationBoxOfficeAccess,
  updateOrganizationTreasurerAccess,
  updateOrganizationWebsiteAccess,
} from "../../../api/organization";
import {
  createOrganizationProfile,
  linkOrganizationMembershipProfile,
} from "../../../api/profiles";
import { queryKeys } from "../../../api/queryKeys";
import {
  organizationMembershipsQueryOptions,
  organizationProfilesQueryOptions,
} from "../../hooks/organizationQueries";
import { ResolveDuplicateDialog } from "../../ResolveDuplicateDialog";
import { ChangeMemberRoleDialog } from "./ChangeMemberRoleDialog";
import { InviteMemberDialog } from "./InviteMemberDialog";
import { MembershipRoleBadges } from "./MembershipRoleBadges";
import { PendingInvitationsPanel } from "./PendingInvitationsPanel";
import {
  formatInvitationCreatedMessage,
  isElevatedMembership,
  isSelfMembership,
  membershipRoleLabel,
  roleSortKey,
} from "./utils";

type TeamAccessFilter =
  | "team"
  | "owner"
  | "administrator"
  | "websiteEditor"
  | "boxOffice"
  | "treasurer"
  | "unlinked"
  | "all";

function parseTeamAccessFilter(value: string): TeamAccessFilter {
  if (
    value === "owner" ||
    value === "administrator" ||
    value === "websiteEditor" ||
    value === "boxOffice" ||
    value === "treasurer" ||
    value === "unlinked" ||
    value === "all"
  ) {
    return value;
  }
  return "team";
}

function matchesMembershipQuery(
  membership: OrganizationMembershipSummary,
  query: string,
  profileNameById: ReadonlyMap<string, string>,
): boolean {
  if (!query) return true;
  const linkedProfileName = (profileNameById.get(membership.profileId ?? "") ?? "").toLowerCase();
  return (
    membership.name.toLowerCase().includes(query) ||
    membership.email.toLowerCase().includes(query) ||
    linkedProfileName.includes(query)
  );
}

function isUnlinkedStandardMember(membership: OrganizationMembershipSummary): boolean {
  return (
    !membership.websiteOnly &&
    !membership.boxOfficeOnly &&
    !membership.treasurerOnly &&
    !membership.profileId
  );
}

function matchesTeamFilter(
  membership: OrganizationMembershipSummary,
  query: string,
  filter: TeamAccessFilter,
  profileNameById: ReadonlyMap<string, string>,
): boolean {
  if (!matchesMembershipQuery(membership, query, profileNameById)) return false;
  switch (filter) {
    case "team":
      return isElevatedMembership(membership);
    case "owner":
      return membership.role === "owner";
    case "administrator":
      return membership.role === "administrator";
    case "websiteEditor":
      return Boolean(membership.websiteEditor) || Boolean(membership.websiteOnly);
    case "boxOffice":
      return Boolean(membership.boxOffice) || Boolean(membership.boxOfficeOnly);
    case "treasurer":
      return Boolean(membership.treasurer) || Boolean(membership.treasurerOnly);
    case "unlinked":
      return isUnlinkedStandardMember(membership);
    case "all":
      return true;
  }
}

function TeamProfileCell({
  busyMembershipId,
  membership,
  navigate,
  onCreateAndLink,
  onLink,
  onSelectedProfile,
  profileMembership,
  profileNameById,
  profiles,
  selectedProfile,
}: {
  readonly busyMembershipId: string | null;
  readonly membership: OrganizationMembershipSummary;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly onCreateAndLink: (membership: OrganizationMembershipSummary) => void;
  readonly onLink: (membership: OrganizationMembershipSummary) => void;
  readonly onSelectedProfile: (membershipId: string, profileId: string) => void;
  readonly profileMembership: ReadonlyMap<string, string>;
  readonly profileNameById: ReadonlyMap<string, string>;
  readonly profiles: readonly OrganizationProfile[];
  readonly selectedProfile: string;
}) {
  if (membership.websiteOnly) {
    return <span className="membership-profile-cell__muted">Website-only</span>;
  }
  if (membership.boxOfficeOnly) {
    return <span className="membership-profile-cell__muted">Box Office-only</span>;
  }
  if (membership.treasurerOnly) {
    return <span className="membership-profile-cell__muted">Treasurer-only</span>;
  }
  const linkedName = membership.profileId ? profileNameById.get(membership.profileId) : undefined;
  if (membership.profileId && linkedName) {
    const href = `/admin/roster?profileId=${encodeURIComponent(membership.profileId)}`;
    return navigate ? (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault();
          navigate(href);
        }}
      >
        {linkedName}
      </a>
    ) : (
      <span>{linkedName}</span>
    );
  }
  const isUnlinkedAdmin = membership.role === "owner" || membership.role === "administrator";
  return (
    <div className="membership-profile-cell">
      <select
        aria-label={`Organization Profile for ${membership.name}`}
        className="membership-profile-cell__select membership-profile-cell__select--unlinked"
        disabled={busyMembershipId !== null}
        onChange={(event) => {
          onSelectedProfile(membership.id, event.target.value);
        }}
        value={selectedProfile}
      >
        <option value="">Choose a Profile</option>
        {profiles.map((profile) => {
          const ownerMembershipId = profileMembership.get(profile.id);
          return (
            <option
              disabled={ownerMembershipId !== undefined && ownerMembershipId !== membership.id}
              key={profile.id}
              value={profile.id}
            >
              {profile.displayName}
            </option>
          );
        })}
      </select>
      {selectedProfile ? (
        <button
          aria-label={`Link Profile for ${membership.name}`}
          className="button button--primary button--control-height"
          disabled={busyMembershipId !== null}
          onClick={() => {
            onLink(membership);
          }}
          type="button"
        >
          {busyMembershipId === membership.id ? "Linking…" : "Save"}
        </button>
      ) : isUnlinkedAdmin ? (
        <button
          aria-label={`Create and link Profile for ${membership.name}`}
          className="button button--secondary button--control-height"
          disabled={busyMembershipId !== null}
          onClick={() => {
            onCreateAndLink(membership);
          }}
          type="button"
        >
          {busyMembershipId === membership.id ? "Creating…" : "Create and link"}
        </button>
      ) : (
        <span className="membership-profile-cell__status membership-profile-cell__status--unlinked">
          Unlinked
        </span>
      )}
    </div>
  );
}

function buildDelegatedAccessActionItems({
  disabled,
  membership,
  onBoxOfficeAccess,
  onTreasurerAccess,
  onWebsiteAccess,
}: {
  readonly disabled: boolean;
  readonly membership: OrganizationMembershipSummary;
  readonly onBoxOfficeAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onTreasurerAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
}) {
  if (membership.role !== "member") return [];
  const items = [];
  if (!membership.boxOfficeOnly && !membership.treasurerOnly) {
    items.push({
      disabled,
      id: "website-access",
      label: membership.websiteEditor ? "Remove website access" : "Grant website access",
      onSelect: () => {
        onWebsiteAccess(membership);
      },
    });
  }
  if (!membership.websiteOnly && !membership.treasurerOnly) {
    items.push({
      disabled,
      id: "box-office-access",
      label: membership.boxOffice ? "Remove box office access" : "Grant box office access",
      onSelect: () => {
        onBoxOfficeAccess(membership);
      },
    });
  }
  if (!membership.websiteOnly && !membership.boxOfficeOnly) {
    items.push({
      disabled,
      id: "treasurer-access",
      label: membership.treasurer ? "Remove treasurer access" : "Grant treasurer access",
      onSelect: () => {
        onTreasurerAccess(membership);
      },
    });
  }
  return items;
}

function buildTeamActionItems({
  actorRole,
  busyMembershipId,
  currentUser,
  membership,
  onBoxOfficeAccess,
  onOpenResolveDuplicate,
  onOpenRoleChange,
  onTreasurerAccess,
  onWebsiteAccess,
  rosterModuleEnabled,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly busyMembershipId: string | null;
  readonly currentUser: CurrentAuthSession | null;
  readonly membership: OrganizationMembershipSummary;
  readonly onBoxOfficeAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onOpenResolveDuplicate: (membership: OrganizationMembershipSummary) => void;
  readonly onOpenRoleChange: (membership: OrganizationMembershipSummary) => void;
  readonly onTreasurerAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
  readonly rosterModuleEnabled: boolean;
}) {
  const isSelf = isSelfMembership(membership, currentUser?.user.id, currentUser?.user.email);
  const allowedOptions = allowedRoleOptionsForActor(actorRole, membership.role, isSelf);
  const canChangeRole =
    !membership.websiteOnly &&
    !membership.boxOfficeOnly &&
    !membership.treasurerOnly &&
    allowedOptions.length > 0;
  const disabled = busyMembershipId !== null;
  const items = [];

  if (canChangeRole) {
    items.push({
      disabled,
      id: "change-role",
      label: "Change role",
      onSelect: () => {
        onOpenRoleChange(membership);
      },
    });
  }
  items.push(
    ...buildDelegatedAccessActionItems({
      disabled,
      membership,
      onBoxOfficeAccess,
      onTreasurerAccess,
      onWebsiteAccess,
    }),
  );
  if (rosterModuleEnabled && membership.profileId) {
    items.push({
      disabled,
      id: "resolve-duplicate",
      label: "Resolve duplicate",
      onSelect: () => {
        onOpenResolveDuplicate(membership);
      },
    });
  }
  return items;
}

function UnlinkedAdminsNotice({
  unlinkedAdmins,
}: {
  readonly unlinkedAdmins: readonly OrganizationMembershipSummary[];
}) {
  if (unlinkedAdmins.length === 0) return null;
  return (
    <aside
      aria-label="Administrators without a linked Profile"
      className="notice notice--warning membership-unlinked-notice"
      role="alert"
    >
      <strong className="membership-unlinked-notice__title">
        Administrators without a linked Profile
      </strong>
      <p className="membership-unlinked-notice__body">
        Missing a linked Organization Profile (cannot receive administrative notifications). Choose
        a Profile and select Save, or click Create and link:
      </p>
      <ul className="membership-unlinked-notice__list">
        {unlinkedAdmins.map((admin) => (
          <li key={admin.id}>
            {admin.name} ({admin.email}) — {membershipRoleLabel(admin.role)}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function TeamAccessDialogs({
  actorRole,
  currentUser,
  inviteDialogOpen,
  memberships,
  onCloseInvite,
  onCloseResolveDuplicate,
  onCloseRoleDialog,
  onInvited,
  onReconciled,
  onRoleUpdated,
  profiles,
  resolveDuplicateMembership,
  roleDialogMembership,
  rosterModuleEnabled,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly currentUser: CurrentAuthSession | null;
  readonly inviteDialogOpen: boolean;
  readonly memberships: readonly OrganizationMembershipSummary[];
  readonly onCloseInvite: () => void;
  readonly onCloseResolveDuplicate: () => void;
  readonly onCloseRoleDialog: () => void;
  readonly onInvited: (email: string, expiresAt: string) => void;
  readonly onReconciled: (email: string) => void;
  readonly onRoleUpdated: (updated: OrganizationMembershipSummary, wasSelf: boolean) => void;
  readonly profiles: readonly OrganizationProfile[];
  readonly resolveDuplicateMembership: OrganizationMembershipSummary | null;
  readonly roleDialogMembership: OrganizationMembershipSummary | null;
  readonly rosterModuleEnabled: boolean;
}) {
  return (
    <>
      {inviteDialogOpen ? (
        <InviteMemberDialog
          actorRole={actorRole}
          defaultRole="administrator"
          onClose={onCloseInvite}
          onInvited={(invitation, invitedEmail) => {
            onInvited(invitedEmail, invitation.expiresAt);
          }}
          open={true}
          title="Invite team member"
        />
      ) : null}
      {roleDialogMembership ? (
        <ChangeMemberRoleDialog
          actorRole={actorRole}
          currentUserEmail={currentUser?.user.email}
          currentUserId={currentUser?.user.id}
          key={roleDialogMembership.id}
          membership={roleDialogMembership}
          onClose={onCloseRoleDialog}
          onRoleUpdated={onRoleUpdated}
        />
      ) : null}
      {rosterModuleEnabled && resolveDuplicateMembership?.profileId ? (
        <ResolveDuplicateDialog
          allProfiles={profiles}
          linkedProfileIds={new Set(memberships.flatMap((m) => (m.profileId ? [m.profileId] : [])))}
          membershipEmail={resolveDuplicateMembership.email}
          membershipId={resolveDuplicateMembership.id}
          membershipName={resolveDuplicateMembership.name}
          onClose={onCloseResolveDuplicate}
          onReconciled={() => {
            onReconciled(resolveDuplicateMembership.email);
          }}
          open={true}
          sourceProfileId={resolveDuplicateMembership.profileId}
        />
      ) : null}
    </>
  );
}

function TeamAccessTableContent({
  accessFilter,
  columns,
  filteredMemberships,
  isError,
  isLoading,
  membershipsCount,
  onAccessFilterChange,
  onPageChange,
  onPageSizeChange,
  onSearchChange,
  page,
  pageSize,
  rosterModuleEnabled,
  searchQuery,
  truncated,
  unlinkedAdmins,
}: {
  readonly accessFilter: TeamAccessFilter;
  readonly columns: readonly DataTableColumn<OrganizationMembershipSummary>[];
  readonly filteredMemberships: readonly OrganizationMembershipSummary[];
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly membershipsCount: number;
  readonly onAccessFilterChange: (next: TeamAccessFilter) => void;
  readonly onPageChange: (next: number) => void;
  readonly onPageSizeChange: (next: number) => void;
  readonly onSearchChange: (next: string) => void;
  readonly page: number;
  readonly pageSize: number;
  readonly rosterModuleEnabled: boolean;
  readonly searchQuery: string;
  readonly truncated: boolean;
  readonly unlinkedAdmins: readonly OrganizationMembershipSummary[];
}) {
  if (isLoading) return <p role="status">Loading team access…</p>;
  if (isError) {
    return (
      <p className="notice notice--error" role="alert">
        Organization Memberships could not be loaded.
      </p>
    );
  }
  const emptyMessage =
    accessFilter === "team" && !searchQuery.trim()
      ? "No administrators, website editors, or box office accounts found."
      : "No portal accounts match the current filters.";

  return (
    <>
      {rosterModuleEnabled ? <UnlinkedAdminsNotice unlinkedAdmins={unlinkedAdmins} /> : null}
      <div className="membership-table-toolbar">
        <input
          aria-label="Search team and portal accounts"
          className="membership-table-toolbar__search"
          onChange={(event) => {
            onSearchChange(event.target.value);
          }}
          placeholder="Search name, email, or Profile…"
          type="search"
          value={searchQuery}
        />
        <select
          aria-label="Filter by access level"
          className="membership-table-toolbar__select"
          onChange={(event) => {
            onAccessFilterChange(parseTeamAccessFilter(event.target.value));
          }}
          value={accessFilter}
        >
          <option value="team">Team (Admins, Owners, Website &amp; Box Office)</option>
          <option value="owner">Organization Owners</option>
          <option value="administrator">Organization Administrators</option>
          <option value="websiteEditor">Website Editors</option>
          <option value="boxOffice">Box Office</option>
          <option value="treasurer">Treasurer</option>
          {rosterModuleEnabled ? <option value="unlinked">Unlinked accounts</option> : null}
          <option value="all">All portal accounts</option>
        </select>
        <span className="membership-table-toolbar__summary">
          {filteredMemberships.length} of {membershipsCount} accounts
        </span>
      </div>
      <DataTable
        columns={columns}
        emptyMessage={emptyMessage}
        initialSort={{ columnId: "role", direction: "asc" }}
        keySelector={(membership) => membership.id}
        pagination={{
          onPageChange,
          onPageSizeChange,
          page,
          pageSize,
          pageSizeOptions: [10, 25, 50, 100],
        }}
        rows={filteredMemberships}
      />
      {truncated ? (
        <p className="notice notice--warning">
          Showing the first 500 Memberships. Manage additional accounts through a smaller
          maintenance batch.
        </p>
      ) : null}
    </>
  );
}

export interface TeamAccessPanelProps {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly enabled: boolean;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly rosterModuleEnabled?: boolean;
}

export function TeamAccessPanel({
  actorRole,
  enabled,
  navigate,
  rosterModuleEnabled = true,
}: TeamAccessPanelProps) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [accessFilter, setAccessFilter] = useState<TeamAccessFilter>("team");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busyMembershipId, setBusyMembershipId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedProfileOverrides, setSelectedProfiles] = useState<Record<string, string>>({});
  const [currentUser, setCurrentUser] = useState<CurrentAuthSession | null>(null);
  const [roleDialogMembership, setRoleDialogMembership] =
    useState<OrganizationMembershipSummary | null>(null);
  const [resolveDuplicateMembership, setResolveDuplicateMembership] =
    useState<OrganizationMembershipSummary | null>(null);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const { confirm, confirmationDialog } = useConfirmation();

  const membershipsQuery = useQuery({ ...organizationMembershipsQueryOptions(), enabled });
  const profilesQuery = useQuery({
    ...organizationProfilesQueryOptions(),
    enabled: enabled && rosterModuleEnabled,
  });

  useEffect(() => {
    if (!enabled) return;
    const abortController = new AbortController();
    getCurrentSession(abortController.signal)
      .then((session) => {
        setCurrentUser(session);
      })
      .catch(() => {
        if (!abortController.signal.aborted) setCurrentUser(null);
      });
    return () => {
      abortController.abort();
    };
  }, [enabled]);

  const memberships = useMemo(
    () => membershipsQuery.data?.memberships ?? [],
    [membershipsQuery.data],
  );
  const profiles = useMemo<readonly OrganizationProfile[]>(
    () => (rosterModuleEnabled ? (profilesQuery.data ?? []) : []),
    [profilesQuery.data, rosterModuleEnabled],
  );
  const truncated = membershipsQuery.data?.truncated ?? false;

  const profileMembership = useMemo(
    () =>
      new Map(
        memberships.flatMap((membership) =>
          membership.profileId ? [[membership.profileId, membership.id] as const] : [],
        ),
      ),
    [memberships],
  );
  const profileNameById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.displayName] as const)),
    [profiles],
  );
  const unlinkedAdmins = useMemo(
    () =>
      memberships.filter((m) => (m.role === "owner" || m.role === "administrator") && !m.profileId),
    [memberships],
  );
  const filteredMemberships = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return memberships.filter((membership) =>
      matchesTeamFilter(membership, query, accessFilter, profileNameById),
    );
  }, [accessFilter, memberships, profileNameById, searchQuery]);

  async function reloadData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberships }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.access }),
      ...(rosterModuleEnabled
        ? [queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles })]
        : []),
    ]);
  }

  async function handleLinkProfile(membership: OrganizationMembershipSummary) {
    const profileId = selectedProfileOverrides[membership.id] ?? "";
    if (!profileId || profileId === membership.profileId) return;
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await linkOrganizationMembershipProfile(membership.id, profileId);
      await reloadData();
      setMessage(`Profile linked for ${membership.email}.`);
    } catch (error: unknown) {
      setMessage(
        error instanceof AuthApiError
          ? error.message
          : "The Membership Profile link could not be saved.",
      );
    } finally {
      setBusyMembershipId(null);
    }
  }

  async function handleCreateAndLink(membership: OrganizationMembershipSummary) {
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      const created = await createOrganizationProfile(
        organizationProfileRequestSchema.parse({
          displayName: membership.name || "Organization Administrator",
          receiveAdminNotifications: true,
          receiveFinancialAlerts: true,
          receiveRsvpDeclineNotices: true,
          showInDirectory: false,
        }),
        membership.email,
      );
      await linkOrganizationMembershipProfile(membership.id, created.id);
      await reloadData();
      setMessage(`Created and linked Profile for ${membership.email}.`);
    } catch (error: unknown) {
      setMessage(
        error instanceof AuthApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "The Profile could not be created and linked.",
      );
    } finally {
      setBusyMembershipId(null);
    }
  }

  async function handleWebsiteAccess(membership: OrganizationMembershipSummary) {
    const nextEnabled = membership.websiteEditor !== true;
    if (
      membership.websiteOnly &&
      !(await confirm({
        confirmLabel: "Remove access",
        description: "This removes their website-only Organization Membership.",
        destructive: true,
        title: `Remove website access for ${membership.name}?`,
      }))
    ) {
      return;
    }
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await updateOrganizationWebsiteAccess(membership.id, nextEnabled);
      await reloadData();
      setMessage(nextEnabled ? "Website Editor access granted." : "Website Editor access removed.");
    } catch {
      setMessage("Website Editor access could not be updated.");
    } finally {
      setBusyMembershipId(null);
    }
  }

  async function handleBoxOfficeAccess(membership: OrganizationMembershipSummary) {
    const nextEnabled = membership.boxOffice !== true;
    if (
      membership.boxOfficeOnly &&
      !(await confirm({
        confirmLabel: "Remove access",
        description: "This removes their Box Office-only Organization Membership.",
        destructive: true,
        title: `Remove box office access for ${membership.name}?`,
      }))
    ) {
      return;
    }
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await updateOrganizationBoxOfficeAccess(membership.id, nextEnabled);
      await reloadData();
      setMessage(nextEnabled ? "Box Office access granted." : "Box Office access removed.");
    } catch {
      setMessage("Box Office access could not be updated.");
    } finally {
      setBusyMembershipId(null);
    }
  }

  async function handleTreasurerAccess(membership: OrganizationMembershipSummary) {
    const nextEnabled = membership.treasurer !== true;
    if (
      membership.treasurerOnly &&
      !(await confirm({
        confirmLabel: "Remove access",
        description: "This removes their Treasurer-only Organization Membership.",
        destructive: true,
        title: `Remove treasurer access for ${membership.name}?`,
      }))
    ) {
      return;
    }
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await updateOrganizationTreasurerAccess(membership.id, nextEnabled);
      await reloadData();
      setMessage(nextEnabled ? "Treasurer access granted." : "Treasurer access removed.");
    } catch {
      setMessage("Treasurer access could not be updated.");
    } finally {
      setBusyMembershipId(null);
    }
  }

  function handleRoleUpdated(updatedMembership: OrganizationMembershipSummary, wasSelf: boolean) {
    queryClient.setQueryData<Awaited<ReturnType<typeof membershipsQuery.refetch>>["data"]>(
      queryKeys.organization.memberships,
      (current) =>
        current
          ? {
              ...current,
              memberships: current.memberships.map((candidate) =>
                candidate.id === updatedMembership.id ? updatedMembership : candidate,
              ),
            }
          : current,
    );
    setMessage(
      `Role updated to ${membershipRoleLabel(updatedMembership.role)} for ${updatedMembership.name}.`,
    );
    if (wasSelf && typeof window !== "undefined" && typeof window.location.reload === "function") {
      window.location.reload();
    }
  }

  const columns: readonly DataTableColumn<OrganizationMembershipSummary>[] = [
    {
      header: "Member",
      id: "member",
      render: (membership) => {
        const isSelf = isSelfMembership(membership, currentUser?.user.id, currentUser?.user.email);
        return (
          <div className="membership-member-cell">
            <div className="membership-member-cell__name-row">
              <span className="membership-member-cell__name">{membership.name}</span>
              {isSelf ? <span className="status-pill status-pill--neutral">You</span> : null}
            </div>
            <span className="membership-member-cell__email">{membership.email}</span>
          </div>
        );
      },
      sortValue: (membership) => membership.name || membership.email,
    },
    {
      header: "Role & access",
      id: "role",
      render: (membership) => <MembershipRoleBadges membership={membership} />,
      sortValue: (membership) => roleSortKey(membership),
    },
    ...(rosterModuleEnabled
      ? [
          {
            header: "Roster Profile",
            id: "profile",
            render: (membership: OrganizationMembershipSummary) => (
              <TeamProfileCell
                busyMembershipId={busyMembershipId}
                membership={membership}
                navigate={navigate}
                onCreateAndLink={(target) => {
                  void handleCreateAndLink(target);
                }}
                onLink={(target) => {
                  void handleLinkProfile(target);
                }}
                onSelectedProfile={(membershipId, profileId) => {
                  setSelectedProfiles((current) => ({ ...current, [membershipId]: profileId }));
                }}
                profileMembership={profileMembership}
                profileNameById={profileNameById}
                profiles={profiles}
                selectedProfile={selectedProfileOverrides[membership.id] ?? ""}
              />
            ),
            sortValue: (membership: OrganizationMembershipSummary) =>
              membership.websiteOnly || membership.boxOfficeOnly || membership.treasurerOnly
                ? ""
                : (profileNameById.get(membership.profileId ?? "") ?? ""),
          } satisfies DataTableColumn<OrganizationMembershipSummary>,
        ]
      : []),
    {
      align: "right",
      header: "Actions",
      id: "actions",
      mobileLabel: "Actions",
      render: (membership) => {
        const items = buildTeamActionItems({
          actorRole,
          busyMembershipId,
          currentUser,
          membership,
          onBoxOfficeAccess: (target) => {
            void handleBoxOfficeAccess(target);
          },
          onOpenResolveDuplicate: setResolveDuplicateMembership,
          onOpenRoleChange: setRoleDialogMembership,
          onTreasurerAccess: (target) => {
            void handleTreasurerAccess(target);
          },
          onWebsiteAccess: (target) => {
            void handleWebsiteAccess(target);
          },
          rosterModuleEnabled,
        });
        if (items.length === 0) {
          return (
            <span aria-hidden="true" className="membership-actions-empty">
              —
            </span>
          );
        }
        return (
          <div className="table-actions">
            <DropdownMenu
              accessibleLabel={`Actions for ${membership.name}`}
              items={items}
              trigger={
                <button
                  className="button button--secondary button--small"
                  disabled={busyMembershipId !== null}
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
  ];

  const isLoading = membershipsQuery.isLoading || (rosterModuleEnabled && profilesQuery.isLoading);
  const isError = membershipsQuery.isError || (rosterModuleEnabled && profilesQuery.isError);

  return (
    <div className="settings-stack">
      {confirmationDialog}
      <section
        aria-labelledby="team-access-title"
        className="surface-card organization-settings-panel membership-panel"
      >
        <div className="membership-panel__header">
          <div className="membership-panel__heading">
            <h2 className="membership-panel__title" id="team-access-title">
              Team &amp; access
            </h2>
            <p className="membership-panel__subtitle">
              Manage Organization Owners, Administrators, Website Editors, and Box Office access.
              Switch the filter to view all portal accounts and promote existing members.
            </p>
          </div>
          <button
            className="button button--primary button--control-height"
            disabled={!enabled}
            onClick={() => {
              setInviteDialogOpen(true);
            }}
            type="button"
          >
            Invite team member
          </button>
        </div>
        {message ? (
          <p className="notice notice--info" role="status">
            {message}
          </p>
        ) : null}
        <TeamAccessTableContent
          accessFilter={accessFilter}
          columns={columns}
          filteredMemberships={filteredMemberships}
          isError={isError}
          isLoading={isLoading}
          membershipsCount={memberships.length}
          onAccessFilterChange={(next) => {
            setAccessFilter(next);
            setPage(1);
          }}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
          onSearchChange={(next) => {
            setSearchQuery(next);
            setPage(1);
          }}
          page={page}
          pageSize={pageSize}
          rosterModuleEnabled={rosterModuleEnabled}
          searchQuery={searchQuery}
          truncated={truncated}
          unlinkedAdmins={unlinkedAdmins}
        />
      </section>
      <PendingInvitationsPanel
        actorRole={actorRole}
        emptyMessage={
          rosterModuleEnabled
            ? "No pending team invitations."
            : "There are no current pending invitations."
        }
        enabled={enabled}
        legend={rosterModuleEnabled ? "Pending team invitations" : "Pending invitations"}
        roleScope={rosterModuleEnabled ? "elevated" : "all"}
      />
      <TeamAccessDialogs
        actorRole={actorRole}
        currentUser={currentUser}
        inviteDialogOpen={inviteDialogOpen}
        memberships={memberships}
        onCloseInvite={() => {
          setInviteDialogOpen(false);
        }}
        onCloseResolveDuplicate={() => {
          setResolveDuplicateMembership(null);
        }}
        onCloseRoleDialog={() => {
          setRoleDialogMembership(null);
        }}
        onInvited={(invitedEmail, expiresAt) => {
          setMessage(formatInvitationCreatedMessage(invitedEmail, expiresAt));
        }}
        onReconciled={(email) => {
          setResolveDuplicateMembership(null);
          setMessage(`Successfully resolved duplicate Profile for ${email}.`);
          void reloadData();
        }}
        onRoleUpdated={handleRoleUpdated}
        profiles={profiles}
        resolveDuplicateMembership={resolveDuplicateMembership}
        roleDialogMembership={roleDialogMembership}
        rosterModuleEnabled={rosterModuleEnabled}
      />
    </div>
  );
}
