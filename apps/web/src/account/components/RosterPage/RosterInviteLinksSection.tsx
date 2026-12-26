import type { RosterInviteExpirationDays, RosterInviteLinkSummary } from "@choir/contracts";
import { timestampedExportFilename } from "@choir/domain";
import { DataTable, useConfirmation } from "@choir/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  createRosterInviteLink,
  listRosterInviteLinks,
  revokeRosterInviteLink,
  shareRosterInviteLink,
} from "../../../api/rosterInvites";
import { generateQRCodeDataUrl } from "../../../shared/qrCode";
import { OrganizationMfaPrompt } from "../../OrganizationMfaPrompt";

export function RosterInviteLinksSection({ mfaBlocked }: { readonly mfaBlocked: boolean }) {
  const [links, setLinks] = useState<readonly RosterInviteLinkSummary[]>([]);
  const [isLoading, setIsLoading] = useState(!mfaBlocked);
  const [listError, setListError] = useState<string | null>(null);

  const [label, setLabel] = useState("Choir Roster Invite");
  const [expiresInDays, setExpiresInDays] = useState<RosterInviteExpirationDays>(7);
  const [maxUsesInput, setMaxUsesInput] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [downloadingLinkId, setDownloadingLinkId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const { confirm, confirmationDialog } = useConfirmation();

  const loadLinks = useCallback(async () => {
    setIsLoading(true);
    setListError(null);
    try {
      const response = await listRosterInviteLinks();
      setLinks(response.links);
    } catch {
      setListError("Failed to load roster invite links.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mfaBlocked) return;
    let ignore = false;
    void listRosterInviteLinks()
      .then((response) => {
        if (!ignore) {
          setLinks(response.links);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!ignore) {
          setListError("Failed to load roster invite links.");
          setIsLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [mfaBlocked]);

  async function handleCreate(event: React.SyntheticEvent): Promise<void> {
    event.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setActionError("Label is required.");
      return;
    }

    let parsedMaxUses: number | null = null;
    if (maxUsesInput.trim()) {
      const num = Number(maxUsesInput.trim());
      if (!Number.isInteger(num) || num <= 0) {
        setActionError("Max uses must be a positive number.");
        return;
      }
      parsedMaxUses = num;
    }

    setIsCreating(true);
    try {
      const response = await createRosterInviteLink({
        expiresInDays,
        label: trimmedLabel,
        maxUses: parsedMaxUses,
      });

      let copied = false;
      try {
        await navigator.clipboard.writeText(response.shareUrl);
        copied = true;
      } catch {
        copied = false;
      }
      setActionSuccess(
        copied
          ? "Invite link created and copied to clipboard!"
          : "Invite link created. Copy the share link from the table below.",
      );
      setLabel("Choir Roster Invite");
      setExpiresInDays(7);
      setMaxUsesInput("");
      await loadLinks();
    } catch {
      setActionError("Could not create roster invite link. Please try again.");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopy(linkId: string): Promise<void> {
    setActionError(null);
    setActionSuccess(null);
    let shareUrl: string;
    try {
      const result = await shareRosterInviteLink(linkId);
      shareUrl = result.shareUrl;
    } catch {
      setActionError("Could not retrieve share link URL.");
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLinkId(linkId);
      setActionSuccess("Share link copied to clipboard!");
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedLinkId(null);
      }, 3000);
    } catch {
      setActionError("Could not copy share link to clipboard.");
    }
  }

  async function handleDownloadQr(link: RosterInviteLinkSummary): Promise<void> {
    if (link.status !== "active") return;
    setActionError(null);
    setActionSuccess(null);
    setDownloadingLinkId(link.id);
    try {
      const { shareUrl } = await shareRosterInviteLink(link.id);
      const dataUrl = await generateQRCodeDataUrl({ payload: shareUrl, width: 512 });
      const download = document.createElement("a");
      download.href = dataUrl;
      download.download = timestampedExportFilename("roster_invite_qr.png", new Date());
      document.body.appendChild(download);
      download.click();
      download.remove();
      setActionSuccess(
        "QR image downloaded. It uses the invite link’s expiration and usage limits.",
      );
    } catch {
      setActionError("Could not download the QR image. Please try again.");
    } finally {
      setDownloadingLinkId(null);
    }
  }

  async function handleRevoke(link: RosterInviteLinkSummary): Promise<void> {
    if (link.status !== "active") return;
    const confirmed = await confirm({
      confirmLabel: "Revoke link",
      description: `Are you sure you want to revoke "${link.label}"? Anyone attempting to use it in the future will be rejected.`,
      title: "Revoke invite link",
    });

    if (!confirmed) return;

    setActionError(null);
    try {
      await revokeRosterInviteLink(link.id);
      setActionSuccess(`"${link.label}" was revoked.`);
      await loadLinks();
    } catch {
      setActionError("Could not revoke link. Please try again.");
    }
  }

  return (
    <>
      <fieldset className="surface-card organization-settings-panel account-section roster-invite-links-section">
        <legend className="sr-only">Invite by link</legend>
        <header className="panel-card-header">
          <div>
            <h3>Invite by link</h3>
            <p className="section-description">
              Create and manage reusable links that allow new members to join this roster.
            </p>
          </div>
        </header>
        {mfaBlocked ? (
          <OrganizationMfaPrompt message="Verify Organization MFA before managing invite links." />
        ) : null}
        <div className="form-stack roster-invite-links">
          <form
            autoComplete="off"
            className="form-stack roster-invite-links__form"
            noValidate
            onSubmit={(e) => {
              void handleCreate(e);
            }}
          >
            <div className="field">
              <label htmlFor="invite-link-label">Link label</label>
              <input
                disabled={mfaBlocked}
                id="invite-link-label"
                maxLength={100}
                onChange={(e) => {
                  setLabel(e.target.value);
                }}
                placeholder="e.g. Spring 2026 Roster"
                required
                value={label}
              />
            </div>

            <div className="form-grid roster-invite-links__options">
              <div className="field">
                <label className="field__label-row" htmlFor="invite-link-expiry">
                  <span>Expiration</span>
                </label>
                <select
                  disabled={mfaBlocked}
                  id="invite-link-expiry"
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    if (parsed === 1 || parsed === 7 || parsed === 30) {
                      setExpiresInDays(parsed);
                    }
                  }}
                  value={expiresInDays}
                >
                  <option value={1}>1 day</option>
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                </select>
              </div>

              <div className="field">
                <label className="field__label-row" htmlFor="invite-link-max-uses">
                  <span>Max uses</span>{" "}
                  <span className="field-help field-help--inline">(optional)</span>
                </label>
                <input
                  disabled={mfaBlocked}
                  id="invite-link-max-uses"
                  min="1"
                  onChange={(e) => {
                    setMaxUsesInput(e.target.value);
                  }}
                  placeholder="Unlimited"
                  type="number"
                  value={maxUsesInput}
                />
              </div>
            </div>

            <div className="form-actions form-actions--end">
              <button
                className="button button--primary button--control-height"
                disabled={isCreating || mfaBlocked}
                type="submit"
              >
                {isCreating ? "Creating…" : "Create invite link"}
              </button>
            </div>
          </form>

          {actionError ? (
            <p className="notice notice--error" role="alert">
              {actionError}
            </p>
          ) : null}

          {actionSuccess ? (
            <p className="notice notice--success" role="status">
              {actionSuccess}
            </p>
          ) : null}

          {listError ? (
            <p className="notice notice--error" role="alert">
              {listError}
            </p>
          ) : null}

          {!mfaBlocked ? (
            <div className="roster-invite-links__existing">
              <h3>Existing invite links</h3>
              {isLoading ? (
                <p role="status">Loading links…</p>
              ) : listError ? null : links.length === 0 ? (
                <p className="notice notice--info">No invite links have been created yet.</p>
              ) : (
                <DataTable
                  columns={[
                    {
                      header: "Label",
                      id: "label",
                      render: (link) => <strong>{link.label}</strong>,
                      sortValue: (link) => link.label,
                    },
                    {
                      header: "Status",
                      id: "status",
                      render: (link) => {
                        const className =
                          link.status === "active"
                            ? "badge badge--success"
                            : link.status === "expired"
                              ? "badge badge--warning"
                              : "badge badge--muted";
                        return (
                          <span className={className}>
                            {link.status.charAt(0).toUpperCase() + link.status.slice(1)}
                          </span>
                        );
                      },
                      sortValue: (link) => link.status,
                    },
                    {
                      className: "roster-invite-links__summary",
                      header: "Uses",
                      id: "uses",
                      render: (link) => (
                        <span>
                          {link.committedUses} / {link.maxUses ?? "Unlimited"}
                        </span>
                      ),
                      sortValue: (link) => link.committedUses,
                    },
                    {
                      className: "roster-invite-links__summary",
                      header: "Expires",
                      id: "expires",
                      render: (link) => new Date(link.expiresAt).toLocaleDateString(),
                      sortValue: (link) => link.expiresAt,
                    },
                    {
                      header: "Actions",
                      id: "actions",
                      render: (link) => (
                        <div className="table-actions">
                          <button
                            className="button button--secondary button--small"
                            onClick={() => void handleCopy(link.id)}
                            type="button"
                          >
                            {copiedLinkId === link.id ? "Copied!" : "Copy link"}
                          </button>
                          {link.status === "active" ? (
                            <button
                              className="button button--secondary button--small"
                              disabled={downloadingLinkId !== null}
                              onClick={() => void handleDownloadQr(link)}
                              type="button"
                            >
                              {downloadingLinkId === link.id
                                ? "Generating QR…"
                                : "Download QR code"}
                            </button>
                          ) : null}
                          {link.status === "active" ? (
                            <button
                              className="button button--danger button--small"
                              onClick={() => void handleRevoke(link)}
                              type="button"
                            >
                              Revoke
                            </button>
                          ) : null}
                        </div>
                      ),
                    },
                  ]}
                  initialSort={{ columnId: "expires", direction: "desc" }}
                  keySelector={(link) => link.id}
                  rows={links}
                />
              )}
            </div>
          ) : null}
        </div>
      </fieldset>
      {confirmationDialog}
    </>
  );
}
