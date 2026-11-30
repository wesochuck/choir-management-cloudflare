import type { OrganizationMusicPiece } from "@choir/contracts";
import { FILTERS, statusClass, type ReviewFilter, type ReviewQueueRow } from "./reviewSelectors";
import { getReviewStatusLabel } from "./reviewState";

function ReviewQueueItem({
  active,
  disabled,
  piece,
  row,
  onSelect,
}: {
  readonly active: boolean;
  readonly disabled: boolean;
  readonly piece: OrganizationMusicPiece | undefined;
  readonly row: ReviewQueueRow;
  readonly onSelect: () => void;
}) {
  const { group, ordinal, state } = row;
  const pieceLabel = piece ? ` · ${piece.title}` : " · No destination";
  return (
    <button
      aria-current={active ? "true" : undefined}
      className={`track-import-review-queue-item ${active ? "is-active" : ""}`}
      disabled={disabled}
      type="button"
      onClick={onSelect}
    >
      <span className="track-import-review-queue-item__ordinal">{String(ordinal)}</span>
      <span className="track-import-review-queue-item__copy">
        <strong>{group.inferredTitle}</strong>
        <small>
          {String(group.files.length)} {group.files.length === 1 ? "file" : "files"}
          {pieceLabel}
        </small>
      </span>
      <span className={statusClass(state.groupStatus)}>
        {getReviewStatusLabel(state, Boolean(piece))}
      </span>
    </button>
  );
}

export function ReviewQueue({
  activeGroupId,
  filteredRows,
  matching,
  onFilterChange,
  onQueueSearchChange,
  onSelectGroup,
  pieceMap,
  queueSearch,
  filter,
  groupCount,
}: {
  readonly activeGroupId: string;
  readonly filteredRows: readonly ReviewQueueRow[];
  readonly filter: ReviewFilter;
  readonly groupCount: number;
  readonly matching: boolean;
  readonly onFilterChange: (filter: ReviewFilter) => void;
  readonly onQueueSearchChange: (search: string) => void;
  readonly onSelectGroup: (groupId: string) => void;
  readonly pieceMap: ReadonlyMap<string, OrganizationMusicPiece>;
  readonly queueSearch: string;
}) {
  const activeIsVisible = filteredRows.some((row) => row.group.groupId === activeGroupId);
  return (
    <aside aria-label="Song group queue" className="track-import-review-queue">
      <div className="track-import-review-queue__header">
        <div>
          <h2>Song groups</h2>
          <span>{String(groupCount)} in this import batch</span>
        </div>
        <label className="track-import-review-queue__search">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 5 5" />
          </svg>
          <span className="sr-only">Search this import batch</span>
          <input
            disabled={matching}
            onChange={(event) => {
              onQueueSearchChange(event.target.value);
            }}
            placeholder="Find a song in this batch"
            type="search"
            value={queueSearch}
          />
        </label>
        <div aria-label="Filter song groups" className="track-import-review-filters" role="group">
          {FILTERS.map((item) => (
            <button
              aria-pressed={filter === item.id}
              className={filter === item.id ? "is-active" : ""}
              disabled={matching}
              key={item.id}
              type="button"
              onClick={() => {
                onFilterChange(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="track-import-review-queue__list">
        {filteredRows.length === 0 ? (
          <div className="track-import-review-empty">
            <p>No song groups match this search or filter.</p>
            <button
              className="button button--secondary"
              type="button"
              onClick={() => {
                onQueueSearchChange("");
                onFilterChange("all");
              }}
            >
              Clear search and filters
            </button>
            <p>All groups are also available in Batch overview.</p>
          </div>
        ) : (
          filteredRows.map((row) => (
            <ReviewQueueItem
              active={row.group.groupId === activeGroupId}
              disabled={matching}
              key={row.group.groupId}
              onSelect={() => {
                onSelectGroup(row.group.groupId);
              }}
              piece={pieceMap.get(row.group.selectedPieceId ?? "")}
              row={row}
            />
          ))
        )}
      </div>
      {!activeIsVisible ? (
        <p className="track-import-review-queue__hidden-note">
          The selected group is hidden by these filters. Clear the filter or search to show it.
        </p>
      ) : null}
    </aside>
  );
}
