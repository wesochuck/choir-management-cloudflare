import type {
  OrganizationAuthStatusResponse,
  OrganizationInvitationRole,
  OrganizationMembershipSummary,
} from "@choir/contracts";
import { allowedRoleOptionsForActor } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import { updateOrganizationMemberRole } from "../../../api/profiles";
import { isSelfMembership, membershipRoleLabel, parseMembershipRole } from "./utils";

export interface ChangeMemberRoleDialogProps {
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

export function ChangeMemberRoleDialog({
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
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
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
        </>
      }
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
              setSelectedRole(parseMembershipRole(event.target.value));
            }}
            value={selectedRole}
          >
            {allowedOptions.map((roleOption) => (
              <option key={roleOption} value={roleOption}>
                {membershipRoleLabel(roleOption)}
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
      </div>
    </Dialog>
  );
}
