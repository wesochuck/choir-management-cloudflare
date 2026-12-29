import type {
  OrganizationAuthStatusResponse,
  OrganizationInvitationSummary,
} from "@choir/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useState } from "react";

import { AuthApiError } from "../../../api/client";
import { cancelOrganizationInvitation } from "../../../api/organization";
import { queryKeys } from "../../../api/queryKeys";
import { organizationInvitationsQueryOptions } from "../../hooks/organizationQueries";
import { displayInvitationDate, invitationRoleLabel } from "./utils";

export interface PendingInvitationsPanelProps {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly emptyMessage?: string;
  readonly enabled?: boolean;
  readonly legend?: string;
  readonly onInviteClick?: (() => void) | undefined;
  readonly inviteButtonLabel?: string;
  readonly roleScope?: "all" | "elevated";
}

function isElevatedInvitation(invitation: OrganizationInvitationSummary): boolean {
  return (
    invitation.role === "owner" ||
    invitation.role === "administrator" ||
    invitation.role === "website_editor" ||
    invitation.role === "box_office" ||
    invitation.role === "treasurer"
  );
}

function PendingInvitationItem({
  actorRole,
  busyInvitationId,
  confirming,
  enabled,
  invitation,
  onConfirmCancel,
  onSetConfirmation,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly busyInvitationId: string | null;
  readonly confirming: boolean;
  readonly enabled: boolean;
  readonly invitation: OrganizationInvitationSummary;
  readonly onConfirmCancel: (invitation: OrganizationInvitationSummary) => void;
  readonly onSetConfirmation: (invitationId: string | null) => void;
}) {
  const canCancel = actorRole === "owner" || invitation.role !== "owner";
  return (
    <li aria-label={`Invitation: ${invitation.email}`}>
      <div>
        <h4>{invitation.email}</h4>
        <p>{invitationRoleLabel(invitation.role)}</p>
        <p>Expires {displayInvitationDate(invitation.expiresAt)}</p>
      </div>
      {!canCancel ? (
        <span className="status-pill">Owner action required</span>
      ) : confirming ? (
        <div
          aria-label={`Cancel invitation for ${invitation.email}`}
          className="danger-confirmation"
          role="group"
        >
          <p>Cancel this invitation?</p>
          <div className="form-actions">
            <button
              className="button button--secondary"
              disabled={busyInvitationId !== null}
              onClick={() => {
                onSetConfirmation(null);
              }}
              type="button"
            >
              Keep invitation
            </button>
            <button
              className="button button--danger"
              disabled={busyInvitationId !== null}
              onClick={() => {
                onConfirmCancel(invitation);
              }}
              type="button"
            >
              {busyInvitationId === invitation.id
                ? "Canceling invitation…"
                : "Confirm cancellation"}
            </button>
          </div>
        </div>
      ) : (
        <button
          className="button button--danger"
          disabled={busyInvitationId !== null || !enabled}
          onClick={() => {
            onSetConfirmation(invitation.id);
          }}
          type="button"
        >
          Cancel invitation
        </button>
      )}
    </li>
  );
}

function PendingInvitationsBody({
  actorRole,
  busyInvitationId,
  cancelConfirmationId,
  emptyMessage,
  enabled,
  invitations,
  isError,
  isLoading,
  onConfirmCancel,
  onSetConfirmation,
}: {
  readonly actorRole: OrganizationAuthStatusResponse["role"];
  readonly busyInvitationId: string | null;
  readonly cancelConfirmationId: string | null;
  readonly emptyMessage: string;
  readonly enabled: boolean;
  readonly invitations: readonly OrganizationInvitationSummary[];
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly onConfirmCancel: (invitation: OrganizationInvitationSummary) => void;
  readonly onSetConfirmation: (invitationId: string | null) => void;
}) {
  if (enabled && isLoading) {
    return (
      <p className="notice notice--info" role="status">
        Loading pending invitations…
      </p>
    );
  }
  if (isError) {
    return (
      <p className="notice notice--error" role="alert">
        Pending invitations could not be loaded. Refresh the page and try again.
      </p>
    );
  }
  if (!enabled) return null;
  if (invitations.length === 0) {
    return <p className="empty-state">{emptyMessage}</p>;
  }
  return (
    <ul className="account-list organization-invitation-list">
      {invitations.map((invitation) => (
        <PendingInvitationItem
          actorRole={actorRole}
          busyInvitationId={busyInvitationId}
          confirming={cancelConfirmationId === invitation.id}
          enabled={enabled}
          invitation={invitation}
          key={invitation.id}
          onConfirmCancel={onConfirmCancel}
          onSetConfirmation={onSetConfirmation}
        />
      ))}
    </ul>
  );
}

export function PendingInvitationsPanel({
  actorRole,
  emptyMessage = "There are no current pending invitations.",
  enabled = true,
  inviteButtonLabel = "Invite by email",
  legend = "Pending invitations",
  onInviteClick,
  roleScope = "all",
}: PendingInvitationsPanelProps) {
  const queryClient = useQueryClient();
  const [cancelConfirmationId, setCancelConfirmationId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const invitationsQuery = useQuery({
    ...organizationInvitationsQueryOptions(),
    enabled,
  });

  const invitations = useMemo(() => {
    const all = invitationsQuery.data?.invitations ?? [];
    return roleScope === "elevated" ? all.filter(isElevatedInvitation) : all;
  }, [invitationsQuery.data, roleScope]);

  const truncated = invitationsQuery.data?.truncated ?? false;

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
      queryClient.setQueryData<Awaited<ReturnType<typeof invitationsQuery.refetch>>["data"]>(
        queryKeys.organization.invitations,
        (current) =>
          current
            ? {
                ...current,
                invitations: current.invitations.filter(
                  (candidate) => candidate.id !== invitation.id,
                ),
              }
            : current,
      );
      setCancelConfirmationId(null);
      setSuccessMessage(`Invitation for ${invitation.email} canceled.`);
    },
  });

  const headingId = useId();
  const busyInvitationId = cancelInvitationMutation.isPending
    ? cancelInvitationMutation.variables.id
    : null;

  return (
    <section
      aria-labelledby={headingId}
      className="surface-card organization-settings-panel organization-pending-invitations membership-panel"
    >
      <div className="membership-panel__header">
        <div className="membership-panel__heading">
          <h2 className="membership-panel__title" id={headingId}>
            {legend}
          </h2>
          {onInviteClick ? (
            <p className="membership-panel__subtitle">
              Direct email invitations expire after 8 days. Recipients must sign in with the invited
              email to accept.
            </p>
          ) : null}
        </div>
        {onInviteClick ? (
          <button
            className="button button--secondary button--control-height"
            disabled={!enabled}
            onClick={onInviteClick}
            type="button"
          >
            {inviteButtonLabel}
          </button>
        ) : null}
      </div>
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
      <PendingInvitationsBody
        actorRole={actorRole}
        busyInvitationId={busyInvitationId}
        cancelConfirmationId={cancelConfirmationId}
        emptyMessage={emptyMessage}
        enabled={enabled}
        invitations={invitations}
        isError={invitationsQuery.isError}
        isLoading={invitationsQuery.isLoading}
        onConfirmCancel={(target) => {
          cancelInvitationMutation.mutate(target);
        }}
        onSetConfirmation={setCancelConfirmationId}
      />
      {truncated ? (
        <p className="notice notice--warning">
          Showing the 50 newest pending invitations. Cancel older invitations after clearing this
          list.
        </p>
      ) : null}
    </section>
  );
}
