import type { OrganizationEvent } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";

export function ArchiveEventDialog({
  archiveCandidate,
  busy,
  error,
  onArchive,
  onClose,
}: {
  readonly archiveCandidate: OrganizationEvent | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onArchive: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      description="Archived events are removed from active management views."
      onClose={onClose}
      open={archiveCandidate !== null}
      title="Archive event?"
    >
      {error ? (
        <p className="notice notice--error" id="archive-event-error" role="alert">
          {error}
        </p>
      ) : null}
      <p>{archiveCandidate ? `Archive ${archiveCandidate.title}?` : "Archive this event?"}</p>
      <div className="dialog__actions">
        <DialogClose asChild>
          <button className="button button--secondary" disabled={busy} type="button">
            Cancel
          </button>
        </DialogClose>
        <button className="button button--danger" disabled={busy} onClick={onArchive} type="button">
          {busy ? "Archiving…" : "Archive event"}
        </button>
      </div>
    </Dialog>
  );
}

const MAX_PREVIEW_TITLES = 6;

export function BulkArchiveEventsDialog({
  busy,
  error,
  events,
  onArchive,
  onClose,
  open,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly events: readonly OrganizationEvent[];
  readonly onArchive: () => void;
  readonly onClose: () => void;
  readonly open: boolean;
}) {
  const count = events.length;
  const label = count === 1 ? "event" : "events";
  const preview = events.slice(0, MAX_PREVIEW_TITLES);
  const remaining = count - preview.length;

  return (
    <Dialog
      description="Archived events are removed from active management views."
      onClose={onClose}
      open={open}
      title={`Archive ${String(count)} ${label}?`}
    >
      {error ? (
        <p className="notice notice--error" id="bulk-archive-events-error" role="alert">
          {error}
        </p>
      ) : null}
      <p>
        Archive {String(count)} selected {label}?
      </p>
      {preview.length > 0 ? (
        <ul className="m-0 flex flex-col gap-1 pl-5 text-sm text-[var(--color-text-muted)]">
          {preview.map((entry) => (
            <li key={entry.id}>{entry.title}</li>
          ))}
          {remaining > 0 ? <li>and {String(remaining)} more…</li> : null}
        </ul>
      ) : null}
      <div className="dialog__actions">
        <DialogClose asChild>
          <button className="button button--secondary" disabled={busy} type="button">
            Cancel
          </button>
        </DialogClose>
        <button
          aria-busy={busy}
          className="button button--danger"
          disabled={busy || count === 0}
          onClick={onArchive}
          type="button"
        >
          {busy ? "Archiving…" : `Archive ${String(count)} ${label}`}
        </button>
      </div>
    </Dialog>
  );
}
