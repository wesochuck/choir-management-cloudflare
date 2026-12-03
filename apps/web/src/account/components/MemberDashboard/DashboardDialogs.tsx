import type { MemberDashboardResponse } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";

import { renderCommunicationMarkdownPreview } from "../../communicationMarkdown";

type DashboardEvent = MemberDashboardResponse["events"][number];

function bulletinDialogTitle(
  bulletin: MemberDashboardResponse["bulletins"][number] | null,
): string {
  if (!bulletin?.subject.trim()) return "Update";
  return bulletin.subject;
}

function declineDialogCopy(isEmergencyCancel: boolean, busy: boolean) {
  if (isEmergencyCancel) {
    return {
      description:
        "This will change your RSVP to Not attending and immediately notify Organization managers. Once canceled, only a manager can re-add you.",
      helpPrefix: "Required for emergency cancellations.",
      label: "Reason for emergency cancellation",
      submitLabel: busy ? "Saving…" : "Confirm emergency cancellation",
      title: "Emergency cancellation",
    };
  }
  return {
    description: "Please add a note so the Organization knows why you cannot attend.",
    helpPrefix: "Required for rehearsals.",
    label: "Note",
    submitLabel: busy ? "Saving…" : "Decline rehearsal",
    title: "Decline rehearsal",
  };
}

export function DashboardDialogs({
  actionError,
  busyEventId,
  declineEvent,
  declineNote,
  onChangeDeclineNote,
  onCloseBulletin,
  onCloseDecline,
  onDecline,
  selectedBulletin,
}: {
  readonly actionError: string | null;
  readonly busyEventId: string | null;
  readonly declineEvent: DashboardEvent | null;
  readonly declineNote: string;
  readonly onChangeDeclineNote: (value: string) => void;
  readonly onCloseBulletin: () => void;
  readonly onCloseDecline: () => void;
  readonly onDecline: () => void;
  readonly selectedBulletin: MemberDashboardResponse["bulletins"][number] | null;
}) {
  const isEmergencyCancel = Boolean(
    declineEvent && !declineEvent.rsvpSelfServiceOpen && declineEvent.rsvpEmergencyCancelOpen,
  );
  const busy = busyEventId === declineEvent?.id;
  const copy = declineDialogCopy(isEmergencyCancel, busy);
  return (
    <>
      <Dialog
        description={copy.description}
        onClose={onCloseDecline}
        open={declineEvent !== null}
        title={copy.title}
      >
        <form
          className="form-stack"
          onSubmit={(formEvent) => {
            formEvent.preventDefault();
            onDecline();
          }}
        >
          {actionError ? (
            <p className="notice notice--error" role="alert">
              {actionError}
            </p>
          ) : null}
          {busy ? (
            <p className="notice notice--info" role="status">
              Saving your RSVP…
            </p>
          ) : null}
          <div className="field">
            <label htmlFor="decline-rehearsal-note">{copy.label}</label>
            <textarea
              aria-describedby="decline-rehearsal-note-help"
              aria-required="true"
              id="decline-rehearsal-note"
              maxLength={2_000}
              onChange={(event) => {
                onChangeDeclineNote(event.target.value);
              }}
              required
              value={declineNote}
            />
            <small className="field-help" id="decline-rehearsal-note-help">
              {copy.helpPrefix} {String(declineNote.length)} of 2,000 characters.
            </small>
          </div>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={busy} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--danger"
              disabled={!declineNote.trim() || busy}
              type="submit"
            >
              {copy.submitLabel}
            </button>
          </div>
        </form>
      </Dialog>
      <Dialog
        onClose={onCloseBulletin}
        open={selectedBulletin !== null}
        title={bulletinDialogTitle(selectedBulletin)}
      >
        {selectedBulletin ? (
          <div
            className="communication-markdown-content"
            dangerouslySetInnerHTML={{
              __html: renderCommunicationMarkdownPreview(selectedBulletin.contentMarkdown),
            }}
          />
        ) : null}
      </Dialog>
    </>
  );
}
