import type { OrganizationProfile, OrganizationProfileArchiveRequest } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

export function ArchiveProfileDialog({
  busy = false,
  candidate,
  error = null,
  onCancel,
  onConfirm,
}: {
  readonly busy?: boolean;
  readonly candidate: OrganizationProfile | null;
  readonly error?: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: (contacts: OrganizationProfileArchiveRequest["contacts"]) => void;
}) {
  // Unmount the choice when closed so every archive starts with Keep Contacts.
  return candidate ? (
    <ArchiveProfileChoice
      busy={busy}
      candidate={candidate}
      error={error}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  ) : null;
}

function ArchiveProfileChoice({
  busy,
  candidate,
  error,
  onCancel,
  onConfirm,
}: {
  readonly busy: boolean;
  readonly candidate: OrganizationProfile;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: (contacts: OrganizationProfileArchiveRequest["contacts"]) => void;
}) {
  const [contacts, setContacts] = useState<OrganizationProfileArchiveRequest["contacts"]>("keep");
  return (
    <Dialog
      description={`Archiving hides ${candidate.displayName} from the active roster while preserving all historical attendance, dues, folder assignments, and voting records. You can restore archived profiles at any time.`}
      dirty={false}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--danger"
            disabled={busy}
            onClick={() => {
              onConfirm(contacts);
            }}
            type="button"
          >
            {busy ? "Archiving…" : "Archive Profile"}
          </button>
        </>
      }
      onClose={() => {
        if (!busy) onCancel();
      }}
      open
      title={`Archive ${candidate.displayName}?`}
    >
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <fieldset disabled={busy}>
        <legend>Linked Contacts</legend>
        <label className="checkbox-row">
          <input
            checked={contacts === "keep"}
            name="archive-profile-contacts"
            onChange={() => {
              setContacts("keep");
            }}
            type="radio"
          />
          Keep Contacts
        </label>
        <p className="field-help">
          Hide the profile from the active roster while keeping its linked Contacts, email,
          preferences, lists, messages, purchases, and donations.
        </p>
        <label className="checkbox-row">
          <input
            checked={contacts === "delete_unused"}
            name="archive-profile-contacts"
            onChange={() => {
              setContacts("delete_unused");
            }}
            type="radio"
          />
          Delete unused roster-email Contacts
        </label>
        <p className="field-help">
          Delete Contacts created solely for this profile's roster email too. This also clears the
          profile's email address—restoring the profile later won't restore the email. Independently
          maintained Contacts and Contacts with consent, lists, messages, purchases, donations, or
          contact-import history must be kept.
        </p>
      </fieldset>
    </Dialog>
  );
}
