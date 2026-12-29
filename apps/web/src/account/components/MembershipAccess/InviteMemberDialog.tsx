import {
  organizationInvitationRequestSchema,
  type OrganizationAuthStatusResponse,
  type OrganizationInvitationRequest,
  type OrganizationInvitationResponse,
} from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import { createOrganizationInvitation } from "../../../api/organization";
import { queryKeys } from "../../../api/queryKeys";
import { parseInvitationRole } from "./utils";

export interface InviteMemberDialogProps {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly defaultRole?: OrganizationInvitationRequest["role"];
  readonly description?: string;
  readonly initialEmail?: string;
  readonly onClose: () => void;
  readonly onInvited?: (
    invitation: OrganizationInvitationResponse,
    email: string,
    role: OrganizationInvitationRequest["role"],
  ) => void;
  readonly open: boolean;
  readonly title?: string;
}

export function InviteMemberDialog({
  actorRole,
  defaultRole = "member",
  description = "Invitations expire after 8 days. The recipient must sign in with the invited email before accepting.",
  initialEmail = "",
  onClose,
  onInvited,
  open,
  title = "Invite a member",
}: InviteMemberDialogProps) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(initialEmail);
  const [role, setRole] = useState<OrganizationInvitationRequest["role"]>(defaultRole);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createInvitationMutation = useMutation({
    mutationFn: (data: {
      readonly email: string;
      readonly role: OrganizationInvitationRequest["role"];
    }) => createOrganizationInvitation(data),
    onError: (error: unknown) => {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "The Organization invitation could not be created. Try again.",
      );
    },
    onMutate: () => {
      setErrorMessage(null);
    },
    onSuccess: (invitation, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.invitations });
      onInvited?.(invitation, variables.email, variables.role);
      onClose();
    },
  });

  const busy = createInvitationMutation.isPending;
  const isDirty = email.trim() !== initialEmail.trim() || role !== defaultRole;

  function handleClose() {
    if (!busy) {
      onClose();
    }
  }

  function handleSubmit(event: React.SyntheticEvent) {
    event.preventDefault();
    const parsed = organizationInvitationRequestSchema.safeParse({
      email: email.trim().toLowerCase(),
      role,
    });
    if (!parsed.success) {
      setErrorMessage("Enter a valid email address and Organization role.");
      return;
    }
    createInvitationMutation.mutate(parsed.data);
  }

  return (
    <Dialog
      description={description}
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
            disabled={busy}
            form="invite-member-dialog-form"
            type="submit"
          >
            {busy ? "Creating invitation…" : "Create invitation"}
          </button>
        </>
      }
      onClose={handleClose}
      open={open}
      title={title}
    >
      <form
        className="form-stack organization-invitation-form"
        id="invite-member-dialog-form"
        onSubmit={handleSubmit}
      >
        {errorMessage ? (
          <p className="notice notice--error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className="field">
          <label htmlFor="organization-invitation-email">Email address</label>
          <input
            autoComplete="email"
            disabled={busy}
            id="organization-invitation-email"
            maxLength={320}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            required
            type="email"
            value={email}
          />
        </div>
        <div className="field">
          <label htmlFor="organization-invitation-role">Organization role</label>
          <select
            aria-describedby="organization-invitation-role-help"
            disabled={busy}
            id="organization-invitation-role"
            onChange={(event) => {
              setRole(parseInvitationRole(event.target.value));
            }}
            value={role}
          >
            <option value="member">Organization Member</option>
            <option value="website_editor">Website Editor (website only)</option>
            <option value="box_office">Box Office (ticket check-in only)</option>
            <option value="treasurer">Treasurer (bookkeeping &amp; finance only)</option>
            <option value="administrator">Organization Administrator</option>
            {actorRole === "owner" ? <option value="owner">Organization Owner</option> : null}
          </select>
          <p className="field-help" id="organization-invitation-role-help">
            Members can use member-facing features and auto-link to a matching Roster Profile.
            Website Editors invited here have website-only access, Box Office accounts have
            will-call and ticket-scanning access only, and Treasurer accounts have Bookkeeping,
            Financial Summary, manual donation, thank-you letter, and cash dues access only.
            Administrators manage operational data, Profiles, and Memberships. Owners also manage
            security, domains, and Owner roles.
          </p>
        </div>
      </form>
    </Dialog>
  );
}
