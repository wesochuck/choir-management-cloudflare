import {
  organizationProfileRequestSchema,
  type CurrentAuthSession,
  type OrganizationAuthStatusResponse,
  type OrganizationInvitationRole,
  type OrganizationMembershipSummary,
  type OrganizationProfile,
} from "@choir/contracts";
import { allowedRoleOptionsForActor } from "@choir/domain";
import { Dialog, DialogClose, useConfirmation } from "@choir/ui";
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

function MembershipProfileActions({
  membership,
  profiles,
  profileMembership,
  selectedProfile,
  busyMembershipId,
  onSelectedProfile,
  onLink,
}: {
  readonly membership: OrganizationMembershipSummary;
  readonly profiles: readonly OrganizationProfile[];
  readonly profileMembership: ReadonlyMap<string, string>;
  readonly selectedProfile: string | undefined;
  readonly busyMembershipId: string | null;
  readonly onSelectedProfile: (membershipId: string, profileId: string) => void;
  readonly onLink: (membership: OrganizationMembershipSummary) => void;
}) {
  if (membership.websiteOnly) return null;
  return (
    <>
      <label className="field">
        Organization Profile
        <select
          value={selectedProfile ?? ""}
          onChange={(event) => {
            onSelectedProfile(membership.id, event.target.value);
          }}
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
      </label>
      <button
        className="button button--secondary button--control-height"
        disabled={
          busyMembershipId !== null || !selectedProfile || selectedProfile === membership.profileId
        }
        onClick={() => {
          onLink(membership);
        }}
        type="button"
      >
        {busyMembershipId === membership.id ? "Linking…" : "Link Profile"}
      </button>
    </>
  );
}

function MembershipRole({ membership }: { readonly membership: OrganizationMembershipSummary }) {
  if (membership.websiteOnly) return <p>Website Editor</p>;
  return (
    <>
      <p>{roleLabel(membership.role)}</p>
      {membership.websiteEditor && membership.role === "member" ? (
        <p>Website Editor access</p>
      ) : null}
    </>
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
  if (state.memberships.length === 0) {
    return <p className="empty-state">There are no Organization Memberships.</p>;
  }
  const unlinkedAdmins = state.memberships.filter(
    (m) => (m.role === "owner" || m.role === "administrator") && !m.profileId,
  );
  const profileMembership = new Map(
    state.memberships.flatMap((membership) =>
      membership.profileId ? [[membership.profileId, membership.id] as const] : [],
    ),
  );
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
            Select an existing Profile below and choose Link Profile, or use Create and link to
            create a roster Profile now.
          </p>
        </aside>
      ) : null}
      <ul className="account-list organization-invitation-list">
        {state.memberships.map((membership) => {
          const isSelf = isSelfMembership(membership, currentUserId, currentUserEmail);
          const allowedOptions = allowedRoleOptionsForActor(actorRole, membership.role, isSelf);
          const canChangeRole = !membership.websiteOnly && allowedOptions.length > 0;

          return (
            <li aria-label={`Membership: ${membership.email}`} key={membership.id}>
              <div>
                <h4>{membership.name}</h4>
                <p>{membership.email}</p>
                <MembershipRole membership={membership} />
              </div>
              <div className="form-actions">
                {canChangeRole ? (
                  <button
                    aria-label={`Change role for ${membership.name}`}
                    className="button button--secondary button--control-height"
                    disabled={busyMembershipId !== null}
                    onClick={() => {
                      onOpenRoleChange(membership);
                    }}
                    type="button"
                  >
                    Change role
                  </button>
                ) : null}
                {onOpenResolveDuplicate && membership.profileId ? (
                  <button
                    aria-label={`Resolve duplicate for ${membership.name}`}
                    className="button button--secondary button--control-height"
                    disabled={busyMembershipId !== null}
                    onClick={() => {
                      onOpenResolveDuplicate(membership);
                    }}
                    type="button"
                  >
                    Resolve duplicate
                  </button>
                ) : null}
                {onCreateAndLink &&
                !membership.profileId &&
                (membership.role === "owner" || membership.role === "administrator") ? (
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
                ) : null}
                {membership.role === "member" ? (
                  <button
                    className="button button--secondary button--control-height"
                    disabled={busyMembershipId !== null}
                    onClick={() => {
                      onWebsiteAccess(membership);
                    }}
                    type="button"
                  >
                    {membership.websiteEditor ? "Remove website access" : "Grant website access"}
                  </button>
                ) : null}
                <MembershipProfileActions
                  membership={membership}
                  profiles={state.profiles}
                  profileMembership={profileMembership}
                  selectedProfile={selectedProfiles[membership.id]}
                  busyMembershipId={busyMembershipId}
                  onSelectedProfile={onSelectedProfile}
                  onLink={onLink}
                />
              </div>
            </li>
          );
        })}
      </ul>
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
