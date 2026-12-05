import type {
  CommunicationAudienceRequest,
  CommunicationChannel,
  CommunicationMessage,
  CommunicationTemplate,
  ContactList,
  OrganizationEvent,
  OrganizationBranding,
  OrganizationRosterConfiguration,
  OrganizationVenue,
} from "@choir/contracts";
import {
  getRsvpClosedCommunicationWarning,
  hasEventDependentCommunicationPlaceholders,
  templateMatchesCommunicationContext,
  visibleCommunicationPlaceholders,
  type CommunicationContextIssue,
  type CommunicationPlaceholderDefinition,
  type RsvpClosedCommunicationWarning,
} from "@choir/domain";
import { useConfirmation } from "@choir/ui";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  SAMPLE_COMMUNICATION_RECIPIENT_NAME,
  communicationPreviewValues,
  populateCommunicationPreview,
  renderCommunicationMarkdownPreview,
} from "../../communicationMarkdown";
import { RecipientContextPanel } from "./RecipientContextPanel";
import type { CommunicationAudienceTarget, CommunicationReachState } from "./types";
import { eventLabel } from "./utils";

interface MessageComposerProps {
  readonly allEvents?: readonly OrganizationEvent[] | undefined;
  readonly audience: CommunicationAudienceRequest;
  readonly audienceOptions: readonly CommunicationAudienceTarget[];
  readonly busy: boolean;
  readonly channel: CommunicationChannel;
  readonly contactLists: readonly ContactList[];
  readonly contentMarkdown: string;
  readonly contextIssues: readonly CommunicationContextIssue[];
  readonly eventPromotion: CommunicationMessage["eventPromotion"];
  readonly events: readonly OrganizationEvent[];
  readonly idPrefix?: string | undefined;
  readonly onChannelChange: (channel: CommunicationChannel) => void;
  readonly onContentChange: (value: string) => void;
  readonly onOpenReview: () => void;
  readonly onOpenSaveTemplate: () => void;
  readonly onOpenTestEmail?: (() => void) | undefined;
  readonly onSendTestEmail?: ((email: string) => Promise<void>) | undefined;
  readonly testEmailError?: string | null | undefined;
  readonly onRemoveConflictingPlaceholder: (tag: string) => void;
  readonly onSaveDraft: () => void;
  readonly onSubjectChange: (value: string) => void;
  readonly onToggleRecipientsExpanded: (expanded: boolean) => void;
  readonly onUpdateAudience: (
    updater: (current: CommunicationAudienceRequest) => CommunicationAudienceRequest,
  ) => void;
  readonly reachState: CommunicationReachState;
  readonly recipientsExpanded: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly selectedEvent: OrganizationEvent | null;
  readonly subject: string;
  readonly timezone: string | null;
  readonly branding?: OrganizationBranding | null;
  readonly nowMs?: number | undefined;
  readonly templates: readonly CommunicationTemplate[];
  readonly venues?: readonly OrganizationVenue[] | undefined;
}

function handlePlaceholderKeyDown(event: KeyboardEvent<HTMLDetailsElement>): void {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.currentTarget.open = false;
  event.currentTarget.querySelector("summary")?.focus();
}

function replaceSelection(
  textarea: HTMLTextAreaElement,
  value: string,
  start: number,
  end: number,
  replacement: string,
  onChange: (next: string) => void,
): void {
  const next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
  onChange(next);
  requestAnimationFrame(() => {
    textarea.focus();
    const cursor = start + replacement.length;
    textarea.setSelectionRange(cursor, cursor);
  });
}

function insertAtSelection(
  textarea: HTMLTextAreaElement,
  value: string,
  replacement: string,
  onChange: (next: string) => void,
): void {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = value.slice(start, end);
  replaceSelection(
    textarea,
    value,
    start,
    end,
    replacement.replace("$SELECTION", selected || "text"),
    onChange,
  );
}

function insertListItemAtSelection(
  textarea: HTMLTextAreaElement,
  value: string,
  onChange: (next: string) => void,
): void {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = value.slice(start, end);
  const currentLineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const currentLinePrefix = value.slice(currentLineStart, start);
  const lineBreak = currentLinePrefix.trim().length > 0 ? "\n" : "";
  replaceSelection(textarea, value, start, end, `${lineBreak}- ${selected || "text"}`, onChange);
}

function communicationSendDisabled({
  busy,
  channel,
  contentMarkdown,
  contextIssues,
  reachState,
  subject,
}: {
  readonly busy: boolean;
  readonly channel: CommunicationChannel;
  readonly contentMarkdown: string;
  readonly contextIssues: readonly CommunicationContextIssue[];
  readonly reachState: CommunicationReachState;
  readonly subject: string;
}): boolean {
  const hasSubjectError = channel !== "SMS" && subject.trim().length === 0;
  const hasBodyError = contentMarkdown.trim().length === 0;
  const hasReachError = reachState.loading || !reachState.data || reachState.data.total === 0;
  const hasTicketServiceOverflow = (reachState.data?.ticketBuyerPurchasesOverLimit ?? 0) > 0;
  const hasAudienceOverflow = reachState.data?.audienceOverLimit ?? false;
  return (
    busy ||
    hasSubjectError ||
    hasBodyError ||
    hasReachError ||
    hasTicketServiceOverflow ||
    hasAudienceOverflow ||
    contextIssues.length > 0
  );
}

function PlaceholderButton({
  onInsert,
  placeholder,
}: {
  readonly onInsert: (placeholder: CommunicationPlaceholderDefinition) => void;
  readonly placeholder: CommunicationPlaceholderDefinition;
}) {
  return (
    <button
      className="communication-placeholder"
      onClick={() => {
        onInsert(placeholder);
      }}
      title={placeholder.description}
      type="button"
    >
      <code>{placeholder.tag}</code>
      <span>{placeholder.label}</span>
    </button>
  );
}

function ConflictBanner({
  contextIssues,
  onRemoveConflictingPlaceholder,
  onToggleRecipientsExpanded,
}: {
  readonly contextIssues: readonly CommunicationContextIssue[];
  readonly onRemoveConflictingPlaceholder: (tag: string) => void;
  readonly onToggleRecipientsExpanded: (expanded: boolean) => void;
}) {
  if (contextIssues.length === 0) return null;

  return (
    <aside
      aria-label="Message personalization conflict"
      className="notice notice--error communication-conflict-banner"
      role="alert"
    >
      <div className="communication-conflict-banner__header">
        <strong>This message needs an update</strong>
      </div>
      <ul className="communication-conflict-banner__list">
        {contextIssues.map((issue) => (
          <li key={`${issue.code}:${issue.placeholder ?? "audience"}`}>
            <span>{issue.message}</span>
            <div className="conflict-actions">
              {issue.placeholder ? (
                <button
                  className="button button--secondary button--sm"
                  onClick={() => {
                    onRemoveConflictingPlaceholder(issue.placeholder ?? "");
                  }}
                  type="button"
                >
                  Remove {issue.placeholder}
                </button>
              ) : null}
              <button
                className="button button--secondary button--sm"
                onClick={() => {
                  onToggleRecipientsExpanded(true);
                }}
                type="button"
              >
                Edit recipients
              </button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function RsvpClosedWarningBanner({
  onRemovePlaceholder,
  warning,
}: {
  readonly onRemovePlaceholder: (tag: string) => void;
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
      </div>
    </aside>
  );
}

function PersonalizeSection({
  audience,
  events,
  needsEvent,
  onInsert,
  onUpdateAudience,
  placeholderGroups,
  selectedEvent,
  timezone,
  idPrefix,
}: {
  readonly audience: CommunicationAudienceRequest;
  readonly events: readonly OrganizationEvent[];
  readonly needsEvent: boolean;
  readonly onInsert: (tag: string) => void;
  readonly onUpdateAudience: (
    updater: (current: CommunicationAudienceRequest) => CommunicationAudienceRequest,
  ) => void;
  readonly placeholderGroups: readonly (readonly [
    CommunicationPlaceholderDefinition["category"],
    CommunicationPlaceholderDefinition[],
  ])[];
  readonly selectedEvent: OrganizationEvent | null;
  readonly timezone?: string | null | undefined;
  readonly idPrefix: string;
}) {
  return (
    <section aria-label="Personalize message" className="communication-personalize-section">
      <div className="communication-personalize-section__header">
        <h4>Personalize</h4>
        <p className="field-help">Click a placeholder to insert it at your cursor.</p>
      </div>
      <div className="communication-personalize-section__grid">
        {placeholderGroups.map(([category, group]) => (
          <div className="personalize-group" key={category}>
            <span className="personalize-group__title">{category}</span>
            <div className="personalize-group__buttons">
              {group.map((placeholder) => (
                <PlaceholderButton
                  key={placeholder.tag}
                  onInsert={() => {
                    onInsert(`${placeholder.tag} `);
                  }}
                  placeholder={placeholder}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      {needsEvent ? (
        <div className="communication-placeholders__event-help">
          <p className="field-help">
            Choose an event to use event-specific personalization such as RSVP links, event dates,
            and practice links.
          </p>
          {events.length > 0 ? (
            <div className="communication-event-picker-row">
              <label className="sr-only" htmlFor={`${idPrefix}-personalize-event-select`}>
                Choose event
              </label>
              <select
                id={`${idPrefix}-personalize-event-select`}
                onChange={(event) => {
                  const eventId = event.target.value || null;
                  onUpdateAudience((current) => ({
                    ...current,
                    eventId,
                    rsvp: eventId ? current.rsvp : "All",
                  }));
                }}
                value={audience.eventId ?? ""}
              >
                <option value="">Choose an event…</option>
                {events.map((event) => (
                  <option key={event.id} value={event.id}>
                    {eventLabel(event, timezone)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="field-help">
              No events scheduled yet. Create an event in Events first to enable event placeholders.
            </p>
          )}
        </div>
      ) : selectedEvent ? (
        <div className="communication-placeholders__event-active">
          <span className="field-help">
            Personalizing for: <strong>{selectedEvent.title}</strong>
          </span>
          <button
            className="text-button"
            onClick={() => {
              onUpdateAudience((current) => ({
                ...current,
                eventId: null,
                rsvp: "All",
              }));
            }}
            type="button"
          >
            Clear event
          </button>
        </div>
      ) : null}
    </section>
  );
}

function getStoredTestEmail(): string {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      return window.localStorage.getItem("communication_test_recipient_email") ?? "";
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return "";
}

function setStoredTestEmail(email: string): void {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      window.localStorage.setItem("communication_test_recipient_email", email);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function ComposerTestPanel({
  busy,
  error,
  idPrefix,
  onClose,
  onSend,
}: {
  readonly busy: boolean;
  readonly error?: string | null | undefined;
  readonly idPrefix: string;
  readonly onClose: () => void;
  readonly onSend: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = useState(() => getStoredTestEmail());
  const [validationError, setValidationError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel && typeof panel.scrollIntoView === "function") {
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, []);

  async function handleSend(): Promise<void> {
    const trimmed = email.trim();
    if (!trimmed) {
      setValidationError("Enter a test recipient email.");
      return;
    }
    if (!trimmed.includes("@") || !trimmed.includes(".")) {
      setValidationError("Enter a valid email address.");
      return;
    }
    setValidationError(null);
    setStoredTestEmail(trimmed);
    try {
      await onSend(trimmed);
      onClose();
    } catch {
      // Keep panel open so user can retry or correct inputs
    }
  }

  return (
    <div
      aria-label="Send test email"
      className="communication-test-panel"
      ref={panelRef}
      role="region"
    >
      <div className="communication-test-panel__header">
        <h5 className="communication-test-panel__title">Send test email</h5>
        <p className="communication-test-panel__description">
          Send a test version of this message using the current draft and sample recipient values.
        </p>
      </div>

      {validationError || error ? (
        <p className="notice notice--error" role="alert">
          {validationError ?? error}
        </p>
      ) : null}

      <div className="communication-test-panel__controls">
        <div className="field">
          <label htmlFor={`${idPrefix}-test-email`}>Test recipient email</label>
          <div className="communication-test-panel__input-row">
            <input
              autoFocus
              className="input"
              disabled={busy}
              id={`${idPrefix}-test-email`}
              maxLength={320}
              onChange={(e) => {
                setEmail(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSend();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onClose();
                }
              }}
              placeholder="you@example.test"
              required
              type="email"
              value={email}
            />
            <button
              className="button button--primary button--control-height"
              disabled={busy || !email.trim()}
              onClick={() => {
                void handleSend();
              }}
              type="button"
            >
              {busy ? "Sending…" : "Send test email"}
            </button>
            <button
              className="button button--secondary button--control-height"
              disabled={busy}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
          </div>
          <p className="field-help">
            The test email will resolve sample recipient and event data matching the live preview.
          </p>
        </div>
      </div>
    </div>
  );
}

function ComposerActionBar({
  busy,
  channel,
  contentMarkdown,
  isSendDisabled,
  isTestOpen,
  onOpenReview,
  onOpenSaveTemplate,
  onOpenTestEmail,
  onSaveDraft,
  onToggleTest,
}: {
  readonly busy: boolean;
  readonly channel: CommunicationChannel;
  readonly contentMarkdown: string;
  readonly isSendDisabled: boolean;
  readonly isTestOpen: boolean;
  readonly onOpenReview: () => void;
  readonly onOpenSaveTemplate: () => void;
  readonly onOpenTestEmail?: (() => void) | undefined;
  readonly onSaveDraft: () => void;
  readonly onToggleTest?: (() => void) | undefined;
}) {
  const isTemplateDisabled = busy || contentMarkdown.trim().length === 0;
  const isTestDisabled = busy || contentMarkdown.trim().length === 0;

  return (
    <div className="communication-composer-action-bar">
      <div className="action-bar-secondary">
        <button
          className="button button--secondary"
          disabled={busy}
          onClick={onSaveDraft}
          type="button"
        >
          {busy ? "Saving…" : "Save draft"}
        </button>
        <button
          className="button button--secondary"
          disabled={isTemplateDisabled}
          onClick={onOpenSaveTemplate}
          title={
            contentMarkdown.trim().length === 0
              ? "Enter message body to save as template"
              : undefined
          }
          type="button"
        >
          Save as template
        </button>
        {channel !== "SMS" ? (
          <button
            aria-expanded={onToggleTest ? isTestOpen : undefined}
            className="button button--secondary"
            disabled={isTestDisabled}
            onClick={() => {
              if (onToggleTest) {
                onToggleTest();
              } else if (onOpenTestEmail) {
                onOpenTestEmail();
              }
            }}
            title={
              contentMarkdown.trim().length === 0 ? "Enter message body to send a test" : undefined
            }
            type="button"
          >
            {onToggleTest && isTestOpen ? "Close test" : "Send test"}
          </button>
        ) : null}
      </div>
      <div className="action-bar-primary">
        <button
          className="button button--primary"
          disabled={isSendDisabled}
          onClick={onOpenReview}
          type="button"
        >
          Review &amp; send
        </button>
      </div>
    </div>
  );
}

export function MessageComposer({
  allEvents,
  audience,
  audienceOptions,
  busy,
  channel,
  contactLists,
  contentMarkdown,
  contextIssues,
  eventPromotion,
  events,
  idPrefix = "communication",
  onChannelChange,
  onContentChange,
  onOpenReview,
  onOpenSaveTemplate,
  onOpenTestEmail,
  onSendTestEmail,
  testEmailError,
  onRemoveConflictingPlaceholder,
  onSaveDraft,
  onSubjectChange,
  onToggleRecipientsExpanded,
  onUpdateAudience,
  reachState,
  recipientsExpanded,
  rosterConfiguration,
  selectedEvent,
  timezone,
  branding,
  nowMs: nowMsProp,
  subject,
  templates,
  venues,
}: MessageComposerProps) {
  const [isTestOpen, setIsTestOpen] = useState(false);
  const [previewSize, setPreviewSize] = useState<"desktop" | "mobile">("desktop");
  const placeholderPickerRef = useRef<HTMLDetailsElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [fallbackNowMs] = useState(() => Date.now());
  const nowMs = nowMsProp ?? fallbackNowMs;
  const { confirm, confirmationDialog } = useConfirmation();

  // Filter templates compatible with current recipients and channel
  const availableTemplates = templates.filter(
    (template) =>
      !template.isSystem &&
      templateMatchesCommunicationContext(template, audience, channel, eventPromotion?.eventId),
  );

  const previewValues = communicationPreviewValues(selectedEvent, timezone, branding, undefined, {
    audience,
    events: allEvents ?? events,
    nowMs,
    venues,
  });
  const placeholders = visibleCommunicationPlaceholders(
    audience,
    channel,
    "standard",
    contentMarkdown,
    eventPromotion?.eventId,
  );

  const placeholderGroups = Array.from(
    placeholders.reduce((groups, placeholder) => {
      const group = groups.get(placeholder.category) ?? [];
      group.push(placeholder);
      groups.set(placeholder.category, group);
      return groups;
    }, new Map<CommunicationPlaceholderDefinition["category"], CommunicationPlaceholderDefinition[]>()),
  );

  const needsEvent =
    !audience.eventId &&
    !eventPromotion?.eventId &&
    hasEventDependentCommunicationPlaceholders(audience, channel, "standard");

  function insert(replacement: string) {
    if (!textareaRef.current) return;
    insertAtSelection(textareaRef.current, contentMarkdown, replacement, onContentChange);
  }

  function insertPlaceholder(tag: string): void {
    insert(tag);
    if (placeholderPickerRef.current) placeholderPickerRef.current.open = false;
  }

  function insertListItem() {
    if (!textareaRef.current) return;
    insertListItemAtSelection(textareaRef.current, contentMarkdown, onContentChange);
  }

  async function handleTemplateSelect(templateId: string) {
    if (!templateId) {
      setSelectedTemplateId("");
      return;
    }
    const template = templates.find((t) => t.id === templateId);
    if (!template) return;

    if (contentMarkdown.trim().length > 0 || subject.trim().length > 0) {
      const ok = await confirm({
        confirmLabel: "Apply template",
        description: "Applying this template will replace the current subject and message content.",
        title: "Replace message content?",
      });
      if (!ok) return;
    }

    setSelectedTemplateId(templateId);
    onSubjectChange(template.subject);
    onContentChange(template.contentMarkdown);
    onChannelChange(template.channel);
  }

  const rsvpClosedWarning = getRsvpClosedCommunicationWarning({
    contentMarkdown,
    contextIssues,
    selectedEvent,
    subject,
  });

  // Can the user send or open review?
  const isSendDisabled = communicationSendDisabled({
    busy,
    channel,
    contentMarkdown,
    contextIssues,
    reachState,
    subject,
  });

  return (
    <div className="communication-workspace">
      {/* 1. Recipients Context Card */}
      <RecipientContextPanel
        audience={audience}
        audienceOptions={audienceOptions}
        channel={channel}
        contactLists={contactLists}
        events={events}
        eventPromotion={eventPromotion}
        expanded={recipientsExpanded}
        idPrefix={idPrefix}
        nowMs={nowMs}
        onChannelChange={onChannelChange}
        onToggleExpanded={onToggleRecipientsExpanded}
        onUpdateAudience={onUpdateAudience}
        reachState={reachState}
        rosterConfiguration={rosterConfiguration}
        selectedEvent={selectedEvent}
        timezone={timezone}
      />

      {/* 2. Context Conflict Banner */}
      <ConflictBanner
        contextIssues={contextIssues}
        onRemoveConflictingPlaceholder={onRemoveConflictingPlaceholder}
        onToggleRecipientsExpanded={onToggleRecipientsExpanded}
      />
      <RsvpClosedWarningBanner
        onRemovePlaceholder={onRemoveConflictingPlaceholder}
        warning={rsvpClosedWarning}
      />

      <div className="communication-composer-two-column">
        <div className="communication-composer-editor-col">
          {/* 3. Optional Template Selector */}
          <div className="communication-composer-template-bar">
            <div className="field">
              <label htmlFor={`${idPrefix}-template-select`}>Template</label>
              <select
                id={`${idPrefix}-template-select`}
                onChange={(e) => void handleTemplateSelect(e.target.value)}
                value={selectedTemplateId}
              >
                <option value="">No template</option>
                {availableTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.title} ({template.channel})
                  </option>
                ))}
              </select>
              {availableTemplates.length === 0 ? (
                <p className="field-help">
                  No custom templates match these recipients and delivery channel.
                </p>
              ) : null}
            </div>
          </div>

          {/* 4. Subject Field (for Email and Both) */}
          {channel !== "SMS" ? (
            <div className="field">
              <label htmlFor={`${idPrefix}-subject`}>Subject</label>
              <input
                id={`${idPrefix}-subject`}
                maxLength={300}
                onChange={(e) => {
                  onSubjectChange(e.target.value);
                }}
                placeholder="Subject line…"
                required
                value={subject}
              />
            </div>
          ) : null}

          <div className="field">
            <label htmlFor={`${idPrefix}-body-textarea`}>Message</label>
            <div aria-label="Formatting tools" className="communication-composer__toolbar">
              <button
                onClick={() => {
                  insert("**$SELECTION**");
                }}
                title="Bold"
                type="button"
              >
                <strong>B</strong>
              </button>
              <button
                onClick={() => {
                  insert("*$SELECTION*");
                }}
                title="Italic"
                type="button"
              >
                <em>I</em>
              </button>
              <button
                onClick={() => {
                  insert("[$SELECTION](https://)");
                }}
                title="Link"
                type="button"
              >
                Link
              </button>
              <button
                onClick={() => {
                  insertListItem();
                }}
                title="Bulleted list"
                type="button"
              >
                List
              </button>
              <button
                onClick={() => {
                  insert("## $SELECTION");
                }}
                title="Heading"
                type="button"
              >
                H
              </button>
              <details
                className="communication-insert-placeholder"
                onKeyDown={handlePlaceholderKeyDown}
                ref={placeholderPickerRef}
              >
                <summary>Insert placeholder</summary>
                <div className="communication-insert-placeholder__panel">
                  <PersonalizeSection
                    audience={audience}
                    events={events}
                    idPrefix={idPrefix}
                    needsEvent={needsEvent}
                    onInsert={insertPlaceholder}
                    onUpdateAudience={onUpdateAudience}
                    placeholderGroups={placeholderGroups}
                    selectedEvent={selectedEvent}
                    timezone={timezone}
                  />
                </div>
              </details>
            </div>
            <textarea
              aria-label="Message body"
              className="communication-composer__textarea"
              id={`${idPrefix}-body-textarea`}
              maxLength={100_000}
              onChange={(e) => {
                onContentChange(e.target.value);
              }}
              placeholder="Write your message here… Markdown formatting is supported."
              ref={textareaRef}
              required
              rows={12}
              value={contentMarkdown}
            />
            <p className="field-help">
              Markdown formatting is supported. Use the live preview to verify how it will look.
            </p>
          </div>
        </div>

        {/* Right Column: Live Formatted Preview */}
        <div className="communication-composer-preview-col">
          <div className="preview-card">
            <div className="preview-card__header">
              <h3>Message preview</h3>
              <div aria-label="Preview size" className="communication-preview-sizes" role="group">
                {(["desktop", "mobile"] as const).map((size) => (
                  <button
                    aria-pressed={previewSize === size}
                    className="button button--secondary button--control-height"
                    key={size}
                    onClick={() => {
                      setPreviewSize(size);
                    }}
                    type="button"
                  >
                    {size === "desktop" ? "Desktop" : "Mobile"}
                  </button>
                ))}
              </div>
            </div>
            <p className="field-help preview-sample-recipient">
              Sample recipient: {SAMPLE_COMMUNICATION_RECIPIENT_NAME}
            </p>
            <div className="communication-preview-canvas" data-preview-size={previewSize}>
              {subject && channel !== "SMS" ? (
                <div className="preview-subject">
                  <strong>Subject:</strong> {populateCommunicationPreview(subject, previewValues)}
                </div>
              ) : null}
              <div
                aria-label="Live formatted message preview"
                className="communication-composer__preview preview-body"
                dangerouslySetInnerHTML={{
                  __html: renderCommunicationMarkdownPreview(contentMarkdown, previewValues, {
                    branding,
                    channel,
                  }),
                }}
              />
            </div>
            <p className="field-help preview-footer-note">
              Preview uses a sample recipient. Event values come from the selected event.
            </p>
          </div>
        </div>
      </div>

      {/* 6. Persistent Composer Footer (inline test panel + action bar) */}
      <div className="communication-composer-footer">
        {isTestOpen && onSendTestEmail ? (
          <ComposerTestPanel
            busy={busy}
            error={testEmailError}
            idPrefix={idPrefix}
            onClose={() => {
              setIsTestOpen(false);
            }}
            onSend={async (email) => {
              await onSendTestEmail(email);
            }}
          />
        ) : null}
        <ComposerActionBar
          busy={busy}
          channel={channel}
          contentMarkdown={contentMarkdown}
          isSendDisabled={isSendDisabled}
          isTestOpen={isTestOpen}
          onOpenReview={onOpenReview}
          onOpenSaveTemplate={onOpenSaveTemplate}
          onOpenTestEmail={onOpenTestEmail}
          onSaveDraft={onSaveDraft}
          onToggleTest={
            onSendTestEmail
              ? () => {
                  setIsTestOpen((open) => !open);
                }
              : undefined
          }
        />
      </div>
      {confirmationDialog}
    </div>
  );
}
