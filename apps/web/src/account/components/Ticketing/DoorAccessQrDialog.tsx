import type { OrganizationEvent, TicketDoorAccessStatus } from "@choir/contracts";
import { doorAccessExpiresAtSeconds, timestampedExportFilename } from "@choir/domain";
import { Dialog, DialogClose, useConfirmation } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { AuthApiError } from "../../../api/client";
import { queryKeys } from "../../../api/queryKeys";
import {
  ensureOrganizationTicketDoorAccess,
  getOrganizationTicketDoorAccess,
  revokeOrganizationTicketDoorAccess,
} from "../../../api/ticketing";
import { generateQRCodeDataUrl } from "../../../shared/qrCode";
import { resolveShareBaseOrigin, useOrganizationPublicOrigin } from "../../publicOriginContext";
import { useTicketingClock } from "./useTicketingClock";

function safeFileName(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "performance"
  );
}

function formatExpiry(iso: string, timezone?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

function isDoorWindowClosed(startsAt: string, nowMs: number): boolean {
  try {
    return doorAccessExpiresAtSeconds(startsAt) <= Math.floor(nowMs / 1_000);
  } catch {
    return false;
  }
}

function buildAbsoluteShareUrl(
  status: TicketDoorAccessStatus | undefined,
  configuredPublicOrigin: string | null,
): string | null {
  if (!status?.active || !status.sharePath) return null;
  const origin = resolveShareBaseOrigin(undefined, configuredPublicOrigin);
  return new URL(status.sharePath, origin).toString();
}

function ActiveDoorAccessBody({
  busy,
  copied,
  expiresAt,
  onCopy,
  onDownload,
  onRevoke,
  onRotate,
  performanceTitle,
  qrCodeUrl,
  qrGenerationError,
  revoking,
  rotating,
  timezone,
}: {
  readonly busy: boolean;
  readonly copied: boolean;
  readonly expiresAt: string | null;
  readonly onCopy: () => void;
  readonly onDownload: () => void;
  readonly onRevoke: () => void;
  readonly onRotate: () => void;
  readonly performanceTitle: string;
  readonly qrCodeUrl: string | null;
  readonly qrGenerationError: boolean;
  readonly revoking: boolean;
  readonly rotating: boolean;
  readonly timezone?: string | undefined;
}) {
  return (
    <div className="door-access-dialog__active">
      <div className="door-access-dialog__qr-frame">
        {qrGenerationError ? (
          <p className="notice notice--error" role="alert">
            QR code could not be generated.
          </p>
        ) : qrCodeUrl ? (
          <img
            alt={`Door access QR code for ${performanceTitle}`}
            className="door-access-dialog__qr-image"
            src={qrCodeUrl}
          />
        ) : (
          <p className="field-help" role="status">
            Generating QR code…
          </p>
        )}
      </div>

      <p className="notice notice--warning">
        <strong>Staff only:</strong> Do not post this QR code publicly. Anyone who scans it can view
        buyer names and validate tickets for this performance until it expires or is revoked.
      </p>

      {expiresAt ? (
        <p className="field-help">
          Automatically expires <strong>{formatExpiry(expiresAt, timezone)}</strong> (24 hours after
          showtime).
        </p>
      ) : null}

      <div className="door-access-dialog__actions">
        <button className="button button--primary" disabled={busy} onClick={onCopy} type="button">
          {copied ? "Copied link" : "Copy link"}
        </button>
        <button
          className="button button--secondary"
          disabled={busy || !qrCodeUrl}
          onClick={onDownload}
          type="button"
        >
          Download QR code
        </button>
        <button
          className="button button--secondary"
          disabled={busy}
          onClick={onRotate}
          type="button"
        >
          {rotating ? "Rotating…" : "Rotate QR code"}
        </button>
        <button className="button button--danger" disabled={busy} onClick={onRevoke} type="button">
          {revoking ? "Revoking…" : "Revoke access"}
        </button>
      </div>
    </div>
  );
}

function InactiveDoorAccessBody({
  busy,
  generating,
  onGenerate,
  status,
  windowClosed,
}: {
  readonly busy: boolean;
  readonly generating: boolean;
  readonly onGenerate: () => void;
  readonly status: TicketDoorAccessStatus["status"] | undefined;
  readonly windowClosed: boolean;
}) {
  const showExpiredNotice = status === "expired" || windowClosed;
  return (
    <div className="door-access-dialog__inactive">
      {status === "revoked" ? (
        <p className="notice notice--info" role="status">
          The previous door access QR for this performance was revoked.
        </p>
      ) : showExpiredNotice ? (
        <p className="notice notice--info" role="status">
          Door access QR codes are only available until 24 hours after the performance starts.
        </p>
      ) : (
        <p className="field-help">
          No door access QR is active for this performance yet. Generate one when you are ready for
          volunteers to scan tickets at the door.
        </p>
      )}

      {!windowClosed ? (
        <button
          className="button button--primary"
          disabled={busy}
          onClick={onGenerate}
          type="button"
        >
          {generating ? "Generating…" : "Generate door access QR"}
        </button>
      ) : null}
    </div>
  );
}

function useDoorQrDataUrl(absoluteUrl: string | null) {
  const [qrCode, setQrCode] = useState<
    | { readonly dataUrl: string; readonly url: string }
    | { readonly error: true; readonly url: string }
    | null
  >(null);

  useEffect(() => {
    if (!absoluteUrl) return;
    let active = true;
    generateQRCodeDataUrl({
      errorCorrectionLevel: "H",
      margin: 2,
      payload: absoluteUrl,
      width: 512,
    })
      .then((dataUrl) => {
        if (active) setQrCode({ dataUrl, url: absoluteUrl });
      })
      .catch(() => {
        if (active) setQrCode({ error: true, url: absoluteUrl });
      });
    return () => {
      active = false;
    };
  }, [absoluteUrl]);

  const matches = Boolean(absoluteUrl && qrCode?.url === absoluteUrl);
  return {
    qrCodeUrl: matches && qrCode && "dataUrl" in qrCode ? qrCode.dataUrl : null,
    qrGenerationError: matches && Boolean(qrCode && "error" in qrCode),
  };
}

export function DoorAccessQrDialog({
  onClose,
  open,
  performance,
  timezone,
}: {
  readonly onClose: () => void;
  readonly open: boolean;
  readonly performance: OrganizationEvent | undefined;
  readonly timezone?: string | undefined;
}) {
  if (!open || !performance) return null;
  return (
    <DoorAccessQrDialogContent onClose={onClose} performance={performance} timezone={timezone} />
  );
}

function DoorAccessQrDialogContent({
  onClose,
  performance,
  timezone,
}: {
  readonly onClose: () => void;
  readonly performance: OrganizationEvent;
  readonly timezone?: string | undefined;
}) {
  const queryClient = useQueryClient();
  const { confirm, confirmationDialog } = useConfirmation();
  const nowMs = useTicketingClock();
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const eventId = performance.id;
  const statusQuery = useQuery({
    queryFn: ({ signal }) => getOrganizationTicketDoorAccess(eventId, signal),
    queryKey: queryKeys.organization.ticketDoorAccess(eventId),
  });

  useEffect(() => {
    return () => {
      void queryClient.cancelQueries({
        queryKey: queryKeys.organization.ticketDoorAccess(eventId),
      });
    };
  }, [eventId, queryClient]);

  const configuredPublicOrigin = useOrganizationPublicOrigin();
  const status = statusQuery.data;
  const absoluteUrl = buildAbsoluteShareUrl(status, configuredPublicOrigin);
  const { qrCodeUrl, qrGenerationError } = useDoorQrDataUrl(absoluteUrl);

  const ensureMutation = useMutation({
    mutationFn: (rotate: boolean) => ensureOrganizationTicketDoorAccess(eventId, { rotate }),
    onError: (error: unknown) => {
      setActionNotice(null);
      setActionError(
        error instanceof AuthApiError ? error.message : "The door access QR could not be updated.",
      );
    },
    onSuccess: (next: TicketDoorAccessStatus, rotate: boolean) => {
      queryClient.setQueryData(queryKeys.organization.ticketDoorAccess(eventId), next);
      setActionError(null);
      setActionNotice(
        rotate
          ? "Door access QR rotated. Any previous QR code or open door view is now revoked."
          : "Door access QR is ready for volunteers.",
      );
    },
  });

  const revokeMutation = useMutation({
    mutationFn: () => revokeOrganizationTicketDoorAccess(eventId),
    onError: (error: unknown) => {
      setActionNotice(null);
      setActionError(
        error instanceof AuthApiError ? error.message : "The door access QR could not be revoked.",
      );
    },
    onSuccess: (next: TicketDoorAccessStatus) => {
      queryClient.setQueryData(queryKeys.organization.ticketDoorAccess(eventId), next);
      setActionError(null);
      setActionNotice(
        "Door access QR revoked. Open volunteer devices will lose access immediately.",
      );
    },
  });

  const busy = ensureMutation.isPending || revokeMutation.isPending;
  const currentPerformance = performance;
  const windowClosed = isDoorWindowClosed(currentPerformance.startsAt, nowMs);

  async function handleCopy() {
    if (!absoluteUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2_000);
    } catch {
      setCopied(false);
    }
  }

  function handleDownload() {
    if (!qrCodeUrl) return;
    const link = document.createElement("a");
    link.href = qrCodeUrl;
    link.download = timestampedExportFilename(
      `door_access_${safeFileName(currentPerformance.title)}_qr.png`,
      new Date(),
      timezone,
    );
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function handleRotate() {
    const confirmed = await confirm({
      confirmLabel: "Rotate QR code",
      description:
        "Generating a new QR code immediately disables the current link and disconnects any volunteer devices already using it.",
      destructive: true,
      title: "Rotate door access QR?",
    });
    if (!confirmed) return;
    ensureMutation.mutate(true);
  }

  async function handleRevoke() {
    const confirmed = await confirm({
      confirmLabel: "Revoke access",
      description:
        "Volunteers using this QR code will immediately lose access to scanning and the ticket list on their next refresh or scan.",
      destructive: true,
      title: "Revoke door access QR?",
    });
    if (!confirmed) return;
    revokeMutation.mutate();
  }

  function handleClose() {
    setActionError(null);
    setActionNotice(null);
    setCopied(false);
    onClose();
  }

  return (
    <>
      {confirmationDialog}
      <Dialog
        className="door-access-dialog"
        description={`Staff-only volunteer QR for ${currentPerformance.title}.`}
        dirty={false}
        footer={
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Close
            </button>
          </DialogClose>
        }
        onClose={handleClose}
        open
        title="Door access QR"
      >
        <div className="door-access-dialog__content">
          <p className="door-access-dialog__summary">
            Share this staff-only QR code with door volunteers for{" "}
            <strong>{currentPerformance.title}</strong>. No sign-in is required. Volunteers can only
            scan tickets, watch the live ticket list (names and quantities only), and download a
            names-only will-call CSV. Refunds, buyer emails, dollar totals, and email resends are
            never available.
          </p>

          {actionError ? (
            <p className="notice notice--error" role="alert">
              {actionError}
            </p>
          ) : null}
          {actionNotice ? (
            <p className="notice notice--success" role="status">
              {actionNotice}
            </p>
          ) : null}

          {statusQuery.isPending ? (
            <p role="status">Loading door access status…</p>
          ) : statusQuery.isError ? (
            <div className="door-access-dialog__state">
              <p className="notice notice--error" role="alert">
                Door access status could not be loaded.
              </p>
              <button
                className="button button--secondary"
                onClick={() => void statusQuery.refetch()}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : status?.active &&
            absoluteUrl &&
            !windowClosed &&
            (!status.expiresAt || Date.parse(status.expiresAt) > nowMs) ? (
            <ActiveDoorAccessBody
              busy={busy}
              copied={copied}
              expiresAt={status.expiresAt}
              onCopy={() => void handleCopy()}
              onDownload={handleDownload}
              onRevoke={() => void handleRevoke()}
              onRotate={() => void handleRotate()}
              performanceTitle={currentPerformance.title}
              qrCodeUrl={qrCodeUrl}
              qrGenerationError={qrGenerationError}
              revoking={revokeMutation.isPending}
              rotating={ensureMutation.isPending}
              timezone={timezone}
            />
          ) : (
            <InactiveDoorAccessBody
              busy={busy}
              generating={ensureMutation.isPending}
              onGenerate={() => {
                ensureMutation.mutate(false);
              }}
              status={status?.status}
              windowClosed={windowClosed}
            />
          )}
        </div>
      </Dialog>
    </>
  );
}
