import "../styles/components/music-library.css";
import "../styles/components/music-piece.css";
import "../styles/components/music-settings.css";
import { LoudnessAnalysisPanel } from "./loudness/LoudnessAnalysisPanel";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type SyntheticEvent } from "react";
import type { OrganizationMusicLibrarySettings, OrganizationMusicPiece } from "@choir/contracts";
import {
  DataTable,
  Dialog,
  DialogClose,
  NumberInput,
  type DataTableColumn,
  useConfirmation,
} from "@choir/ui";
import { AuthApiError } from "../api/client";
import {
  batchAddOrganizationMusicGenres,
  deleteOrganizationMusicGenre,
  getOrganizationMusicLibrarySettings,
  mergeOrganizationMusicGenres,
  renameOrganizationMusicGenre,
  updateOrganizationMusicLibrarySettings,
} from "../api/music";
import { queryKeys } from "../api/queryKeys";
import { usePersistedDraft } from "../persistence";
import { AppLink } from "./components/AuthenticatedShell/navigation";
import { genreKey, uniqueGenreLabels } from "./components/MusicCatalog/utils";
import { organizationMusicQueryOptions } from "./hooks/organizationQueries";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";

interface MusicCatalogSettingsProps {
  readonly defaultPageSize: number;
  readonly onDefaultPageSizeChange: (value: number) => void;
  readonly onTemplateChange: (value: string) => void;
  readonly template: string;
}

function MusicCatalogSettingsSection({
  defaultPageSize,
  onDefaultPageSizeChange,
  onTemplateChange,
  template,
}: MusicCatalogSettingsProps) {
  return (
    <fieldset className="music-settings__row">
      <legend className="sr-only">Catalog table &amp; lookup settings</legend>
      <div className="music-settings__row-grid">
        <div className="music-settings__row-heading">
          <h2 className="music-settings__title">Catalog table &amp; lookup</h2>
          <p className="music-settings__subtitle">Table defaults &amp; links</p>
        </div>
        <div className="music-settings__row-body">
          <div className="music-catalog-settings__form form-stack">
            <div className="field">
              <label htmlFor="music-catalog-default-page-size">Default rows per page</label>
              <select
                aria-describedby="music-catalog-default-page-size-help"
                className="music-settings__select"
                id="music-catalog-default-page-size"
                value={String(defaultPageSize)}
                onChange={(event) => {
                  onDefaultPageSizeChange(Number(event.target.value));
                }}
              >
                <option value="25">25 pieces</option>
                <option value="50">50 pieces</option>
                <option value="100">100 pieces (default)</option>
                <option value="250">250 pieces</option>
              </select>
              <span className="field-help" id="music-catalog-default-page-size-help">
                The initial page size used when opening the Music Catalog table.
              </span>
            </div>
            <div className="field">
              <label htmlFor="music-publisher-template">Publisher search URL template</label>
              <input
                aria-describedby="music-publisher-settings-help"
                id="music-publisher-template"
                placeholder="https://publisher.example/search?catalog={catalogId}&title={title}"
                type="text"
                value={template}
                onChange={(event) => {
                  onTemplateChange(event.target.value);
                }}
              />
              <span className="field-help" id="music-publisher-settings-help">
                Leave blank to hide. Use <code>{"{catalogId}"}</code> and/or{" "}
                <code>{"{title}"}</code> in the URL.
              </span>
            </div>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

interface MusicPracticeSettingsProps {
  readonly lifetimeDays: number;
  readonly onLifetimeChange: (value: number) => void;
}

function MusicPracticeSettingsSection({
  lifetimeDays,
  onLifetimeChange,
}: MusicPracticeSettingsProps) {
  return (
    <fieldset className="music-settings__row">
      <legend className="sr-only">Public practice-player links</legend>
      <div className="music-settings__row-grid">
        <div className="music-settings__row-heading">
          <h2 className="music-settings__title">Public practice-player links</h2>
          <p className="music-settings__subtitle">Link expiry</p>
        </div>
        <div className="music-settings__row-body">
          <label className="music-settings__inline-field" htmlFor="music-practice-lifetime-days">
            <span>Link lifetime (days)</span>
            <NumberInput
              className="music-settings__number-input"
              id="music-practice-lifetime-days"
              min="1"
              max="3650"
              value={lifetimeDays}
              onChange={(event) => {
                onLifetimeChange(Number(event.target.value));
              }}
            />
          </label>
        </div>
      </div>
    </fieldset>
  );
}

interface GenreTableRow {
  readonly id: string;
  readonly isPending: boolean;
  readonly name: string;
  readonly pieceCount: number | null;
}

interface GenreMergeImpact {
  readonly overlapCount: number;
  readonly totalTagAssignments: number;
  readonly uniquePieceCount: number;
}

function computeGenreMergeImpact(
  pieces: readonly OrganizationMusicPiece[],
  sourceLabels: readonly string[],
): GenreMergeImpact {
  const sourceKeys = new Set(sourceLabels.map((label) => genreKey(label)));
  let totalTagAssignments = 0;
  let uniquePieceCount = 0;
  let overlapCount = 0;
  for (const piece of pieces) {
    let matches = 0;
    for (const label of uniqueGenreLabels(piece.genres)) {
      if (sourceKeys.has(genreKey(label))) matches += 1;
    }
    if (matches > 0) {
      uniquePieceCount += 1;
      totalTagAssignments += matches;
      if (matches > 1) overlapCount += 1;
    }
  }
  return { overlapCount, totalTagAssignments, uniquePieceCount };
}

interface MergeGenresDialogProps {
  readonly busy: boolean;
  readonly error: string | null;
  readonly existingGenres: readonly string[];
  readonly genreCounts: ReadonlyMap<string, number>;
  readonly initialTargetLabel: string;
  readonly onClose: () => void;
  readonly onConfirm: (sourceLabels: readonly string[], targetLabel: string) => void;
  readonly open: boolean;
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly sourceLabels: readonly string[];
}

function MergeGenresDialog({
  busy,
  error,
  existingGenres,
  genreCounts,
  initialTargetLabel,
  onClose,
  onConfirm,
  open,
  pieces,
  sourceLabels,
}: MergeGenresDialogProps) {
  const [targetMode, setTargetMode] = useState<"existing" | "custom">("existing");
  const [selectedTarget, setSelectedTarget] = useState(initialTargetLabel);
  const [customTarget, setCustomTarget] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const effectiveTarget = targetMode === "custom" ? customTarget.trim() : selectedTarget;
  const sourceKeySet = useMemo(
    () => new Set(sourceLabels.map((label) => genreKey(label))),
    [sourceLabels],
  );
  const impact = useMemo(
    () => computeGenreMergeImpact(pieces, sourceLabels),
    [pieces, sourceLabels],
  );
  const highestCount = useMemo(
    () => Math.max(0, ...sourceLabels.map((label) => genreCounts.get(genreKey(label)) ?? 0)),
    [genreCounts, sourceLabels],
  );
  const removedLabels = useMemo(
    () => sourceLabels.filter((label) => genreKey(label) !== genreKey(effectiveTarget)),
    [effectiveTarget, sourceLabels],
  );

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy) return;
    if (!effectiveTarget) {
      setLocalError("Enter a destination genre label.");
      return;
    }
    if (
      targetMode === "custom" &&
      existingGenres.some(
        (existing) =>
          !sourceKeySet.has(genreKey(existing)) && genreKey(existing) === genreKey(effectiveTarget),
      )
    ) {
      setLocalError(`A genre named "${effectiveTarget}" already exists.`);
      return;
    }
    setLocalError(null);
    onConfirm(sourceLabels, effectiveTarget);
  }

  const displayError = localError ?? error;

  return (
    <Dialog
      description="Choose an existing label to keep, or create a new combined label. Affected pieces will be updated and duplicate tags removed."
      dirty={targetMode === "custom" && customTarget.trim().length > 0}
      onClose={onClose}
      open={open}
      title={`Merge ${String(sourceLabels.length)} genres`}
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        <div className="music-library-genre-merge__section">
          <p className="music-library-genre-merge__label">Genres to merge</p>
          <div className="music-library-genre-merge__pills">
            {sourceLabels.map((label) => (
              <span className="music-library-genre-merge__pill" key={genreKey(label)}>
                <span>{label}</span>
                <span className="tabular-nums music-library-genre-merge__pill-count">
                  {String(genreCounts.get(genreKey(label)) ?? 0)}
                </span>
              </span>
            ))}
          </div>
        </div>

        <fieldset className="music-library-genre-merge__targets">
          <legend className="music-library-genre-merge__label">Keep as</legend>
          {sourceLabels.map((label) => {
            const count = genreCounts.get(genreKey(label)) ?? 0;
            const checked = targetMode === "existing" && selectedTarget === label;
            return (
              <label
                className={`music-library-genre-merge__option${checked ? " music-library-genre-merge__option--selected" : ""}`}
                key={genreKey(label)}
              >
                <span className="music-library-genre-merge__option-main">
                  <input
                    checked={checked}
                    name="merge-genre-target"
                    onChange={() => {
                      setTargetMode("existing");
                      setSelectedTarget(label);
                      setLocalError(null);
                    }}
                    type="radio"
                  />
                  <span>{label}</span>
                  {highestCount > 0 && count === highestCount ? (
                    <span className="music-library-genre-merge__option-meta">(most used)</span>
                  ) : null}
                </span>
                <span className="tabular-nums music-library-genre-merge__option-meta">
                  {String(count)} piece{count === 1 ? "" : "s"}
                </span>
              </label>
            );
          })}
          <label
            className={`music-library-genre-merge__option${targetMode === "custom" ? " music-library-genre-merge__option--selected" : ""}`}
          >
            <span className="music-library-genre-merge__option-main">
              <input
                checked={targetMode === "custom"}
                name="merge-genre-target"
                onChange={() => {
                  setTargetMode("custom");
                  setLocalError(null);
                }}
                type="radio"
              />
              <span>Create a new combined label</span>
            </span>
          </label>
          {targetMode === "custom" ? (
            <div className="field music-library-genre-merge__custom-field">
              <label htmlFor="music-genre-merge-custom-label">New combined genre label</label>
              <input
                autoFocus
                id="music-genre-merge-custom-label"
                maxLength={100}
                placeholder="e.g. Folk & Americana"
                type="text"
                value={customTarget}
                onChange={(event) => {
                  setCustomTarget(event.target.value);
                  setLocalError(null);
                }}
              />
            </div>
          ) : null}
        </fieldset>

        <div className="music-library-genre-merge__preview" aria-live="polite">
          <p className="music-library-genre-merge__preview-title">Preview</p>
          {effectiveTarget ? (
            <p className="music-library-genre-merge__preview-body">
              Result: <strong>{effectiveTarget}</strong> will have{" "}
              <strong className="tabular-nums">{String(impact.uniquePieceCount)}</strong> piece
              {impact.uniquePieceCount === 1 ? "" : "s"}
              {impact.overlapCount > 0
                ? ` (${String(impact.overlapCount)} piece${impact.overlapCount === 1 ? "" : "s"} had multiple of these tags and will be deduplicated)`
                : ""}
              .{" "}
              {removedLabels.length > 0 ? (
                <>
                  Removed label{removedLabels.length === 1 ? "" : "s"}:{" "}
                  <strong>{removedLabels.join(", ")}</strong>.
                </>
              ) : null}
            </p>
          ) : (
            <p className="music-library-genre-merge__preview-body">
              Enter a name for the new combined genre label to preview the result.
            </p>
          )}
        </div>

        {displayError ? (
          <p className="notice notice--error" role="alert">
            {displayError}
          </p>
        ) : null}

        <div className="dialog__actions">
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy || !effectiveTarget}
            type="submit"
          >
            {busy ? "Merging…" : "Merge genres"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface MusicGenreSettingsProps {
  readonly busyLabel: string | null;
  readonly genreCounts: ReadonlyMap<string, number>;
  readonly genres: readonly string[];
  readonly onAddPending: (labels: readonly string[]) => void;
  readonly onClearPending: () => void;
  readonly onDelete: (label: string) => void;
  readonly onOpenMerge: (sourceLabels: readonly string[], initialTarget?: string) => void;
  readonly onRemovePending: (label: string) => void;
  readonly onRename: (currentLabel: string, newLabel: string) => void;
  readonly onSavePending: () => void;
  readonly onSelectedKeysChange: (next: ReadonlySet<string>) => void;
  readonly pendingGenres: readonly string[];
  readonly selectedKeys: ReadonlySet<string>;
}

function MusicGenreSettingsSection({
  busyLabel,
  genreCounts,
  genres,
  onAddPending,
  onClearPending,
  onDelete,
  onOpenMerge,
  onRemovePending,
  onRename,
  onSavePending,
  onSelectedKeysChange,
  pendingGenres,
  selectedKeys,
}: MusicGenreSettingsProps) {
  const [newLabel, setNewLabel] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [renamingLabel, setRenamingLabel] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  function submitAdd(): void {
    const raw = newLabel.trim();
    if (!raw) return;
    const candidates = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (candidates.length === 0) return;

    for (const candidate of candidates) {
      if (candidate.length > 100) {
        setLocalError(`Genre label "${candidate}" exceeds 100 characters.`);
        return;
      }
    }

    const seenInInput = new Set<string>();
    const toAdd: string[] = [];
    for (const candidate of candidates) {
      const key = genreKey(candidate);
      if (seenInInput.has(key)) {
        setLocalError(`Genre label "${candidate}" is duplicated in your input.`);
        return;
      }
      seenInInput.add(key);
      if (genres.some((existing) => genreKey(existing) === key)) {
        setLocalError(`Genre label "${candidate}" already exists.`);
        return;
      }
      if (pendingGenres.some((pending) => genreKey(pending) === key)) {
        setLocalError(`Genre label "${candidate}" is already staged to be added.`);
        return;
      }
      toAdd.push(candidate);
    }

    if (genres.length + pendingGenres.length + toAdd.length > 100) {
      setLocalError("A maximum of 100 genres is allowed in your catalog.");
      return;
    }

    setLocalError(null);
    onAddPending(toAdd);
    setNewLabel("");
  }

  const submitRename = useCallback((): void => {
    if (!renamingLabel) return;
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === renamingLabel) {
      setRenamingLabel(null);
      return;
    }
    const existingMatch = genres.find(
      (candidate) => candidate !== renamingLabel && genreKey(candidate) === genreKey(trimmed),
    );
    if (existingMatch) {
      setRenamingLabel(null);
      onOpenMerge([renamingLabel, existingMatch], existingMatch);
      return;
    }
    onRename(renamingLabel, trimmed);
    setRenamingLabel(null);
  }, [genres, onOpenMerge, onRename, renamingLabel, renameValue]);

  const savedGenreMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const genre of genres) {
      map.set(genreKey(genre), genre);
    }
    return map;
  }, [genres]);

  const activeSelectedLabels = useMemo(() => {
    const labels: string[] = [];
    for (const key of selectedKeys) {
      const label = savedGenreMap.get(key);
      if (label) labels.push(label);
    }
    return labels;
  }, [savedGenreMap, selectedKeys]);

  const allSelected = genres.length > 0 && activeSelectedLabels.length === genres.length;
  const someSelected = activeSelectedLabels.length > 0 && !allSelected;

  const selectedTagAssignments = useMemo(
    () =>
      activeSelectedLabels.reduce((sum, label) => sum + (genreCounts.get(genreKey(label)) ?? 0), 0),
    [activeSelectedLabels, genreCounts],
  );

  const toggleSelectAll = useCallback(
    (checked: boolean): void => {
      if (checked) {
        onSelectedKeysChange(new Set(genres.map((genre) => genreKey(genre))));
      } else {
        onSelectedKeysChange(new Set());
      }
    },
    [genres, onSelectedKeysChange],
  );

  const toggleSelectRow = useCallback(
    (label: string, checked: boolean): void => {
      const key = genreKey(label);
      const next = new Set(selectedKeys);
      if (checked) next.add(key);
      else next.delete(key);
      onSelectedKeysChange(next);
    },
    [onSelectedKeysChange, selectedKeys],
  );

  const rows: readonly GenreTableRow[] = useMemo(() => {
    const list: GenreTableRow[] = [];
    for (const genre of genres) {
      list.push({
        id: `saved:${genreKey(genre)}`,
        isPending: false,
        name: genre,
        pieceCount: genreCounts.get(genreKey(genre)) ?? 0,
      });
    }
    for (const pending of pendingGenres) {
      list.push({
        id: `pending:${genreKey(pending)}`,
        isPending: true,
        name: pending,
        pieceCount: null,
      });
    }
    return list;
  }, [genreCounts, genres, pendingGenres]);

  const columns: readonly DataTableColumn<GenreTableRow>[] = useMemo(
    () => [
      {
        header: "Select",
        headerContent: (
          <input
            aria-label="Select all genres"
            checked={allSelected}
            className="music-library-genre-table__checkbox"
            disabled={genres.length === 0 || busyLabel !== null}
            onChange={(event) => {
              toggleSelectAll(event.target.checked);
            }}
            ref={(element) => {
              if (element) element.indeterminate = someSelected;
            }}
            type="checkbox"
          />
        ),
        id: "selection",
        mobileLabel: "Select",
        render: (row) =>
          row.isPending ? null : (
            <input
              aria-label={`Select ${row.name} genre`}
              checked={selectedKeys.has(genreKey(row.name))}
              className="music-library-genre-table__checkbox"
              disabled={busyLabel !== null}
              onChange={(event) => {
                toggleSelectRow(row.name, event.target.checked);
              }}
              type="checkbox"
            />
          ),
      },
      {
        header: "Genre",
        id: "name",
        mobileLabel: "Genre",
        render: (row) =>
          renamingLabel === row.name ? (
            <form
              className="music-library-genre-settings__rename"
              onSubmit={(event) => {
                event.preventDefault();
                submitRename();
              }}
            >
              <input
                aria-label={`Rename ${row.name} genre`}
                autoFocus
                maxLength={100}
                type="text"
                value={renameValue}
                onChange={(event) => {
                  setRenameValue(event.target.value);
                }}
              />
              <button
                className="button button--secondary button--small"
                disabled={busyLabel !== null || renameValue.trim() === ""}
                type="submit"
              >
                Save
              </button>
              <button
                className="button button--secondary button--small"
                onClick={() => {
                  setRenamingLabel(null);
                }}
                type="button"
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="music-library-genre-table__name-cell">
              <span>{row.name}</span>
              {row.isPending ? (
                <span className="status-pill status-pill--neutral">Pending</span>
              ) : null}
            </div>
          ),
        sortValue: (row) => row.name.toLowerCase(),
      },
      {
        align: "right",
        header: "Pieces",
        id: "pieceCount",
        mobileLabel: "Pieces",
        render: (row) => <span className="tabular-nums">{row.pieceCount ?? "—"}</span>,
        sortValue: (row) => row.pieceCount ?? -1,
      },
      {
        align: "right",
        header: "Actions",
        id: "actions",
        mobileLabel: "Actions",
        render: (row) => (
          <div className="table-actions">
            {row.isPending ? (
              <button
                aria-label={`Remove pending genre ${row.name}`}
                className="text-button text-button--danger"
                disabled={busyLabel !== null}
                onClick={() => {
                  onRemovePending(row.name);
                }}
                type="button"
              >
                Remove
              </button>
            ) : renamingLabel === row.name ? null : (
              <>
                <button
                  aria-label={`Rename ${row.name} genre`}
                  className="text-button"
                  disabled={busyLabel !== null}
                  onClick={() => {
                    setRenamingLabel(row.name);
                    setRenameValue(row.name);
                  }}
                  type="button"
                >
                  Rename
                </button>
                <button
                  aria-label={`Delete ${row.name} genre`}
                  className="text-button text-button--danger"
                  disabled={busyLabel !== null}
                  onClick={() => {
                    onDelete(row.name);
                  }}
                  type="button"
                >
                  Delete
                </button>
              </>
            )}
          </div>
        ),
      },
    ],
    [
      allSelected,
      busyLabel,
      genres.length,
      onDelete,
      onRemovePending,
      renamingLabel,
      renameValue,
      selectedKeys,
      someSelected,
      submitRename,
      toggleSelectAll,
      toggleSelectRow,
    ],
  );

  return (
    <fieldset className="music-settings__row">
      <legend className="sr-only">Genres in your catalog</legend>
      <div className="music-settings__row-grid">
        <div className="music-settings__row-heading">
          <h2 className="music-settings__title">Genres in your catalog</h2>
          <p className="music-settings__subtitle">Catalog labels</p>
        </div>
        <div className="music-settings__row-body">
          <form
            className="music-library-genre-settings__add field"
            onSubmit={(event) => {
              event.preventDefault();
              submitAdd();
            }}
          >
            <label htmlFor="music-genre-new-label">Add genre labels</label>
            <div className="music-library-genre-settings__add-row">
              <input
                aria-describedby="music-genre-new-label-help"
                id="music-genre-new-label"
                maxLength={100}
                placeholder="e.g. Folk, Gospel, Pop"
                type="text"
                value={newLabel}
                onChange={(event) => {
                  setNewLabel(event.target.value);
                  if (localError) setLocalError(null);
                }}
              />
              <button
                className="button button--secondary button--control-height"
                disabled={busyLabel !== null || newLabel.trim() === ""}
                type="submit"
              >
                Add to list
              </button>
            </div>
            <span className="field-help" id="music-genre-new-label-help">
              Type one or more genre labels (comma-separated) and click &ldquo;Add to list&rdquo; to
              stage them.
            </span>
          </form>
          {localError ? (
            <p className="notice notice--error" role="alert">
              {localError}
            </p>
          ) : null}
          {pendingGenres.length > 0 ? (
            <div
              aria-label="Staged genres"
              className="music-library-genre-settings__staged-banner"
              role="region"
            >
              <p className="music-library-genre-settings__staged-count">
                <strong>{String(pendingGenres.length)}</strong> new genre
                {pendingGenres.length === 1 ? "" : "s"} staged to be saved.
              </p>
              <div className="music-library-genre-settings__staged-actions">
                <button
                  className="button button--primary button--small"
                  disabled={busyLabel !== null}
                  onClick={onSavePending}
                  type="button"
                >
                  {busyLabel === "batch-add"
                    ? "Saving…"
                    : `Save ${String(pendingGenres.length)} new genre${pendingGenres.length === 1 ? "" : "s"}`}
                </button>
                <button
                  className="button button--secondary button--small"
                  disabled={busyLabel !== null}
                  onClick={onClearPending}
                  type="button"
                >
                  Clear staged
                </button>
              </div>
            </div>
          ) : null}
          {activeSelectedLabels.length > 0 ? (
            <div
              aria-label="Selected genres actions"
              className="music-library-genre-settings__selection-bar"
              role="region"
            >
              <p className="music-library-genre-settings__staged-count">
                <strong className="tabular-nums">{String(activeSelectedLabels.length)}</strong>{" "}
                selected
                {activeSelectedLabels.length === 1
                  ? " — select at least one more to merge."
                  : ` (${String(selectedTagAssignments)} total tag assignment${selectedTagAssignments === 1 ? "" : "s"}).`}
              </p>
              <div className="music-library-genre-settings__staged-actions">
                <button
                  className="button button--primary button--small"
                  disabled={activeSelectedLabels.length < 2 || busyLabel !== null}
                  onClick={() => {
                    onOpenMerge(activeSelectedLabels);
                  }}
                  type="button"
                >
                  Merge selected…
                </button>
                <button
                  className="button button--secondary button--small"
                  disabled={busyLabel !== null}
                  onClick={() => {
                    onSelectedKeysChange(new Set());
                  }}
                  type="button"
                >
                  Clear
                </button>
              </div>
            </div>
          ) : null}
          <div className="music-library-genre-table">
            <DataTable
              columns={columns}
              emptyMessage="No genres yet. Add labels above to organize catalog pieces."
              initialSort={{ columnId: "name", direction: "asc" }}
              keySelector={(row) => row.id}
              rows={rows}
            />
          </div>
        </div>
      </div>
    </fieldset>
  );
}

function useMusicLibrarySettingsData(enabled: boolean) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationMusicLibrarySettings(signal),
    queryKey: queryKeys.organization.musicLibrarySettings,
  });
  const musicQuery = useQuery({ ...organizationMusicQueryOptions(), enabled });

  const initialSettings = settingsQuery.data ?? null;
  const pieces = useMemo(() => musicQuery.data ?? [], [musicQuery.data]);
  const loading = enabled && (settingsQuery.isLoading || musicQuery.isLoading);
  const queryError = settingsQuery.error ?? musicQuery.error;
  const loadError = queryError
    ? queryError instanceof AuthApiError
      ? queryError.message
      : "Music library settings could not be loaded."
    : null;

  const setInitialSettings = useCallback(
    (next: OrganizationMusicLibrarySettings) => {
      queryClient.setQueryData(queryKeys.organization.musicLibrarySettings, next);
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.musicLibrarySettings });
    },
    [queryClient],
  );

  const setPieces = useCallback(
    (
      updater: (current: readonly OrganizationMusicPiece[]) => readonly OrganizationMusicPiece[],
    ) => {
      queryClient.setQueryData<OrganizationMusicPiece[]>(
        queryKeys.organization.music,
        (current) => [...updater(current ?? [])],
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.music });
    },
    [queryClient],
  );

  return { initialSettings, loadError, loading, pieces, setInitialSettings, setPieces };
}

export function MusicLibrarySettingsPage({
  enabled,
  navigate,
}: {
  readonly enabled: boolean;
  readonly navigate: (href: string) => void;
}) {
  const { initialSettings, loadError, loading, pieces, setInitialSettings, setPieces } =
    useMusicLibrarySettingsData(enabled);
  const [genreBusy, setGenreBusy] = useState<string | null>(null);
  const [pendingGenres, setPendingGenres] = useState<readonly string[]>([]);
  const [selectedGenreKeys, setSelectedGenreKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [mergeState, setMergeState] = useState<{
    readonly initialTargetLabel: string;
    readonly key: number;
    readonly sourceLabels: readonly string[];
  } | null>(null);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [actionError, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { confirm: requestConfirmation, confirmationDialog } = useConfirmation();

  const error = actionError ?? loadError;

  const {
    draft: settings,
    error: draftError,
    saving,
    updateField,
  } = usePersistedDraft<OrganizationMusicLibrarySettings>({
    initialValue: initialSettings,
    normalize: (item) => ({
      ...item,
      publisherSearchTemplate: item.publisherSearchTemplate.trim(),
    }),
    onSaveSuccess: (saved) => {
      setInitialSettings(saved);
      setSuccess("Music library settings saved.");
    },
    resourceKey: "organization-music-library-settings",
    save: updateOrganizationMusicLibrarySettings,
  });

  const genreCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const piece of pieces) {
      for (const genre of uniqueGenreLabels(piece.genres)) {
        const key = genreKey(genre);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [pieces]);

  const genres = useMemo(() => {
    const labels = new Map<string, string>();
    for (const label of [
      ...(settings?.genres ?? []),
      ...uniqueGenreLabels(pieces.flatMap((piece) => piece.genres)),
    ]) {
      const key = genreKey(label);
      if (!labels.has(key)) labels.set(key, label);
    }
    return [...labels.values()].sort((left, right) => left.localeCompare(right));
  }, [pieces, settings]);

  function mergeUpdatedPieces(updated: readonly OrganizationMusicPiece[]): void {
    // Genre mutations return only affected pieces, not the full catalog.
    if (updated.length === 0) return;
    const updatedById = new Map(updated.map((piece) => [piece.id, piece]));
    setPieces((current) => current.map((piece) => updatedById.get(piece.id) ?? piece));
  }

  async function savePendingGenres(): Promise<void> {
    if (pendingGenres.length === 0 || !settings) return;
    setGenreBusy("batch-add");
    setError(null);
    setSuccess(null);
    try {
      const saved = await batchAddOrganizationMusicGenres({ labels: pendingGenres });
      mergeUpdatedPieces(saved.pieces);
      updateField("genres", saved.settings.genres);
      setInitialSettings(saved.settings);
      setSuccess(
        `${String(pendingGenres.length)} new genre${pendingGenres.length === 1 ? "" : "s"} added.`,
      );
      setPendingGenres([]);
    } catch (caught: unknown) {
      setError(caught instanceof AuthApiError ? caught.message : "The genres could not be added.");
    } finally {
      setGenreBusy(null);
    }
  }

  async function renameGenre(currentLabel: string, newLabel: string): Promise<void> {
    if (
      genres.some(
        (candidate) => candidate !== currentLabel && genreKey(candidate) === genreKey(newLabel),
      ) ||
      pendingGenres.some((candidate) => genreKey(candidate) === genreKey(newLabel))
    ) {
      setError("That genre label already exists.");
      return;
    }
    setGenreBusy(currentLabel);
    setError(null);
    setSuccess(null);
    try {
      const saved = await renameOrganizationMusicGenre({ currentLabel, newLabel });
      mergeUpdatedPieces(saved.pieces);
      updateField("genres", saved.settings.genres);
      setInitialSettings(saved.settings);
      setSuccess("Genre renamed.");
    } catch (caught: unknown) {
      setError(caught instanceof AuthApiError ? caught.message : "The genre could not be renamed.");
    } finally {
      setGenreBusy(null);
    }
  }

  function openMergeDialog(sourceLabels: readonly string[], initialTarget?: string): void {
    const sorted = [...sourceLabels].sort(
      (left, right) =>
        (genreCounts.get(genreKey(right)) ?? 0) - (genreCounts.get(genreKey(left)) ?? 0) ||
        left.localeCompare(right),
    );
    const defaultTarget =
      initialTarget && sorted.includes(initialTarget) ? initialTarget : (sorted[0] ?? "");
    setMergeError(null);
    setMergeState((current) => ({
      initialTargetLabel: defaultTarget,
      key: (current?.key ?? 0) + 1,
      sourceLabels: sorted,
    }));
  }

  async function confirmMergeGenres(
    sourceLabels: readonly string[],
    targetLabel: string,
  ): Promise<void> {
    setGenreBusy("merge");
    setMergeError(null);
    setError(null);
    setSuccess(null);
    try {
      const saved = await mergeOrganizationMusicGenres({ sourceLabels, targetLabel });
      mergeUpdatedPieces(saved.pieces);
      updateField("genres", saved.settings.genres);
      setInitialSettings(saved.settings);
      const removed = sourceLabels.filter((label) => genreKey(label) !== genreKey(targetLabel));
      setSelectedGenreKeys(new Set());
      setMergeState(null);
      setSuccess(
        `Merged ${removed.map((label) => `"${label}"`).join(", ")} into "${targetLabel}".`,
      );
    } catch (caught: unknown) {
      setMergeError(
        caught instanceof AuthApiError ? caught.message : "The genres could not be merged.",
      );
    } finally {
      setGenreBusy(null);
    }
  }

  async function removeGenre(label: string): Promise<void> {
    const count = genreCounts.get(genreKey(label)) ?? 0;
    const confirmed = await requestConfirmation({
      confirmLabel: "Remove genre",
      description:
        count > 0
          ? `This removes ${label} from ${String(count)} catalog piece${count === 1 ? "" : "s"}.`
          : `This removes the ${label} genre label from your catalog.`,
      destructive: true,
      title: `Remove ${label}?`,
    });
    if (!confirmed) return;
    setGenreBusy(label);
    setError(null);
    setSuccess(null);
    try {
      const saved = await deleteOrganizationMusicGenre({ label });
      mergeUpdatedPieces(saved.pieces);
      updateField("genres", saved.settings.genres);
      setInitialSettings(saved.settings);
      setSuccess("Genre removed.");
    } catch (caught: unknown) {
      setError(caught instanceof AuthApiError ? caught.message : "The genre could not be removed.");
    } finally {
      setGenreBusy(null);
    }
  }

  const effectiveError = error ?? draftError;

  if (!enabled) {
    return (
      <OrganizationMfaPrompt message="Verify Organization MFA to change Music library settings." />
    );
  }

  return (
    <section
      className="account-section music-library-settings-section"
      aria-label="Music library settings"
    >
      <nav className="music-library-tabs" aria-label="Music library sections">
        <AppLink href="/admin/library" onNavigate={navigate}>
          Music Catalog
        </AppLink>
        <AppLink href="/admin/library?view=credits" onNavigate={navigate}>
          Composers &amp; arrangers
        </AppLink>
        <AppLink ariaCurrent="page" href="/admin/library/settings" onNavigate={navigate}>
          Library Settings <span className="sr-only">(current)</span>
        </AppLink>
      </nav>
      {confirmationDialog}
      {loading ? <p role="status">Loading music library settings…</p> : null}
      {effectiveError ? (
        <p className="notice notice--error" role="alert">
          {effectiveError}
        </p>
      ) : null}
      {success ? (
        <p className="notice notice--success" role="status">
          {success}
        </p>
      ) : null}
      {settings ? (
        <div className="music-settings">
          <div className="music-settings__panel">
            <MusicGenreSettingsSection
              busyLabel={genreBusy}
              genreCounts={genreCounts}
              genres={genres}
              onAddPending={(labels) => {
                setPendingGenres((current) => [...current, ...labels]);
                setError(null);
                setSuccess(null);
              }}
              onClearPending={() => {
                setPendingGenres([]);
              }}
              onDelete={(label) => {
                void removeGenre(label);
              }}
              onOpenMerge={openMergeDialog}
              onRemovePending={(label) => {
                setPendingGenres((current) =>
                  current.filter((item) => genreKey(item) !== genreKey(label)),
                );
              }}
              onRename={(currentLabel, newLabel) => {
                void renameGenre(currentLabel, newLabel);
              }}
              onSavePending={() => {
                void savePendingGenres();
              }}
              onSelectedKeysChange={setSelectedGenreKeys}
              pendingGenres={pendingGenres}
              selectedKeys={selectedGenreKeys}
            />
            <MusicCatalogSettingsSection
              defaultPageSize={settings.defaultPageSize}
              onDefaultPageSizeChange={(value) => {
                updateField("defaultPageSize", value);
                setError(null);
                setSuccess(null);
              }}
              onTemplateChange={(value) => {
                updateField("publisherSearchTemplate", value);
                setError(null);
                setSuccess(null);
              }}
              template={settings.publisherSearchTemplate}
            />
            <LoudnessAnalysisPanel
              pieces={pieces}
              navigate={navigate}
              targetLufs={settings.practiceLoudnessTargetLufs ?? -18}
              saving={saving}
              onTargetChange={(value) => {
                updateField("practiceLoudnessTargetLufs", value);
              }}
              onPieceSaved={(piece) => {
                mergeUpdatedPieces([piece]);
              }}
            />
            <MusicPracticeSettingsSection
              lifetimeDays={settings.practicePlayerLinkLifetimeDays}
              onLifetimeChange={(value) => {
                updateField("practicePlayerLinkLifetimeDays", value);
                setError(null);
                setSuccess(null);
              }}
            />
          </div>
        </div>
      ) : null}
      {mergeState ? (
        <MergeGenresDialog
          busy={genreBusy === "merge"}
          error={mergeError}
          existingGenres={genres}
          genreCounts={genreCounts}
          initialTargetLabel={mergeState.initialTargetLabel}
          key={mergeState.key}
          onClose={() => {
            if (genreBusy === "merge") return;
            setMergeState(null);
            setMergeError(null);
          }}
          onConfirm={(sourceLabels, targetLabel) => {
            void confirmMergeGenres(sourceLabels, targetLabel);
          }}
          open={true}
          pieces={pieces}
          sourceLabels={mergeState.sourceLabels}
        />
      ) : null}
    </section>
  );
}
