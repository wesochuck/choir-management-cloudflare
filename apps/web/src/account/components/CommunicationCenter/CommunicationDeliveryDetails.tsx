import type {
  CommunicationDeliveryRecipient,
  CommunicationDeliverySummary,
  CommunicationMessage,
  CommunicationResolveDeliveryEmailRequest,
  CommunicationResolveDeliveryEmailResponse,
  OrganizationBranding,
  OrganizationEvent,
  OrganizationVenue,
} from "@choir/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getOrganizationCommunicationRecipients } from "../../../api/communications";
import { queryKeys } from "../../../api/queryKeys";
import {
  communicationPreviewValues,
  populateCommunicationPreview,
  renderCommunicationMarkdownPreview,
  SAMPLE_COMMUNICATION_RECIPIENT_NAME,
} from "../../communicationMarkdown";
import { CommunicationPagination } from "./CommunicationPagination";
import { DeliveryIssuesSection } from "./DeliveryIssuesSection";

function deliveryStatusLabel(recipient: CommunicationDeliveryRecipient): string {
  switch (recipient.providerStatus) {
    case "delivered":
      return "Delivered";
    case "bounced":
      return "Bounced";
    case "complained":
      return "Complained";
    case "rejected":
      return "Rejected";
    case "failed":
      return "Provider failed";
    case "deferred":
      return "Deferred";
    default:
      return recipient.status.charAt(0).toUpperCase() + recipient.status.slice(1);
  }
}

function deliveryStatusPillVariant(recipient: CommunicationDeliveryRecipient): string {
  switch (recipient.providerStatus) {
    case "bounced":
    case "complained":
    case "rejected":
    case "failed":
      return "failed";
    case "deferred":
      return "queued";
    default:
      return recipient.status;
  }
}

function deliveryChannelLabel(channel: CommunicationDeliveryRecipient["channel"]): string {
  return channel === "email" ? "Email" : "SMS";
}

function DeliveryStatsSummary({ summary }: { readonly summary: CommunicationDeliverySummary }) {
  return (
    <>
      <p>
        <strong>Delivery details</strong>
      </p>
      <p>
        Delivery: {summary.state} · {String(summary.total.sent)} sent ·{" "}
        {String(summary.total.failed)} failed ·{" "}
        {String(summary.total.queued + summary.total.processing)} remaining
      </p>
      {summary.provider.total > 0 ? (
        <>
          <p>
            Provider: {String(summary.provider.accepted)} accepted ·{" "}
            {String(summary.provider.delivered)} delivered · {String(summary.provider.deferred)}{" "}
            deferred · {String(summary.provider.bounced)} bounced
          </p>
          <p>
            Provider: {String(summary.provider.failed)} failed · {String(summary.provider.rejected)}{" "}
            rejected · {String(summary.provider.complained)} complained
          </p>
        </>
      ) : null}
      {summary.failures.length > 0 && (summary.issues?.length ?? 0) === 0 ? (
        <ul>
          {summary.failures.map((failure, index) => (
            <li key={`${failure.maskedDestination}:${String(index)}`}>
              {failure.maskedDestination}: {failure.category}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function MessageSnapshotPreview({
  branding,
  defaultOpen,
  events,
  message,
  sampleRecipientName,
  timezone,
  venues,
}: {
  readonly branding?: OrganizationBranding | null | undefined;
  readonly defaultOpen: boolean;
  readonly events?: readonly OrganizationEvent[] | undefined;
  readonly message: CommunicationMessage;
  readonly sampleRecipientName: string;
  readonly timezone?: string | null | undefined;
  readonly venues?: readonly OrganizationVenue[] | undefined;
}) {
  const [nowMs] = useState(() => Date.now());
  const linkedEventId =
    message.eventPromotion?.eventId ??
    message.audience.eventId ??
    message.audience.excludeTicketBuyersForEventId ??
    null;
  const selectedEvent = linkedEventId
    ? (events?.find((e) => e.id === linkedEventId) ?? null)
    : null;

  const previewValues = communicationPreviewValues(
    selectedEvent,
    timezone ?? null,
    branding,
    sampleRecipientName,
    events ? { audience: message.audience, events, nowMs, venues } : undefined,
  );

  const populatedSubject =
    message.channel !== "SMS" && message.subject
      ? populateCommunicationPreview(message.subject, previewValues)
      : null;

  const renderedContent = renderCommunicationMarkdownPreview(
    message.contentMarkdown,
    previewValues,
    {
      branding,
      channel: message.channel,
    },
  );

  return (
    <details className="communication-delivery-preview" open={defaultOpen}>
      <summary>Message snapshot</summary>
      <div className="communication-delivery-preview__content">
        {populatedSubject ? (
          <p className="communication-delivery-preview__subject">
            <strong>Subject:</strong> {populatedSubject}
          </p>
        ) : null}
        <p className="field-help communication-delivery-preview__help">
          Preview snapshot based on {sampleRecipientName}.
        </p>
        {message.contentMarkdown.trim().length > 0 ? (
          <div
            aria-label="Message preview snapshot"
            className="communication-composer__preview preview-body"
            dangerouslySetInnerHTML={{
              __html: renderedContent,
            }}
          />
        ) : (
          <p className="field-help">No message content.</p>
        )}
      </div>
    </details>
  );
}

function DeliveryRecipientsDetails({
  defaultOpen,
  loadingRecipients,
  nextCursor,
  onNextPage,
  onPreviousPage,
  pageNumber,
  recipients,
  totalCount,
}: {
  readonly defaultOpen: boolean;
  readonly loadingRecipients: boolean;
  readonly nextCursor: string | null;
  readonly onNextPage: () => void;
  readonly onPreviousPage: () => void;
  readonly pageNumber: number;
  readonly recipients: readonly CommunicationDeliveryRecipient[];
  readonly totalCount: number;
}) {
  if (recipients.length === 0) return null;

  return (
    <details className="communication-delivery-recipients" open={defaultOpen}>
      <summary>Recipients ({String(totalCount)})</summary>
      <ul className="communication-delivery-recipients__list">
        {recipients.map((recipient, index) => (
          <li
            className="communication-delivery-recipients__item"
            key={recipient.recipientName + ":" + recipient.channel + ":" + String(index)}
          >
            <div>
              <strong>{recipient.recipientName}</strong>
              <p>{deliveryChannelLabel(recipient.channel)}</p>
            </div>
            <span
              className={
                recipient.providerStatus === "delivered"
                  ? undefined
                  : `status-pill status-pill--${deliveryStatusPillVariant(recipient)}`
              }
            >
              {deliveryStatusLabel(recipient)}
            </span>
          </li>
        ))}
      </ul>
      {nextCursor || pageNumber > 1 ? (
        <CommunicationPagination
          disabled={loadingRecipients}
          hasNextPage={Boolean(nextCursor)}
          hasPreviousPage={pageNumber > 1}
          label="Delivery recipients pagination"
          onNextPage={onNextPage}
          onPreviousPage={onPreviousPage}
          pageNumber={pageNumber}
        />
      ) : null}
    </details>
  );
}

interface CommunicationDeliveryDetailsProps {
  readonly branding?: OrganizationBranding | null | undefined;
  readonly busy: boolean;
  readonly events?: readonly OrganizationEvent[] | undefined;
  readonly message: CommunicationMessage;
  readonly onResolveDeliveryEmail?:
    | ((
        deliveryId: string,
        input: CommunicationResolveDeliveryEmailRequest,
      ) => Promise<CommunicationResolveDeliveryEmailResponse>)
    | undefined;
  readonly onRetry: () => Promise<void>;
  readonly onReviewIssues?: (() => Promise<void>) | undefined;
  readonly summary: CommunicationDeliverySummary;
  readonly timezone?: string | null | undefined;
  readonly venues?: readonly OrganizationVenue[] | undefined;
}

interface RecipientPaginationState {
  readonly currentCursor: string | null;
  readonly cursorStack: readonly (string | null)[];
  readonly messageId: string;
  readonly pageNumber: number;
}

function initialPagination(messageId: string): RecipientPaginationState {
  return { currentCursor: null, cursorStack: [], messageId, pageNumber: 1 };
}

function useDeliveryRecipientsPagination(
  messageId: string,
  fallbackRecipients: readonly CommunicationDeliveryRecipient[],
) {
  const [pagination, setPagination] = useState<RecipientPaginationState>(() =>
    initialPagination(messageId),
  );
  const { currentCursor, cursorStack, pageNumber } =
    pagination.messageId === messageId ? pagination : initialPagination(messageId);

  const recipientsQuery = useQuery({
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      getOrganizationCommunicationRecipients(
        messageId,
        currentCursor ? { cursor: currentCursor, limit: 100 } : { limit: 100 },
        signal,
      ),
    queryKey: queryKeys.organization.communicationRecipients(messageId, currentCursor),
  });

  const recipients: readonly CommunicationDeliveryRecipient[] =
    recipientsQuery.data?.recipients ?? fallbackRecipients.slice(0, 100);
  const nextCursor = recipientsQuery.isError ? null : (recipientsQuery.data?.nextCursor ?? null);
  const loadingRecipients = recipientsQuery.isFetching;

  function handleNextPage() {
    if (!nextCursor || loadingRecipients) return;
    setPagination({
      currentCursor: nextCursor,
      cursorStack: [...cursorStack, currentCursor],
      messageId,
      pageNumber: pageNumber + 1,
    });
  }

  function handlePreviousPage() {
    if (pageNumber <= 1 || loadingRecipients) return;
    const prevCursor = cursorStack[cursorStack.length - 1] ?? null;
    setPagination({
      currentCursor: prevCursor,
      cursorStack: cursorStack.slice(0, -1),
      messageId,
      pageNumber: pageNumber - 1,
    });
  }

  return {
    handleNextPage,
    handlePreviousPage,
    loadingRecipients,
    nextCursor,
    pageNumber,
    recipients,
  };
}

export function CommunicationDeliveryDetails({
  branding,
  busy,
  events,
  message,
  onResolveDeliveryEmail,
  onRetry,
  onReviewIssues,
  summary,
  timezone,
  venues,
}: CommunicationDeliveryDetailsProps) {
  const {
    handleNextPage,
    handlePreviousPage,
    loadingRecipients,
    nextCursor,
    pageNumber,
    recipients,
  } = useDeliveryRecipientsPagination(message.id, summary.recipients);

  const messageLabel = message.subject || `${message.channel} message`;
  const totalCount = summary.total.total > 0 ? summary.total.total : recipients.length;
  const sampleRecipientName =
    recipients[0]?.recipientName ??
    summary.recipients[0]?.recipientName ??
    SAMPLE_COMMUNICATION_RECIPIENT_NAME;

  const issues = summary.issues ?? [];
  const unresolvedIssueCount = summary.unresolvedIssueCount ?? 0;
  const hasUnresolvedIssues = unresolvedIssueCount > 0;

  return (
    <div
      aria-label={`Delivery details for ${messageLabel}`}
      aria-live="polite"
      className="communication-delivery-details notice notice--info"
      role="region"
    >
      <DeliveryStatsSummary summary={summary} />
      <DeliveryIssuesSection
        busy={busy}
        hasMoreIssues={summary.hasMoreIssues ?? false}
        issues={issues}
        issuesReviewedAt={summary.issuesReviewedAt ?? null}
        onResolveDeliveryEmail={onResolveDeliveryEmail}
        onReviewIssues={onReviewIssues}
        timezone={timezone}
        unresolvedIssueCount={unresolvedIssueCount}
      />
      {summary.total.failed > 0 ? (
        <div className="communication-delivery-actions">
          <button
            className="button button--secondary button--sm"
            disabled={busy}
            onClick={() => void onRetry()}
            type="button"
          >
            Retry failed deliveries
          </button>
        </div>
      ) : null}
      <MessageSnapshotPreview
        branding={branding}
        defaultOpen={!hasUnresolvedIssues}
        events={events}
        message={message}
        sampleRecipientName={sampleRecipientName}
        timezone={timezone}
        venues={venues}
      />
      <DeliveryRecipientsDetails
        defaultOpen={!hasUnresolvedIssues}
        loadingRecipients={loadingRecipients}
        nextCursor={nextCursor}
        onNextPage={handleNextPage}
        onPreviousPage={handlePreviousPage}
        pageNumber={pageNumber}
        recipients={recipients}
        totalCount={totalCount}
      />
    </div>
  );
}
