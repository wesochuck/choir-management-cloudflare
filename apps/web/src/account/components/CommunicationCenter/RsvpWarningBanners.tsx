import type {
  RsvpClosedCommunicationWarning,
  RsvpIneligibleRecipientsWarning,
} from "@choir/domain";

const INLINE_RECIPIENT_LIMIT = 8;

export function RsvpClosedWarningBanner({
  onRemovePlaceholder,
  warning,
}: {
  readonly onRemovePlaceholder?: ((tag: string) => void) | undefined;
  readonly warning: RsvpClosedCommunicationWarning | null;
}) {
  if (!warning) return null;

  return (
    <aside
      aria-label="Closed RSVP link warning"
      className="notice notice--warning communication-conflict-banner"
      role="status"
    >
      <div className="communication-conflict-banner__header">
        <strong>RSVP responses are closed</strong>
      </div>
      <div>
        <span>{warning.message}</span>
        {onRemovePlaceholder ? (
          <div className="conflict-actions">
            {warning.placeholders.map((tag) => (
              <button
                className="button button--secondary button--sm"
                key={tag}
                onClick={() => {
                  onRemovePlaceholder(tag);
                }}
                type="button"
              >
                Remove {tag}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export function RsvpIneligibleRecipientsBanner({
  onRemovePlaceholder,
  onToggleRecipientsExpanded,
  warning,
}: {
  readonly onRemovePlaceholder?: ((tag: string) => void) | undefined;
  readonly onToggleRecipientsExpanded?: ((expanded: boolean) => void) | undefined;
  readonly warning: RsvpIneligibleRecipientsWarning | null;
}) {
  if (!warning) return null;

  const count = warning.missingVoicePartCount;
  const heading =
    count === 1
      ? "1 recipient cannot reply via RSVP"
      : `${String(count)} recipients cannot reply via RSVP`;
  const overflowCount = Math.max(0, count - warning.recipients.length);
  const showAllInline = warning.recipients.length <= INLINE_RECIPIENT_LIMIT;
  const previewRecipients = showAllInline
    ? warning.recipients
    : warning.recipients.slice(0, INLINE_RECIPIENT_LIMIT);

  return (
    <aside
      aria-label="RSVP eligibility warning"
      className="notice notice--warning communication-conflict-banner"
      role="status"
    >
      <div className="communication-conflict-banner__header">
        <strong>{heading}</strong>
      </div>
      <div>
        <p className="m-0">{warning.message}</p>
        {showAllInline ? (
          <ul className="mt-2 mb-0 list-disc pl-5">
            {previewRecipients.map((recipient) => (
              <li key={recipient.profileId}>{recipient.displayName}</li>
            ))}
            {overflowCount > 0 ? <li>…and {String(overflowCount)} more.</li> : null}
          </ul>
        ) : (
          <>
            <p className="mt-2 mb-0">
              Includes: {previewRecipients.map((recipient) => recipient.displayName).join(", ")}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer font-medium">
                Show all {String(count)} affected recipients
              </summary>
              <ul className="mt-2 mb-0 list-disc pl-5">
                {warning.recipients.map((recipient) => (
                  <li key={recipient.profileId}>{recipient.displayName}</li>
                ))}
                {overflowCount > 0 ? <li>…and {String(overflowCount)} more.</li> : null}
              </ul>
            </details>
          </>
        )}
        {onRemovePlaceholder || onToggleRecipientsExpanded ? (
          <div className="conflict-actions">
            {onRemovePlaceholder
              ? warning.placeholders.map((tag) => (
                  <button
                    className="button button--secondary button--sm"
                    key={tag}
                    onClick={() => {
                      onRemovePlaceholder(tag);
                    }}
                    type="button"
                  >
                    Remove {tag}
                  </button>
                ))
              : null}
            {onToggleRecipientsExpanded ? (
              <button
                className="button button--secondary button--sm"
                onClick={() => {
                  onToggleRecipientsExpanded(true);
                }}
                type="button"
              >
                Edit recipients
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
