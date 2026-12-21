import type { LoudnessMeasurement } from "@choir/contracts";
import type {
  OrganizationEvent,
  OrganizationEventRequest,
  OrganizationMusicPiece,
  OrganizationVenue,
} from "@choir/contracts";
import {
  calculateSetListTiming,
  formatSetListDuration,
  isSetListSongItem,
  normalizeSetListDuration,
  parseSetListDuration,
} from "@choir/domain";
import { resolvePreferredPracticeTrack, type PreferredPracticeTrack } from "../MusicCatalog/utils";
import type { PublicPlayerLinkStatus } from "../../../api/player";
import type { SetListItem, SetListPreviewRow, SetListPrintRow } from "./types";
import type { Resources } from "./types";
import {
  effectiveSetListItemArranger,
  effectiveSetListItemComposer,
  effectiveSetListItemNotes,
  formatPerformerCreditLine,
  formatPerformerCredits,
  groupSetListForPresentation,
  indentedNoteLines,
  setListProgramItems,
  setListBuilderCredit,
  setListPrintedCredit,
  type PresentationGroupEntry,
  type PresentationIntermissionEntry,
  type PresentationMovementItem,
  type PresentationStandaloneEntry,
  type SetListPresentationEntry,
} from "./presentation";

export {
  effectiveSetListItemArranger,
  effectiveSetListItemComposer,
  effectiveSetListItemNotes,
  formatPerformerCreditLine,
  formatPerformerCredits,
  groupSetListForPresentation,
  indentedNoteLines,
  setListProgramItems,
  setListBuilderCredit,
  setListPrintedCredit,
  type PresentationGroupEntry,
  type PresentationIntermissionEntry,
  type PresentationMovementItem,
  type PresentationStandaloneEntry,
  type SetListPresentationEntry,
};

export const emptyResources: Resources = {
  events: [],
  music: [],
  profiles: [],
  venues: [],
};

export function eventRequestFrom(
  event: OrganizationEvent,
  setList: SetListItem[],
  approved: boolean,
  defaultTransitionSeconds?: number,
) {
  return {
    advancePriceCents: event.advancePriceCents,
    callTime: event.callTime,
    dayOfPriceCents: event.dayOfPriceCents,
    details: event.details,
    doorsOpenTime: event.doorsOpenTime,
    durationMinutes: event.durationMinutes,
    exemptFromDonationsProcessing: event.exemptFromDonationsProcessing,
    exemptFromRsvpProcessing: event.exemptFromRsvpProcessing,
    isTicketingEnabled: event.isTicketingEnabled,
    location: event.location,
    parentPerformanceId: event.parentPerformanceId,
    publicDetails: event.publicDetails,
    publicGraphicFileId: event.publicGraphicFileId,
    publishOnWebsite: event.publishOnWebsite,
    rsvpFollowUpLeadHours: event.rsvpFollowUpLeadHours,
    rsvpFollowUpMode: event.rsvpFollowUpMode,
    rsvpDeadlineDate: event.rsvpDeadlineDate,
    setList,
    setListApproved: approved,
    setListDefaultTransitionSeconds:
      defaultTransitionSeconds ?? event.setListDefaultTransitionSeconds,
    startsAt: event.startsAt,
    ticketSalesOpenAt: event.ticketSalesOpenAt ?? null,
    ticketCapacity: event.ticketCapacity,
    title: event.title,
    type: event.type,
    venueId: event.venueId,
  } satisfies OrganizationEventRequest;
}

export function itemType(item: SetListItem): "intermission" | "song" {
  return item.type === "intermission" ? "intermission" : "song";
}

export function musicPieceForSetListItem(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): OrganizationMusicPiece | undefined {
  return item.pieceId ? music.find(({ id }) => id === item.pieceId) : undefined;
}

export function musicPiecesForSetListItem(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): OrganizationMusicPiece[] {
  if (!item.pieceId) return [];
  const exact = music.find((piece) => piece.id === item.pieceId);
  const children = music.filter((piece) => piece.parentId === item.pieceId);
  return exact ? [exact, ...children] : children;
}

export interface SetListPreferredPracticeTrack {
  readonly measurement?: LoudnessMeasurement | undefined;
  readonly fallback: boolean;
  readonly fileId: string;
  readonly sourcePieceId: string;
  readonly sourcePieceTitle: string;
  readonly trackKey: string;
  readonly trackLabel: string;
}

export function resolveSetListPreferredPracticeTrack(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): SetListPreferredPracticeTrack | null {
  if (!item.pieceId) return null;

  const exactPiece = music.find((piece) => piece.id === item.pieceId);
  if (exactPiece) {
    const exactTrack = resolvePreferredPracticeTrack(exactPiece);
    if (exactTrack) {
      return {
        fallback: exactTrack.key.trim().toLowerCase() !== "tutti",
        fileId: exactTrack.fileId,
        ...(exactPiece.loudnessByFileId?.[exactTrack.fileId]
          ? { measurement: exactPiece.loudnessByFileId[exactTrack.fileId] }
          : {}),
        sourcePieceId: exactPiece.id,
        sourcePieceTitle: exactPiece.title,
        trackKey: exactTrack.key,
        trackLabel: exactTrack.label,
      };
    }
  }

  const childPieces = music.filter((piece) => piece.parentId === item.pieceId);
  const childTracks = childPieces
    .map((child) => ({
      child,
      track: resolvePreferredPracticeTrack(child),
    }))
    .filter(
      (entry): entry is { child: OrganizationMusicPiece; track: PreferredPracticeTrack } =>
        entry.track !== null,
    );

  const firstChildTrack = childTracks[0];
  if (childTracks.length === 1 && firstChildTrack) {
    const { child, track } = firstChildTrack;
    return {
      fallback: true,
      fileId: track.fileId,
      ...(child.loudnessByFileId?.[track.fileId]
        ? { measurement: child.loudnessByFileId[track.fileId] }
        : {}),
      sourcePieceId: child.id,
      sourcePieceTitle: child.title,
      trackKey: track.key,
      trackLabel: track.label,
    };
  }

  return null;
}

export type SetListItemRecordingStatus =
  | { readonly status: "custom" }
  | { readonly status: "missing" }
  | {
      readonly status: "available";
      readonly track: SetListPreferredPracticeTrack;
    }
  | {
      readonly childCount: number;
      readonly status: "multiple";
    };

export function setListItemRecordingStatus(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): SetListItemRecordingStatus {
  if (itemType(item) !== "song") {
    return { status: "custom" };
  }
  if (!item.pieceId) {
    return { status: "missing" };
  }

  const preferredTrack = resolveSetListPreferredPracticeTrack(item, music);
  if (preferredTrack) {
    return {
      status: "available",
      track: preferredTrack,
    };
  }

  const exactPiece = music.find((piece) => piece.id === item.pieceId);
  const exactTrack = exactPiece ? resolvePreferredPracticeTrack(exactPiece) : null;
  if (!exactTrack) {
    const childPieces = music.filter((piece) => piece.parentId === item.pieceId);
    const childTracksCount = childPieces.filter(
      (child) => resolvePreferredPracticeTrack(child) !== null,
    ).length;
    if (childTracksCount > 1) {
      return {
        childCount: childTracksCount,
        status: "multiple",
      };
    }
  }

  return { status: "missing" };
}

export type SetListItemLinkStatus = "custom" | "linked" | "missing" | "unlinked";

export function setListItemLinkStatus(
  item: SetListItem,
  musicById: ReadonlyMap<string, OrganizationMusicPiece>,
): SetListItemLinkStatus {
  if (itemType(item) !== "song") return "custom";
  if (!item.pieceId) return "unlinked";
  return musicById.has(item.pieceId) ? "linked" : "missing";
}

export interface SetListLibraryCoverage {
  readonly missingLibraryCount: number;
  readonly unlinkedCount: number;
  readonly unlinkedOrMissingCount: number;
}

export function setListLibraryCoverage(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
): SetListLibraryCoverage {
  const musicById = new Map(music.map((piece) => [piece.id, piece]));
  let unlinkedCount = 0;
  let missingLibraryCount = 0;

  for (const item of items) {
    const status = setListItemLinkStatus(item, musicById);
    if (status === "unlinked") {
      unlinkedCount += 1;
    } else if (status === "missing") {
      missingLibraryCount += 1;
    }
  }

  return {
    missingLibraryCount,
    unlinkedCount,
    unlinkedOrMissingCount: unlinkedCount + missingLibraryCount,
  };
}

export interface SetListRecordingCoverage {
  readonly songCount: number;
  readonly songsMissingRecording: number;
  readonly songsWithRecording: number;
}

export function setListRecordingCoverage(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
): SetListRecordingCoverage {
  let songCount = 0;
  let songsWithRecording = 0;
  let songsMissingRecording = 0;

  for (const item of items) {
    if (itemType(item) !== "song") continue;
    songCount += 1;
    const recordingStatus = setListItemRecordingStatus(item, music);
    if (recordingStatus.status === "available" || recordingStatus.status === "multiple") {
      songsWithRecording += 1;
    } else {
      songsMissingRecording += 1;
    }
  }

  return {
    songCount,
    songsMissingRecording,
    songsWithRecording,
  };
}

function trimmedOrUndefined(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed;
}

export function setListItemEditError(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): string | undefined {
  const linkedMusicPiece = musicPieceForSetListItem(item, music);
  if (!linkedMusicPiece && !item.title.trim()) return "Enter a title for the set-list item.";
  const isQuick = item.type === "intermission" && item.cueKind === "quick";
  if (
    !isQuick &&
    !linkedMusicPiece &&
    item.duration &&
    parseSetListDuration(item.duration) === null
  ) {
    return "Duration must be minutes, minutes:seconds, hours:minutes:seconds, or named units.";
  }
  return undefined;
}

export function setListItemForEdit(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): SetListItem {
  const linkedMusicPiece = musicPieceForSetListItem(item, music);
  const isIntermission = item.type === "intermission";
  const cueKind = isIntermission ? (item.cueKind ?? "timed") : undefined;
  const isQuick = isIntermission && cueKind === "quick";
  return {
    ...item,
    cueInstruction: isQuick ? trimmedOrUndefined(item.cueInstruction) : undefined,
    cueKind,
    title: linkedMusicPiece?.title ?? item.title.trim(),
    composer:
      itemType(item) === "song"
        ? (trimmedOrUndefined(linkedMusicPiece?.composer) ?? trimmedOrUndefined(item.composer))
        : undefined,
    duration: isQuick
      ? undefined
      : linkedMusicPiece
        ? (durationFromSeconds(linkedMusicPiece.durationSeconds) ??
          normalizeSetListDuration(item.duration))
        : normalizeSetListDuration(item.duration),
    notes: trimmedOrUndefined(item.notes),
  };
}

export function durationFromSeconds(seconds: number | null): string | undefined {
  return seconds && seconds > 0 ? formatSetListDuration(seconds) : undefined;
}

/** Duration formatted for display/summary: item's own normalized duration wins,
 * otherwise fall back to duration of the linked music piece if present. */
export function effectiveSetListItemDuration(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): string | undefined {
  if (item.type === "intermission" && item.cueKind === "quick") {
    return "0:00";
  }
  const itemDuration = normalizeSetListDuration(item.duration);
  if (itemDuration) return itemDuration;
  const linkedPiece = musicPieceForSetListItem(item, music);
  return linkedPiece ? durationFromSeconds(linkedPiece.durationSeconds) : undefined;
}

/** Effective duration in seconds for an item, parsing its effective duration string. */
export function effectiveSetListItemDurationSeconds(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
): number {
  if (item.type === "intermission" && item.cueKind === "quick") {
    return 0;
  }
  const duration = effectiveSetListItemDuration(item, music);
  return duration ? (parseSetListDuration(duration) ?? 0) : 0;
}

/** Resolve catalog relationships once for consistent builder, preview, and export timing. */
export function setListTiming(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
  defaultTransitionSeconds: number,
) {
  const musicById = new Map(music.map((piece) => [piece.id, piece]));
  return calculateSetListTiming(
    items.map((item) => {
      const piece = item.pieceId ? musicById.get(item.pieceId) : undefined;
      return {
        ...item,
        parentPieceId: piece?.parentId ?? undefined,
        durationSeconds: effectiveSetListItemDurationSeconds(item, piece ? [piece] : []),
      };
    }),
    defaultTransitionSeconds,
  );
}

function isSameWorkTransition(
  prev: SetListItem | undefined,
  item: SetListItem,
  musicById: ReadonlyMap<string, OrganizationMusicPiece>,
  parentPieceId: string | undefined,
): boolean {
  if (!prev || !isSetListSongItem(prev) || !isSetListSongItem(item)) return true;
  const prevPiece = prev.pieceId ? musicById.get(prev.pieceId) : undefined;
  const prevParentPieceId = prevPiece?.parentId ?? undefined;
  return (
    Boolean(prevParentPieceId && prevParentPieceId === (parentPieceId ?? item.pieceId)) ||
    Boolean(parentPieceId && parentPieceId === prev.pieceId)
  );
}

/**
 * Returns the cumulative offset in seconds from the start of the event for each item,
 * matching the transition rule in `calculateSetListTransitionCount`.
 */
export function setListItemStartOffsets(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
  defaultTransitionSeconds: number,
): number[] {
  const musicById = new Map(music.map((piece) => [piece.id, piece]));
  const safeDefaultSeconds = Math.max(0, Math.floor(defaultTransitionSeconds));
  const offsets: number[] = [];
  let cursor = 0;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item) continue;
    const piece = item.pieceId ? musicById.get(item.pieceId) : undefined;
    const parentPieceId = piece?.parentId ?? undefined;

    if (index > 0 && !isSameWorkTransition(items[index - 1], item, musicById, parentPieceId)) {
      cursor += safeDefaultSeconds;
    }

    offsets.push(cursor);
    if (item.type === "intermission" && item.cueKind === "quick") continue;
    cursor += effectiveSetListItemDurationSeconds(item, piece ? [piece] : []);
  }

  return offsets;
}

export function normalizeItems(items: readonly SetListItem[]): SetListItem[] {
  return items.map((item) => ({ ...item, id: item.id ?? crypto.randomUUID() }));
}

export function setListHasLearningTrack(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
): boolean {
  return items.some(
    (item) =>
      item.pieceId !== undefined &&
      music.some(
        (piece) =>
          (piece.id === item.pieceId || piece.parentId === item.pieceId) &&
          Object.keys(piece.trackFileIds).length > 0,
      ),
  );
}

export function moveItemToIndex(
  items: readonly SetListItem[],
  fromIndex: number,
  toIndex: number,
): SetListItem[] {
  const next = [...items];
  const item = items[fromIndex];
  if (
    item &&
    fromIndex !== toIndex &&
    Number.isInteger(toIndex) &&
    toIndex >= 0 &&
    toIndex < items.length
  ) {
    next.splice(fromIndex, 1);
    next.splice(toIndex, 0, item);
  }
  return next;
}

export function setListItemDestinationIndex(
  items: readonly SetListItem[],
  fromIndex: number,
  destination: string,
): number {
  if (!items[fromIndex]) return -1;
  if (destination === "") return fromIndex;
  if (destination === "start") return 0;
  const anchorIndex = items.findIndex(({ id }) => id && `after:${id}` === destination);
  if (anchorIndex < 0 || anchorIndex === fromIndex) return -1;
  return anchorIndex < fromIndex ? anchorIndex + 1 : anchorIndex;
}

export function displayEvent(event: OrganizationEvent, timezone?: string): string {
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(event.startsAt));
  return `${formattedDate} · ${event.title}`;
}

export function printDateOnly(value: string, timezone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "long",
    weekday: "long",
    year: "numeric",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(value));
}

export function printTimeOnly(value: string, timezone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(value));
}

export function formatPracticePlayerExpiration(
  status: PublicPlayerLinkStatus | null,
  locale?: string,
  detail: "full" | "date" = "full",
): string {
  if (!status || status.status === "none" || !status.expiresAt) {
    return "A Practice Player link has not been created yet.";
  }
  const timestamp = status.expiresAt < 10_000_000_000 ? status.expiresAt * 1000 : status.expiresAt;
  const formatted = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    ...(detail === "full" ? { timeStyle: "short" as const } : {}),
  }).format(new Date(timestamp));

  const prefix = detail === "date" ? "Link" : "Practice Player link";
  if (status.status === "expired") {
    return `${prefix} expired ${formatted}.`;
  }
  return `${prefix} expires ${formatted}.`;
}

function resolvePrintRowTitle(item: SetListItem): string {
  if (item.type === "intermission" && item.cueKind === "quick") {
    const instruction = item.cueInstruction?.trim();
    if (instruction) return `${item.title} — ${instruction}`;
  }
  return item.title;
}

function resolvePrintRowPerformers(item: SetListItem): string {
  const isFeatured = item.isFeaturedNumber ?? item.soloSmallGroup ?? false;
  if (!isFeatured || !item.performerCredits) return "";
  return item.performerCredits.map(({ displayName }) => displayName).join(", ");
}

function printRowForItem(
  item: SetListItem,
  music: readonly OrganizationMusicPiece[],
  musicById: ReadonlyMap<string, OrganizationMusicPiece>,
): SetListPrintRow {
  const piece = item.pieceId ? musicById.get(item.pieceId) : undefined;
  const customComposer = trimmedOrUndefined(item.composer);
  return {
    arranger: piece?.arranger ?? "",
    composer: customComposer ?? piece?.composer ?? "",
    notes: effectiveSetListItemNotes(item, music),
    performers: resolvePrintRowPerformers(item),
    title: resolvePrintRowTitle(item),
  };
}

function printRowsFor(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
): SetListPrintRow[] {
  const musicById = new Map(music.map((piece) => [piece.id, piece]));
  return items.map((item) => printRowForItem(item, music, musicById));
}

export function setListPreviewRows(
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
): SetListPreviewRow[] {
  const programItems = setListProgramItems(items);
  const rows = printRowsFor(programItems, music);
  let songNumber = 0;
  return programItems.map((item, index) => {
    const row = rows[index] ?? {
      arranger: "",
      composer: "",
      notes: effectiveSetListItemNotes(item, music),
      performers: "",
      title: item.title,
    };
    const kind = itemType(item);
    return {
      ...row,
      kind,
      number: kind === "song" ? (songNumber += 1) : null,
    };
  });
}

export function resolveEventVenueName(
  event: (OrganizationEvent & { venueName?: string | null }) | null | undefined,
  venues?: readonly OrganizationVenue[] | string,
): string | undefined {
  if (!event) return undefined;
  if (typeof venues === "string") {
    const trimmed = venues.trim();
    if (trimmed) return trimmed;
  }
  if (event.venueId && venues && typeof venues !== "string") {
    const venue = venues.find((candidate) => candidate.id === event.venueId);
    if (venue?.name) {
      const trimmed = venue.name.trim();
      if (trimmed) return trimmed;
    }
  }
  if (event.venueName && typeof event.venueName === "string") {
    const trimmed = event.venueName.trim();
    if (trimmed) return trimmed;
  }
  const location = event.location.trim();
  return location ? location : undefined;
}

function formatIntermissionLines(
  entry: PresentationIntermissionEntry,
  showNotes: boolean,
): string[] {
  const isQuick = entry.item.cueKind === "quick";
  const instruction = isQuick ? entry.item.cueInstruction?.trim() : undefined;
  const titleLine = instruction ? `${entry.item.title} — ${instruction}` : entry.item.title;
  return [titleLine, ...(showNotes && entry.notes ? indentedNoteLines(entry.notes) : [])];
}

function formatStandaloneLines(entry: PresentationStandaloneEntry, showNotes: boolean): string[] {
  const performerLine = formatPerformerCreditLine(entry.item);
  const lines: string[] = [
    `${String(entry.programNumber)}. ${entry.item.title}${entry.credit ? ` ~ ${entry.credit}` : ""}`,
  ];
  if (entry.parentPiece) {
    lines.push(`   from ${entry.parentPiece.title}`);
  }
  if (performerLine) {
    lines.push(`   ${performerLine}`);
  }
  if (showNotes && entry.notes) {
    lines.push(...indentedNoteLines(entry.notes));
  }
  return lines;
}

function formatGroupLines(entry: PresentationGroupEntry, showNotes: boolean): string[] {
  const parentTitle = entry.parentItem?.title ?? entry.parentPiece.title;
  const parentPerformerLine = entry.parentItem ? formatPerformerCreditLine(entry.parentItem) : "";
  const lines: string[] = [
    `${String(entry.programNumber)}. ${parentTitle}${entry.credit ? ` ~ ${entry.credit}` : ""}`,
  ];
  if (parentPerformerLine) {
    lines.push(`   ${parentPerformerLine}`);
  }
  if (showNotes && entry.notes) {
    lines.push(...indentedNoteLines(entry.notes));
  }

  for (const movement of entry.movements) {
    const mPerformerLine = formatPerformerCreditLine(movement.item);
    lines.push(`   ${movement.item.title}${movement.credit ? ` ~ ${movement.credit}` : ""}`);
    if (mPerformerLine) {
      lines.push(`      ${mPerformerLine}`);
    }
    if (showNotes && movement.notes) {
      lines.push(...indentedNoteLines(movement.notes, "      "));
    }
  }

  return lines;
}

function formatPresentationEntryLines(
  entry: SetListPresentationEntry,
  showNotes: boolean,
): string[] {
  if (entry.kind === "intermission") {
    return formatIntermissionLines(entry, showNotes);
  }
  if (entry.kind === "standalone") {
    return formatStandaloneLines(entry, showNotes);
  }
  return formatGroupLines(entry, showNotes);
}

export function setListDocumentText(
  event: OrganizationEvent,
  items: readonly SetListItem[],
  music: readonly OrganizationMusicPiece[],
  showNotes = false,
  defaultTransitionSeconds?: number,
  venues?: readonly OrganizationVenue[] | string,
  timezone?: string,
): string {
  const transitionSeconds = defaultTransitionSeconds ?? event.setListDefaultTransitionSeconds;
  const timing = setListTiming(items, music, transitionSeconds);
  const entries = groupSetListForPresentation(items, music);
  const venue = resolveEventVenueName(event, venues);
  return [
    `Set List: ${event.title}`,
    `Date: ${printDateOnly(event.startsAt, timezone)}`,
    `Time: ${printTimeOnly(event.startsAt, timezone)}`,
    `Venue: ${venue ?? "—"}`,
    `Estimated runtime: ${formatSetListDuration(timing.estimatedRuntime)}`,
    ...(transitionSeconds > 0
      ? [`Default between-song time: ${formatSetListDuration(transitionSeconds)}`]
      : []),
    "",
    ...entries.flatMap((entry) => formatPresentationEntryLines(entry, showNotes)),
  ].join("\n");
}

export function formatTimingHeroDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  if (safeSeconds === 0) return "0 min";
  if (safeSeconds < 60) return "< 1 min";
  const roundedMinutes = Math.round(safeSeconds / 60);
  const hours = Math.floor(roundedMinutes / 60);
  const minutes = roundedMinutes % 60;
  if (hours === 0) return `${String(minutes)} min`;
  return minutes === 0 ? `${String(hours)} hr` : `${String(hours)} hr ${String(minutes)} min`;
}

export function formatTimingCompactDuration(
  totalSeconds: number,
  options?: { readonly roundToMinute?: boolean },
): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  if (safeSeconds === 0) return "0m";
  if (safeSeconds < 60) return `${String(safeSeconds)}s`;
  if (options?.roundToMinute) {
    const roundedMinutes = Math.round(safeSeconds / 60);
    const hours = Math.floor(roundedMinutes / 60);
    const minutes = roundedMinutes % 60;
    if (hours === 0) return `${String(minutes)}m`;
    return minutes === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(minutes)}m`;
  }
  const hours = Math.floor(safeSeconds / 3_600);
  const minutes = Math.floor((safeSeconds % 3_600) / 60);
  const seconds = safeSeconds % 60;
  if (hours > 0) {
    return minutes === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(minutes)}m`;
  }
  return seconds === 0 ? `${String(minutes)}m` : `${String(minutes)}m ${String(seconds)}s`;
}
