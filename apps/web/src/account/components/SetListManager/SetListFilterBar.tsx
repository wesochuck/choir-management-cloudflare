export type SetListActiveFilter = "all" | "songs" | "custom" | "missing" | "unlinked" | "quick";

export function SetListFilterBar({
  activeFilter,
  customEntryCount,
  hasEventStart,
  isFiltered,
  itemsCount,
  missingRecordingCount,
  onSetFilter,
  onToggleClockTimes,
  onToggleNotes,
  quickCueCount,
  showClockTimes,
  showNotes,
  songItemCount,
  unlinkedCount,
}: {
  readonly activeFilter: SetListActiveFilter;
  readonly customEntryCount: number;
  readonly hasEventStart: boolean;
  readonly isFiltered: boolean;
  readonly itemsCount: number;
  readonly missingRecordingCount: number;
  readonly onSetFilter: (
    next: SetListActiveFilter | ((current: SetListActiveFilter) => SetListActiveFilter),
  ) => void;
  readonly onToggleClockTimes: (checked: boolean) => void;
  readonly onToggleNotes: (checked: boolean) => void;
  readonly quickCueCount: number;
  readonly showClockTimes: boolean;
  readonly showNotes: boolean;
  readonly songItemCount: number;
  readonly unlinkedCount: number;
}) {
  return (
    <div className="set-list-reorder-help field-help">
      <div className="set-list-filter-pills" role="group" aria-label="Filter items">
        <button
          aria-pressed={activeFilter === "all"}
          className="set-list-filter-toggle"
          onClick={() => {
            onSetFilter("all");
          }}
          type="button"
        >
          All ({String(itemsCount)})
        </button>
        {songItemCount > 0 || activeFilter === "songs" ? (
          <button
            aria-pressed={activeFilter === "songs"}
            className="set-list-filter-toggle"
            onClick={() => {
              onSetFilter((cur) => (cur === "songs" ? "all" : "songs"));
            }}
            type="button"
          >
            Songs ({String(songItemCount)})
          </button>
        ) : null}
        {customEntryCount > 0 || activeFilter === "custom" ? (
          <button
            aria-pressed={activeFilter === "custom"}
            className="set-list-filter-toggle"
            onClick={() => {
              onSetFilter((cur) => (cur === "custom" ? "all" : "custom"));
            }}
            type="button"
          >
            Custom ({String(customEntryCount)})
          </button>
        ) : null}
        {missingRecordingCount > 0 || activeFilter === "missing" ? (
          <button
            aria-pressed={activeFilter === "missing"}
            className="set-list-filter-toggle"
            onClick={() => {
              onSetFilter((cur) => (cur === "missing" ? "all" : "missing"));
            }}
            type="button"
          >
            Missing track ({String(missingRecordingCount)})
          </button>
        ) : null}
        {unlinkedCount > 0 || activeFilter === "unlinked" ? (
          <button
            aria-pressed={activeFilter === "unlinked"}
            className="set-list-filter-toggle"
            onClick={() => {
              onSetFilter((cur) => (cur === "unlinked" ? "all" : "unlinked"));
            }}
            type="button"
          >
            Unlinked ({String(unlinkedCount)})
          </button>
        ) : null}
        {quickCueCount > 0 || activeFilter === "quick" ? (
          <button
            aria-pressed={activeFilter === "quick"}
            className="set-list-filter-toggle"
            onClick={() => {
              onSetFilter((cur) => (cur === "quick" ? "all" : "quick"));
            }}
            type="button"
          >
            Quick cues ({String(quickCueCount)})
          </button>
        ) : null}
      </div>

      <div className="set-list-view-toggles">
        {hasEventStart ? (
          <label className="set-list-view-toggle checkbox-row">
            <input
              checked={showClockTimes}
              type="checkbox"
              onChange={(event) => {
                onToggleClockTimes(event.target.checked);
              }}
            />
            Clock times
          </label>
        ) : null}
        <label className="set-list-view-toggle checkbox-row">
          <input
            checked={showNotes}
            type="checkbox"
            onChange={(event) => {
              onToggleNotes(event.target.checked);
            }}
          />
          Announcer notes
        </label>
        {!isFiltered ? (
          <details className="set-list-help-disclosure">
            <summary>Reorder keys</summary>
            <p>Space/Enter: pick up or drop · ↑/↓: move · Esc: cancel.</p>
          </details>
        ) : (
          <button
            className="text-button"
            onClick={() => {
              onSetFilter("all");
            }}
            type="button"
          >
            Clear filter to reorder
          </button>
        )}
      </div>
    </div>
  );
}
