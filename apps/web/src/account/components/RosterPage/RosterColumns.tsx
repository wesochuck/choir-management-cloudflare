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
import { DropdownMenu, Tooltip, type DataTableColumn } from "@choir/ui";
import type { ReactNode } from "react";

import {
  MembershipRoleBadges,
  displayInvitationDate,
  isSelfMembership,
  roleSortKey,
} from "../MembershipAccess";
import { ProfileAvatarButton } from "../ProfileAvatarButton";
import { getProfileNotificationBadges } from "./emailNotificationFilters";
import { RosterCardDetails, RosterCardMetadata, RosterDeliveryStatus } from "./RosterCardDetails";
import { statusLabel } from "./utils";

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

export function buildRosterTableColumns({
  actorRole,
  adminProfileIds,
  bulkBusy,
  currentUser,
  hasUnlinkedMemberships,
  membershipByProfileId,
  onArchiveProfile,
  onCancelInvitation,
  onChangeRole,
  onDeleteProfile,
  onEdit,
  onImpersonate,
  onInvite,
  onLinkLogin,
  onOpenPhotoViewer,
  onRestoreProfile,
  onReturnProfileToRoster,
  onToggleBoxOfficeAccess,
  onToggleProfileSelection,
  onToggleWebsiteAccess,
  partLabel,
  pendingInvitationByEmail,
  profileContactEmail,
  selectedProfileIds,
  selectionHeaderContent,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly adminProfileIds: ReadonlySet<string | null>;
  readonly bulkBusy: boolean;
  readonly currentUser: CurrentAuthSession | null;
  readonly hasUnlinkedMemberships: boolean;
  readonly membershipByProfileId: ReadonlyMap<string, OrganizationMembershipSummary>;
  readonly onArchiveProfile: (profile: OrganizationProfile) => void;
  readonly onCancelInvitation: (invitation: OrganizationInvitationSummary) => void;
  readonly onChangeRole: (membership: OrganizationMembershipSummary) => void;
  readonly onDeleteProfile: (profile: OrganizationProfile) => void;
  readonly onEdit: (profile: OrganizationProfile) => void;
  readonly onImpersonate: (profileId: string) => void;
  readonly onInvite: (profile: OrganizationProfile) => void;
  readonly onLinkLogin: (profile: OrganizationProfile) => void;
  readonly onOpenPhotoViewer: (photo: { displayName: string; src: string }) => void;
  readonly onRestoreProfile: (profileId: string) => void;
  readonly onReturnProfileToRoster: (profileId: string) => void;
  readonly onToggleBoxOfficeAccess: (membership: OrganizationMembershipSummary) => void;
  readonly onToggleProfileSelection: (profileId: string, selected: boolean) => void;
  readonly onToggleWebsiteAccess: (membership: OrganizationMembershipSummary) => void;
  readonly partLabel: string;
  readonly pendingInvitationByEmail: ReadonlyMap<string, OrganizationInvitationSummary>;
  readonly profileContactEmail: (profile: OrganizationProfile) => string;
  readonly selectedProfileIds: readonly string[];
  readonly selectionHeaderContent: ReactNode;
}): readonly DataTableColumn<OrganizationProfile>[] {
  return [
    {
      header: "Select",
      className: "roster-table__selection",
      headerContent: selectionHeaderContent,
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
              onToggleProfileSelection(candidate.id, event.target.checked);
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
              onOpenPhotoViewer({ displayName: candidate.displayName, src });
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
              <span className="roster-profile-identity__account">Linked login account</span>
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
        const email = candidate.email || membershipByProfileId.get(candidate.id)?.email;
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
          <span className={candidate.globalStatus === "Active" ? undefined : "status-pill"}>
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
        const { alertLabels, overrideMuted, overrideNote, reminderOffLabel } =
          getProfileNotificationBadges(candidate);
        const deliveryNode = candidate.providerEmailSuppressed ? (
          <span
            className="status-pill status-pill--suppressed"
            title="Provider suppression is active. Contact a Platform Administrator to release local provider suppression after the address issue is resolved."
          >
            Suppressed
          </span>
        ) : candidate.doNotEmail ? (
          <span
            className="status-pill status-pill--warning"
            title={`Email delivery disabled${candidate.bounceReason ? `: ${candidate.bounceReason}` : ""}`}
          >
            Blocked
          </span>
        ) : candidate.receiveAllCommunications ? (
          <span
            className="status-pill status-pill--info"
            title="Always copied on organization emails and automatic event reminders (even without a singing part or RSVP)."
          >
            Always copied
          </span>
        ) : (
          "Allowed"
        );

        if (alertLabels.length === 0 && !reminderOffLabel && !overrideNote) {
          return deliveryNode;
        }

        return (
          <div className="roster-delivery-cell">
            <div className="roster-delivery-badges">
              {deliveryNode}
              {alertLabels.map((label) => (
                <span
                  className={`roster-notif-badge${overrideMuted ? " roster-notif-badge--muted" : ""}`}
                  key={label}
                >
                  {label}
                </span>
              ))}
              {reminderOffLabel ? (
                <span className="roster-notif-badge roster-notif-badge--reminder-off">
                  {reminderOffLabel}
                </span>
              ) : null}
            </div>
            {overrideNote ? (
              <div
                className={`roster-delivery-override-note${candidate.providerEmailSuppressed ? " is-suppressed" : ""}`}
              >
                {overrideNote}
              </div>
            ) : null}
          </div>
        );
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
        return <span title={reason ?? undefined}>{listed ? "Listed" : "Not listed"}</span>;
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
          hasUnlinkedMemberships,
          onCancelInvitation,
          onChangeRole,
          onInvite,
          onLinkLogin,
          onToggleBoxOfficeAccess,
          onToggleWebsiteAccess,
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
                onEdit(candidate);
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
                    onEdit(candidate);
                  },
                },
                ...accessItems,
                ...(!isCandidateAdmin
                  ? [
                      {
                        label: "Impersonate",
                        onSelect: () => {
                          onImpersonate(candidate.id);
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
                        onRestoreProfile(candidate.id);
                      } else {
                        onReturnProfileToRoster(candidate.id);
                      }
                    } else {
                      onArchiveProfile(candidate);
                    }
                  },
                },
                ...(!isCandidateAdmin
                  ? [
                      {
                        label: "Delete",
                        onSelect: () => {
                          onDeleteProfile(candidate);
                        },
                      },
                    ]
                  : []),
              ]}
              trigger={
                <button className="button button--secondary button--small" type="button">
                  <span aria-hidden="true">⋯</span>
                </button>
              }
            />
          </div>
        );
      },
    },
  ];
}
