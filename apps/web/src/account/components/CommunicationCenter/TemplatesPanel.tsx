import { appQueryClient } from "../../../api/queryClient";
import { queryKeys } from "../../../api/queryKeys";
import {
  donationThankYouPlaceholderTags,
  isCheckoutReminderTemplate,
  isDonationThankYouTemplate,
  usesUpcomingPerformancesPlaceholder,
} from "@choir/domain";
import { CheckoutReminderTemplatePreview } from "./CheckoutReminderTemplatePreview";
import { TicketTemplatePlaceholderGuide } from "./TicketTemplatePlaceholderGuide";
import type { CommunicationChannel, CommunicationTemplate } from "@choir/contracts";
import { Dialog, DialogClose, useConfirmation } from "@choir/ui";
import { useCallback, useEffect, useState } from "react";
import {
  deleteOrganizationCommunicationTemplate,
  getOrganizationCommunicationTemplatesPage,
  listOrganizationCommunicationTemplates,
  saveOrganizationCommunicationTemplate,
  updateOrganizationCommunicationTemplate,
} from "../../../api/communications";
import {
  extractCommunicationPlaceholders,
  findCommunicationPlaceholderDefinition,
  isPlaceholderCompatibleWithChannel,
} from "../../communicationPlaceholders";
import { SystemTemplateResetAction } from "../SystemTemplateResetAction";
import { CommunicationPagination } from "./CommunicationPagination";
import { channelFromValue, failureMessage } from "./utils";

type TemplateChannelFilter = CommunicationChannel | "All";
type TemplateTypeFilter = "all" | "custom" | "system";

function getTemplatePlaceholderIssues(
  subject: string,
  content: string,
  channel: CommunicationChannel,
): readonly string[] {
  const fullText = `${subject}\n${content}`;
  const usedTags = extractCommunicationPlaceholders(fullText);
  const issues: string[] = [];
  const eventTags: string[] = [];

  for (const tag of usedTags) {
    const def = findCommunicationPlaceholderDefinition(tag);
    if (!def) continue;

    if (!isPlaceholderCompatibleWithChannel(def, channel)) {
      issues.push(
        `${def.label} (${tag}) is only available for ${def.channels?.join(" or ") ?? "specific"} delivery.`,
      );
    }
    if (def.requiresEvent) {
      eventTags.push(tag);
    }
  }

  if (usesUpcomingPerformancesPlaceholder(subject)) {
    issues.push(
      "Upcoming performances ({{UPCOMING_PERFORMANCES}}) can only be used in the message body, not the subject line.",
    );
  }

  if (eventTags.length > 0) {
    issues.push(
      `Event variables (${[...new Set(eventTags)].join(", ")}) require an associated event and will only resolve during event-related sends or reminders.`,
    );
  }

  return issues;
}
function TemplatePlaceholderGuidance({ issues }: { readonly issues: readonly string[] }) {
  if (issues.length === 0) return null;
  return (
    <aside
      aria-label="Template placeholder guidance"
      className="notice notice--warning"
      role="note"
    >
      <strong>Placeholder guidance</strong>
      <ul>
        {issues.map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </aside>
  );
}

function templateChannelFilterFromValue(value: string): TemplateChannelFilter {
  return value === "Email" || value === "SMS" || value === "Both" ? value : "All";
}

function templateTypeFilterFromValue(value: string): TemplateTypeFilter {
  return value === "custom" || value === "system" ? value : "all";
}

function templateMatchesFilters(
  template: CommunicationTemplate,
  search: string,
  channelFilter: TemplateChannelFilter,
  typeFilter: TemplateTypeFilter,
): boolean {
  const searchMatches =
    search.length === 0 ||
    `${template.title}\n${template.subject}\n${template.contentMarkdown}`
      .toLowerCase()
      .includes(search);
  const channelMatches = channelFilter === "All" || template.channel === channelFilter;
  const typeMatches =
    typeFilter === "all" || (typeFilter === "system" ? template.isSystem : !template.isSystem);
  return searchMatches && channelMatches && typeMatches;
}
function TemplateCard({
  busy,
  onDelete,
  onEdit,
  template,
}: {
  readonly busy: boolean;
  readonly onDelete: (template: CommunicationTemplate) => void;
  readonly onEdit: (template: CommunicationTemplate) => void;
  readonly template: CommunicationTemplate;
}) {
  return (
    <article aria-label={template.title} className="communication-template-card">
      <div className="communication-template-card__header">
        <div>
          <h3>{template.title}</h3>
          <p className="communication-template-card__meta">
            <span>{template.isSystem ? "System" : "Custom"}</span>
            <span> · {template.channel}</span>
            {template.subject ? <span> · Subject: {template.subject}</span> : null}
          </p>
        </div>
        <div className="communication-template-card__actions">
          <button
            className="button button--secondary button--sm"
            onClick={() => {
              onEdit(template);
            }}
            type="button"
          >
            Edit wording
          </button>
          {!template.isSystem ? (
            <button
              className="button button--danger button--sm"
              disabled={busy}
              onClick={() => {
                onDelete(template);
              }}
              type="button"
            >
              Delete
            </button>
          ) : null}
        </div>
      </div>
      <div className="communication-template-card__preview">
        <p>
          {template.contentMarkdown.slice(0, 180)}
          {template.contentMarkdown.length > 180 ? "…" : ""}
        </p>
      </div>
    </article>
  );
}

interface CreateTemplateDialogContentProps {
  readonly busy: boolean;
  readonly newChannel: CommunicationChannel;
  readonly newContent: string;
  readonly newSubject: string;
  readonly newTemplateIssues: readonly string[];
  readonly newTitle: string;
  readonly onChannelChange: (channel: CommunicationChannel) => void;
  readonly onContentChange: (content: string) => void;
  readonly onSubmit: (event: React.SyntheticEvent) => void;
  readonly onSubjectChange: (subject: string) => void;
  readonly onTitleChange: (title: string) => void;
}

function CreateTemplateDialogContent({
  busy,
  newChannel,
  newContent,
  newSubject,
  newTemplateIssues,
  newTitle,
  onChannelChange,
  onContentChange,
  onSubmit,
  onSubjectChange,
  onTitleChange,
}: CreateTemplateDialogContentProps) {
  return (
    <form onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="new-template-title">Template name</label>
        <input
          id="new-template-title"
          maxLength={200}
          onChange={(e) => {
            onTitleChange(e.target.value);
          }}
          placeholder="e.g. Audition Callback Invitation"
          required
          value={newTitle}
        />
      </div>
      <div className="field">
        <label htmlFor="new-template-channel">Delivery channel</label>
        <select
          id="new-template-channel"
          onChange={(e) => {
            onChannelChange(channelFromValue(e.target.value));
          }}
          value={newChannel}
        >
          <option value="Email">Email</option>
          <option value="SMS">SMS</option>
          <option value="Both">Both (Email &amp; SMS)</option>
        </select>
      </div>
      {newChannel !== "SMS" ? (
        <div className="field">
          <label htmlFor="new-template-subject">Subject</label>
          <input
            id="new-template-subject"
            maxLength={300}
            onChange={(e) => {
              onSubjectChange(e.target.value);
            }}
            placeholder="Template subject…"
            required
            value={newSubject}
          />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="new-template-content">Message</label>
        <textarea
          id="new-template-content"
          maxLength={100_000}
          onChange={(e) => {
            onContentChange(e.target.value);
          }}
          placeholder="Template message content with placeholders…"
          required
          rows={8}
          value={newContent}
        />
      </div>
      <TemplatePlaceholderGuidance issues={newTemplateIssues} />
      <div className="dialog__actions">
        <DialogClose asChild>
          <button className="button button--secondary" disabled={busy} type="button">
            Cancel
          </button>
        </DialogClose>
        <button
          className="button button--primary"
          disabled={
            busy ||
            !newTitle.trim() ||
            !newContent.trim() ||
            (newChannel !== "SMS" && !newSubject.trim())
          }
          type="submit"
        >
          {busy ? "Saving…" : "Save template"}
        </button>
      </div>
    </form>
  );
}

interface EditTemplateDialogContentProps {
  readonly busy: boolean;
  readonly editingContent: string;
  readonly editingSubject: string;
  readonly editingTemplate: CommunicationTemplate;
  readonly editingTemplateIssues: readonly string[];
  readonly editingTitle: string;
  readonly onContentChange: (content: string) => void;
  readonly onReset: (template: CommunicationTemplate) => void;
  readonly onSubmit: (event: React.SyntheticEvent) => void;
  readonly onSubjectChange: (subject: string) => void;
  readonly onTitleChange: (title: string) => void;
}

function EditTemplateDialogContent({
  busy,
  editingContent,
  editingSubject,
  editingTemplate,
  editingTemplateIssues,
  editingTitle,
  onContentChange,
  onReset,
  onSubmit,
  onSubjectChange,
  onTitleChange,
}: EditTemplateDialogContentProps) {
  return (
    <form onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="edit-template-title">Template name</label>
        <input
          id="edit-template-title"
          maxLength={200}
          onChange={(e) => {
            onTitleChange(e.target.value);
          }}
          required
          value={editingTitle}
        />
      </div>
      {editingTemplate.channel !== "SMS" ? (
        <div className="field">
          <label htmlFor="edit-template-subject">Subject</label>
          <input
            id="edit-template-subject"
            maxLength={300}
            onChange={(e) => {
              onSubjectChange(e.target.value);
            }}
            required
            value={editingSubject}
          />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="edit-template-content">Message</label>
        <textarea
          id="edit-template-content"
          maxLength={100_000}
          onChange={(e) => {
            onContentChange(e.target.value);
          }}
          required
          rows={8}
          value={editingContent}
        />
      </div>
      {isCheckoutReminderTemplate(editingTemplate.id) ? (
        <CheckoutReminderTemplatePreview
          templateId={editingTemplate.id}
          subject={editingSubject}
          content={editingContent}
        />
      ) : null}
      {isDonationThankYouTemplate(editingTemplate.id) ? (
        <p className="field-help">
          Supported donation thank-you placeholders: {donationThankYouPlaceholderTags.join(", ")}.
          Configure nonprofit tax acknowledgment details (EIN and IRS statement) in{" "}
          <a href="/admin/donations">Donations → Page settings</a>.
        </p>
      ) : null}
      <TicketTemplatePlaceholderGuide
        onInsertPlaceholder={(code) => {
          const separator = editingContent.length > 0 && !/\s$/.test(editingContent) ? " " : "";
          onContentChange(`${editingContent}${separator}${code}`);
        }}
        templateId={editingTemplate.id}
      />
      <TemplatePlaceholderGuidance issues={editingTemplateIssues} />
      <SystemTemplateResetAction disabled={busy} onReset={onReset} template={editingTemplate} />
      <div className="dialog__actions">
        <DialogClose asChild>
          <button className="button button--secondary" disabled={busy} type="button">
            Cancel
          </button>
        </DialogClose>
        <button
          className="button button--primary"
          disabled={
            busy ||
            !editingTitle.trim() ||
            !editingContent.trim() ||
            (editingTemplate.channel !== "SMS" && !editingSubject.trim())
          }
          type="submit"
        >
          {busy ? "Saving…" : "Save template"}
        </button>
      </div>
    </form>
  );
}

export function TemplatesPanel() {
  const [templates, setTemplates] = useState<readonly CommunicationTemplate[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);

  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<TemplateChannelFilter>("All");
  const [typeFilter, setTypeFilter] = useState<TemplateTypeFilter>("all");

  // Create new template dialog state
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newChannel, setNewChannel] = useState<CommunicationChannel>("Email");
  const [newSubject, setNewSubject] = useState("");
  const [newContent, setNewContent] = useState("");

  // Edit existing template dialog state
  const [editingTemplate, setEditingTemplate] = useState<CommunicationTemplate | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [editingSubject, setEditingSubject] = useState("");
  const [editingContent, setEditingContent] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();

  const [linkedTemplateId] = useState(() =>
    new URLSearchParams(window.location.search).get("templateId"),
  );
  useEffect(() => {
    if (!linkedTemplateId) return;
    const controller = new AbortController();
    // The existing bounded template-list endpoint includes the protected system templates.
    // Resolve directly from that list rather than depending on the visible pagination page.
    void listOrganizationCommunicationTemplates(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        const template = items.find((item) => item.id === linkedTemplateId);
        if (!template) {
          setError("This template is unavailable. Choose a template from the list below.");
          return;
        }
        setEditingTemplate(template);
        setEditingTitle(template.title);
        setEditingSubject(template.subject);
        setEditingContent(template.contentMarkdown);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setError(failureMessage(error));
      });
    return () => {
      controller.abort();
    };
  }, [linkedTemplateId]);

  const loadPage = useCallback(async (cursor: string | null, signal?: AbortSignal) => {
    if (cursor !== null) {
      setLoadingTemplates(true);
    }
    try {
      const page = await getOrganizationCommunicationTemplatesPage(
        { cursor, limit: 50 },
        signal,
      ).catch(async () => {
        const list = await listOrganizationCommunicationTemplates(signal);
        return { nextCursor: null, templates: list };
      });
      setTemplates(page.templates);
      setNextCursor(page.nextCursor);
    } catch (err: unknown) {
      if (!signal?.aborted) setError(failureMessage(err));
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!active) return;
      void loadPage(null, controller.signal);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadPage]);

  async function handleNextPage() {
    if (!nextCursor || loadingTemplates) return;
    setCursorStack((prev) => [...prev, currentCursor]);
    setCurrentCursor(nextCursor);
    setPageNumber((p) => p + 1);
    await loadPage(nextCursor);
  }

  async function handlePreviousPage() {
    if (pageNumber <= 1 || loadingTemplates) return;
    const prevCursor = cursorStack[cursorStack.length - 1] ?? null;
    setCursorStack((prev) => prev.slice(0, -1));
    setCurrentCursor(prevCursor);
    setPageNumber((p) => p - 1);
    await loadPage(prevCursor);
  }

  const normalizedSearch = search.trim().toLowerCase();
  const visibleTemplates = templates.filter((template) =>
    templateMatchesFilters(template, normalizedSearch, channelFilter, typeFilter),
  );

  const newTemplateIssues = getTemplatePlaceholderIssues(newSubject, newContent, newChannel);
  const editingTemplateIssues = editingTemplate
    ? getTemplatePlaceholderIssues(editingSubject, editingContent, editingTemplate.channel)
    : [];

  async function handleCreateTemplate(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await saveOrganizationCommunicationTemplate({
        channel: newChannel,
        contentMarkdown: newContent,
        subject: newSubject,
        title: newTitle.trim(),
      });
      setTemplates((current) =>
        [...current, created].sort((a, b) => a.title.localeCompare(b.title)),
      );
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.organization.communicationTemplates,
      });
      setIsCreating(false);
      setNewTitle("");
      setNewSubject("");
      setNewContent("");
      setSuccess(`Template "${created.title}" created.`);
    } catch (err: unknown) {
      setError(failureMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(template: CommunicationTemplate) {
    setEditingTemplate(template);
    setEditingTitle(template.title);
    setEditingSubject(template.subject);
    setEditingContent(template.contentMarkdown);
    setError(null);
  }

  async function handleSaveEdit(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!editingTemplate) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateOrganizationCommunicationTemplate(editingTemplate.id, {
        channel: editingTemplate.channel,
        contentMarkdown: editingContent,
        subject: editingSubject,
        title: editingTitle.trim(),
      });
      setTemplates((current) =>
        current
          .map((t) => (t.id === updated.id ? updated : t))
          .sort((a, b) => a.title.localeCompare(b.title)),
      );
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.organization.communicationTemplates,
      });
      setEditingTemplate(null);
      setSuccess(`Template "${updated.title}" updated.`);
    } catch (err: unknown) {
      setError(failureMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleTemplateReset(template: CommunicationTemplate) {
    setTemplates((current) =>
      current
        .map((item) => (item.id === template.id ? template : item))
        .sort((a, b) => a.title.localeCompare(b.title)),
    );
    void appQueryClient.invalidateQueries({
      queryKey: queryKeys.organization.communicationTemplates,
    });
    setEditingTemplate(null);
    setSuccess(`${template.title} reset to the system default.`);
  }

  async function handleDelete(template: CommunicationTemplate) {
    const ok = await confirm({
      confirmLabel: "Delete template",
      description: `Permanently delete the template "${template.title}"?`,
      destructive: true,
      title: "Delete template",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await deleteOrganizationCommunicationTemplate(template.id);
      setTemplates((current) => current.filter((t) => t.id !== template.id));
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.organization.communicationTemplates,
      });
      setSuccess("Template deleted.");
    } catch (err: unknown) {
      setError(failureMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="communication-templates-panel">
      <div className="communication-templates-panel__header">
        <div>
          <h2>Templates</h2>
          <p className="field-help">
            Manage reusable templates for manual and automated communications.
          </p>
        </div>
        <button
          className="button button--primary"
          onClick={() => {
            setIsCreating(true);
          }}
          type="button"
        >
          New template
        </button>
      </div>

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}

      {success ? (
        <p className="notice notice--success" role="status">
          {success}
        </p>
      ) : null}

      {/* Filter Row */}
      <div className="communication-template-filters">
        <div className="field">
          <label htmlFor="communication-template-search">Search templates</label>
          <input
            id="communication-template-search"
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            placeholder="Search by title, subject, or message…"
            type="search"
            value={search}
          />
        </div>
        <div className="field">
          <label htmlFor="communication-template-channel-filter">Channel</label>
          <select
            id="communication-template-channel-filter"
            onChange={(e) => {
              setChannelFilter(templateChannelFilterFromValue(e.target.value));
            }}
            value={channelFilter}
          >
            <option value="All">All channels</option>
            <option value="Email">Email</option>
            <option value="SMS">SMS</option>
            <option value="Both">Both (Email &amp; SMS)</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="communication-template-type-filter">Type</label>
          <select
            id="communication-template-type-filter"
            onChange={(e) => {
              setTypeFilter(templateTypeFilterFromValue(e.target.value));
            }}
            value={typeFilter}
          >
            <option value="all">All templates</option>
            <option value="custom">Custom templates</option>
            <option value="system">System templates</option>
          </select>
        </div>
      </div>

      {/* Template List */}
      <div className="communication-templates-list">
        {visibleTemplates.length === 0 ? (
          <div className="notice notice--info" role="status">
            <p>No templates match the current filter criteria.</p>
          </div>
        ) : (
          visibleTemplates.map((template) => (
            <TemplateCard
              busy={busy}
              key={template.id}
              onDelete={(tmpl) => void handleDelete(tmpl)}
              onEdit={startEdit}
              template={template}
            />
          ))
        )}
      </div>

      {nextCursor || pageNumber > 1 ? (
        <CommunicationPagination
          disabled={loadingTemplates}
          hasNextPage={Boolean(nextCursor)}
          hasPreviousPage={pageNumber > 1}
          label="Templates pagination"
          onNextPage={() => void handleNextPage()}
          onPreviousPage={() => void handlePreviousPage()}
          pageNumber={pageNumber}
        />
      ) : null}

      {/* Create New Template Dialog */}
      <Dialog
        description="Create a new reusable communication template."
        onClose={() => {
          if (!busy) setIsCreating(false);
        }}
        open={isCreating}
        title="New template"
      >
        <CreateTemplateDialogContent
          busy={busy}
          newChannel={newChannel}
          newContent={newContent}
          newSubject={newSubject}
          newTemplateIssues={newTemplateIssues}
          newTitle={newTitle}
          onChannelChange={setNewChannel}
          onContentChange={setNewContent}
          onSubmit={(e) => {
            void handleCreateTemplate(e);
          }}
          onSubjectChange={setNewSubject}
          onTitleChange={setNewTitle}
        />
      </Dialog>

      {/* Edit Template Dialog */}
      <Dialog
        description="Customize the name, subject, and message for this template."
        onClose={() => {
          if (!busy) setEditingTemplate(null);
        }}
        open={editingTemplate !== null}
        title="Edit template wording"
      >
        {editingTemplate ? (
          <EditTemplateDialogContent
            busy={busy}
            editingContent={editingContent}
            editingSubject={editingSubject}
            editingTemplate={editingTemplate}
            editingTemplateIssues={editingTemplateIssues}
            editingTitle={editingTitle}
            onContentChange={setEditingContent}
            onReset={handleTemplateReset}
            onSubmit={(e) => {
              void handleSaveEdit(e);
            }}
            onSubjectChange={setEditingSubject}
            onTitleChange={setEditingTitle}
          />
        ) : null}
      </Dialog>
      {confirmationDialog}
    </div>
  );
}
