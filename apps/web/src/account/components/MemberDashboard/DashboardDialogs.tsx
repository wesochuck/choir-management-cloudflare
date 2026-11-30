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
  return (
    <>
      <Dialog
        description="Please add a note so the Organization knows why you cannot attend."
        onClose={onCloseDecline}
        open={declineEvent !== null}
        title="Decline rehearsal"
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
          {busyEventId === declineEvent?.id ? (
            <p className="notice notice--info" role="status">
              Saving your RSVP…
            </p>
          ) : null}
          <div className="field">
            <label htmlFor="decline-rehearsal-note">Note</label>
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
              Required for rehearsals. {String(declineNote.length)} of 2,000 characters.
            </small>
          </div>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button
                className="button button--secondary"
                disabled={busyEventId === declineEvent?.id}
                type="button"
              >
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--danger"
              disabled={!declineNote.trim() || busyEventId === declineEvent?.id}
              type="submit"
            >
              {busyEventId === declineEvent?.id ? "Saving…" : "Decline rehearsal"}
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
