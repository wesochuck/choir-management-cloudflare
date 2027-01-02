import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  ContactList,
  OrganizationEvent,
  OrganizationBranding,
  OrganizationRosterConfiguration,
  OrganizationVenue,
} from "@choir/contracts";
import {
  getRsvpClosedCommunicationWarning,
  getRsvpIneligibleRecipientsWarning,
} from "@choir/domain";
import { Dialog, DialogClose } from "@choir/ui";
import { useEffect, useRef, useState } from "react";
import {
  communicationPreviewValues,
  populateCommunicationPreview,
  renderCommunicationMarkdownPreview,
} from "../../communicationMarkdown";
import { RsvpClosedWarningBanner, RsvpIneligibleRecipientsBanner } from "./RsvpWarningBanners";
import type { CommunicationReachState } from "./types";
import {
  contactFiltersSummary,
  memberFiltersSummary,
  reachSummaryText,
  recipientTypeSummary,
} from "./utils";

interface CommunicationReviewDialogProps {
  readonly audience: CommunicationAudienceRequest;
  readonly busy: boolean;
  readonly channel: CommunicationChannel;
  readonly contactLists: readonly ContactList[];
  readonly contentMarkdown: string;
  readonly error: string | null;
  readonly events?: readonly OrganizationEvent[] | undefined;
  readonly onClose: () => void;
  readonly onSend: () => void;
  readonly open: boolean;
  readonly reachState: CommunicationReachState;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly selectedEvent: OrganizationEvent | null;
  readonly subject: string;
  readonly timezone: string | null;
  readonly branding?: OrganizationBranding | null;
  readonly nowMs?: number | undefined;
  readonly venues?: readonly OrganizationVenue[] | undefined;
}

function reviewFilterSummary(
  audience: CommunicationAudienceRequest,
  contactLists: readonly ContactList[],
  rosterConfiguration: OrganizationRosterConfiguration | null,
): string {
  const memberSummary = audience.targetAudiences.includes("Members")
    ? memberFiltersSummary(audience, rosterConfiguration)
    : "";
  const contactSummary = audience.targetAudiences.includes("Contacts")
    ? contactFiltersSummary(audience, new Map(contactLists.map((list) => [list.id, list.name])))
    : "";
  return [memberSummary, contactSummary].filter(Boolean).join(" · ");
}

function reviewPreviewValues({
  audience,
  branding,
  events,
  nowMs,
  selectedEvent,
  timezone,
  venues,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly branding?: OrganizationBranding | null | undefined;
  readonly events?: readonly OrganizationEvent[] | undefined;
  readonly nowMs: number;
  readonly selectedEvent: OrganizationEvent | null;
  readonly timezone: string | null;
  readonly venues?: readonly OrganizationVenue[] | undefined;
}) {
  return communicationPreviewValues(
    selectedEvent,
    timezone,
    branding,
    undefined,
    events ? { audience, events, nowMs, venues } : { audience, nowMs, venues },
  );
}

export function CommunicationReviewDialog({
  audience,
  busy,
  channel,
  contactLists,
  contentMarkdown,
  error,
  events,
  onClose,
  onSend,
  open,
  reachState,
  rosterConfiguration,
  selectedEvent,
  timezone,
  branding,
  nowMs: nowMsProp,
  subject,
  venues,
}: CommunicationReviewDialogProps) {
  const recipientSummary = recipientTypeSummary(audience);
  const filterSummary = reviewFilterSummary(audience, contactLists, rosterConfiguration);

  const [fallbackNowMs] = useState(() => Date.now());
  const nowMs = nowMsProp ?? fallbackNowMs;
  const totalCount = reachState.data?.total ?? 0;
  const previewValues = reviewPreviewValues({
    audience,
    branding,
    events,
    nowMs,
    selectedEvent,
    timezone,
    venues,
  });
  const rsvpClosedWarning = getRsvpClosedCommunicationWarning({
    contentMarkdown,
    selectedEvent,
    subject,
  });
  const rsvpIneligibleWarning = getRsvpIneligibleRecipientsWarning({
    contentMarkdown,
    rsvpIneligible: reachState.data?.rsvpIneligible,
    selectedEvent,
    subject,
  });
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error && errorRef.current) {
      if (typeof errorRef.current.scrollIntoView === "function") {
        errorRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      errorRef.current.focus();
    }
  }, [error]);

  return (
    <Dialog
      description="Review recipients and message content before queueing delivery."
      onClose={() => {
        if (!busy) onClose();
      }}
      open={open}
      title="Review message"
    >
      {error ? (
        <p className="notice notice--error" ref={errorRef} role="alert" tabIndex={-1}>
          {error}
        </p>
      ) : null}

      <div className="communication-review-content">
        <RsvpClosedWarningBanner warning={rsvpClosedWarning} />
        <RsvpIneligibleRecipientsBanner warning={rsvpIneligibleWarning} />
        <dl className="communication-review-summary-grid">
          <div>
            <dt>Recipients</dt>
            <dd>
              <strong>{recipientSummary}</strong>
              {filterSummary ? ` · ${filterSummary}` : ""}
              {selectedEvent ? ` · ${selectedEvent.title}` : ""}
            </dd>
          </div>
          <div>
            <dt>Delivery</dt>
            <dd>{channel}</dd>
          </div>
          <div>
            <dt>Reach</dt>
            <dd>
              {reachState.data
                ? reachSummaryText(reachState.data, channel, audience.ticketBuyerMode)
                : "Calculating reach…"}
            </dd>
          </div>
          {audience.ticketBuyerMode === "ticket_service" ? (
            <div>
              <dt>Ticket buyer audience</dt>
              <dd>
                Important notice for current ticket holders. This email is sent because each
                recipient holds a paid ticket for the selected performance.
              </dd>
            </div>
          ) : null}
          {channel !== "SMS" && subject ? (
            <div>
              <dt>Subject</dt>
              <dd>{populateCommunicationPreview(subject, previewValues)}</dd>
            </div>
          ) : null}
        </dl>

        <div className="communication-review-message-preview">
          <span className="field-label">Message preview</span>
          <div
            className="communication-composer__preview preview-body"
            dangerouslySetInnerHTML={{
              __html: renderCommunicationMarkdownPreview(contentMarkdown, previewValues, {
                branding,
                channel,
              }),
            }}
          />
        </div>

        <p className="field-help">
          Delivery will be queued immediately and sent to recipients according to your organization
          delivery settings.
        </p>

        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Back to edit
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy || totalCount === 0}
            onClick={onSend}
            type="button"
          >
            {busy
              ? "Queueing…"
              : `Send to ${String(totalCount)} ${totalCount === 1 ? "recipient" : "recipients"}`}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
