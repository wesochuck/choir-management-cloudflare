import type { OrganizationMembershipSummary, OrganizationProfile } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import { linkOrganizationMembershipProfile } from "../../../api/profiles";
import { membershipRoleLabel } from "./utils";

export interface LinkMembershipDialogProps {
  readonly onClose: () => void;
  readonly onLinked: (
    membership: OrganizationMembershipSummary,
    profile: OrganizationProfile,
  ) => void;
  readonly open: boolean;
  readonly profile: OrganizationProfile;
  readonly unlinkedMemberships: readonly OrganizationMembershipSummary[];
}

export function LinkMembershipDialog({
  onClose,
  onLinked,
  open,
  profile,
  unlinkedMemberships,
}: LinkMembershipDialogProps) {
  const [selectedMembershipId, setSelectedMembershipId] = useState(
    unlinkedMemberships[0]?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDirty =
    Boolean(selectedMembershipId) && selectedMembershipId !== (unlinkedMemberships[0]?.id ?? "");

  function handleClose() {
    if (!busy) {
      onClose();
    }
  }

  async function handleSave() {
    const target = unlinkedMemberships.find((m) => m.id === selectedMembershipId);
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    try {
      await linkOrganizationMembershipProfile(target.id, profile.id);
      onLinked({ ...target, profileId: profile.id }, profile);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "The login account could not be linked to this Profile.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      description={`Link an existing unlinked portal login to ${profile.displayName}.`}
      dirty={isDirty}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy || !selectedMembershipId}
            onClick={() => {
              void handleSave();
            }}
            type="button"
          >
            {busy ? "Linking…" : "Link login"}
          </button>
        </>
      }
      onClose={handleClose}
      open={open}
      title="Link existing login"
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        {unlinkedMemberships.length === 0 ? (
          <p className="empty-state">There are no unlinked portal accounts available to link.</p>
        ) : (
          <div className="field">
            <label htmlFor="link-membership-select">Unlinked portal account</label>
            <select
              disabled={busy}
              id="link-membership-select"
              onChange={(event) => {
                setSelectedMembershipId(event.target.value);
              }}
              value={selectedMembershipId}
            >
              {unlinkedMemberships.map((membership) => (
                <option key={membership.id} value={membership.id}>
                  {membership.name} ({membership.email}) — {membershipRoleLabel(membership.role)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </Dialog>
  );
}
