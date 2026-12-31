import {
  organizationProfileRequestSchema,
  type OrganizationMembershipSummary,
  type OrganizationProfile,
} from "@choir/contracts";
import { DataTable, type DataTableColumn } from "@choir/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  createOrganizationProfile,
  linkOrganizationMembershipProfile,
} from "../../../api/profiles";
import { queryKeys } from "../../../api/queryKeys";
import { MembershipRoleBadges } from "./MembershipRoleBadges";
import { membershipRoleLabel, roleSortKey } from "./utils";

export interface UnlinkedMembershipsPanelProps {
  readonly memberships: readonly OrganizationMembershipSummary[];
  readonly profiles: readonly OrganizationProfile[];
}

export function UnlinkedMembershipsPanel({ memberships, profiles }: UnlinkedMembershipsPanelProps) {
  const queryClient = useQueryClient();
  const [selectedProfiles, setSelectedProfiles] = useState<Record<string, string>>({});
  const [busyMembershipId, setBusyMembershipId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const unlinkedMemberships = useMemo(
    () =>
      memberships.filter(
        (m) => !m.websiteOnly && !m.boxOfficeOnly && !m.treasurerOnly && !m.profileId,
      ),
    [memberships],
  );

  const unlinkedAdmins = useMemo(
    () => unlinkedMemberships.filter((m) => m.role === "owner" || m.role === "administrator"),
    [unlinkedMemberships],
  );

  const linkedProfileIds = useMemo(
    () => new Set(memberships.flatMap((m) => (m.profileId ? [m.profileId] : []))),
    [memberships],
  );

  const availableProfiles = useMemo(
    () => profiles.filter((profile) => !linkedProfileIds.has(profile.id)),
    [profiles, linkedProfileIds],
  );

  async function reloadData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberships }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organization.access }),
    ]);
  }

  async function handleLink(membership: OrganizationMembershipSummary) {
    const profileId = selectedProfiles[membership.id] ?? "";
    if (!profileId) return;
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

  const columns: readonly DataTableColumn<OrganizationMembershipSummary>[] = useMemo(
    () => [
      {
        header: "Account",
        id: "member",
        render: (membership) => (
          <div className="membership-member-cell">
            <span className="membership-member-cell__name">{membership.name}</span>
            <span className="membership-member-cell__email">{membership.email}</span>
          </div>
        ),
        sortValue: (membership) => membership.name || membership.email,
      },
      {
        header: "Role",
        id: "role",
        render: (membership) => <MembershipRoleBadges membership={membership} />,
        sortValue: (membership) => roleSortKey(membership),
      },
      {
        header: "Link to Organization Profile",
        id: "profile",
        render: (membership) => {
          const selection = selectedProfiles[membership.id] ?? "";
          const isAdmin = membership.role === "owner" || membership.role === "administrator";
          const hasChoices = availableProfiles.length > 0;
          return (
            <div className="membership-profile-cell">
              {hasChoices ? (
                <select
                  aria-label={`Organization Profile for ${membership.name}`}
                  className="membership-profile-cell__select membership-profile-cell__select--unlinked"
                  disabled={busyMembershipId !== null}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSelectedProfiles((current) => ({ ...current, [membership.id]: value }));
                  }}
                  value={selection}
                >
                  <option value="">Choose a Profile</option>
                  {availableProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.displayName}
                    </option>
                  ))}
                </select>
              ) : null}
              {selection ? (
                <button
                  aria-label={`Link Profile for ${membership.name}`}
                  className="button button--primary button--small"
                  disabled={busyMembershipId !== null}
                  onClick={() => {
                    void handleLink(membership);
                  }}
                  type="button"
                >
                  {busyMembershipId === membership.id ? "Linking…" : "Save"}
                </button>
              ) : isAdmin ? (
                <button
                  aria-label={`Create and link Profile for ${membership.name}`}
                  className={`button ${hasChoices ? "button--secondary" : "button--primary"} button--small`}
                  disabled={busyMembershipId !== null}
                  onClick={() => {
                    void handleCreateAndLink(membership);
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
        },
        sortValue: (membership) => membership.email,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read latest state/props via render scope
    [availableProfiles, busyMembershipId, selectedProfiles],
  );

  return (
    <fieldset className="surface-card organization-settings-panel organization-pending-invitations">
      <legend className="sr-only">Unlinked portal accounts</legend>
      <header className="panel-card-header">
        <div>
          <h3>Unlinked portal accounts</h3>
          <p className="section-description">
            Invitations whose verified email matches a Roster Profile link automatically. Any portal
            accounts that still need a Profile link appear here.
          </p>
        </div>
      </header>
      {message ? (
        <p className="notice notice--info" role="status">
          {message}
        </p>
      ) : null}
      {unlinkedAdmins.length > 0 ? (
        <aside
          aria-label="Administrators without a linked Profile"
          className="notice notice--warning"
          role="alert"
        >
          <strong>Administrators without a linked Profile</strong>
          <p>
            The following administrators do not have a linked Organization Profile and cannot
            receive administrative notifications:
          </p>
          <ul>
            {unlinkedAdmins.map((admin) => (
              <li key={admin.id}>
                {admin.name} ({admin.email}) — {membershipRoleLabel(admin.role)}
              </li>
            ))}
          </ul>
          <p>
            {availableProfiles.length > 0
              ? "Select an existing Profile below and choose Save, or use Create and link to create an administrative Profile (hidden from the directory by default) now."
              : "No unlinked Profiles exist yet. Use Create and link below to create an administrative Profile (hidden from the directory by default) and link it now."}
          </p>
        </aside>
      ) : null}
      {unlinkedMemberships.length === 0 ? (
        <p className="empty-state">All portal accounts are linked to a Roster Profile.</p>
      ) : (
        <DataTable
          columns={columns}
          initialSort={{ columnId: "member", direction: "asc" }}
          keySelector={(membership) => membership.id}
          rows={unlinkedMemberships}
        />
      )}
    </fieldset>
  );
}
