import {
  organizationInvitationRequestSchema,
  type OrganizationAuthStatusResponse,
  type OrganizationInvitationRequest,
  type OrganizationInvitationSummary,
} from "@choir/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import {
  AuthApiError,
  cancelOrganizationInvitation,
  createOrganizationInvitation,
  listOrganizationInvitations,
  queryKeys,
} from "../api";
import { MembershipProfileLinks } from "./MembershipProfileLinks";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";
import { RosterInviteLinksSection } from "./components/RosterPage/RosterInviteLinksSection";

function displayDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

function roleLabel(role: OrganizationInvitationRequest["role"]): string {
  switch (role) {
    case "administrator":
      return "Organization Administrator";
    case "member":
      return "Organization Member";
    case "owner":
      return "Organization Owner";
    case "website_editor":
      return "Website Editor";
  }
}

function parseInvitationRole(value: string): OrganizationInvitationRequest["role"] {
  if (value === "owner" || value === "administrator" || value === "website_editor") {
    return value;
  }
  return "member";
}

interface PendingInvitationListProps {
  readonly busyInvitationId: string | null;
  readonly cancelConfirmationId: string | null;
  readonly invitations: readonly OrganizationInvitationSummary[];
  readonly listError: boolean;
  readonly listLoading: boolean;
  readonly mfaBlocked: boolean;
  readonly onCancel: (invitation: OrganizationInvitationSummary) => void;
  readonly onSetConfirmation: (invitationId: string | null) => void;
  readonly role: OrganizationAuthStatusResponse["role"];
  readonly truncated: boolean;
}

function PendingInvitationList(props: PendingInvitationListProps) {
  return (
    <fieldset className="surface-card organization-settings-panel organization-pending-invitations">
      <legend>Pending invitations</legend>
      {props.listLoading && !props.mfaBlocked ? (
        <p className="notice notice--info" role="status">
          Loading pending invitations…
        </p>
      ) : null}
      {props.listError ? (
        <p className="notice notice--error" role="alert">
          Pending invitations could not be loaded. Refresh the page and try again.
        </p>
      ) : null}
      {!props.mfaBlocked &&
      !props.listLoading &&
      !props.listError &&
      props.invitations.length === 0 ? (
        <p className="empty-state">There are no current pending invitations.</p>
      ) : null}
      {props.invitations.length > 0 ? (
        <ul className="account-list organization-invitation-list">
          {props.invitations.map((invitation) => {
            const canCancel = props.role === "owner" || invitation.role !== "owner";
            const confirming = props.cancelConfirmationId === invitation.id;
            return (
              <li aria-label={`Invitation: ${invitation.email}`} key={invitation.id}>
                <div>
                  <h4>{invitation.email}</h4>
                  <p>{roleLabel(invitation.role)}</p>
                  <p>Expires {displayDate(invitation.expiresAt)}</p>
                </div>
                {canCancel ? (
                  confirming ? (
                    <div
                      className="danger-confirmation"
                      role="group"
                      aria-label={`Cancel invitation for ${invitation.email}`}
                    >
                      <p>Cancel this invitation?</p>
                      <div className="form-actions">
                        <button
                          className="button button--secondary"
                          disabled={props.busyInvitationId !== null}
                          onClick={() => {
                            props.onSetConfirmation(null);
                          }}
                          type="button"
                        >
                          Keep invitation
                        </button>
                        <button
                          className="button button--danger"
                          disabled={props.busyInvitationId !== null}
                          onClick={() => {
                            props.onCancel(invitation);
                          }}
                          type="button"
                        >
                          {props.busyInvitationId === invitation.id
                            ? "Canceling invitation…"
                            : "Confirm cancellation"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="button button--danger"
                      disabled={props.busyInvitationId !== null || props.mfaBlocked}
                      onClick={() => {
                        props.onSetConfirmation(invitation.id);
                      }}
                      type="button"
                    >
                      Cancel invitation
                    </button>
                  )
                ) : (
                  <span className="status-pill">Owner action required</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {props.truncated ? (
        <p className="notice notice--warning">
          Showing the 50 newest pending invitations. Cancel older invitations after clearing this
          list.
        </p>
      ) : null}
    </fieldset>
  );
}

export function OrganizationInvitations({
  context,
}: {
  readonly context: OrganizationAuthStatusResponse;
}) {
  const queryClient = useQueryClient();
  const [cancelConfirmationId, setCancelConfirmationId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [role, setRole] = useState<OrganizationInvitationRequest["role"]>("member");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const mfaBlocked = context.mfaRequired && !context.mfaSatisfied;
  const canLoad = context.role !== "member" && !mfaBlocked;

  const invitationsQuery = useQuery({
    enabled: canLoad,
    queryFn: ({ signal }) => listOrganizationInvitations(signal),
    queryKey: queryKeys.organization.invitations,
  });

  const invitations = useMemo(
    () => invitationsQuery.data?.invitations ?? [],
    [invitationsQuery.data],
  );
  const truncated = invitationsQuery.data?.truncated ?? false;
  const listError = invitationsQuery.isError;
  const listLoading = canLoad && invitationsQuery.isLoading;

  const setInvitations = useCallback(
    (
      updater: (
        current: readonly OrganizationInvitationSummary[],
      ) => readonly OrganizationInvitationSummary[],
    ) => {
      queryClient.setQueryData<Awaited<ReturnType<typeof listOrganizationInvitations>>>(
        queryKeys.organization.invitations,
        (current) => ({
          invitations: [...updater(current?.invitations ?? [])],
          requestId: current?.requestId ?? "",
          truncated: current?.truncated ?? false,
        }),
      );
    },
    [queryClient],
  );

  const createInvitationMutation = useMutation({
    mutationFn: (data: {
      readonly email: string;
      readonly role: OrganizationInvitationSummary["role"];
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
      setSuccessMessage(null);
    },
    onSuccess: (invitation, variables) => {
      setEmail("");
      setRole("member");
      setSuccessMessage(
        `Invitation created for ${variables.email}. It expires ${displayDate(invitation.expiresAt)}.`,
      );
      void invitationsQuery.refetch();
    },
  });

  const cancelInvitationMutation = useMutation({
    mutationFn: (invitation: OrganizationInvitationSummary) =>
      cancelOrganizationInvitation(invitation.id),
    onError: (error: unknown) => {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "The Organization invitation could not be canceled. Try again.",
      );
    },
    onMutate: () => {
      setErrorMessage(null);
      setSuccessMessage(null);
    },
    onSuccess: (_result, invitation) => {
      setInvitations((current) => current.filter((candidate) => candidate.id !== invitation.id));
      setCancelConfirmationId(null);
      setSuccessMessage(`Invitation for ${invitation.email} canceled.`);
    },
  });

  if (context.role === "member") {
    return null;
  }

  const busy = createInvitationMutation.isPending;
  const busyInvitationId = cancelInvitationMutation.isPending
    ? cancelInvitationMutation.variables.id
    : null;

  function createInvitation() {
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

  function cancelInvitation(invitation: OrganizationInvitationSummary) {
    cancelInvitationMutation.mutate(invitation);
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Membership invitations</h1>
          <p className="page-heading__description">
            Invite new members, managers, and administrators to the organization.
          </p>
        </div>
      </div>
      <div className="settings-stack">
        <fieldset
          className="surface-card organization-settings-panel account-section account-section--organization-invitations"
          aria-labelledby="organization-invitations-title"
        >
          <legend id="organization-invitations-title">Invite a member</legend>
          <div className="section-heading section-heading--compact">
            <p className="section-description">
              Invitations expire after 8 days. The recipient must sign in with the invited email
              before accepting.
            </p>
          </div>
          {mfaBlocked ? (
            <OrganizationMfaPrompt message="Verify Organization MFA before creating an invitation." />
          ) : null}
          {errorMessage ? (
            <p className="notice notice--error" role="alert">
              {errorMessage}
            </p>
          ) : null}
          {successMessage ? (
            <p className="notice notice--success" role="status">
              {successMessage}
            </p>
          ) : null}
          <form
            className="form-stack organization-invitation-form"
            onSubmit={(event) => {
              event.preventDefault();
              createInvitation();
            }}
          >
            <div className="field">
              <label htmlFor="organization-invitation-email">Email address</label>
              <input
                autoComplete="email"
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
                id="organization-invitation-role"
                onChange={(event) => {
                  setRole(parseInvitationRole(event.target.value));
                }}
                value={role}
              >
                <option value="member">Organization Member</option>
                <option value="website_editor">Website Editor (website only)</option>
                <option value="administrator">Organization Administrator</option>
                {context.role === "owner" ? (
                  <option value="owner">Organization Owner</option>
                ) : null}
              </select>
              <p className="field-help" id="organization-invitation-role-help">
                These are Organization Membership roles, not Profile roles. Members can use
                member-facing features. Website Editors invited here have website-only access. Grant
                website access from an existing Membership to keep its member access. Administrators
                can manage the Organization&apos;s operational data, Profiles, Memberships, and
                invitations. Owners have Administrator access plus owner-only controls such as
                Organization MFA, Public Website domains, and Owner invitations.
              </p>
            </div>
            <button className="button button--primary" disabled={busy || mfaBlocked} type="submit">
              {busy ? "Creating invitation…" : "Create invitation"}
            </button>
          </form>
        </fieldset>

        <RosterInviteLinksSection mfaBlocked={mfaBlocked} />

        <PendingInvitationList
          busyInvitationId={busyInvitationId}
          cancelConfirmationId={cancelConfirmationId}
          invitations={invitations}
          listError={listError}
          listLoading={listLoading}
          mfaBlocked={mfaBlocked}
          onCancel={(invitation) => {
            cancelInvitation(invitation);
          }}
          onSetConfirmation={setCancelConfirmationId}
          role={context.role}
          truncated={truncated}
        />
        <MembershipProfileLinks context={context} />
      </div>
    </>
  );
}
