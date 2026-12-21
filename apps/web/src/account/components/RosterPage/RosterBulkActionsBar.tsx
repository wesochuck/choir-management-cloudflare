import type { RosterPageModel } from "./hooks";

export function RosterBulkActionsBar({
  bulkBusy,
  onBulkUpdate,
  selectedVisibleCount,
}: {
  readonly bulkBusy: boolean;
  readonly onBulkUpdate: RosterPageModel["bulkUpdateProfiles"];
  readonly selectedVisibleCount: number;
}) {
  if (selectedVisibleCount === 0) return null;
  return (
    <div className="roster-bulk-actions" aria-label="Bulk profile actions" role="region">
      <div>
        <strong>{selectedVisibleCount} selected</strong>
        <p>Status actions take manual control. Directory actions only change visibility.</p>
      </div>
      <div className="roster-bulk-actions__buttons">
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "status", value: "Active" });
          }}
          type="button"
        >
          {bulkBusy ? "Updating…" : "Set active"}
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "status", value: "Idle" });
          }}
          type="button"
        >
          Set On Break
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "status", value: "Inactive" });
          }}
          type="button"
        >
          Set inactive
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "directory", value: true });
          }}
          type="button"
        >
          List in directory
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "directory", value: false });
          }}
          type="button"
        >
          Remove from directory
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "hidden", value: true });
          }}
          type="button"
        >
          Exclude from roster
        </button>
        <button
          className="button button--secondary"
          disabled={bulkBusy}
          onClick={() => {
            void onBulkUpdate({ kind: "hidden", value: false });
          }}
          type="button"
        >
          Return to roster
        </button>
      </div>
    </div>
  );
}
