import { UnusualTimeInput } from "../../../shared/UnusualTimeInput";
import type { LoudnessMeasurement } from "@choir/contracts";
import { useLoudnessGain } from "../../../public/player/useLoudnessGain";
import type {
  OrganizationEvent,
  OrganizationMusicPiece,
  OrganizationRosterConfiguration,
  OrganizationVenue,
} from "@choir/contracts";
import { calculateRsvpDeadline, formatTimezoneName, zonedLocalDateTimeToUtc } from "@choir/domain";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AuthApiError } from "../../../api/client";
import { createOrganizationEvent, updateOrganizationEvent } from "../../../api/events";
import { InlinePracticeTrackPlayer } from "../../InlinePracticeTrackPlayer";
import { MusicTableTuttiDropTarget } from "./MusicTableTuttiDropTarget";

import { audioTimeText, resolvePreferredPracticeTrack } from "./utils";

import {
  validateAudioFile,
  eventRequestFrom,
  performanceDateLabel,
  pieceIdsForPerformance,
  performanceContainsPiece,
  performanceSetListItem,
} from "./tableUtils";

export function MusicPiecePerformances({
  allEvents,
  allPieces,
  onEventChanged,
  piece,
  timezone,
  venues,
}: {
  readonly allEvents: readonly OrganizationEvent[];
  readonly allPieces: readonly OrganizationMusicPiece[];
  readonly onEventChanged: (event: OrganizationEvent) => Promise<void>;
  readonly piece: OrganizationMusicPiece;
  readonly timezone: string;
  readonly venues: readonly OrganizationVenue[];
}) {
  const [quickTitle, setQuickTitle] = useState("");
  const [quickDate, setQuickDate] = useState("");
  const [quickVenueId, setQuickVenueId] = useState("");
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pieceIds = useMemo(() => pieceIdsForPerformance(piece, allPieces), [allPieces, piece]);
  const performances = useMemo(
    () => allEvents.filter((event) => event.type === "Performance"),
    [allEvents],
  );
  const linkedPerformances = useMemo(
    () => performances.filter((event) => performanceContainsPiece(event, pieceIds)),
    [performances, pieceIds],
  );
  const availablePerformances = useMemo(
    () => performances.filter((event) => !performanceContainsPiece(event, pieceIds)),
    [performances, pieceIds],
  );

  async function togglePerformance(event: OrganizationEvent): Promise<void> {
    setBusyId(event.id);
    setError(null);
    try {
      const linked = performanceContainsPiece(event, pieceIds);
      const setList = linked
        ? event.setList.filter((item) => item.pieceId === undefined || !pieceIds.has(item.pieceId))
        : [...event.setList, performanceSetListItem(piece)];
      const saved = await updateOrganizationEvent(event.id, {
        ...eventRequestFrom(event),
        setList,
      });
      await onEventChanged(saved);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The performance link could not be updated.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function quickAddPerformance(): Promise<void> {
    const title = quickTitle.trim();
    const startsAt = zonedLocalDateTimeToUtc(quickDate, timezone);
    if (!title || !startsAt) {
      setError("Enter a performance title and a valid date and time.");
      return;
    }
    if (!quickVenueId) {
      setError(
        "Select a saved venue before creating this performance. Use TBD when the location is unknown.",
      );
      return;
    }
    setBusyId("quick-add");
    setError(null);
    try {
      const saved = await createOrganizationEvent({
        advancePriceCents: 0,
        callTime: "",
        dayOfPriceCents: 0,
        details: "Quick added from music library historic performance links.",
        doorsOpenTime: "",
        durationMinutes: null,
        exemptFromDonationsProcessing: false,
        exemptFromRsvpProcessing: false,
        isTicketingEnabled: false,
        rsvpDeadlineDate:
          calculateRsvpDeadline({ startsAt, type: "Performance" }, 7, timezone)?.deadlineDate ??
          null,
        location: "",
        parentPerformanceId: null,
        publicDetails: "",
        publicGraphicFileId: null,
        publishOnWebsite: false,
        rsvpFollowUpLeadHours: null,
        rsvpFollowUpMode: "inherit",
        setList: [performanceSetListItem(piece)],
        setListApproved: false,
        setListDefaultTransitionSeconds: 0,
        startsAt,
        ticketCapacity: null,
        title,
        type: "Performance",
        venueId: quickVenueId || null,
      });
      await onEventChanged(saved);
      setQuickTitle("");
      setQuickDate("");
      setQuickVenueId("");
      setShowQuickAdd(false);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The historic performance could not be created.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="music-piece-performances">
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="field">
        <span className="field-label">Linked performances</span>
        <div className="music-piece-performance-links">
          {linkedPerformances.length === 0 ? (
            <span className="field-help">No performances linked.</span>
          ) : (
            linkedPerformances.map((event) => (
              <span className="music-piece-performance-link" key={event.id}>
                {event.title} ({performanceDateLabel(event.startsAt, timezone)})
                <a
                  aria-label={`Open ${event.title} event`}
                  className="music-piece-performance-link__open"
                  href={`/admin/events?eventId=${encodeURIComponent(event.id)}&returnTo=${encodeURIComponent("/admin/library")}`}
                  title={`Open ${event.title}`}
                >
                  <svg
                    aria-hidden="true"
                    fill="none"
                    height="12"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.6"
                    viewBox="0 0 16 16"
                    width="12"
                  >
                    <path d="M6.5 3.5H3.75A1.25 1.25 0 0 0 2.5 4.75v7.5A1.25 1.25 0 0 0 3.75 13.5h7.5a1.25 1.25 0 0 0 1.25-1.25V9.5" />
                    <path d="M9.5 2.5h4v4" />
                    <path d="M13.5 2.5 7 9" />
                  </svg>
                </a>
                <button
                  aria-label={`Unlink ${event.title}`}
                  disabled={busyId !== null}
                  type="button"
                  onClick={() => void togglePerformance(event)}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
      </div>
      <div className="music-piece-performance-actions">
        <label className="field">
          Add a performance
          <select
            disabled={busyId !== null}
            value=""
            onChange={(event) => {
              const selected = availablePerformances.find(({ id }) => id === event.target.value);
              if (selected) void togglePerformance(selected);
            }}
          >
            <option value="">Choose a performance…</option>
            {availablePerformances.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title} ({performanceDateLabel(event.startsAt, timezone)})
              </option>
            ))}
          </select>
        </label>
        <button
          className="button button--secondary"
          disabled={busyId !== null}
          type="button"
          onClick={() => {
            setError(null);
            setShowQuickAdd((current) => !current);
          }}
        >
          {showQuickAdd ? "Cancel quick add" : "Quick add performance"}
        </button>
      </div>
      {showQuickAdd ? (
        <div className="music-piece-quick-performance">
          <h3>Quick add historic performance</h3>
          <p className="field-help">
            Times are entered in {formatTimezoneName(timezone, quickDate || undefined)}.
          </p>
          <label className="field">
            Performance title
            <input
              autoFocus
              placeholder="e.g. Spring Concert 2018"
              value={quickTitle}
              onChange={(event) => {
                setQuickTitle(event.target.value);
              }}
            />
          </label>
          <div className="music-fields-grid">
            <label className="field">
              Date and time
              <UnusualTimeInput
                type="datetime-local"
                value={quickDate}
                onChange={(event) => {
                  setQuickDate(event.target.value);
                }}
              />
            </label>
            <label className="field">
              Venue *
              <select
                required
                value={quickVenueId}
                onChange={(event) => {
                  setQuickVenueId(event.target.value);
                }}
              >
                <option value="">Select a venue…</option>
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="dialog__actions">
            <button
              className="button button--primary"
              disabled={busyId !== null}
              type="button"
              onClick={() => void quickAddPerformance()}
            >
              {busyId === "quick-add" ? "Creating…" : "Create and link"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MusicInlineAudioPlayer({
  fileId,
  measurement,
  label,
  src,
}: {
  readonly fileId: string;
  readonly measurement?: LoudnessMeasurement | undefined;
  readonly label: string;
  readonly src: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prepareLoudness = useLoudnessGain(audioRef, `${fileId}:${src}`, measurement);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    audio.load();
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
  }, [src]);

  function togglePlayback(): void {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      prepareLoudness();
      void audio.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      audio.pause();
    }
  }

  return (
    <div
      className="music-audio-track__player"
      onChange={(event) => {
        event.stopPropagation();
      }}
      onInput={(event) => {
        event.stopPropagation();
      }}
    >
      <audio
        aria-label={`${label} learning track`}
        className="music-audio-track__audio"
        preload="metadata"
        ref={audioRef}
        src={src}
        onEnded={() => {
          setIsPlaying(false);
        }}
        onLoadedMetadata={(event) => {
          setDuration(
            Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
          );
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
        onPlay={() => {
          setIsPlaying(true);
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
        }}
      >
        <track kind="captions" />
      </audio>
      <button
        aria-label={isPlaying ? `Pause ${label}` : `Play ${label}`}
        className="button button--secondary button--small music-audio-track__play"
        title={isPlaying ? "Pause" : "Play"}
        type="button"
        onClick={togglePlayback}
      >
        <span aria-hidden="true">{isPlaying ? "❚❚" : "▶"}</span>
      </button>
      <span aria-hidden="true" className="music-audio-track__time">
        {audioTimeText(currentTime)}
      </span>
      <input
        aria-label={`Scrub ${label}`}
        className="music-audio-track__scrubber"
        disabled={duration <= 0}
        max={duration || 1}
        min={0}
        step={0.1}
        type="range"
        value={Math.min(currentTime, duration || 0)}
        onChange={(event) => {
          const nextTime = Number(event.target.value);
          setCurrentTime(nextTime);
          if (audioRef.current) audioRef.current.currentTime = nextTime;
        }}
      />
      <span aria-hidden="true" className="music-audio-track__time">
        {audioTimeText(duration)}
      </span>
    </div>
  );
}

export { MusicTableTuttiDropTarget } from "./MusicTableTuttiDropTarget";

export function MusicTableTrackPlayer({
  configuration,
  onError,
  onSaved,
  piece,
}: {
  readonly configuration?: OrganizationRosterConfiguration | null | undefined;
  readonly onError?: ((error: string) => void) | undefined;
  readonly onSaved?: ((piece: OrganizationMusicPiece, message: string) => void) | undefined;
  readonly piece: OrganizationMusicPiece;
}) {
  const track = resolvePreferredPracticeTrack(piece);

  if (!track) {
    if (onSaved) {
      return (
        <MusicTableTuttiDropTarget
          configuration={configuration}
          onError={onError}
          onSaved={onSaved}
          piece={piece}
        />
      );
    }
    return <span>—</span>;
  }

  return (
    <InlinePracticeTrackPlayer
      buttonClassName="music-table-track-player__button"
      className="music-table-track-player"
      fileId={track.fileId}
      measurement={piece.loudnessByFileId?.[track.fileId]}
      label={track.label}
      lowercaseLabelInAria={true}
      pieceTitle={piece.title}
      trackTypeNoun="learning track"
    />
  );
}

export const MusicTableTuttiPlayer = MusicTableTrackPlayer;

export function MusicTuttiTrackDropzone({
  disabled,
  file,
  onChange,
}: {
  readonly disabled: boolean;
  readonly file: File | null;
  readonly onChange: (file: File | null) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFile(nextFile: File | null): void {
    if (!nextFile || disabled) return;
    const validationError = validateAudioFile(nextFile);
    if (validationError) {
      setError(validationError);
      onChange(null);
      return;
    }
    setError(null);
    onChange(nextFile);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    handleFile(event.dataTransfer.files.item(0));
  }

  return (
    <fieldset className="music-tutti-track-field">
      <legend>Tutti Practice Track (Optional)</legend>
      <p className="field-help">Add the full-mix practice track now, or attach it later.</p>
      <label
        className={`music-tutti-dropzone${dragging ? " is-dragging" : ""}`}
        onDragEnter={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          if (disabled) return;
          setDragging(false);
        }}
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDrop={handleDrop}
      >
        <span className="music-tutti-dropzone__label">
          {file ? (
            <>
              Selected: <strong>{file.name}</strong>
            </>
          ) : (
            <>
              Drag and drop a Tutti MP3 track here, or{" "}
              <span className="music-tutti-dropzone__browse">browse</span>
            </>
          )}
        </span>
        <input
          accept="audio/*"
          className="sr-only"
          disabled={disabled}
          type="file"
          onChange={(event) => {
            handleFile(event.target.files?.item(0) ?? null);
            event.target.value = "";
          }}
        />
      </label>
      {file ? (
        <div className="music-tutti-dropzone__selected">
          <span className="field-help">This track will be attached when you save the piece.</span>
          <button
            className="text-button"
            disabled={disabled}
            type="button"
            onClick={() => {
              setError(null);
              onChange(null);
            }}
          >
            Remove
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
