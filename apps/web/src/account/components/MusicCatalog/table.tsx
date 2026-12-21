import { sortMusicMovements } from "@choir/domain";
import type { OrganizationMusicPiece, OrganizationRosterConfiguration } from "@choir/contracts";
import { DataTable } from "@choir/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildMusicPublisherSearchUrl } from "../../musicPublisherSearch";

import { GenreChips } from "./shared";
import {
  composerText,
  durationText,
  genreKey,
  pieceTrackCount,
  type MusicCreditFilter,
} from "./utils";

import { MusicTableTrackPlayer } from "./performances";

function mobilePieceFacts(piece: OrganizationMusicPiece): readonly string[] {
  const duration = durationText(piece.durationSeconds);
  const facts: string[] = [];
  if (duration) facts.push(duration);
  if (piece.performanceCount > 0) facts.push(`${String(piece.performanceCount)} perf.`);
  if (piece.copies !== null) facts.push(`${String(piece.copies)} copies`);
  return facts;
}

export function MusicCatalogTable({
  creditFilter,
  defaultPageSize = 100,
  genreFilterMode,
  showUncategorized,
  onError,
  onPieceSaved,
  onDeselectMany,
  onEdit,
  onSelectMany,
  onToggleSelection,
  pieces,
  publisherSearchTemplate,
  rosterConfiguration,
  search,
  selectedIds,
  selectedGenres,
}: {
  readonly creditFilter?: MusicCreditFilter | null | undefined;
  readonly defaultPageSize?: number | undefined;
  readonly genreFilterMode: "and" | "or";
  readonly showUncategorized: boolean;
  readonly onError?: ((error: string) => void) | undefined;
  readonly onPieceSaved?: ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly onDeselectMany: (pieceIds: readonly string[]) => void;
  readonly onEdit: (piece: OrganizationMusicPiece) => void;
  readonly onSelectMany: (pieceIds: readonly string[]) => void;
  readonly onToggleSelection: (pieceId: string) => void;
  readonly pieces: readonly OrganizationMusicPiece[];
  readonly publisherSearchTemplate: string;
  readonly rosterConfiguration?: OrganizationRosterConfiguration | null | undefined;
  readonly search: string;
  readonly selectedIds: readonly string[];
  readonly selectedGenres: readonly string[];
}) {
  const parents = useMemo(() => new Map(pieces.map((piece) => [piece.id, piece])), [pieces]);
  const visiblePieces = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    const selected = selectedGenres.map(genreKey);
    const matchesPiece = (piece: OrganizationMusicPiece): boolean => {
      const matchesSearch = [
        piece.title,
        piece.composer,
        piece.arranger,
        piece.catalogId,
        ...piece.genres,
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(needle);
      const pieceGenres = piece.genres.map(genreKey);
      const matchesGenres = showUncategorized
        ? pieceGenres.length === 0
        : selected.length === 0 ||
          (genreFilterMode === "and"
            ? selected.every((genre) => pieceGenres.includes(genre))
            : selected.some((genre) => pieceGenres.includes(genre)));
      const matchesCredit = (() => {
        if (!creditFilter?.name.trim()) return true;
        const target = creditFilter.name.trim();
        if (creditFilter.role === "composer") {
          return piece.composer.trim() === target;
        }
        if (creditFilter.role === "arranger") {
          return piece.arranger.trim() === target;
        }
        return piece.composer.trim() === target || piece.arranger.trim() === target;
      })();
      return matchesSearch && matchesGenres && matchesCredit;
    };
    const matchingIds = new Set(pieces.filter(matchesPiece).map((piece) => piece.id));
    const childrenByParent = new Map<string, OrganizationMusicPiece[]>();
    pieces.forEach((piece) => {
      if (!piece.parentId) return;
      const children = childrenByParent.get(piece.parentId) ?? [];
      children.push(piece);
      childrenByParent.set(piece.parentId, children);
    });
    const visiblePieces: OrganizationMusicPiece[] = [];
    const includedIds = new Set<string>();
    pieces
      .filter((piece) => !piece.parentId)
      .forEach((parent) => {
        const matchingChildren = sortMusicMovements(
          (childrenByParent.get(parent.id) ?? []).filter((child) => matchingIds.has(child.id)),
          parent.movementOrder,
        );
        if (!matchingIds.has(parent.id) && matchingChildren.length === 0) return;
        visiblePieces.push(parent);
        includedIds.add(parent.id);
        matchingChildren.forEach((child) => {
          visiblePieces.push(child);
          includedIds.add(child.id);
        });
      });
    pieces.forEach((piece) => {
      if (!includedIds.has(piece.id) && matchingIds.has(piece.id)) visiblePieces.push(piece);
    });
    return visiblePieces;
  }, [creditFilter, genreFilterMode, pieces, search, selectedGenres, showUncategorized]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync default page size from settings
    setPageSize(defaultPageSize);
  }, [defaultPageSize]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset page on filter change
    setPage(1);
  }, [
    creditFilter?.name,
    creditFilter?.role,
    genreFilterMode,
    search,
    selectedGenres,
    showUncategorized,
  ]);

  const sortParent = (piece: OrganizationMusicPiece): OrganizationMusicPiece =>
    piece.parentId ? (parents.get(piece.parentId) ?? piece) : piece;
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedVisibleCount = visiblePieces.reduce(
    (count, piece) => count + (selectedIdSet.has(piece.id) ? 1 : 0),
    0,
  );
  const allVisibleSelected =
    visiblePieces.length > 0 && selectedVisibleCount === visiblePieces.length;
  const someVisibleSelected = selectedVisibleCount > 0;
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected && !allVisibleSelected;
    }
  }, [allVisibleSelected, someVisibleSelected]);

  return (
    <div className="music-catalog-table">
      {visiblePieces.length > 0 ? (
        <div className="music-catalog-mobile-bar">
          <label className="checkbox-label music-catalog-mobile-bar__select-all">
            <input
              aria-label="Select all matching music pieces"
              checked={allVisibleSelected}
              className="music-catalog-select-checkbox"
              type="checkbox"
              onChange={(event) => {
                const ids = visiblePieces.map(({ id }) => id);
                if (event.target.checked) onSelectMany(ids);
                else onDeselectMany(ids);
              }}
            />
            <span>Select all</span>
          </label>
          <span className="music-catalog-mobile-bar__count">
            {visiblePieces.length} {visiblePieces.length === 1 ? "piece" : "pieces"}
          </span>
        </div>
      ) : null}
      <DataTable
        columns={[
          {
            header: "Select",
            headerContent: (
              <input
                ref={selectAllRef}
                aria-label="Select all matching music pieces"
                aria-checked={allVisibleSelected ? "true" : someVisibleSelected ? "mixed" : "false"}
                checked={allVisibleSelected}
                className="music-catalog-select-checkbox"
                disabled={visiblePieces.length === 0}
                type="checkbox"
                onChange={(event) => {
                  const ids = visiblePieces.map(({ id }) => id);
                  if (event.target.checked) onSelectMany(ids);
                  else onDeselectMany(ids);
                }}
              />
            ),
            id: "select",
            mobileLabel: "Select",
            render: (piece) => (
              <input
                aria-label={`Select ${piece.title}`}
                checked={selectedIdSet.has(piece.id)}
                className="music-catalog-select-checkbox"
                type="checkbox"
                onChange={() => {
                  onToggleSelection(piece.id);
                }}
              />
            ),
          },
          {
            header: "Title",
            id: "title",
            render: (piece) => (
              <div className="music-table-title">
                <strong>{piece.parentId ? `↳ ${piece.title}` : piece.title}</strong>
                {piece.parentId ? (
                  <small>Movement of {parents.get(piece.parentId)?.title ?? "Unknown work"}</small>
                ) : null}
                {piece.genres.length > 0 ? <GenreChips genres={piece.genres} /> : null}
              </div>
            ),
            sortValue: (piece) => sortParent(piece).title,
          },
          {
            header: "Composer / arranger",
            id: "composer",
            render: composerText,
            sortValue: (piece) => composerText(sortParent(piece)),
          },
          {
            header: "Catalog ID",
            id: "catalogId",
            render: (piece) => piece.catalogId || "—",
            sortValue: (piece) => sortParent(piece).catalogId,
          },
          {
            header: "Publisher",
            id: "publisher",
            render: (piece) => {
              const url = buildMusicPublisherSearchUrl(
                publisherSearchTemplate,
                piece.catalogId,
                piece.title,
              );
              const searchLabel = piece.catalogId.trim() || piece.title.trim();
              return url ? (
                <a
                  aria-label={`Search ${searchLabel} on the publisher website`}
                  className="music-publisher-search-link"
                  href={url}
                  rel="noreferrer"
                  target="_blank"
                >
                  Search
                </a>
              ) : (
                "—"
              );
            },
            sortValue: (piece) => sortParent(piece).catalogId,
          },
          {
            header: "Duration",
            id: "duration",
            render: (piece) => durationText(piece.durationSeconds) || "—",
            sortValue: (piece) => sortParent(piece).durationSeconds,
          },
          {
            header: "Performances",
            id: "performances",
            render: (piece) => piece.performanceCount || "—",
            sortValue: (piece) => sortParent(piece).performanceCount,
          },
          {
            header: "Last performed",
            id: "lastPerformed",
            render: (piece) =>
              piece.lastPerformedAt ? new Date(piece.lastPerformedAt).toLocaleDateString() : "—",
            sortValue: (piece) => sortParent(piece).lastPerformedAt,
          },
          {
            header: "Play",
            id: "play",
            render: (piece) => (
              <MusicTableTrackPlayer
                configuration={rosterConfiguration}
                onError={onError}
                onSaved={onPieceSaved}
                piece={piece}
              />
            ),
            sortValue: (piece) => pieceTrackCount(piece),
          },
          {
            header: "Copies",
            id: "copies",
            render: (piece) => (piece.copies === null ? "—" : String(piece.copies)),
            sortValue: (piece) => sortParent(piece).copies ?? -1,
          },
          {
            header: "Actions",
            id: "actions",
            mobileLabel: "Manage",
            render: (piece) => (
              <button
                aria-label={`Edit music piece: ${piece.title}`}
                className="text-button"
                onClick={() => {
                  onEdit(piece);
                }}
                type="button"
              >
                Edit
              </button>
            ),
          },
        ]}
        emptyMessage="No music pieces match this catalog search."
        initialSort={{ columnId: "title", direction: "asc" }}
        keySelector={(piece) => piece.id}
        onRowClick={onEdit}
        pagination={{
          onPageChange: setPage,
          onPageSizeChange: (nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          },
          page,
          pageSize,
          pageSizeOptions: [25, 50, 100, 250],
        }}
        renderMobileCard={(piece) => {
          const credits = composerText(piece);
          const facts = mobilePieceFacts(piece);
          const hasTracks = pieceTrackCount(piece) > 0;
          return (
            <div className="music-mobile-card">
              <div className="music-mobile-card__top">
                <div className="music-mobile-card__lead">
                  <input
                    aria-label={`Select ${piece.title}`}
                    checked={selectedIdSet.has(piece.id)}
                    className="music-catalog-select-checkbox music-mobile-card__checkbox"
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                    type="checkbox"
                    onChange={() => {
                      onToggleSelection(piece.id);
                    }}
                  />
                  <div className="music-mobile-card__body">
                    <div className="music-mobile-card__title-row">
                      <strong className="music-mobile-card__title">
                        {piece.parentId ? `↳ ${piece.title}` : piece.title}
                      </strong>
                      {piece.catalogId ? (
                        <span className="music-mobile-card__catalog-id">{piece.catalogId}</span>
                      ) : null}
                    </div>
                    {piece.parentId ? (
                      <small className="music-mobile-card__parent">
                        Movement of {parents.get(piece.parentId)?.title ?? "Unknown work"}
                      </small>
                    ) : null}
                    {credits && credits !== "—" ? (
                      <p className="music-mobile-card__credits">{credits}</p>
                    ) : null}
                  </div>
                </div>
                {hasTracks ? (
                  <div className="music-mobile-card__player">
                    <MusicTableTrackPlayer
                      configuration={rosterConfiguration}
                      onError={onError}
                      onSaved={onPieceSaved}
                      piece={piece}
                    />
                  </div>
                ) : (
                  <span aria-hidden="true" className="music-mobile-card__chevron">
                    ›
                  </span>
                )}
              </div>
              {piece.genres.length > 0 || facts.length > 0 ? (
                <div className="music-mobile-card__footer">
                  {piece.genres.length > 0 ? <GenreChips genres={piece.genres} /> : null}
                  {facts.length > 0 ? (
                    <span className="music-mobile-card__facts">{facts.join(" · ")}</span>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        }}
        rowLabel={(piece) => `Edit music piece: ${piece.title}`}
        rows={visiblePieces}
      />
    </div>
  );
}

export function SectionBuckets({
  configuration,
  onChange,
  selected,
}: {
  readonly configuration: OrganizationRosterConfiguration;
  readonly onChange: (sections: string[]) => void;
  readonly selected: readonly string[];
}) {
  const available = configuration.sections.filter(({ trackOnly }) => !trackOnly);
  return (
    <fieldset className="music-section-buckets">
      <legend>Sections using this music</legend>
      {available.map((section) => (
        <label className="checkbox-row" key={section.code}>
          <input
            checked={selected.includes(section.code)}
            type="checkbox"
            onChange={(event) => {
              onChange(
                event.target.checked
                  ? [...selected, section.code]
                  : selected.filter((code) => code !== section.code),
              );
            }}
          />
          {section.name} ({section.code})
        </label>
      ))}
    </fieldset>
  );
}
