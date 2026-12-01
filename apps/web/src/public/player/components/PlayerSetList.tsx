import { learningTrackFileName } from "@choir/domain";
import { DropdownMenu } from "@choir/ui";
import { useEffect, useRef } from "react";

import { displayTrackName, sortVoiceParts } from "../../playerVoiceParts";
import { formatTrackKey, resolveEffectiveTrack } from "../format";
import type { PracticeTrackSource } from "../source";
import type { PlayerPlaylistItem, ResolvedTrack } from "../types";
import { PlayerPinIcon } from "./PlayerPinIcon";

function PlayerSetListActions({
  item,
  mobilePicker,
  offlineIds,
  onRemoveOfflineCopy,
  onSaveOfflineCopy,
  online,
  pendingOfflineIds,
  source,
  track,
  trackLabels,
}: {
  readonly item: PlayerPlaylistItem;
  readonly mobilePicker: boolean;
  readonly offlineIds: ReadonlySet<string>;
  readonly onRemoveOfflineCopy: (fileId: string) => void;
  readonly onSaveOfflineCopy: (fileId: string) => void;
  readonly online: boolean;
  readonly pendingOfflineIds: ReadonlySet<string>;
  readonly source: PracticeTrackSource;
  readonly track: ResolvedTrack;
  readonly trackLabels?: Readonly<Record<string, string>> | undefined;
}) {
  const savedOffline = offlineIds.has(track.fileId);
  const saving = pendingOfflineIds.has(track.fileId);
  const mediaUrl = source.mediaUrl(track.fileId);
  const downloadFileName = learningTrackFileName(item.title, track.key, trackLabels);
  if (mobilePicker) {
    return (
      <DropdownMenu
        accessibleLabel={`Track options for ${item.title}`}
        contentClassName="public-player__piece-track-picker-options"
        disablePortal
        items={[
          { download: downloadFileName, href: mediaUrl, label: "Download file" },
          ...(savedOffline
            ? [
                {
                  label: "Remove offline copy",
                  onSelect: () => {
                    onRemoveOfflineCopy(track.fileId);
                  },
                },
              ]
            : online && !saving
              ? [
                  {
                    label: "Save offline",
                    onSelect: () => {
                      onSaveOfflineCopy(track.fileId);
                    },
                  },
                ]
              : []),
        ]}
        trigger={
          <button className="public-player__track-options" type="button">
            <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24" width="24" height="24">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        }
      />
    );
  }

  return (
    <div className="public-player__set-list-actions">
      <a
        aria-label={`Download ${item.title}`}
        className="button button--secondary button--small public-player__download-btn"
        download={downloadFileName}
        href={mediaUrl}
      >
        Download
      </a>
      {savedOffline ? (
        <span className="public-player__offline-row">
          <span className="public-player__offline-pill">Saved offline</span>
          <button
            className="text-button"
            onClick={() => {
              onRemoveOfflineCopy(track.fileId);
            }}
            type="button"
          >
            Remove
          </button>
        </span>
      ) : saving ? (
        <span className="public-player__offline-pill" role="status">
          Saving…
        </span>
      ) : online ? (
        <button
          className="text-button"
          onClick={() => {
            onSaveOfflineCopy(track.fileId);
          }}
          type="button"
        >
          Save offline
        </button>
      ) : null}
    </div>
  );
}

function PlayerPieceTrackPicker({
  activeTrackKey,
  availableKeys,
  item,
  mobilePicker,
  onPinPieceTrack,
  track,
  trackLabels,
}: {
  readonly activeTrackKey: string;
  readonly availableKeys: readonly string[];
  readonly item: PlayerPlaylistItem;
  readonly mobilePicker: boolean;
  readonly onPinPieceTrack: (pieceId: string, trackKey: string | null) => void;
  readonly track: ResolvedTrack;
  readonly trackLabels?: Readonly<Record<string, string>> | undefined;
}) {
  const pieceId = item.pieceId;
  if (!pieceId) return null;

  const defaultTrack = track.pinned ? resolveEffectiveTrack(item, activeTrackKey, null) : track;
  const defaultTrackLabel = defaultTrack
    ? `${formatTrackKey(defaultTrack.key)}${defaultTrack.fallback ? " fallback" : ""}`
    : displayTrackName(activeTrackKey, trackLabels);
  const trackLabel =
    track.fallback && !track.pinned
      ? `${formatTrackKey(track.key)} fallback`
      : formatTrackKey(track.key);
  const partName = displayTrackName(track.key, trackLabels);
  const partStatus = track.pinned
    ? `Pinned to ${partName}`
    : `Following default, ${mobilePicker ? partName : trackLabel}`;

  return (
    <DropdownMenu
      accessibleLabel={`${mobilePicker ? `Part ${partName}. ` : ""}${partStatus} for ${item.title}. Choose track for this song`}
      contentClassName="public-player__piece-track-picker-options"
      disablePortal={mobilePicker}
      items={[
        {
          current: !track.pinned,
          id: "default",
          label: `Follow default (${defaultTrackLabel})`,
          onSelect: () => {
            onPinPieceTrack(pieceId, null);
          },
        },
        ...availableKeys.map((key) => ({
          current: track.pinned === true && track.key === key,
          id: `track:${key}`,
          label: displayTrackName(key, trackLabels),
          onSelect: () => {
            onPinPieceTrack(pieceId, key);
          },
        })),
      ]}
      trigger={
        <button
          className={`public-player__item-track public-player__piece-track-picker-trigger${track.pinned ? " public-player__item-track--pinned" : ""}`}
          type="button"
        >
          {track.pinned ? <PlayerPinIcon /> : null}
          {mobilePicker ? (
            <span className="public-player__song-part">
              <small>Part</small>
              <span>{partName}</span>
            </span>
          ) : (
            trackLabel
          )}
        </button>
      }
    />
  );
}

function PlayerSetListItemStatus({
  item,
  showTrackLabel,
  track,
}: {
  readonly item: PlayerPlaylistItem;
  readonly showTrackLabel: boolean;
  readonly track: ResolvedTrack | null;
}) {
  if (track) {
    if (!showTrackLabel) return null;
    return (
      <span
        className={`public-player__item-track${track.pinned ? " public-player__item-track--pinned" : ""}`}
      >
        {track.pinned ? (
          <>
            <PlayerPinIcon />{" "}
          </>
        ) : null}
        {track.fallback && !track.pinned
          ? `${formatTrackKey(track.key)} fallback`
          : formatTrackKey(track.key)}
      </span>
    );
  }
  if (item.type === "intermission") {
    return (
      <span className="public-player__item-track public-player__item-track--cue">Intermission</span>
    );
  }
  if (!item.pieceId && item.type !== "song") {
    return (
      <span className="public-player__item-track public-player__item-track--cue">Program cue</span>
    );
  }
  return (
    <span className="public-player__item-track public-player__item-track--unavailable">
      Unavailable
    </span>
  );
}

function PlayerSetListRowStatus({
  active,
  hasPartPicker,
  item,
  mobilePicker,
  offlineIds,
  pendingOfflineIds,
  track,
}: {
  readonly active: boolean;
  readonly hasPartPicker: boolean;
  readonly item: PlayerPlaylistItem;
  readonly mobilePicker: boolean;
  readonly offlineIds: ReadonlySet<string>;
  readonly pendingOfflineIds: ReadonlySet<string>;
  readonly track: ResolvedTrack | null;
}) {
  const fileId = mobilePicker ? track?.fileId : undefined;
  const showTrackLabel = !hasPartPicker || (mobilePicker && track?.fallback === true);

  return (
    <span className="public-player__set-list-item-status">
      {active ? <span className="public-player__now-playing-pill">Now Playing</span> : null}
      <PlayerSetListItemStatus item={item} showTrackLabel={showTrackLabel} track={track} />
      {fileId && offlineIds.has(fileId) ? (
        <span className="public-player__song-offline-status">Saved offline</span>
      ) : fileId && pendingOfflineIds.has(fileId) ? (
        <span className="public-player__song-offline-status" role="status">
          Saving…
        </span>
      ) : null}
    </span>
  );
}

function PlayerSetListRow({
  activeTrackKey,
  activeRowRef,
  currentIndex,
  item,
  mobilePicker,
  offlineIds,
  onPinPieceTrack,
  onRemoveOfflineCopy,
  onSaveOfflineCopy,
  onSelectItem,
  online,
  pendingOfflineIds,
  playableItemIndices,
  pinnedTracksByPieceId,
  source,
  trackLabels,
}: {
  readonly activeTrackKey: string;
  readonly activeRowRef: { current: HTMLLIElement | null };
  readonly currentIndex: number;
  readonly item: PlayerPlaylistItem;
  readonly mobilePicker: boolean;
  readonly offlineIds: ReadonlySet<string>;
  readonly onPinPieceTrack?: ((pieceId: string, trackKey: string | null) => void) | undefined;
  readonly onRemoveOfflineCopy: (fileId: string) => void;
  readonly onSaveOfflineCopy: (fileId: string) => void;
  readonly onSelectItem: (itemIndex: number) => void;
  readonly online: boolean;
  readonly pendingOfflineIds: ReadonlySet<string>;
  readonly playableItemIndices: ReadonlyMap<PlayerPlaylistItem, number>;
  readonly pinnedTracksByPieceId: Readonly<Record<string, string>>;
  readonly source: PracticeTrackSource;
  readonly trackLabels?: Readonly<Record<string, string>> | undefined;
}) {
  const track = resolveEffectiveTrack(
    item,
    activeTrackKey,
    item.pieceId ? pinnedTracksByPieceId[item.pieceId] : undefined,
  );
  const availableKeys = sortVoiceParts(
    Object.entries(item.trackFileIds)
      .filter(([, fileId]) => typeof fileId === "string" && fileId.trim().length > 0)
      .map(([key]) => key),
  );
  const itemIndex = playableItemIndices.get(item) ?? -1;
  const active = itemIndex === currentIndex && currentIndex !== -1;
  const partPicker =
    track && item.pieceId && availableKeys.length > 1 && onPinPieceTrack ? (
      <PlayerPieceTrackPicker
        activeTrackKey={activeTrackKey}
        availableKeys={availableKeys}
        item={item}
        mobilePicker={mobilePicker}
        onPinPieceTrack={onPinPieceTrack}
        track={track}
        trackLabels={trackLabels}
      />
    ) : null;

  return (
    <li className={active ? "is-active" : undefined} ref={active ? activeRowRef : undefined}>
      <button
        aria-current={active ? "true" : undefined}
        className={`public-player__set-list-item${mobilePicker ? " public-player__set-list-item--mobile-picker" : ""}`}
        disabled={track === null}
        onClick={() => {
          onSelectItem(itemIndex);
        }}
        type="button"
      >
        <span className="public-player__set-list-item-main">
          <strong>{item.title}</strong>
          {item.composer ? <small>{item.composer}</small> : null}
        </span>
        <PlayerSetListRowStatus
          active={active}
          hasPartPicker={Boolean(partPicker)}
          item={item}
          mobilePicker={mobilePicker}
          offlineIds={offlineIds}
          pendingOfflineIds={pendingOfflineIds}
          track={track}
        />
      </button>
      {partPicker}
      {track ? (
        <PlayerSetListActions
          item={item}
          mobilePicker={mobilePicker}
          offlineIds={offlineIds}
          onRemoveOfflineCopy={onRemoveOfflineCopy}
          onSaveOfflineCopy={onSaveOfflineCopy}
          online={online}
          pendingOfflineIds={pendingOfflineIds}
          source={source}
          track={track}
          trackLabels={trackLabels}
        />
      ) : null}
    </li>
  );
}

export function PlayerSetList({
  activeTrackKey,
  autoRevealActive = false,
  currentIndex,
  isSetList = true,
  items,
  offlineIds,
  onRemoveOfflineCopy,
  onSaveOfflineCopy,
  onPinPieceTrack,
  onSelectItem,
  online,
  pendingOfflineIds,
  playableItems,
  presentation = "card",
  source,
  pinnedTracksByPieceId = {},
  trackLabels,
}: {
  readonly activeTrackKey: string;
  readonly autoRevealActive?: boolean;
  readonly currentIndex: number;
  readonly isSetList?: boolean;
  readonly items: readonly PlayerPlaylistItem[];
  readonly offlineIds: ReadonlySet<string>;
  readonly onRemoveOfflineCopy: (fileId: string) => void;
  readonly onSaveOfflineCopy: (fileId: string) => void;
  readonly onPinPieceTrack?: ((pieceId: string, trackKey: string | null) => void) | undefined;
  readonly onSelectItem: (itemIndex: number) => void;
  readonly online: boolean;
  readonly pendingOfflineIds: ReadonlySet<string>;
  readonly playableItems: readonly PlayerPlaylistItem[];
  readonly presentation?: "card" | "mobile-picker";
  readonly source: PracticeTrackSource;
  readonly pinnedTracksByPieceId?: Readonly<Record<string, string>> | undefined;
  readonly trackLabels?: Readonly<Record<string, string>> | undefined;
}) {
  const activeRowRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (presentation !== "mobile-picker" || !autoRevealActive) return;
    const activeRow = activeRowRef.current;
    if (activeRow && typeof activeRow.scrollIntoView === "function") {
      activeRow.scrollIntoView({ block: "nearest" });
    }
  }, [autoRevealActive, currentIndex, presentation]);

  const mobilePicker = presentation === "mobile-picker";
  const playableItemIndices = new Map<PlayerPlaylistItem, number>();
  playableItems.forEach((item, index) => {
    if (!playableItemIndices.has(item)) playableItemIndices.set(item, index);
  });

  return (
    <section
      aria-label={mobilePicker ? (isSetList ? "Set List tracks" : "Library tracks") : undefined}
      aria-labelledby={mobilePicker ? undefined : "public-player-set-list"}
      className={`public-player__set-list${mobilePicker ? " public-player__set-list--mobile-picker" : ""}`}
    >
      {mobilePicker ? null : (
        <>
          <div className="public-player__set-list-heading">
            <div>
              <h2 id="public-player-set-list">{isSetList ? "Set List" : "Library tracks"}</h2>
              <p>
                {String(items.length)} {isSetList ? "tracks in program order" : "tracks"}
              </p>
            </div>
          </div>
          <p className="public-player__set-list-help">
            {isSetList
              ? "Choose a track to start practicing. Part and section tracks fall back to an available recording when a specific track is not available."
              : "Choose a track from the library. Tracks fall back to an available recording when your assigned part is not recorded."}
          </p>
        </>
      )}
      <ol
        className={`public-player__queue-list${mobilePicker ? " public-player__queue-list--mobile-picker" : ""}`}
      >
        {items.map((item, index) => (
          <PlayerSetListRow
            activeTrackKey={activeTrackKey}
            activeRowRef={activeRowRef}
            currentIndex={currentIndex}
            item={item}
            key={`${item.pieceId ?? item.title}-${String(index)}`}
            mobilePicker={mobilePicker}
            offlineIds={offlineIds}
            onPinPieceTrack={onPinPieceTrack}
            onRemoveOfflineCopy={onRemoveOfflineCopy}
            onSaveOfflineCopy={onSaveOfflineCopy}
            onSelectItem={onSelectItem}
            online={online}
            pendingOfflineIds={pendingOfflineIds}
            playableItemIndices={playableItemIndices}
            pinnedTracksByPieceId={pinnedTracksByPieceId}
            source={source}
            trackLabels={trackLabels}
          />
        ))}
      </ol>
    </section>
  );
}
