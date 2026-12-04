import {
  organizationProfileRequestSchema,
  type CurrentAuthSession,
  type OrganizationAuthStatusResponse,
  type OrganizationInvitationRole,
  type OrganizationMembershipSummary,
  type OrganizationProfile,
} from "@choir/contracts";
import { allowedRoleOptionsForActor } from "@choir/domain";
import {
  DataTable,
  Dialog,
  DialogClose,
  DropdownMenu,
  useConfirmation,
  type DataTableColumn,
} from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  AuthApiError,
  getCurrentSession,
  linkOrganizationMembershipProfile,
  queryKeys,
  updateOrganizationMemberRole,
} from "../api";
import {
  organizationMembershipsQueryOptions,
  organizationProfilesQueryOptions,
} from "./hooks/organizationQueries";
import { createOrganizationProfile } from "../api/profiles";
import { updateOrganizationWebsiteAccess } from "../api/organization";
import { ResolveDuplicateDialog } from "./ResolveDuplicateDialog";

function roleLabel(role: OrganizationInvitationRole): string {
  switch (role) {
    case "administrator":
      return "Organization Administrator";
    case "member":
      return "Organization Member";
    case "owner":
      return "Organization Owner";
  }
}

function parseInvitationRole(value: string): OrganizationInvitationRole {
  if (value === "owner" || value === "administrator") {
    return value;
  }
  return "member";
}

type MembershipLinkState =
  | { readonly status: "error" | "loading" }
  | {
      readonly memberships: readonly OrganizationMembershipSummary[];
      readonly profiles: readonly OrganizationProfile[];
      readonly status: "ready";
      readonly truncated: boolean;
    };

interface ChangeMemberRoleDialogProps {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly currentUserEmail?: string | undefined;
  readonly currentUserId?: string | undefined;
  readonly membership: OrganizationMembershipSummary;
  readonly onClose: () => void;
  readonly onRoleUpdated: (
    updatedMembership: OrganizationMembershipSummary,
    wasSelf: boolean,
  ) => void;
}

function isSelfMembership(
  membership: OrganizationMembershipSummary,
  currentUserId?: string,
  currentUserEmail?: string,
): boolean {
  if (currentUserId && membership.userId === currentUserId) {
    return true;
  }
  return currentUserEmail?.toLowerCase() === membership.email.toLowerCase();
}

function ChangeRoleWarnings({
  isDemotingSelfFromOwner,
  isDemotingSelfToMember,
  isPromotingToOwner,
  isUnlinkedAdminPromotion,
}: {
  readonly isDemotingSelfFromOwner: boolean;
  readonly isDemotingSelfToMember: boolean;
  readonly isPromotingToOwner: boolean;
  readonly isUnlinkedAdminPromotion: boolean;
}) {
  if (isUnlinkedAdminPromotion) {
    return (
      <p className="notice notice--warning" role="alert">
        A linked Organization Profile is required to assign an Administrator or Owner role. Link a
        Profile for this member before saving.
      </p>
    );
  }
  if (isPromotingToOwner) {
    return (
      <p className="notice notice--info" role="status">
        Promoting to Organization Owner grants full management access, including owner promotion,
        billing, and organization configuration.
      </p>
    );
  }
  if (isDemotingSelfFromOwner) {
    return (
      <p className="notice notice--warning" role="alert">
        Warning: You are demoting yourself from Organization Owner. You will immediately lose access
        to Owner-only settings.
      </p>
    );
  }
  if (isDemotingSelfToMember) {
    return (
      <p className="notice notice--warning" role="alert">
        Warning: You are demoting yourself to Organization Member. You will immediately lose
        Administrator management access.
      </p>
    );
  }
  return null;
}

function ChangeMemberRoleDialog({
  actorRole,
  currentUserEmail,
  currentUserId,
  membership,
  onClose,
  onRoleUpdated,
}: ChangeMemberRoleDialogProps) {
  const isSelf = isSelfMembership(membership, currentUserId, currentUserEmail);
  const [selectedRole, setSelectedRole] = useState<OrganizationInvitationRole>(membership.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowedOptions = allowedRoleOptionsForActor(actorRole, membership.role, isSelf);
  const isDirty = selectedRole !== membership.role;
  const isPromotingToOwner = selectedRole === "owner" && membership.role !== "owner";
  const isDemotingSelfFromOwner = isSelf && membership.role === "owner" && selectedRole !== "owner";
  const isDemotingSelfToMember =
    isSelf && membership.role !== "member" && selectedRole === "member";
  const isDangerAction = isDemotingSelfFromOwner || isDemotingSelfToMember;
  const isUnlinkedAdminPromotion =
    !membership.profileId && (selectedRole === "administrator" || selectedRole === "owner");

  function handleClose() {
    if (!busy) {
      onClose();
    }
  }

  async function handleSave() {
    if (!isDirty || busy || isUnlinkedAdminPromotion) return;
    setBusy(true);
    setError(null);
    try {
      const response = await updateOrganizationMemberRole(
        membership.id,
        selectedRole,
        membership.role,
      );
      onRoleUpdated({ ...membership, role: response.role }, isSelf);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "The Organization Membership role could not be updated.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      description={`Change Organization role for ${membership.name} (${membership.email}).`}
      dirty={isDirty}
      onClose={handleClose}
      open={true}
      title="Change member role"
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="change-member-role-select">Organization role</label>
          <select
            disabled={busy}
            id="change-member-role-select"
            onChange={(event) => {
              setSelectedRole(parseInvitationRole(event.target.value));
            }}
            value={selectedRole}
          >
            {allowedOptions.map((roleOption) => (
              <option key={roleOption} value={roleOption}>
                {roleLabel(roleOption)}
              </option>
            ))}
          </select>
        </div>

        <ChangeRoleWarnings
          isDemotingSelfFromOwner={isDemotingSelfFromOwner}
          isDemotingSelfToMember={isDemotingSelfToMember}
          isPromotingToOwner={isPromotingToOwner}
          isUnlinkedAdminPromotion={isUnlinkedAdminPromotion}
        />

        <div className="dialog__actions">
          <DialogClose asChild>
            <button
              className="button button--secondary"
              disabled={busy}
              onClick={handleClose}
              type="button"
            >
              Cancel
            </button>
          </DialogClose>
          <button
            className={`button ${isDangerAction ? "button--danger" : "button--primary"}`}
            disabled={busy || !isDirty || isUnlinkedAdminPromotion}
            onClick={() => {
              void handleSave();
            }}
            type="button"
          >
            {busy ? "Saving…" : "Save role"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

type RoleFilterValue = "all" | "owner" | "administrator" | "member" | "websiteEditor";
type LinkFilterValue = "all" | "linked" | "unlinked";

function parseRoleFilter(value: string): RoleFilterValue {
  if (
    value === "owner" ||
    value === "administrator" ||
    value === "member" ||
    value === "websiteEditor"
  ) {
    return value;
  }
  return "all";
}

function parseLinkFilter(value: string): LinkFilterValue {
  if (value === "linked" || value === "unlinked") {
    return value;
  }
  return "all";
}

function roleSortKey(membership: OrganizationMembershipSummary): string {
  if (membership.websiteOnly) return "3-website-editor";
  switch (membership.role) {
    case "owner":
      return "0-owner";
    case "administrator":
      return "1-administrator";
    case "member":
      return membership.websiteEditor ? "2-member-website-editor" : "2-member";
  }
}

function MembershipProfileCell({
  membership,
  profiles,
  profileMembership,
  selectedProfile,
  busyMembershipId,
  onCreateAndLink,
  onSelectedProfile,
  onLink,
}: {
  readonly membership: OrganizationMembershipSummary;
  readonly profiles: readonly OrganizationProfile[];
  readonly profileMembership: ReadonlyMap<string, string>;
  readonly selectedProfile: string | undefined;
  readonly busyMembershipId: string | null;
  readonly onCreateAndLink?: ((membership: OrganizationMembershipSummary) => void) | undefined;
  readonly onSelectedProfile: (membershipId: string, profileId: string) => void;
  readonly onLink: (membership: OrganizationMembershipSummary) => void;
}) {
  if (membership.websiteOnly) {
    return <span className="membership-profile-cell__muted">Website-only</span>;
  }
  const currentSelection = selectedProfile ?? "";
  const savedProfileId = membership.profileId ?? "";
  const isDirty = Boolean(currentSelection) && currentSelection !== savedProfileId;
  const isUnlinked = !membership.profileId;
  const isUnlinkedAdmin =
    isUnlinked && (membership.role === "owner" || membership.role === "administrator");

  return (
    <div className="membership-profile-cell">
      <select
        aria-label={`Organization Profile for ${membership.name}`}
        className={
          isUnlinked
            ? "membership-profile-cell__select membership-profile-cell__select--unlinked"
            : "membership-profile-cell__select"
        }
        disabled={busyMembershipId !== null}
        onChange={(event) => {
          onSelectedProfile(membership.id, event.target.value);
        }}
        value={currentSelection}
      >
        <option value="">Choose a Profile</option>
        {profiles.map((profile) => {
          const linkedMembershipId = profileMembership.get(profile.id);
          return (
            <option
              disabled={linkedMembershipId !== undefined && linkedMembershipId !== membership.id}
              key={profile.id}
              value={profile.id}
            >
              {profile.displayName}
              {linkedMembershipId === membership.id ? " (linked)" : ""}
            </option>
          );
        })}
      </select>
      {isDirty ? (
        <button
          aria-label={`Link Profile for ${membership.name}`}
          className="button button--primary button--small"
          disabled={busyMembershipId !== null}
          onClick={() => {
            onLink(membership);
          }}
          type="button"
        >
          {busyMembershipId === membership.id ? "Linking…" : "Save"}
        </button>
      ) : isUnlinkedAdmin && onCreateAndLink ? (
        <button
          aria-label={`Create and link Profile for ${membership.name}`}
          className="button button--secondary button--small"
          disabled={busyMembershipId !== null}
          onClick={() => {
            onCreateAndLink(membership);
          }}
          type="button"
        >
          {busyMembershipId === membership.id ? "Creating…" : "Create and link"}
        </button>
      ) : isUnlinked ? (
        <span className="membership-profile-cell__status membership-profile-cell__status--unlinked">
          Unlinked
        </span>
      ) : (
        <span className="membership-profile-cell__status membership-profile-cell__status--linked">
          Linked
        </span>
      )}
    </div>
  );
}

function matchesMembershipFilters(
  membership: OrganizationMembershipSummary,
  query: string,
  roleFilter: RoleFilterValue,
  linkFilter: LinkFilterValue,
  profileNameById: ReadonlyMap<string, string>,
): boolean {
  if (query) {
    const linkedProfileName = (profileNameById.get(membership.profileId ?? "") ?? "").toLowerCase();
    const matchesQuery =
      membership.name.toLowerCase().includes(query) ||
      membership.email.toLowerCase().includes(query) ||
      linkedProfileName.includes(query);
    if (!matchesQuery) return false;
  }
  if (roleFilter === "websiteEditor") {
    if (!membership.websiteEditor && !membership.websiteOnly) return false;
  } else if (roleFilter !== "all" && membership.role !== roleFilter) {
    return false;
  }
  if (linkFilter === "linked") return Boolean(membership.profileId);
  if (linkFilter === "unlinked") return !membership.websiteOnly && !membership.profileId;
  return true;
}

function buildMembershipActionItems({
  actorRole,
  busyMembershipId,
  currentUserEmail,
  currentUserId,
  membership,
  onCreateAndLink,
  onOpenResolveDuplicate,
  onOpenRoleChange,
  onWebsiteAccess,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly busyMembershipId: string | null;
  readonly currentUserEmail?: string | undefined;
  readonly currentUserId?: string | undefined;
  readonly membership: OrganizationMembershipSummary;
  readonly onCreateAndLink?: ((membership: OrganizationMembershipSummary) => void) | undefined;
  readonly onOpenResolveDuplicate?:
    ((membership: OrganizationMembershipSummary) => void) | undefined;
  readonly onOpenRoleChange: (membership: OrganizationMembershipSummary) => void;
  readonly onWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
}) {
  const isSelf = isSelfMembership(membership, currentUserId, currentUserEmail);
  const allowedOptions = allowedRoleOptionsForActor(actorRole, membership.role, isSelf);
  const canChangeRole = !membership.websiteOnly && allowedOptions.length > 0;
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
  if (membership.role === "member") {
    items.push({
      disabled,
      id: "website-access",
      label: membership.websiteEditor ? "Remove website access" : "Grant website access",
      onSelect: () => {
        onWebsiteAccess(membership);
      },
    });
  }
  if (onOpenResolveDuplicate && membership.profileId) {
    items.push({
      disabled,
      id: "resolve-duplicate",
      label: "Resolve duplicate",
      onSelect: () => {
        onOpenResolveDuplicate(membership);
      },
    });
  }
  if (
    onCreateAndLink &&
    !membership.profileId &&
    (membership.role === "owner" || membership.role === "administrator")
  ) {
    items.push({
      disabled,
      id: "create-and-link",
      label: "Create and link Profile",
      onSelect: () => {
        onCreateAndLink(membership);
      },
    });
  }
  return items;
}

function MembershipRoleBadges({
  membership,
}: {
  readonly membership: OrganizationMembershipSummary;
}) {
  if (membership.websiteOnly) {
    return (
      <div className="status-pill-group">
        <span className="status-pill status-pill--neutral">Website Editor</span>
      </div>
    );
  }
  const rolePillClass =
    membership.role === "owner"
      ? "status-pill status-pill--info"
      : membership.role === "administrator"
        ? "status-pill status-pill--success"
        : "status-pill status-pill--neutral";

  return (
    <div className="status-pill-group">
      <span className={rolePillClass}>{roleLabel(membership.role)}</span>
      {membership.websiteEditor && membership.role === "member" ? (
        <span className="status-pill status-pill--neutral">Website Editor access</span>
      ) : null}
    </div>
  );
}

function MembershipProfileLinkList({
  actorRole,
  busyMembershipId,
  currentUserEmail,
  currentUserId,
  onCreateAndLink,
  onLink,
  onOpenResolveDuplicate,
  onOpenRoleChange,
  onSelectedProfile,
  onWebsiteAccess,
  selectedProfiles,
  state,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly busyMembershipId: string | null;
  readonly currentUserEmail?: string | undefined;
  readonly currentUserId?: string | undefined;
  readonly onCreateAndLink?: (membership: OrganizationMembershipSummary) => void;
  readonly onLink: (membership: OrganizationMembershipSummary) => void;
  readonly onOpenResolveDuplicate?: (membership: OrganizationMembershipSummary) => void;
  readonly onOpenRoleChange: (membership: OrganizationMembershipSummary) => void;
  readonly onSelectedProfile: (membershipId: string, profileId: string) => void;
  readonly onWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
  readonly selectedProfiles: Readonly<Record<string, string>>;
  readonly state: Extract<MembershipLinkState, { status: "ready" }>;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>("all");
  const [linkFilter, setLinkFilter] = useState<LinkFilterValue>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const profileMembership = useMemo(
    () =>
      new Map(
        state.memberships.flatMap((membership) =>
          membership.profileId ? [[membership.profileId, membership.id] as const] : [],
        ),
      ),
    [state.memberships],
  );

  const profileNameById = useMemo(
    () => new Map(state.profiles.map((profile) => [profile.id, profile.displayName] as const)),
    [state.profiles],
  );

  const unlinkedAdmins = useMemo(
    () =>
      state.memberships.filter(
        (m) => (m.role === "owner" || m.role === "administrator") && !m.profileId,
      ),
    [state.memberships],
  );

  const unlinkedCount = useMemo(
    () => state.memberships.filter((m) => !m.websiteOnly && !m.profileId).length,
    [state.memberships],
  );

  const filteredMemberships = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return state.memberships.filter((membership) =>
      matchesMembershipFilters(membership, query, roleFilter, linkFilter, profileNameById),
    );
  }, [linkFilter, profileNameById, roleFilter, searchQuery, state.memberships]);

  const columns: readonly DataTableColumn<OrganizationMembershipSummary>[] = useMemo(
    () => [
      {
        header: "Member",
        id: "member",
        render: (membership) => {
          const isSelf = isSelfMembership(membership, currentUserId, currentUserEmail);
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
        header: "Role",
        id: "role",
        render: (membership) => <MembershipRoleBadges membership={membership} />,
        sortValue: (membership) => roleSortKey(membership),
      },
      {
        header: "Organization Profile",
        id: "profile",
        render: (membership) => (
          <MembershipProfileCell
            busyMembershipId={busyMembershipId}
            membership={membership}
            onCreateAndLink={onCreateAndLink}
            onLink={onLink}
            onSelectedProfile={onSelectedProfile}
            profileMembership={profileMembership}
            profiles={state.profiles}
            selectedProfile={selectedProfiles[membership.id]}
          />
        ),
        sortValue: (membership) =>
          membership.websiteOnly ? "" : (profileNameById.get(membership.profileId ?? "") ?? ""),
      },
      {
        align: "right",
        header: "Actions",
        id: "actions",
        mobileLabel: "Actions",
        render: (membership) => {
          const menuItems = buildMembershipActionItems({
            actorRole,
            busyMembershipId,
            currentUserEmail,
            currentUserId,
            membership,
            onCreateAndLink,
            onOpenResolveDuplicate,
            onOpenRoleChange,
            onWebsiteAccess,
          });

          if (menuItems.length === 0) {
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
                items={menuItems}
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
    ],
    [
      actorRole,
      busyMembershipId,
      currentUserEmail,
      currentUserId,
      onCreateAndLink,
      onLink,
      onOpenResolveDuplicate,
      onOpenRoleChange,
      onSelectedProfile,
      onWebsiteAccess,
      profileMembership,
      profileNameById,
      selectedProfiles,
      state.profiles,
    ],
  );

  if (state.memberships.length === 0) {
    return <p className="empty-state">There are no Organization Memberships.</p>;
  }

  const hasFilters = searchQuery.trim().length > 0 || roleFilter !== "all" || linkFilter !== "all";

  return (
    <>
      {unlinkedAdmins.length > 0 ? (
        <aside
          aria-label="Administrators without a linked Profile"
          className="notice notice--warning"
          role="alert"
        >
          <strong>Administrators without a linked Profile</strong>
          <p>
            The following administrators do not have a linked Organization Profile and cannot
            receive administrative notifications or access personal notifications:
          </p>
          <ul>
            {unlinkedAdmins.map((admin) => (
              <li key={admin.id}>
                {admin.name} ({admin.email}) — {roleLabel(admin.role)}
              </li>
            ))}
          </ul>
          <p>
            Select an existing Profile below and choose Save, or use Create and link to create a
            roster Profile now.
          </p>
        </aside>
      ) : null}

      <div className="membership-table-toolbar">
        <input
          aria-label="Search Organization Memberships"
          className="membership-table-toolbar__search"
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setPage(1);
          }}
          placeholder="Search name, email, or Profile…"
          type="search"
          value={searchQuery}
        />
        <select
          aria-label="Filter by role"
          className="membership-table-toolbar__select"
          onChange={(event) => {
            setRoleFilter(parseRoleFilter(event.target.value));
            setPage(1);
          }}
          value={roleFilter}
        >
          <option value="all">All roles</option>
          <option value="owner">Organization Owner</option>
          <option value="administrator">Organization Administrator</option>
          <option value="member">Organization Member</option>
          <option value="websiteEditor">Website Editor access</option>
        </select>
        <select
          aria-label="Filter by Profile link status"
          className="membership-table-toolbar__select"
          onChange={(event) => {
            setLinkFilter(parseLinkFilter(event.target.value));
            setPage(1);
          }}
          value={linkFilter}
        >
          <option value="all">All link statuses</option>
          <option value="linked">Linked to Profile</option>
          <option value="unlinked">Unlinked</option>
        </select>
        <span className="membership-table-toolbar__summary">
          {filteredMemberships.length} of {state.memberships.length} Memberships
          {unlinkedCount > 0 ? ` · ${String(unlinkedCount)} unlinked` : ""}
        </span>
      </div>

      <DataTable
        columns={columns}
        emptyMessage={
          hasFilters
            ? "No Organization Memberships match the current filters."
            : "There are no Organization Memberships."
        }
        initialSort={{ columnId: "member", direction: "asc" }}
        keySelector={(membership) => membership.id}
        pagination={{
          onPageChange: setPage,
          onPageSizeChange: (nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          },
          page,
          pageSize,
          pageSizeOptions: [10, 25, 50, 100],
        }}
        rows={filteredMemberships}
      />

      {state.truncated ? (
        <p className="notice notice--warning">
          Showing the first 500 Memberships. Manage additional accounts through a smaller
          maintenance batch.
        </p>
      ) : null}
    </>
  );
}

function deriveMembershipLinkState(
  membershipsError: boolean,
  profilesError: boolean,
  membershipsData:
    | {
        readonly memberships: readonly OrganizationMembershipSummary[];
        readonly truncated: boolean;
      }
    | undefined,
  profilesData: readonly OrganizationProfile[] | undefined,
): MembershipLinkState {
  if (membershipsError || profilesError) return { status: "error" };
  if (membershipsData !== undefined && profilesData !== undefined) {
    return {
      memberships: membershipsData.memberships,
      profiles: profilesData,
      status: "ready",
      truncated: membershipsData.truncated,
    };
  }
  return { status: "loading" };
}

function useMembershipProfileData(context: OrganizationAuthStatusResponse) {
  const mfaBlocked = context.mfaRequired && !context.mfaSatisfied;
  const canLoad = context.role !== "member" && !mfaBlocked;
  const queryClient = useQueryClient();
  const membershipsQuery = useQuery({ ...organizationMembershipsQueryOptions(), enabled: canLoad });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled: canLoad });

  const state: MembershipLinkState = useMemo(
    () =>
      deriveMembershipLinkState(
        membershipsQuery.isError,
        profilesQuery.isError,
        membershipsQuery.data,
        profilesQuery.data,
      ),
    [membershipsQuery.data, membershipsQuery.isError, profilesQuery.data, profilesQuery.isError],
  );

  const setState = useCallback(
    (updater: (current: MembershipLinkState) => MembershipLinkState) => {
      const next = updater(state);
      if (next.status === "ready") {
        queryClient.setQueryData(queryKeys.organization.memberships, {
          memberships: [...next.memberships],
          requestId: membershipsQuery.data?.requestId ?? "",
          truncated: next.truncated,
        });
        queryClient.setQueryData(queryKeys.organization.profiles, [...next.profiles]);
      }
    },
    [membershipsQuery.data?.requestId, queryClient, state],
  );

  return { canLoad, mfaBlocked, queryClient, setState, state };
}

function buildBaseSelectedProfiles(state: MembershipLinkState): Record<string, string> {
  if (state.status !== "ready") return {};
  return Object.fromEntries(
    state.memberships.map((membership) => [membership.id, membership.profileId ?? ""]),
  );
}

export function MembershipProfileLinks({
  context,
}: {
  readonly context: OrganizationAuthStatusResponse;
}) {
  const [busyMembershipId, setBusyMembershipId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedProfileOverrides, setSelectedProfiles] = useState<Record<string, string>>({});
  const [currentUser, setCurrentUser] = useState<CurrentAuthSession | null>(null);
  const [roleDialogMembership, setRoleDialogMembership] =
    useState<OrganizationMembershipSummary | null>(null);
  const [resolveDuplicateMembership, setResolveDuplicateMembership] =
    useState<OrganizationMembershipSummary | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  const { mfaBlocked, queryClient, setState, state } = useMembershipProfileData(context);

  const selectedProfiles = useMemo(
    () => ({ ...buildBaseSelectedProfiles(state), ...selectedProfileOverrides }),
    [selectedProfileOverrides, state],
  );

  async function changeWebsiteAccess(membership: OrganizationMembershipSummary) {
    const enabled = membership.websiteEditor !== true;
    if (
      membership.websiteOnly &&
      !(await confirm({
        title: `Remove website access for ${membership.name}?`,
        description: "This removes their website-only Organization Membership.",
        confirmLabel: "Remove access",
        destructive: true,
      }))
    )
      return;
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await updateOrganizationWebsiteAccess(membership.id, enabled);
      await reloadMembershipLinks();
      setMessage(enabled ? "Website Editor access granted." : "Website Editor access removed.");
    } catch {
      setMessage("Website Editor access could not be updated.");
    } finally {
      setBusyMembershipId(null);
    }
  }

  async function reloadMembershipLinks() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberships }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles }),
    ]);
  }

  useEffect(() => {
    if (context.role === "member" || mfaBlocked) return;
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
  }, [context.role, mfaBlocked]);

  if (context.role === "member") return null;
  if (mfaBlocked) {
    return (
      <fieldset className="surface-card organization-settings-panel organization-pending-invitations">
        <legend>Organization Memberships</legend>
        <p className="notice notice--info">
          Organization Memberships will be available after Organization MFA is verified.
        </p>
      </fieldset>
    );
  }

  async function linkProfile(membership: OrganizationMembershipSummary) {
    const profileId = selectedProfiles[membership.id] ?? "";
    if (!profileId || profileId === membership.profileId) return;
    setBusyMembershipId(membership.id);
    setMessage(null);
    try {
      await linkOrganizationMembershipProfile(membership.id, profileId);
      setState((current) =>
        current.status === "ready"
          ? {
              ...current,
              memberships: current.memberships.map((candidate) =>
                candidate.id === membership.id ? { ...candidate, profileId } : candidate,
              ),
            }
          : current,
      );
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
          displayName: membership.name || "Choir Administrator",
          receiveAdminNotifications: true,
          receiveFinancialAlerts: true,
          receiveRsvpDeclineNotices: true,
          showInDirectory: true,
        }),
        membership.email,
      );
      await linkOrganizationMembershipProfile(membership.id, created.id);
      await reloadMembershipLinks();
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

  function handleRoleUpdated(updatedMembership: OrganizationMembershipSummary, wasSelf: boolean) {
    setState((current) =>
      current.status === "ready"
        ? {
            ...current,
            memberships: current.memberships.map((candidate) =>
              candidate.id === updatedMembership.id ? updatedMembership : candidate,
            ),
          }
        : current,
    );
    setMessage(
      `Role updated to ${roleLabel(updatedMembership.role)} for ${updatedMembership.name}.`,
    );
    if (wasSelf && typeof window !== "undefined" && typeof window.location.reload === "function") {
      window.location.reload();
    }
  }

  return (
    <fieldset className="surface-card organization-settings-panel organization-pending-invitations">
      <legend>Organization Memberships</legend>
      <div className="section-heading section-heading--compact">
        <p className="section-description">
          Manage member roles and link each sign-in Membership to a Profile in this Organization.
          Profiles already linked to another Membership cannot be selected.
        </p>
      </div>
      {state.status === "loading" ? <p role="status">Loading Memberships and Profiles…</p> : null}
      {state.status === "error" ? (
        <p className="notice notice--error" role="alert">
          Organization Memberships could not be loaded.
        </p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {state.status === "ready" ? (
        <>
          {confirmationDialog}
          <MembershipProfileLinkList
            actorRole={context.role}
            busyMembershipId={busyMembershipId}
            currentUserEmail={currentUser?.user.email}
            currentUserId={currentUser?.user.id}
            onCreateAndLink={(membership) => {
              void handleCreateAndLink(membership);
            }}
            onLink={(membership) => {
              void linkProfile(membership);
            }}
            onOpenResolveDuplicate={(membership) => {
              setResolveDuplicateMembership(membership);
            }}
            onOpenRoleChange={(membership) => {
              setRoleDialogMembership(membership);
            }}
            onSelectedProfile={(membershipId, profileId) => {
              setSelectedProfiles((current) => ({ ...current, [membershipId]: profileId }));
            }}
            onWebsiteAccess={(membership) => void changeWebsiteAccess(membership)}
            selectedProfiles={selectedProfiles}
            state={state}
          />
          {roleDialogMembership ? (
            <ChangeMemberRoleDialog
              actorRole={context.role}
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
          {resolveDuplicateMembership?.profileId ? (
            <ResolveDuplicateDialog
              allProfiles={state.profiles}
              linkedProfileIds={
                new Set(state.memberships.flatMap((m) => (m.profileId ? [m.profileId] : [])))
              }
              membershipEmail={resolveDuplicateMembership.email}
              membershipId={resolveDuplicateMembership.id}
              membershipName={resolveDuplicateMembership.name}
              onClose={() => {
                setResolveDuplicateMembership(null);
              }}
              onReconciled={() => {
                setResolveDuplicateMembership(null);
                setMessage(
                  `Successfully resolved duplicate Profile for ${resolveDuplicateMembership.email}.`,
                );
                void reloadMembershipLinks();
              }}
              open={true}
              sourceProfileId={resolveDuplicateMembership.profileId}
            />
          ) : null}
        </>
      ) : null}
    </fieldset>
  );
}
