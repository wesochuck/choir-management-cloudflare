import { useState } from "react";
import { UnusualTimeInput } from "../../../shared/UnusualTimeInput";
import type {
  AuditionStatus,
  CommunicationTemplate,
  IntakeMode,
  OrganizationAudition,
  OrganizationAuditionCreateRequest,
  OrganizationAuditionMessageRequest,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { renderCommunicationTemplate } from "@choir/domain";
import { DataTable, Dialog, DialogClose, DropdownMenu, type DataTableColumn } from "@choir/ui";

import {
  STATUS_LABELS,
  formatDate,
  localScheduleInputValue,
  requestedScheduleValue,
  requestedSlotState,
} from "./utils";

import { EditAuditionForm, CreateAuditionForm } from "./shared";
import { ConvertAuditionDialog } from "./ConvertAuditionDialog";

const STATUS_PILL_CLASSES: Record<AuditionStatus, string> = {
  cancelled: "status-pill status-pill--neutral",
  completed: "status-pill status-pill--success",
  contacted: "status-pill status-pill--info",
  no_show: "status-pill status-pill--failed",
  pending: "status-pill status-pill--warning",
  scheduled: "status-pill status-pill--info",
};

export function AuditionTable({
  auditions,
  mode = "audition",
  onConvert,
  onDelete,
  onEdit,
  onMessage,
  onSchedule,
  timezone,
}: {
  readonly auditions: readonly OrganizationAudition[];
  readonly mode?: IntakeMode;
  readonly onConvert: (audition: OrganizationAudition) => void;
  readonly onDelete: (audition: OrganizationAudition) => void;
  readonly onEdit: (audition: OrganizationAudition) => void;
  readonly onMessage: (audition: OrganizationAudition) => void;
  readonly onSchedule: (audition: OrganizationAudition) => void;
  readonly timezone?: string | undefined;
}) {
  const isOpenInquiry = mode === "open_inquiry";
  const columns: readonly DataTableColumn<OrganizationAudition>[] = [
    {
      header: "Name / contact",
      id: "name",
      mobileLabel: "Name / contact",
      render: (audition) => (
        <>
          <strong>{audition.name}</strong>
          <small className="table-secondary">
            {audition.email}
            {audition.phone ? ` · ${audition.phone}` : ""}
            {audition.voicePart ? ` · ${audition.voicePart}` : ""}
          </small>
        </>
      ),
      sortValue: (audition) => audition.name.toLowerCase(),
    },
    isOpenInquiry
      ? {
          header: "Outreach",
          id: "outreach",
          mobileLabel: "Outreach",
          render: (audition) =>
            audition.lastContactedAt ? (
              <>
                <span>{formatDate(audition.lastContactedAt, timezone)}</span>
                <small className="table-secondary">Last messaged</small>
              </>
            ) : (
              <span className="table-secondary">Not contacted yet</span>
            ),
          sortValue: (audition) => audition.lastContactedAt ?? "",
        }
      : {
          header: "Preferred times",
          id: "preferredTimes",
          mobileLabel: "Preferred times",
          render: (audition) =>
            audition.scheduledTimeSlot ? (
              <>
                <span>{formatDate(audition.scheduledTimeSlot, timezone)}</span>
                <small className="table-secondary">Scheduled</small>
              </>
            ) : audition.requestedSlots.length > 0 ? (
              (() => {
                const requestedState = requestedSlotState(audition.requestedSlots);
                return (
                  <>
                    <span>{String(audition.requestedSlots.length)} requested</span>
                    {requestedState.passedCount === audition.requestedSlots.length ? (
                      <small className="table-secondary audition-time-status audition-time-status--past">
                        All requested times passed
                      </small>
                    ) : requestedState.passedCount > 0 ? (
                      <small className="table-secondary audition-time-status audition-time-status--past">
                        {String(requestedState.passedCount)} passed
                      </small>
                    ) : null}
                  </>
                );
              })()
            ) : (
              "Any time"
            ),
          sortValue: (audition) => audition.scheduledTimeSlot ?? audition.requestedSlots[0] ?? "",
        },
    {
      header: "Status",
      id: "status",
      mobileLabel: "Status",
      render: (audition) => (
        <span className={STATUS_PILL_CLASSES[audition.status]}>
          {STATUS_LABELS[audition.status]}
        </span>
      ),
      sortValue: (audition) => STATUS_LABELS[audition.status],
    },
    {
      header: "Submitted",
      id: "submitted",
      mobileLabel: "Submitted",
      render: (audition) => formatDate(audition.createdAt, timezone),
      sortValue: (audition) => audition.createdAt,
    },
    {
      header: "Actions",
      id: "actions",
      mobileLabel: "Actions",
      render: (audition) => (
        <div className="table-actions">
          <button
            className="button button--secondary button--small"
            onClick={() => {
              onEdit(audition);
            }}
            type="button"
          >
            Edit
          </button>
          {audition.status === "pending" && isOpenInquiry ? (
            <button
              className="button button--secondary button--small"
              onClick={() => {
                onMessage(audition);
              }}
              type="button"
            >
              Message
            </button>
          ) : null}
          {audition.status === "scheduled" || (isOpenInquiry && audition.status === "contacted") ? (
            <button
              className="button button--secondary button--small"
              onClick={() => {
                onConvert(audition);
              }}
              type="button"
            >
              Convert to Profile
            </button>
          ) : null}
          {!isOpenInquiry && (audition.status === "pending" || audition.status === "contacted") ? (
            <button
              className="button button--secondary button--small"
              onClick={() => {
                onSchedule(audition);
              }}
              type="button"
            >
              Schedule
            </button>
          ) : null}
          <DropdownMenu
            accessibleLabel={`More actions for ${audition.name}`}
            items={[
              {
                label: "Edit",
                onSelect: () => {
                  onEdit(audition);
                },
              },
              {
                label: "Send message",
                onSelect: () => {
                  onMessage(audition);
                },
              },
              {
                label:
                  audition.status === "scheduled" || Boolean(audition.scheduledTimeSlot)
                    ? "Reschedule"
                    : "Schedule",
                onSelect: () => {
                  onSchedule(audition);
                },
              },
              ...(audition.status !== "completed"
                ? [
                    {
                      label: "Convert to Profile",
                      onSelect: () => {
                        onConvert(audition);
                      },
                    },
                  ]
                : []),
              {
                label: "Delete",
                onSelect: () => {
                  onDelete(audition);
                },
              },
            ]}
            trigger={
              <button
                aria-label={`More actions for ${audition.name}`}
                className="button button--secondary button--small audition-table__overflow"
                type="button"
              >
                <span aria-hidden="true">⋮</span>
              </button>
            }
          />
        </div>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      emptyMessage={
        isOpenInquiry
          ? "No inquiries match the current filters."
          : "No auditions match the current filters."
      }
      getRowProps={() => ({
        className: "audition-table__row",
      })}
      isRowInteractive={(audition) => audition.status === "pending"}
      keySelector={(audition) => audition.id}
      onRowClick={(audition) => {
        if (isOpenInquiry) {
          onEdit(audition);
        } else {
          onSchedule(audition);
        }
      }}
      rowLabel={(audition) =>
        audition.status === "pending"
          ? isOpenInquiry
            ? `Review inquiry from ${audition.name}`
            : `Schedule audition for ${audition.name}`
          : undefined
      }
      rows={auditions}
    />
  );
}

function SendAuditionMessageForm({
  audition,
  initialContentMarkdown,
  initialSubject,
  onCancel,
  onSend,
  replyToEmail,
  templates,
}: {
  readonly audition: OrganizationAudition;
  readonly initialContentMarkdown: string;
  readonly initialSubject: string;
  readonly onCancel: () => void;
  readonly onSend: (payload: OrganizationAuditionMessageRequest) => Promise<void>;
  readonly replyToEmail?: string | null | undefined;
  readonly templates: readonly CommunicationTemplate[];
}) {
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [subject, setSubject] = useState(initialSubject);
  const [contentMarkdown, setContentMarkdown] = useState(initialContentMarkdown);
  const [markContacted, setMarkContacted] = useState(audition.status === "pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    if (!templateId) {
      setSubject(initialSubject);
      setContentMarkdown(initialContentMarkdown);
      return;
    }
    const template = templates.find(({ id }) => id === templateId);
    if (!template) return;
    setSubject(renderCommunicationTemplate(template.subject, audition.name));
    setContentMarkdown(renderCommunicationTemplate(template.contentMarkdown, audition.name));
  }

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        onSend({
          contentMarkdown,
          markContacted,
          subject,
        })
          .catch(() => {
            setError("The message could not be sent. Verify the recipient address and try again.");
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="field-help">
        {replyToEmail ? (
          <>
            Sends an email to <strong>{audition.email}</strong>. Replies go to{" "}
            <strong>{replyToEmail}</strong>. <a href="/admin/settings?tab=email">Email settings</a>
          </>
        ) : (
          <>
            Sends an email to <strong>{audition.email}</strong> using your organization&apos;s
            configured email sender. <a href="/admin/settings?tab=email">Email settings</a>
          </>
        )}
      </p>
      {templates.length > 0 ? (
        <label className="field">
          Template (optional)
          <select
            onChange={(event) => {
              applyTemplate(event.target.value);
            }}
            value={selectedTemplateId}
          >
            <option value="">Default follow-up draft</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.title}
                {template.isSystem ? " (System)" : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="field">
        Subject
        <input
          maxLength={300}
          onChange={(event) => {
            setSubject(event.target.value);
          }}
          required
          type="text"
          value={subject}
        />
      </label>
      <label className="field">
        Message
        <textarea
          maxLength={10_000}
          onChange={(event) => {
            setContentMarkdown(event.target.value);
          }}
          required
          rows={9}
          value={contentMarkdown}
        />
      </label>
      {audition.status === "pending" ? (
        <label className="choice-field">
          <input
            checked={markContacted}
            onChange={(event) => {
              setMarkContacted(event.target.checked);
            }}
            type="checkbox"
          />
          <span className="choice-field__content">Mark status as Contacted after sending</span>
        </label>
      ) : null}
      <div className="dialog__actions">
        <DialogClose asChild>
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        </DialogClose>
        <button aria-busy={busy} className="button button--primary" disabled={busy} type="submit">
          {busy ? "Sending…" : "Send email"}
        </button>
      </div>
    </form>
  );
}

function auditionDialogCopy(isOpenInquiry: boolean) {
  return {
    createDescription: isOpenInquiry
      ? "Create an internal prospective singer inquiry."
      : "Create an internal audition request.",
    createTitle: isOpenInquiry ? "New inquiry" : "New audition",
    editTitle: isOpenInquiry ? "Edit inquiry" : "Edit audition",
  };
}

function SendMessageDialog({
  message,
  messageDefaults,
  onCancel,
  onSend,
  replyToEmail,
  templates,
}: {
  readonly message: OrganizationAudition | null;
  readonly messageDefaults: { readonly contentMarkdown: string; readonly subject: string } | null;
  readonly onCancel: () => void;
  readonly onSend: (payload: OrganizationAuditionMessageRequest) => Promise<void>;
  readonly replyToEmail?: string | null | undefined;
  readonly templates?: readonly CommunicationTemplate[] | undefined;
}) {
  return (
    <Dialog
      description={
        message
          ? `Email ${message.name} through the organization email sender.`
          : "Send a follow-up email."
      }
      onClose={onCancel}
      open={message !== null}
      title="Send message"
    >
      {message && messageDefaults ? (
        <SendAuditionMessageForm
          audition={message}
          initialContentMarkdown={messageDefaults.contentMarkdown}
          initialSubject={messageDefaults.subject}
          key={message.id}
          onCancel={onCancel}
          onSend={onSend}
          replyToEmail={replyToEmail}
          templates={templates ?? []}
        />
      ) : null}
    </Dialog>
  );
}

function DialogErrorAlert({ error }: { readonly error: string | null }) {
  if (!error) return null;
  return (
    <p className="notice notice--error" role="alert">
      {error}
    </p>
  );
}

export function AuditionDialogs({
  actionBusy = false,
  confirm,
  convertAudition,
  convertTarget,
  customScheduleTime,
  createAudition,
  createOpen,
  dialogError = null,
  editing,
  executeConfirm,
  message,
  messageDefaults,
  mode = "audition",
  onCancelConfirm,
  onCancelConvert,
  onCancelCreate,
  onCancelEdit,
  onCancelMessage,
  onCancelSchedule,
  onCustomScheduleTimeChange,
  onRetryRosterConfig,
  onScheduleTimeChange,
  replyToEmail,
  rosterConfigError,
  rosterConfigPending,
  rosterConfiguration,
  saveEdit,
  schedule,
  scheduleAudition,
  scheduleOpen,
  scheduleTime,
  sendMessage,
  templates,
  timezone,
}: {
  readonly confirm: {
    readonly action: "delete";
    readonly audition: OrganizationAudition;
  } | null;
  readonly convertAudition: (audition: OrganizationAudition, voicePart: string) => Promise<void>;
  readonly actionBusy?: boolean;
  readonly convertTarget: OrganizationAudition | null;
  readonly createAudition: (next: OrganizationAuditionCreateRequest) => Promise<void>;
  readonly createOpen: boolean;
  readonly dialogError?: string | null;
  readonly editing: OrganizationAudition | null;
  readonly executeConfirm: () => Promise<void>;
  readonly message: OrganizationAudition | null;
  readonly messageDefaults: { readonly contentMarkdown: string; readonly subject: string } | null;
  readonly mode?: IntakeMode;
  readonly onCancelConfirm: () => void;
  readonly onCancelConvert: () => void;
  readonly onCancelCreate: () => void;
  readonly onCancelEdit: () => void;
  readonly onCancelMessage: () => void;
  readonly onCancelSchedule: () => void;
  readonly onCustomScheduleTimeChange: (value: string) => void;
  readonly onRetryRosterConfig: () => void;
  readonly onScheduleTimeChange: (value: string) => void;
  readonly replyToEmail?: string | null | undefined;
  readonly rosterConfigError: boolean;
  readonly rosterConfigPending: boolean;
  readonly rosterConfiguration: OrganizationRosterConfiguration | null;
  readonly saveEdit: (update: {
    readonly adminNotes: string;
    readonly availabilityNotes: string;
    readonly email: string;
    readonly experience: string;
    readonly name: string;
    readonly phone: string;
    readonly status: AuditionStatus;
    readonly voicePart: string;
  }) => Promise<void>;
  readonly schedule: OrganizationAudition | null;
  readonly scheduleAudition: () => Promise<void>;
  readonly scheduleOpen: boolean;
  readonly scheduleTime: string;
  readonly customScheduleTime: string;
  readonly sendMessage: (payload: OrganizationAuditionMessageRequest) => Promise<void>;
  readonly templates?: readonly CommunicationTemplate[];
  readonly timezone: string;
}) {
  const copy = auditionDialogCopy(mode === "open_inquiry");
  return (
    <>
      <Dialog
        description="Update contact details, status, and internal notes."
        onClose={onCancelEdit}
        open={editing !== null}
        title={copy.editTitle}
      >
        {editing ? (
          <EditAuditionForm audition={editing} onCancel={onCancelEdit} onSave={saveEdit} />
        ) : null}
      </Dialog>
      <Dialog
        description={copy.createDescription}
        onClose={onCancelCreate}
        open={createOpen}
        title={copy.createTitle}
      >
        {createOpen ? (
          <CreateAuditionForm
            onCancel={onCancelCreate}
            onSave={createAudition}
            rosterConfiguration={rosterConfiguration}
          />
        ) : null}
      </Dialog>
      <SendMessageDialog
        message={message}
        messageDefaults={messageDefaults}
        onCancel={onCancelMessage}
        onSend={sendMessage}
        replyToEmail={replyToEmail}
        templates={templates}
      />
      <Dialog
        description="Choose a confirmed time and send the applicant a scheduling update."
        onClose={onCancelSchedule}
        open={scheduleOpen}
        title="Schedule audition"
      >
        <form
          className="form-stack audition-schedule-form"
          onSubmit={(event) => {
            event.preventDefault();
            void scheduleAudition();
          }}
        >
          <DialogErrorAlert error={dialogError} />
          {schedule?.requestedSlots && schedule.requestedSlots.length > 0 ? (
            <>
              <fieldset className="schedule-time-section">
                <legend>Applicant's requested times</legend>
                <p className="schedule-time-section__hint">
                  Choose one of the times the applicant requested.
                </p>
                <label className="field">
                  Requested time
                  <select
                    value={requestedScheduleValue(scheduleTime, schedule.requestedSlots, timezone)}
                    onChange={(event) => {
                      onScheduleTimeChange(event.target.value);
                    }}
                  >
                    <option value="">Choose a requested time…</option>
                    {schedule.requestedSlots.map((slot) => (
                      <option key={slot} value={localScheduleInputValue(slot, timezone)}>
                        {formatDate(slot, timezone)}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <fieldset className="schedule-time-section">
                <legend>Need a different time?</legend>
                <p className="schedule-time-section__hint">
                  Use this only when none of the requested times work.
                </p>
                <label className="field">
                  Custom confirmed time
                  <UnusualTimeInput
                    required={
                      !requestedScheduleValue(scheduleTime, schedule.requestedSlots, timezone)
                    }
                    type="datetime-local"
                    value={customScheduleTime}
                    onChange={(event) => {
                      onCustomScheduleTimeChange(event.target.value);
                    }}
                  />
                </label>
              </fieldset>
            </>
          ) : null}
          {!schedule?.requestedSlots || schedule.requestedSlots.length === 0 ? (
            <label className="field">
              Confirmed time
              <UnusualTimeInput
                required
                type="datetime-local"
                value={scheduleTime}
                onChange={(event) => {
                  onScheduleTimeChange(event.target.value);
                }}
              />
            </label>
          ) : null}
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" type="button">
                Cancel
              </button>
            </DialogClose>
            <button className="button button--primary" disabled={actionBusy} type="submit">
              {actionBusy ? "Scheduling…" : "Confirm schedule"}
            </button>
          </div>
        </form>
      </Dialog>
      <ConvertAuditionDialog
        audition={convertTarget}
        onCancel={onCancelConvert}
        onConvert={convertAudition}
        onRetryRosterConfig={onRetryRosterConfig}
        rosterConfigError={rosterConfigError}
        rosterConfigPending={rosterConfigPending}
        rosterConfiguration={rosterConfiguration}
      />
      <Dialog
        description="This action cannot be undone."
        onClose={onCancelConfirm}
        open={confirm !== null}
        title="Delete audition?"
        variant="confirmation"
      >
        {confirm ? (
          <div className="form-stack">
            <DialogErrorAlert error={dialogError} />
            <p>{`Delete the audition request for ${confirm.audition.name}?`}</p>
            <div className="dialog__actions">
              <DialogClose asChild>
                <button className="button button--secondary" disabled={actionBusy} type="button">
                  Cancel
                </button>
              </DialogClose>
              <button
                className="button button--danger"
                disabled={actionBusy}
                onClick={() => void executeConfirm()}
                type="button"
              >
                {actionBusy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
