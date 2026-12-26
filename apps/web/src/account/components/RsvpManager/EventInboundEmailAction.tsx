import type {
  InboundEmailAliasCreateRequest,
  OrganizationEvent,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { AuthApiError } from "../../../api/client";
import {
  createOrganizationInboundEmailAlias,
  listOrganizationInboundEmailAliases,
  updateOrganizationInboundEmailAlias,
} from "../../../api/inboundEmail";
import { queryKeys } from "../../../api/queryKeys";
import { InboundEmailAliasDialog } from "../CommunicationCenter/InboundEmailAliasDialog";

interface EventInboundEmailActionProps {
  readonly event: OrganizationEvent;
  readonly events: readonly OrganizationEvent[];
  readonly navigate?: ((href: string) => void) | undefined;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
}

export function EventInboundEmailAction({
  event,
  events,
  navigate,
  rosterConfiguration,
}: EventInboundEmailActionProps) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const aliasesQuery = useQuery({
    enabled: !event.isCanceled,
    queryFn: ({ signal }) => listOrganizationInboundEmailAliases(event.id, signal),
    queryKey: queryKeys.organization.inboundEmailAliases(event.id),
  });

  const createMutation = useMutation({
    mutationFn: (input: InboundEmailAliasCreateRequest) =>
      createOrganizationInboundEmailAlias(input),
    onError: (err: unknown) => {
      setDialogError(
        err instanceof AuthApiError ? err.message : "Unable to create email-in address.",
      );
    },
    onSuccess: async () => {
      setDialogError(null);
      setDialogOpen(false);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organization.inboundEmailAliasesAll,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      aliasId,
      input,
    }: {
      readonly aliasId: string;
      readonly input: Parameters<typeof updateOrganizationInboundEmailAlias>[1];
    }) => updateOrganizationInboundEmailAlias(aliasId, input),
    onSuccess: async () => {
      setDialogOpen(false);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organization.inboundEmailAliasesAll,
      });
    },
  });

  if (event.isCanceled) return null;

  const activeAlias =
    aliasesQuery.data?.aliases.find((alias) => alias.enabled) ??
    aliasesQuery.data?.aliases[0] ??
    null;

  return (
    <div className="rsvp-inbound-email-action">
      {activeAlias?.emailAddress ? (
        <div className="inbound-email-actions">
          <button
            className="button button--secondary button--control-height"
            onClick={() => {
              void (async () => {
                if (!activeAlias.emailAddress) return;
                setCopyError(null);
                try {
                  await navigator.clipboard.writeText(activeAlias.emailAddress);
                  setCopiedId(activeAlias.id);
                  if (copyTimerRef.current !== null) {
                    window.clearTimeout(copyTimerRef.current);
                  }
                  copyTimerRef.current = window.setTimeout(() => {
                    copyTimerRef.current = null;
                    setCopiedId((current) => (current === activeAlias.id ? null : current));
                  }, 2000);
                } catch {
                  setCopyError("Could not copy email-in address to clipboard.");
                }
              })();
            }}
            title={activeAlias.emailAddress}
            type="button"
          >
            {copiedId === activeAlias.id ? "Copied email-in address" : "Copy email-in address"}
          </button>
          <a
            className="button button--ghost button--control-height"
            href={`mailto:${activeAlias.emailAddress}`}
          >
            Open in mail app
          </a>
          {navigate ? (
            <button
              className="button button--ghost button--control-height"
              onClick={() => {
                navigate("/admin/communications?tab=email-in");
              }}
              type="button"
            >
              Manage email-in
            </button>
          ) : null}
        </div>
      ) : (
        <button
          className="button button--secondary button--control-height"
          disabled={aliasesQuery.isLoading}
          onClick={() => {
            setDialogError(null);
            setDialogOpen(true);
          }}
          type="button"
        >
          Create email-in address
        </button>
      )}

      {copyError ? (
        <p className="notice notice--error" role="alert">
          {copyError}
        </p>
      ) : null}

      <InboundEmailAliasDialog
        busy={createMutation.isPending || updateMutation.isPending}
        defaultEventId={event.id}
        error={dialogError}
        events={events}
        onClose={() => {
          setDialogOpen(false);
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
