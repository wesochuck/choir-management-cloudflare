import type {
  ContactList,
  InboundEmailAlias,
  InboundEmailAliasCreateRequest,
  InboundEmailAliasUpdateRequest,
  InboundEmailEvent,
  OrganizationEvent,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { summarizeInboundAliasTarget } from "@choir/domain";
import { DataTable, useConfirmation, type DataTableColumn } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  createOrganizationInboundEmailAlias,
  deleteOrganizationInboundEmailAlias,
  listOrganizationInboundEmailAliases,
  rotateOrganizationInboundEmailAlias,
  updateOrganizationInboundEmailAlias,
} from "../../../api/inboundEmail";
import { queryKeys } from "../../../api/queryKeys";
import { InboundEmailAliasDialog } from "./InboundEmailAliasDialog";
import { displayDate } from "./utils";

interface InboundEmailAliasesPanelProps {
  readonly contactLists?: readonly ContactList[] | undefined;
  readonly enabled: boolean;
  readonly events: readonly OrganizationEvent[];
  readonly formatVoiceParts: (parts: readonly string[]) => string;
  readonly onOpenMessage?: ((messageId: string) => void) | undefined;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}

function eventStatusLabel(status: InboundEmailEvent["status"]): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "rejected_no_recipients":
      return "No recipients";
    case "rejected_event_unavailable":
      return "Event unavailable";
    case "rejected_rate_limited":
      return "Rate limited";
    case "rejected_size_or_attachment":
      return "Attachment / size rejected";
    case "rejected_recipient_limit":
      return "Recipient limit exceeded";
    case "rejected_module_disabled":
      return "Module disabled";
    case "rejected_alias_disabled":
      return "Address paused";
  }
}

function InboundEmailAliasesContent({
  aliasColumns,
  aliases,
  error,
  loading,
}: {
  readonly aliasColumns: readonly DataTableColumn<InboundEmailAlias>[];
  readonly aliases: readonly InboundEmailAlias[];
  readonly error: boolean;
  readonly loading: boolean;
}) {
  if (loading) return <p role="status">Loading email-in addresses…</p>;
  if (error) {
    return (
      <p className="notice notice--error" role="alert">
        Unable to load email-in addresses right now.
      </p>
    );
  }
  if (aliases.length === 0) {
    return (
      <div className="empty-state">
        <p>
          No email-in addresses yet. Create one for an upcoming event RSVP list, roster group, or
          contact list so directors can email groups straight from their inbox.
        </p>
      </div>
    );
  }
  return <DataTable columns={aliasColumns} keySelector={(alias) => alias.id} rows={aliases} />;
}

export function InboundEmailAliasesPanel({
  contactLists = [],
  enabled,
  events,
  formatVoiceParts,
  rosterConfiguration,
}: InboundEmailAliasesPanelProps) {
  const queryClient = useQueryClient();
  const { confirm, confirmationDialog } = useConfirmation();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAlias, setEditingAlias] = useState<InboundEmailAlias | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    readonly message: string;
    readonly type: "error" | "success";
  } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const aliasesQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationInboundEmailAliases(null, signal),
    queryKey: queryKeys.organization.inboundEmailAliases(null),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.organization.inboundEmailAliasesAll });

  const createMutation = useMutation({
    mutationFn: (input: InboundEmailAliasCreateRequest) =>
      createOrganizationInboundEmailAlias(input),
    onError: (err: unknown) => {
      setDialogError(
        err instanceof AuthApiError ? err.message : "Unable to create email-in address.",
      );
    },
    onSuccess: async (alias) => {
      setDialogError(null);
      setDialogOpen(false);
      setEditingAlias(null);
      setFeedback({ message: `Created email-in address "${alias.label}".`, type: "success" });
      await invalidate();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      aliasId,
      input,
    }: {
      readonly aliasId: string;
      readonly input: InboundEmailAliasUpdateRequest;
    }) => updateOrganizationInboundEmailAlias(aliasId, input),
    onError: (err: unknown) => {
      const message =
        err instanceof AuthApiError ? err.message : "Unable to update email-in address.";
      if (dialogOpen) {
        setDialogError(message);
      } else {
        setFeedback({ message, type: "error" });
      }
    },
    onSuccess: async (alias) => {
      setDialogError(null);
      setDialogOpen(false);
      setEditingAlias(null);
      setFeedback({ message: `Updated "${alias.label}".`, type: "success" });
      await invalidate();
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (aliasId: string) => rotateOrganizationInboundEmailAlias(aliasId),
    onError: (err: unknown) => {
      setFeedback({
        message: err instanceof AuthApiError ? err.message : "Unable to rotate email-in address.",
        type: "error",
      });
    },
    onSuccess: async (alias) => {
      setFeedback({
        message: `Rotated address for "${alias.label}". The previous address is now disabled.`,
        type: "success",
      });
      await invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (aliasId: string) => deleteOrganizationInboundEmailAlias(aliasId),
    onError: (err: unknown) => {
      setFeedback({
        message: err instanceof AuthApiError ? err.message : "Unable to delete email-in address.",
        type: "error",
      });
    },
    onSuccess: async () => {
      setFeedback({ message: "Deleted email-in address.", type: "success" });
      await invalidate();
    },
  });

  const busy =
    createMutation.isPending ||
    updateMutation.isPending ||
    rotateMutation.isPending ||
    deleteMutation.isPending;

  async function copyAddress(alias: InboundEmailAlias): Promise<void> {
    if (!alias.emailAddress) return;
    try {
      await navigator.clipboard.writeText(alias.emailAddress);
      setCopiedId(alias.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId((current) => (current === alias.id ? null : current));
      }, 2000);
    } catch {
      setFeedback({ message: "Could not copy address to clipboard.", type: "error" });
    }
  }

  async function handleRotate(alias: InboundEmailAlias) {
    const confirmed = await confirm({
      confirmLabel: "Rotate address",
      description: `Generate a new email-in address for "${alias.label}"? The old address will stop working immediately.`,
      destructive: true,
      title: "Rotate email-in address",
    });
    if (!confirmed) return;
    rotateMutation.mutate(alias.id);
  }

  async function handleDelete(alias: InboundEmailAlias) {
    const confirmed = await confirm({
      confirmLabel: "Delete address",
      description: `Delete "${alias.label}"? Any emails sent to its address will be rejected. Past delivered messages remain in History.`,
      destructive: true,
      title: "Delete email-in address",
    });
    if (!confirmed) return;
    deleteMutation.mutate(alias.id);
  }

  const aliasColumns: readonly DataTableColumn<InboundEmailAlias>[] = [
    {
      header: "Group",
      id: "label",
      mobileLabel: "Group",
      render: (alias) => (
        <div className="inbound-email-cell">
          <strong>{alias.label}</strong>
          <small className="inbound-email-cell__meta">
            {summarizeInboundAliasTarget(alias, formatVoiceParts)}
          </small>
          {alias.eventUnavailable ? (
            <span className="status-pill status-pill--inactive">Event unavailable</span>
          ) : null}
        </div>
      ),
      sortValue: (alias) => alias.label,
    },
    {
      header: "Email-in address",
      id: "emailAddress",
      mobileLabel: "Email-in address",
      render: (alias) =>
        alias.emailAddress ? (
          <div className="inbound-email-cell">
            <code className="inbound-email-cell__code">{alias.emailAddress}</code>
            <div className="inbound-email-actions">
              <button
                className="button button--secondary button--xs"
                onClick={() => {
                  void copyAddress(alias);
                }}
                type="button"
              >
                {copiedId === alias.id ? "Copied" : "Copy"}
              </button>
              <a className="button button--ghost button--xs" href={`mailto:${alias.emailAddress}`}>
                Compose
              </a>
            </div>
          </div>
        ) : (
          <span>Not configured</span>
        ),
      sortValue: (alias) => alias.emailAddress ?? "",
    },
    {
      header: "Status",
      id: "status",
      mobileLabel: "Status",
      render: (alias) => (
        <span
          className={`status-pill ${alias.enabled ? "status-pill--active" : "status-pill--inactive"}`}
        >
          {alias.enabled ? "Active" : "Paused"}
        </span>
      ),
      sortValue: (alias) => (alias.enabled ? "Active" : "Paused"),
    },
    {
      header: "Last used",
      id: "lastUsedAt",
      mobileLabel: "Last used",
      render: (alias) => (alias.lastUsedAt ? displayDate(alias.lastUsedAt) : "Never"),
      sortValue: (alias) => alias.lastUsedAt ?? "",
    },
    {
      header: "Actions",
      id: "actions",
      mobileLabel: "Actions",
      render: (alias) => (
        <div className="inbound-email-actions inbound-email-actions--end">
          <button
            className="button button--secondary button--xs"
            disabled={busy}
            onClick={() => {
              setEditingAlias(alias);
              setDialogError(null);
              setDialogOpen(true);
            }}
            type="button"
          >
            Edit
          </button>
          <button
            className="button button--secondary button--xs"
            disabled={busy}
            onClick={() => {
              updateMutation.mutate({
                aliasId: alias.id,
                input: { enabled: !alias.enabled },
              });
            }}
            type="button"
          >
            {alias.enabled ? "Pause" : "Resume"}
          </button>
          <button
            className="button button--ghost button--xs"
            disabled={busy}
            onClick={() => void handleRotate(alias)}
            type="button"
          >
            Rotate
          </button>
          <button
            className="button button--ghost button--xs"
            disabled={busy}
            onClick={() => void handleDelete(alias)}
            type="button"
          >
            Delete
          </button>
        </div>
      ),
    },
  ];

  const eventColumns: readonly DataTableColumn<InboundEmailEvent>[] = [
    {
      header: "Received",
      id: "receivedAt",
      mobileLabel: "Received",
      render: (item) => displayDate(item.receivedAt),
      sortValue: (item) => item.receivedAt,
    },
    {
      header: "Group & Subject",
      id: "subject",
      mobileLabel: "Group & Subject",
      render: (item) => (
        <div className="inbound-email-cell">
          <strong>{item.subject || "(No subject)"}</strong>
          <small className="inbound-email-cell__meta">
            {item.aliasLabel} · From {item.senderName || item.senderEmail}
          </small>
        </div>
      ),
      sortValue: (item) => item.subject,
    },
    {
      header: "Result",
      id: "status",
      mobileLabel: "Result",
      render: (item) => (
        <div className="inbound-email-cell">
          <span
            className={`status-pill ${item.status === "queued" ? "status-pill--active" : "status-pill--inactive"}`}
          >
            {eventStatusLabel(item.status)}
          </span>
          {item.status === "queued" ? (
            <small className="inbound-email-cell__meta">
              {String(item.recipientCount)} {item.recipientCount === 1 ? "recipient" : "recipients"}
              {item.attachmentCount > 0
                ? ` · ${String(item.attachmentCount)} ${item.attachmentCount === 1 ? "attachment" : "attachments"}`
                : ""}
            </small>
          ) : item.rejectionReason ? (
            <small className="inbound-email-cell__meta">{item.rejectionReason}</small>
          ) : null}
        </div>
      ),
      sortValue: (item) => item.status,
    },
  ];

  const aliases = aliasesQuery.data?.aliases ?? [];
  const recentEvents = aliasesQuery.data?.recentEvents ?? [];

  return (
    <div className="inbound-email-panel">
      {confirmationDialog}

      <div className="inbound-email-panel__header">
        <div className="inbound-email-panel__heading">
          <h2>Email-in group addresses</h2>
          <p className="field-help">
            Email an Event RSVP list or Roster Group from your verified email—no login needed. Safe
            attachments forward, replies come to you, and you get a receipt.
          </p>
        </div>
        <button
          className="button button--primary button--control-height"
          onClick={() => {
            setEditingAlias(null);
            setDialogError(null);
            setDialogOpen(true);
          }}
          type="button"
        >
          New email-in address
        </button>
      </div>

      {feedback ? (
        <p
          className={`notice ${feedback.type === "error" ? "notice--error" : "notice--success"}`}
          role={feedback.type === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}

      <InboundEmailAliasesContent
        aliasColumns={aliasColumns}
        aliases={aliases}
        error={aliasesQuery.isError}
        loading={aliasesQuery.isLoading}
      />

      {recentEvents.length > 0 ? (
        <section className="inbound-email-panel__section">
          <h3>Recent email-in activity</h3>
          <DataTable columns={eventColumns} keySelector={(item) => item.id} rows={recentEvents} />
        </section>
      ) : null}

      <InboundEmailAliasDialog
        busy={busy}
        contactLists={contactLists}
        editingAlias={editingAlias}
        error={dialogError}
        events={events}
        onClose={() => {
          setDialogOpen(false);
          setEditingAlias(null);
          setDialogError(null);
        }}
        onCreate={async (input) => {
          await createMutation.mutateAsync(input);
        }}
        onUpdate={async (aliasId, input) => {
          await updateMutation.mutateAsync({ aliasId, input });
        }}
        open={dialogOpen}
        rosterConfiguration={rosterConfiguration}
      />
    </div>
  );
}
