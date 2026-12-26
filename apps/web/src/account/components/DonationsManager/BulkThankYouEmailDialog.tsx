import type { DonationRecord } from "@choir/contracts";
import { systemCommunicationTemplateHref } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

import { AuthApiError } from "../../../api/client";
import { money } from "./types";

const TEMPLATE_EDIT_HREF = systemCommunicationTemplateHref("donationThankYou");
const BULK_SEND_LIMIT = 200;

export function BulkThankYouEmailDialog({
  busy,
  eligibleDonations,
  missingEmailCount,
  onClose,
  onOpenPageSettings,
  onSendBulk,
  open,
  taxAcknowledgmentEnabled,
}: {
  readonly busy: boolean;
  readonly eligibleDonations: readonly DonationRecord[];
  readonly missingEmailCount: number;
  readonly onClose: () => void;
  readonly onOpenPageSettings?: (() => void) | undefined;
  readonly onSendBulk: (donationIds: readonly string[]) => Promise<void>;
  readonly open: boolean;
  readonly taxAcknowledgmentEnabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (error !== null) setError(null);
  }
  const batchDonations = eligibleDonations.slice(0, BULK_SEND_LIMIT);
  const overflowCount = Math.max(0, eligibleDonations.length - batchDonations.length);

  function handleClose(): void {
    setError(null);
    onClose();
  }

  async function handleConfirm(): Promise<void> {
    if (batchDonations.length === 0) return;
    setError(null);
    try {
      await onSendBulk(batchDonations.map((donation) => donation.id));
      handleClose();
    } catch (sendError: unknown) {
      setError(
        sendError instanceof AuthApiError
          ? sendError.message
          : "Bulk thank-you emails could not be queued. Please try again.",
      );
    }
  }

  return (
    <Dialog
      description="Queue personalized thank-you emails using your Donation Thank-You template for pending paid donations with an email address."
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy || batchDonations.length === 0}
            onClick={() => void handleConfirm()}
            type="button"
          >
            {busy
              ? "Queueing emails…"
              : `Send ${String(batchDonations.length)} thank-you ${batchDonations.length === 1 ? "email" : "emails"}`}
          </button>
        </>
      }
      onClose={handleClose}
      open={open}
      title="Email pending donation thank-yous"
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}

        <p>
          <strong>{batchDonations.length}</strong>{" "}
          {batchDonations.length === 1 ? "donation is" : "donations are"} ready to receive an
          emailed thank-you using your <a href={TEMPLATE_EDIT_HREF}>Donation Thank-You template</a>.
          Each email automatically fills in the donor&apos;s name, gift amount, date, payment
          method, and any tribute or giving level details.
        </p>

        {overflowCount > 0 ? (
          <p className="notice notice--info" role="status">
            Up to {BULK_SEND_LIMIT} emails are queued per batch. {overflowCount} additional pending{" "}
            {overflowCount === 1 ? "donation remains" : "donations remain"} and can be sent in the
            next batch.
          </p>
        ) : null}

        {missingEmailCount > 0 ? (
          <p className="notice notice--info" role="status">
            {missingEmailCount} pending{" "}
            {missingEmailCount === 1 ? "donation has" : "donations have"} no email address on file
            and will be skipped. You can mark those sent manually after mailing a note.
          </p>
        ) : null}

        {!taxAcknowledgmentEnabled ? (
          <p className="notice notice--info" role="status">
            Nonprofit tax acknowledgment (EIN / 501(c)(3) statement) is currently off.{" "}
            {onOpenPageSettings ? (
              <button
                className="text-button"
                onClick={() => {
                  handleClose();
                  onOpenPageSettings();
                }}
                type="button"
              >
                Configure in Page settings
              </button>
            ) : null}
          </p>
        ) : null}

        {batchDonations.length > 0 ? (
          <div className="surface-card max-h-60 overflow-y-auto p-3">
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
              {batchDonations.map((donation) => (
                <li
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--color-border)] pb-1.5 last:border-b-0 last:pb-0"
                  key={donation.id}
                >
                  <span>
                    <strong>{donation.buyerName}</strong>{" "}
                    <span className="field-help">({donation.buyerEmail})</span>
                  </span>
                  <span>
                    {money(donation.amountCents)} ·{" "}
                    {new Date(donation.createdAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
