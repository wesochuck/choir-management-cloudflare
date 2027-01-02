import type { DonationRecord, DonationThankYouPreviewResponse } from "@choir/contracts";
import { hasDonationThankYouEmailProblem, systemCommunicationTemplateHref } from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { AuthApiError } from "../../../api/client";
import { previewOrganizationDonationThankYouEmail } from "../../../api/donations";
import { queryKeys } from "../../../api/queryKeys";
import { renderCommunicationMarkdownPreview } from "../../communicationMarkdown";
import { MarkdownToolbar } from "../MarkdownToolbar";
import { money } from "./types";

const TEMPLATE_EDIT_HREF = systemCommunicationTemplateHref("donationThankYou");

interface SendThankYouEmailDialogProps {
  readonly busy: boolean;
  readonly donation: DonationRecord | null;
  readonly onClose: () => void;
  readonly onOpenPageSettings?: (() => void) | undefined;
  readonly onSend: (payload: {
    readonly contentMarkdown?: string | undefined;
    readonly donationId: string;
    readonly personalNote: string;
    readonly subject?: string | undefined;
  }) => Promise<void>;
  readonly open: boolean;
}

function dialogHeadingText(hasProblem: boolean, isResend: boolean): string {
  if (hasProblem) return "Retry donation thank-you email";
  if (isResend) return "Resend donation thank-you email";
  return "Send donation thank-you email";
}

function submitButtonText(busy: boolean, hasProblem: boolean, isResend: boolean): string {
  if (busy) return "Sending…";
  if (hasProblem) return "Retry thank-you email";
  if (isResend) return "Resend thank-you email";
  return "Send thank-you email";
}

function ThankYouStatusNotices({
  donation,
  hasProblem,
  isResend,
}: {
  readonly donation: DonationRecord;
  readonly hasProblem: boolean;
  readonly isResend: boolean;
}) {
  return (
    <>
      {hasProblem && donation.thankYouEmailFailureDetail ? (
        <p className="notice notice--warning" role="status">
          Previous email delivery issue: {donation.thankYouEmailFailureDetail}
        </p>
      ) : null}
      {isResend && !hasProblem && donation.thankYouSentAt ? (
        <p className="notice notice--info" role="status">
          A thank-you was already recorded on{" "}
          {new Date(donation.thankYouSentAt).toLocaleDateString()}. Sending will queue a fresh email
          to {donation.buyerEmail}.
        </p>
      ) : null}
    </>
  );
}

function ThankYouPreviewSection({
  appliedPersonalNote,
  busy,
  customBody,
  customSubject,
  customizing,
  onApplyPersonalNote,
  onClose,
  onCustomBodyChange,
  onCustomSubjectChange,
  onOpenPageSettings,
  onPersonalNoteChange,
  onResetCustomization,
  onStartCustomizing,
  personalNote,
  preview,
}: {
  readonly appliedPersonalNote: string;
  readonly busy: boolean;
  readonly customBody: string;
  readonly customSubject: string;
  readonly customizing: boolean;
  readonly onApplyPersonalNote: (note: string) => void;
  readonly onClose: () => void;
  readonly onCustomBodyChange: (value: string) => void;
  readonly onCustomSubjectChange: (value: string) => void;
  readonly onOpenPageSettings?: (() => void) | undefined;
  readonly onPersonalNoteChange: (value: string) => void;
  readonly onResetCustomization: () => void;
  readonly onStartCustomizing: () => void;
  readonly personalNote: string;
  readonly preview: DonationThankYouPreviewResponse;
}) {
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const effectiveSubject = customizing ? customSubject : preview.subject;
  const effectiveBody = customizing ? customBody : preview.contentMarkdown;
  const trimmedNote = personalNote.trim();

  return (
    <>
      {!preview.taxAcknowledgmentConfigured ? (
        <p className="notice notice--info" role="status">
          Nonprofit tax acknowledgment (EIN / 501(c)(3) statement) is currently off.{" "}
          {onOpenPageSettings ? (
            <button
              className="text-button"
              onClick={() => {
                onClose();
                onOpenPageSettings();
              }}
              type="button"
            >
              Configure in Page settings
            </button>
          ) : (
            <span>Configure it under Donations → Page settings.</span>
          )}
        </p>
      ) : null}

      {!customizing ? (
        <div className="field">
          <label htmlFor="thank-you-personal-note">Personal note (optional)</label>
          <textarea
            disabled={busy}
            id="thank-you-personal-note"
            maxLength={5000}
            onBlur={() => {
              if (trimmedNote !== appliedPersonalNote) onApplyPersonalNote(trimmedNote);
            }}
            onChange={(event) => {
              onPersonalNoteChange(event.target.value);
            }}
            placeholder="Add a brief personal note for this donor (inserted into your Donation Thank-You template)."
            rows={3}
            value={personalNote}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="field-help">
              Uses your reusable <a href={TEMPLATE_EDIT_HREF}>Donation Thank-You template</a>.
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {trimmedNote !== appliedPersonalNote ? (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    onApplyPersonalNote(trimmedNote);
                  }}
                  type="button"
                >
                  Update preview
                </button>
              ) : null}
              <button
                className="text-button"
                disabled={busy}
                onClick={onStartCustomizing}
                type="button"
              >
                Customize full message
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="field">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="thank-you-custom-subject">Subject</label>
              <button
                className="text-button"
                disabled={busy}
                onClick={onResetCustomization}
                type="button"
              >
                Use template defaults
              </button>
            </div>
            <input
              disabled={busy}
              id="thank-you-custom-subject"
              maxLength={300}
              onChange={(event) => {
                onCustomSubjectChange(event.target.value);
              }}
              required
              value={customSubject}
            />
          </div>
          <div className="field">
            <label htmlFor="thank-you-custom-body">Message (Markdown)</label>
            <MarkdownToolbar
              onChange={onCustomBodyChange}
              textareaRef={bodyRef}
              value={customBody}
            />
            <textarea
              disabled={busy}
              id="thank-you-custom-body"
              maxLength={100000}
              onChange={(event) => {
                onCustomBodyChange(event.target.value);
              }}
              ref={bodyRef}
              required
              rows={10}
              value={customBody}
            />
          </div>
        </>
      )}

      <section aria-label="Thank-you email preview" className="surface-card form-stack p-4">
        <div className="flex flex-col gap-1 border-b border-[var(--color-border)] pb-2 text-sm">
          <span>
            <strong>To:</strong> {preview.recipientName} &lt;{preview.recipientEmail}&gt;
          </span>
          <span>
            <strong>Subject:</strong> {effectiveSubject}
          </span>
        </div>
        <div
          onClick={(event) => {
            event.preventDefault();
          }}
          dangerouslySetInnerHTML={{
            __html: renderCommunicationMarkdownPreview(effectiveBody, {}, { channel: "Email" }),
          }}
        />
      </section>
    </>
  );
}

function SendThankYouEmailDialogBody({
  busy,
  donation,
  onClose,
  onOpenPageSettings,
  onSend,
}: {
  readonly busy: boolean;
  readonly donation: DonationRecord;
  readonly onClose: () => void;
  readonly onOpenPageSettings?: (() => void) | undefined;
  readonly onSend: SendThankYouEmailDialogProps["onSend"];
}) {
  const [personalNote, setPersonalNote] = useState("");
  const [appliedPersonalNote, setAppliedPersonalNote] = useState("");
  const [customizing, setCustomizing] = useState(false);
  const [customSubject, setCustomSubject] = useState("");
  const [customBody, setCustomBody] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const previewQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      previewOrganizationDonationThankYouEmail(
        { donationId: donation.id, personalNote: appliedPersonalNote },
        signal,
      ),
    queryKey: queryKeys.organization.donationThankYouPreview(donation.id, appliedPersonalNote),
  });

  const preview = previewQuery.data;
  const isResend = Boolean(donation.thankYouSentAt);
  const hasProblem = hasDonationThankYouEmailProblem(donation);
  const customChanged =
    customizing &&
    preview !== undefined &&
    (customSubject.trim() !== preview.subject.trim() ||
      customBody.trim() !== preview.contentMarkdown.trim());
  const isDirty = personalNote.trim().length > 0 || customChanged;

  async function handleSubmit(): Promise<void> {
    if (!preview) return;
    setSubmitError(null);
    const trimmedSubject = customizing ? customSubject.trim() : undefined;
    const trimmedBody = customizing ? customBody.trim() : undefined;
    if (customizing && (!trimmedSubject || !trimmedBody)) {
      setSubmitError("Both subject and message body are required.");
      return;
    }
    try {
      await onSend({
        ...(customizing ? { contentMarkdown: trimmedBody, subject: trimmedSubject } : {}),
        donationId: donation.id,
        personalNote: customizing ? "" : personalNote.trim(),
      });
      onClose();
    } catch (error: unknown) {
      setSubmitError(
        error instanceof AuthApiError
          ? error.message
          : "The thank-you email could not be queued. Please try again.",
      );
    }
  }

  return (
    <Dialog
      description={`Review and send a thank-you email to ${donation.buyerName} (${donation.buyerEmail}) for their ${money(donation.amountCents)} gift.`}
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
            disabled={busy || previewQuery.isPending || previewQuery.isError}
            onClick={() => void handleSubmit()}
            type="button"
          >
            {submitButtonText(busy, hasProblem, isResend)}
          </button>
        </>
      }
      onClose={onClose}
      open
      title={dialogHeadingText(hasProblem, isResend)}
    >
      <div className="form-stack">
        <ThankYouStatusNotices donation={donation} hasProblem={hasProblem} isResend={isResend} />
        {submitError ? (
          <p className="notice notice--error" role="alert">
            {submitError}
          </p>
        ) : null}
        {previewQuery.isPending ? (
          <p role="status">Preparing thank-you email preview…</p>
        ) : previewQuery.isError ? (
          <p className="notice notice--error" role="alert">
            {previewQuery.error instanceof AuthApiError
              ? previewQuery.error.message
              : "Could not prepare the thank-you email preview."}
          </p>
        ) : preview ? (
          <ThankYouPreviewSection
            appliedPersonalNote={appliedPersonalNote}
            busy={busy}
            customBody={customBody}
            customSubject={customSubject}
            customizing={customizing}
            onApplyPersonalNote={setAppliedPersonalNote}
            onClose={onClose}
            onCustomBodyChange={setCustomBody}
            onCustomSubjectChange={setCustomSubject}
            onOpenPageSettings={onOpenPageSettings}
            onPersonalNoteChange={setPersonalNote}
            onResetCustomization={() => {
              setCustomizing(false);
              setCustomSubject("");
              setCustomBody("");
            }}
            onStartCustomizing={() => {
              if (previewQuery.isFetching || personalNote.trim() !== appliedPersonalNote) {
                setAppliedPersonalNote(personalNote.trim());
                return;
              }
              setCustomSubject(preview.subject);
              setCustomBody(preview.contentMarkdown);
              setCustomizing(true);
            }}
            personalNote={personalNote}
            preview={preview}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

export function SendThankYouEmailDialog(props: SendThankYouEmailDialogProps) {
  if (!props.open || !props.donation) return null;
  return (
    <SendThankYouEmailDialogBody
      busy={props.busy}
      donation={props.donation}
      key={props.donation.id}
      onClose={props.onClose}
      onOpenPageSettings={props.onOpenPageSettings}
      onSend={props.onSend}
    />
  );
}
