import type {
  OrganizationInvitationSummary,
  OrganizationMembershipSummary,
  OrganizationProfile,
  OrganizationProfileRequest,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { getAssignableVoiceParts } from "@choir/domain";
import { ProfilePhotoEditor } from "../../../MemberProfileDirectory";
import { MembershipRoleBadges, displayInvitationDate } from "../../MembershipAccess";
import { formatProfileTransitionDate, statusLabel } from "../../RosterPage/utils";
import type { ProfileStatusHistoryState } from "../types";

export interface ProfileInfoPanelProps {
  readonly busy: boolean;
  readonly editingId: string | null;
  readonly editingProfileRecord?: OrganizationProfile | null | undefined;
  readonly linkedMembership?: OrganizationMembershipSummary | null | undefined;
  readonly linkedProfileEmail?: string | undefined;
  readonly onCancelInvitation?: (() => void) | undefined;
  readonly onChangeRole?: (() => void) | undefined;
  readonly onInviteProfile?: (() => void) | undefined;
  readonly onLinkExistingLogin?: (() => void) | undefined;
  readonly onPhotoChanged?: ((fileId: string | null) => void) | undefined;
  readonly onPhotoPendingChange: (pending: boolean) => void;
  readonly onRegisterPhotoSave?: ((saveFn: (() => Promise<boolean>) | null) => void) | undefined;
  readonly onToggleBoxOfficeAccess?: (() => void) | undefined;
  readonly onToggleWebsiteAccess?: (() => void) | undefined;
  readonly partLabel: string;
  readonly pendingInvitation?: OrganizationInvitationSummary | null | undefined;
  readonly performerLabel: string;
  readonly profile: OrganizationProfileRequest;
  readonly profileEmail: string;
  readonly profilePhotoFileId: string | null;
  readonly profileStatusHistory: ProfileStatusHistoryState;
  readonly resetFeedback?: string | null | undefined;
  readonly resettingProfileId?: string | null | undefined;
  readonly rosterConfiguration?: OrganizationRosterConfiguration | undefined;
  readonly sendPasswordReset?: (() => Promise<void>) | undefined;
  readonly setProfile: React.Dispatch<React.SetStateAction<OrganizationProfileRequest>>;
  readonly setProfileEmail: (email: string) => void;
}

export function ProfileInfoPanel({
  busy,
  editingId,
  editingProfileRecord,
  linkedMembership,
  linkedProfileEmail,
  onCancelInvitation,
  onChangeRole,
  onInviteProfile,
  onLinkExistingLogin,
  onPhotoChanged,
  onPhotoPendingChange,
  onRegisterPhotoSave,
  onToggleBoxOfficeAccess,
  onToggleWebsiteAccess,
  partLabel,
  pendingInvitation,
  profile,
  profileEmail,
  profilePhotoFileId,
  profileStatusHistory,
  resetFeedback,
  resettingProfileId,
  rosterConfiguration,
  sendPasswordReset,
  setProfile,
  setProfileEmail,
}: ProfileInfoPanelProps) {
  return (
    <div className="profile-editor-panel profile-editor-panel--info">
      {editingId ? (
        <ProfilePhotoEditor
          key={editingId}
          onChanged={onPhotoChanged ?? (() => undefined)}
          onPendingChange={onPhotoPendingChange}
          onRegisterSave={onRegisterPhotoSave}
          profile={{
            displayName: profile.displayName,
            id: editingId,
            photoFileId: profilePhotoFileId,
          }}
        />
      ) : (
        <p className="field-help">Save the Profile before adding a profile photo.</p>
      )}

      <div className="field">
        <label htmlFor="roster-profile-name">Display name</label>
        <input
          id="roster-profile-name"
          maxLength={200}
          onChange={(event) => {
            setProfile((current) => ({
              ...current,
              displayName: event.target.value,
            }));
          }}
          required
          value={profile.displayName}
        />
      </div>

      <div className="field">
        <label htmlFor="roster-profile-phone">Phone</label>
        <input
          id="roster-profile-phone"
          maxLength={50}
          onChange={(event) => {
            setProfile((current) => ({ ...current, phone: event.target.value }));
          }}
          value={profile.phone}
        />
      </div>

      <div className="field">
        <label htmlFor="roster-profile-email">Contact email</label>
        <input
          id="roster-profile-email"
          onChange={(event) => {
            setProfileEmail(event.target.value);
          }}
          placeholder="Email for Organization communications"
          type="email"
          value={profileEmail}
        />
        <p className="field-help">
          {accountDescription(
            linkedProfileEmail,
            editingProfileRecord?.email ?? "",
            pendingInvitation,
          )}
        </p>
        {linkedMembership ? <MembershipRoleBadges membership={linkedMembership} /> : null}
        <ProfileAccountActions
          busy={busy}
          editingId={editingId}
          linkedMembership={linkedMembership}
          linkedProfileEmail={linkedProfileEmail}
          onCancelInvitation={onCancelInvitation}
          onChangeRole={onChangeRole}
          onInviteProfile={onInviteProfile}
          onLinkExistingLogin={onLinkExistingLogin}
          onToggleBoxOfficeAccess={onToggleBoxOfficeAccess}
          onToggleWebsiteAccess={onToggleWebsiteAccess}
          pendingInvitation={pendingInvitation}
          resettingProfileId={resettingProfileId}
          sendPasswordReset={sendPasswordReset}
        />
        {resetFeedback ? (
          <p className="notice notice--info" role="status">
            {resetFeedback}
          </p>
        ) : null}
      </div>

      {(() => {
        const assignableVoiceParts = rosterConfiguration
          ? getAssignableVoiceParts(rosterConfiguration.sections, rosterConfiguration.voiceParts)
          : [];
        const isLegacyTrackOnlyPart = Boolean(
          profile.voicePart &&
          !assignableVoiceParts.some((part) => part.label === profile.voicePart),
        );
        const legacyPart = isLegacyTrackOnlyPart
          ? rosterConfiguration?.voiceParts.find((part) => part.label === profile.voicePart)
          : null;
        const legacyOptionLabel = legacyPart
          ? `${legacyPart.fullName} (${legacyPart.label}) [Track-only — needs correction]`
          : `${profile.voicePart} [Needs correction]`;

        return (
          <div className="field">
            <label htmlFor="roster-profile-voice-part">{partLabel}</label>
            <select
              id="roster-profile-voice-part"
              onChange={(event) => {
                setProfile((current) => ({ ...current, voicePart: event.target.value }));
              }}
              value={profile.voicePart}
            >
              <option value="">No {partLabel.toLowerCase()}</option>
              {isLegacyTrackOnlyPart ? (
                <option value={profile.voicePart} disabled>
                  {legacyOptionLabel}
                </option>
              ) : null}
              {assignableVoiceParts.map(({ fullName, label }) => (
                <option key={label} value={label}>
                  {fullName} ({label})
                </option>
              ))}
            </select>
            {isLegacyTrackOnlyPart ? (
              <p className="notice notice--warning" role="alert">
                This {partLabel.toLowerCase()} is configured as track-only for recordings and cannot
                be assigned to members. Please assign a valid roster {partLabel.toLowerCase()} or
                clear it.
              </p>
            ) : null}
          </div>
        );
      })()}

      <div className="field">
        <label htmlFor="roster-profile-status">Status</label>
        <select
          id="roster-profile-status"
          onChange={(event) => {
            const value = event.target.value;
            setProfile((current) => ({
              ...current,
              globalStatus: value === "Idle" || value === "Inactive" ? value : "Active",
            }));
          }}
          value={profile.globalStatus}
        >
          <option value="Active">Active</option>
          <option value="Idle">On Break</option>
          <option value="Inactive">Inactive</option>
        </select>
        <p className="field-help">
          Selecting a status does not turn automation off. The Profile may be updated by the roster
          rules until you explicitly manage status manually.
        </p>
      </div>

      <label className="checkbox-row">
        <input
          checked={profile.statusIsManual}
          onChange={(event) => {
            setProfile((current) => ({
              ...current,
              statusIsManual: event.target.checked,
            }));
          }}
          type="checkbox"
        />
        Manage status manually (opt out of automatic status changes)
      </label>

      {profile.globalStatus === "Idle" ? (
        <p className="notice notice--info">
          {profile.statusIsManual
            ? "Manual status control is on, so this Profile has no automatic On Break transition date."
            : editingProfileRecord
              ? `On Break ${formatProfileTransitionDate(editingProfileRecord.onBreakInactiveAt)}`
              : "The On Break transition date will be calculated after this Profile is saved."}
        </p>
      ) : null}

      {editingId && profileStatusHistory.status === "ready" ? (
        <div className="profile-status-history">
          <p className="field-label">Profile Status History</p>
          {profileStatusHistory.data.entries.length === 0 ? (
            <p className="field-help">No automatic or manual status changes recorded yet.</p>
          ) : (
            <ul className="compact-list">
              {profileStatusHistory.data.entries.slice(0, 5).map((entry) => (
                <li key={`${entry.occurredAt}-${entry.triggerType}`}>
                  <strong>{statusLabel(entry.newStatus)}</strong> · {entry.reason}{" "}
                  <span className="field-help">
                    {new Intl.DateTimeFormat(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(entry.occurredAt))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="roster-profile-notes">Notes</label>
        <textarea
          id="roster-profile-notes"
          maxLength={100000}
          onChange={(event) => {
            setProfile((current) => ({ ...current, notes: event.target.value }));
          }}
          rows={4}
          value={profile.notes}
        />
      </div>

      <div className="field-group">
        <label className="checkbox-row">
          <input
            aria-describedby="roster-accessible-seating-help"
            checked={profile.accessibleSeatingRequested ?? false}
            onChange={(event) => {
              setProfile((current) => ({
                ...current,
                accessibleSeatingRequested: event.target.checked,
              }));
            }}
            type="checkbox"
          />
          Accessible seating requested
        </label>
        <p className="field-help" id="roster-accessible-seating-help">
          Shows an indicator for seating editors.
        </p>
      </div>

      <div className="field-group">
        <label className="checkbox-row">
          <input
            checked={profile.showInDirectory}
            onChange={(event) => {
              setProfile((current) => ({
                ...current,
                showInDirectory: event.target.checked,
              }));
            }}
            type="checkbox"
          />
          List in member directory
        </label>
        <p className="field-help">
          Opt in to include this Profile in the Organization member directory.
        </p>
      </div>

      <label className="checkbox-row">
        <input
          checked={profile.isSectionLeader}
          onChange={(event) => {
            setProfile((current) => ({
              ...current,
              isSectionLeader: event.target.checked,
            }));
          }}
          type="checkbox"
        />
        Section leader
      </label>

      <div className="field-group">
        <label className="checkbox-row">
          <input
            checked={profile.hidden}
            onChange={(event) => {
              setProfile((current) => ({
                ...current,
                hidden: event.target.checked,
              }));
            }}
            type="checkbox"
          />
          Exclude from roster
        </label>
        <p className="field-help">
          Keeps the Profile and history, but removes it from the normal roster view and search.
        </p>
      </div>
    </div>
  );
}

interface AccountActionButton {
  readonly className: string;
  readonly disabled: boolean;
  readonly id: string;
  readonly label: string;
  readonly onClick: () => void;
}

function buildLinkedAccountButtons(
  props: Pick<
    ProfileInfoPanelProps,
    | "busy"
    | "linkedMembership"
    | "linkedProfileEmail"
    | "onChangeRole"
    | "onToggleBoxOfficeAccess"
    | "onToggleWebsiteAccess"
    | "resettingProfileId"
    | "sendPasswordReset"
  >,
): readonly AccountActionButton[] {
  const buttons: AccountActionButton[] = [];
  if (props.linkedProfileEmail && props.sendPasswordReset) {
    const sendReset = props.sendPasswordReset;
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy || props.resettingProfileId !== null,
      id: "reset-password",
      label: props.resettingProfileId ? "Sending reset email…" : "Send password reset",
      onClick: () => {
        void sendReset();
      },
    });
  }
  if (props.linkedMembership && props.onChangeRole) {
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy,
      id: "change-role",
      label: "Change role",
      onClick: props.onChangeRole,
    });
  }
  if (props.linkedMembership?.role === "member" && props.onToggleWebsiteAccess) {
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy,
      id: "website-access",
      label: props.linkedMembership.websiteEditor
        ? "Remove website access"
        : "Grant website access",
      onClick: props.onToggleWebsiteAccess,
    });
  }
  if (props.linkedMembership?.role === "member" && props.onToggleBoxOfficeAccess) {
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy,
      id: "box-office-access",
      label: props.linkedMembership.boxOffice
        ? "Remove box office access"
        : "Grant box office access",
      onClick: props.onToggleBoxOfficeAccess,
    });
  }
  return buttons;
}

function buildUnlinkedAccountButtons(
  props: Pick<
    ProfileInfoPanelProps,
    | "busy"
    | "editingId"
    | "linkedMembership"
    | "onCancelInvitation"
    | "onInviteProfile"
    | "onLinkExistingLogin"
    | "pendingInvitation"
  >,
): readonly AccountActionButton[] {
  if (props.linkedMembership) return [];
  const buttons: AccountActionButton[] = [];
  if (props.pendingInvitation && props.onCancelInvitation) {
    buttons.push({
      className: "button button--danger button--small",
      disabled: props.busy,
      id: "cancel-invitation",
      label: "Cancel invitation",
      onClick: props.onCancelInvitation,
    });
  }
  if (props.editingId && !props.pendingInvitation && props.onInviteProfile) {
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy,
      id: "invite-profile",
      label: "Invite to portal",
      onClick: props.onInviteProfile,
    });
  }
  if (props.editingId && props.onLinkExistingLogin) {
    buttons.push({
      className: "button button--secondary button--small",
      disabled: props.busy,
      id: "link-login",
      label: "Link existing login",
      onClick: props.onLinkExistingLogin,
    });
  }
  return buttons;
}

function ProfileAccountActions(
  props: Pick<
    ProfileInfoPanelProps,
    | "busy"
    | "editingId"
    | "linkedMembership"
    | "linkedProfileEmail"
    | "onCancelInvitation"
    | "onChangeRole"
    | "onInviteProfile"
    | "onLinkExistingLogin"
    | "onToggleBoxOfficeAccess"
    | "onToggleWebsiteAccess"
    | "pendingInvitation"
    | "resettingProfileId"
    | "sendPasswordReset"
  >,
) {
  const buttons = [...buildLinkedAccountButtons(props), ...buildUnlinkedAccountButtons(props)];
  if (buttons.length === 0) return null;

  return (
    <div className="form-actions">
      {buttons.map((button) => (
        <button
          className={button.className}
          disabled={button.disabled}
          key={button.id}
          onClick={button.onClick}
          type="button"
        >
          {button.label}
        </button>
      ))}
    </div>
  );
}

function accountDescription(
  linkedEmail: string | undefined,
  savedContactEmail: string,
  pendingInvitation?: OrganizationInvitationSummary | null,
): string {
  if (linkedEmail) {
    const contact = savedContactEmail.trim().toLowerCase();
    const login = linkedEmail.trim().toLowerCase();
    if (!contact) {
      return `Linked account — sign-in email: ${linkedEmail}. No separate contact email saved; the sign-in email is used as a fallback.`;
    }
    if (contact !== login) {
      return `Linked account — sign-in email: ${linkedEmail}. Contact email above differs from the sign-in email.`;
    }
    return `Linked account — sign-in email: ${linkedEmail}`;
  }
  if (pendingInvitation) {
    return `Invitation pending for ${pendingInvitation.email} (expires ${displayInvitationDate(pendingInvitation.expiresAt)}).`;
  }
  return "No account. Saving contact details does not send an invitation.";
}
