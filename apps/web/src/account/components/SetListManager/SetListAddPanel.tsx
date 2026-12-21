import type { OrganizationMusicPiece } from "@choir/contracts";
import { canInsertSetListCustomEntryAt } from "@choir/domain";

import type { SetListItem } from "./types";
import { setListBuilderCredit } from "./utils";

export function SetListAddPanel({
  childCountByParentId,
  filteredMusic,
  items,
  musicById,
  musicCount,
  musicQuery,
  onAddMusicPiece,
  onAddNewSong,
  onInsertCustomEntry,
  onMusicQueryChange,
}: {
  readonly childCountByParentId: ReadonlyMap<string, number>;
  readonly filteredMusic: readonly OrganizationMusicPiece[];
  readonly items: readonly SetListItem[];
  readonly musicById: ReadonlyMap<string, OrganizationMusicPiece>;
  readonly musicCount: number;
  readonly musicQuery: string;
  readonly onAddMusicPiece: (piece: OrganizationMusicPiece) => void;
  readonly onAddNewSong: () => void;
  readonly onInsertCustomEntry: (index: number) => void;
  readonly onMusicQueryChange: (value: string) => void;
}) {
  return (
    <div className="set-list-add-panel">
      <div className="set-list-add-bar set-list-add-bar--slim">
        <div className="field set-list-music-search">
          <label className="sr-only" htmlFor="set-list-music-search">
            Search music library or enter a title
          </label>
          <input
            aria-controls="set-list-music-results"
            aria-expanded={Boolean(musicQuery.trim())}
            aria-autocomplete="list"
            id="set-list-music-search"
            onChange={(event) => {
              onMusicQueryChange(event.target.value);
            }}
            placeholder={`Search ${String(musicCount)} pieces to add, or enter a title…`}
            type="search"
            value={musicQuery}
          />
          {musicQuery.trim() ? (
            <div
              aria-label="Matching music"
              className="set-list-music-results"
              id="set-list-music-results"
              role="listbox"
            >
              {filteredMusic.length > 0 ? (
                filteredMusic.slice(0, 50).map((piece) => {
                  const parentPiece = piece.parentId ? musicById.get(piece.parentId) : undefined;
                  const childCount = piece.parentId ? 0 : (childCountByParentId.get(piece.id) ?? 0);
                  return (
                    <button
                      className="set-list-music-result"
                      key={piece.id}
                      onClick={() => {
                        onAddMusicPiece(piece);
                      }}
                      role="option"
                      type="button"
                    >
                      <strong>{piece.parentId ? `↳ ${piece.title}` : piece.title}</strong>
                      {parentPiece ? (
                        <span className="set-list-music-result__parent">
                          Movement of {parentPiece.title}
                        </span>
                      ) : null}
                      {childCount > 0 ? (
                        <span className="set-list-music-result__movement-count">
                          {String(childCount)} {childCount === 1 ? "movement" : "movements"}
                        </span>
                      ) : null}
                      <span>
                        {setListBuilderCredit(piece.composer, piece.arranger) ??
                          "Composer not listed"}
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="set-list-music-results__empty">No matching music pieces.</p>
              )}
            </div>
          ) : null}
        </div>
        <div className="set-list-add-actions">
          <button
            className="button button--primary button--small button--control-height"
            type="button"
            onClick={onAddNewSong}
          >
            + Add new song
          </button>
          {canInsertSetListCustomEntryAt(items, items.length) ? (
            <button
              className="button button--secondary button--small button--control-height"
              type="button"
              onClick={() => {
                onInsertCustomEntry(items.length);
              }}
            >
              + Custom entry
            </button>
          ) : null}
        </div>
      </div>
      {musicQuery.trim() ? (
        <p className="field-help set-list-add-tip" aria-live="polite">
          {`${String(filteredMusic.length)} matching piece${filteredMusic.length === 1 ? "" : "s"}${filteredMusic.length > 50 ? " · showing first 50" : ""} · Select a result or add a new song.`}
        </p>
      ) : null}
    </div>
  );
}
