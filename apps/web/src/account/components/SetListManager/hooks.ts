import type {
  OrganizationEvent,
  OrganizationMusicPiece,
  OrganizationMusicPieceRequest,
} from "@choir/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  canInsertSetListCustomEntryAt,
  expandMusicSelections,
  hasSetListPiece,
  normalizeSetListDuration,
  parseSetListDuration,
  selectDefaultPerformance,
} from "@choir/domain";
import {
  durationFromSeconds,
  setListTiming,
  eventRequestFrom,
  moveItemToIndex,
  normalizeItems,
  setListHasLearningTrack,
  setListItemDestinationIndex,
  setListItemEditError,
  setListItemForEdit,
  setListDocumentText,
} from "./utils";
import type { PlayerAction, Resources, SetListItem } from "./types";
import { useEffect, useMemo, useRef, useState } from "react";
import { AuthApiError } from "../../../api/client";
import { updateOrganizationEvent } from "../../../api/events";
import { createOrganizationMusicPiece } from "../../../api/music";
import {
  generatePublicPlayerToken,
  getPublicPlayerLinkStatus,
  type PublicPlayerLink,
  type PublicPlayerLinkStatus,
} from "../../../api/player";
import { queryKeys } from "../../../api/queryKeys";
import {
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationMusicQueryOptions,
  organizationProfilesQueryOptions,
  organizationVenuesQueryOptions,
} from "../../hooks/organizationQueries";
import { copyPlainTextUrl } from "../../../shared/clipboard";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { resolveShareBaseOrigin, useOrganizationPublicOrigin } from "../../publicOriginContext";

function resolveSetListInitialTarget(
  events: readonly OrganizationEvent[],
  timezone: string,
  initialEventId: string | null,
  isFirstResourceLoad: boolean,
  hasNewExplicitRequest: boolean,
  currentSelectedEventId: string,
): {
  readonly error: string | null;
  readonly event: OrganizationEvent | null;
  readonly shouldInitialize: boolean;
} {
  const explicitEventIds = [
    initialEventId,
    new URLSearchParams(window.location.search).get("eventId"),
  ].filter((eventId): eventId is string => Boolean(eventId));
  const performancesById = new Map(
    events.filter(({ type }) => type === "Performance").map((event) => [event.id, event] as const),
  );
  const explicitPerformance = explicitEventIds
    .map((eventId) => performancesById.get(eventId))
    .find((event) => event !== undefined);

  if (isFirstResourceLoad) {
    if (explicitEventIds.length === 0) {
      return {
        error: null,
        event: selectDefaultPerformance(events, new Date(), timezone),
        shouldInitialize: true,
      };
    }
    return explicitPerformance
      ? { error: null, event: explicitPerformance, shouldInitialize: true }
      : {
          error: "The requested performance could not be found or is not an active performance.",
          event: null,
          shouldInitialize: true,
        };
  }
  if (hasNewExplicitRequest) {
    if (explicitPerformance) {
      return explicitPerformance.id !== currentSelectedEventId
        ? { error: null, event: explicitPerformance, shouldInitialize: true }
        : { error: null, event: null, shouldInitialize: false };
    }
    if (explicitEventIds.length > 0) {
      return {
        error: "The requested performance could not be found or is not an active performance.",
        event: null,
        shouldInitialize: true,
      };
    }
  }
  return { error: null, event: null, shouldInitialize: false };
}

function useSetListResourceQueries(enabled: boolean) {
  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const musicCatalogQuery = useQuery({ ...organizationMusicQueryOptions(), enabled });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const venuesQuery = useQuery({ ...organizationVenuesQueryOptions(), enabled });
  const calendarQuery = useQuery({ ...organizationCalendarSettingsQueryOptions(), enabled });

  const resources: Resources = useMemo(
    () => ({
      events: eventsQuery.data ?? [],
      music: musicCatalogQuery.data ?? [],
      profiles: profilesQuery.data ?? [],
      venues: venuesQuery.data ?? [],
    }),
    [eventsQuery.data, musicCatalogQuery.data, profilesQuery.data, venuesQuery.data],
  );
  const timezone = calendarQuery.data?.timezone;
  const allResourcesReady =
    eventsQuery.data !== undefined &&
    musicCatalogQuery.data !== undefined &&
    profilesQuery.data !== undefined &&
    venuesQuery.data !== undefined &&
    calendarQuery.data !== undefined;
  const hasResourceError = [
    eventsQuery,
    musicCatalogQuery,
    profilesQuery,
    venuesQuery,
    calendarQuery,
  ].some((query) => query.isError);
  const loaded = !enabled || allResourcesReady || hasResourceError;

  const refetchAll = () => {
    void Promise.all([
      eventsQuery.refetch(),
      musicCatalogQuery.refetch(),
      profilesQuery.refetch(),
      venuesQuery.refetch(),
      calendarQuery.refetch(),
    ]);
  };

  return {
    allResourcesReady,
    calendarTimezone: calendarQuery.data?.timezone ?? null,
    eventsData: eventsQuery.data,
    hasResourceError,
    loaded,
    refetchAll,
    resources,
    timezone,
  };
}

function useSetListSelectionInitializer(params: {
  readonly allResourcesReady: boolean;
  readonly calendarTimezone: string | null;
  readonly enabled: boolean;
  readonly eventsData: readonly OrganizationEvent[] | undefined;
  readonly initialEventId: string | null;
  readonly onInitialize: (event: OrganizationEvent | null, error: string | null) => void;
  readonly selectedEventId: string;
}) {
  const {
    allResourcesReady,
    calendarTimezone,
    enabled,
    eventsData,
    initialEventId,
    onInitialize,
    selectedEventId,
  } = params;
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);
  const [lastRequestedEventIdsKey, setLastRequestedEventIdsKey] = useState<string | null>(null);

  const explicitEventIdsKey =
    [initialEventId, new URLSearchParams(window.location.search).get("eventId")]
      .filter((eventId): eventId is string => Boolean(eventId))
      .join("\u0000") || null;

  if (!enabled || !allResourcesReady || !eventsData || !calendarTimezone) return;

  const isFirstResourceLoad = !hasInitializedSelection;
  const hasNewExplicitRequest = explicitEventIdsKey !== lastRequestedEventIdsKey;
  if (!isFirstResourceLoad && !hasNewExplicitRequest) return;

  const resolved = resolveSetListInitialTarget(
    eventsData,
    calendarTimezone,
    initialEventId,
    isFirstResourceLoad,
    hasNewExplicitRequest,
    selectedEventId,
  );
  setHasInitializedSelection(true);
  setLastRequestedEventIdsKey(explicitEventIdsKey);
  if (resolved.shouldInitialize) {
    onInitialize(resolved.event, resolved.error);
  }
}

function libraryPieceRequestFromSetListItem(
  item: SetListItem,
): { readonly error: string } | { readonly request: OrganizationMusicPieceRequest } {
  const title = item.title.trim();
  if (!title) {
    return { error: "Enter a title before adding this item to the music library." };
  }
  const rawDuration = item.duration?.trim() ?? "";
  const durationSeconds = rawDuration ? parseSetListDuration(rawDuration) : null;
  if (rawDuration && durationSeconds === null) {
    return {
      error: "Duration must be minutes, minutes:seconds, hours:minutes:seconds, or named units.",
    };
  }
  if (durationSeconds !== null && durationSeconds > 86_400) {
    return { error: "Duration must be 24 hours or less." };
  }
  return {
    request: {
      arranger: "",
      catalogId: "",
      composer: item.composer?.trim() ?? "",
      copies: null,
      durationSeconds,
      genres: [],
      notes: item.notes?.trim() ?? "",
      parentId: null,
      purchaseDate: null,
      scoreFileIds: {},
      sectionBuckets: [],
      title,
      trackFileIds: {},
    },
  };
}

export function useSetListManagerController({
  enabled,
  initialEventId = null,
}: {
  readonly enabled: boolean;
  readonly initialEventId?: string | null | undefined;
}) {
  const queryClient = useQueryClient();
  const { performerLabelPlural } = useOrganizationTerminology();
  const configuredPublicOrigin = useOrganizationPublicOrigin();
  const {
    allResourcesReady,
    calendarTimezone,
    eventsData,
    hasResourceError,
    loaded,
    refetchAll,
    resources,
    timezone,
  } = useSetListResourceQueries(enabled);
  const [selectedEventId, setSelectedEventIdState] = useState("");
  const [copyEventId, setCopyEventId] = useState("");
  const [items, setItems] = useState<SetListItem[]>([]);
  const [approved, setApproved] = useState(false);
  const [defaultTransitionSeconds, setDefaultTransitionSeconds] = useState(0);
  const [customType, setCustomType] = useState<"intermission" | "song">("song");
  const [customTitle, setCustomTitle] = useState("");
  const [customComposer, setCustomComposer] = useState("");
  const [customDuration, setCustomDuration] = useState("");
  const [customCueKind, setCustomCueKind] = useState<"timed" | "quick">("timed");
  const [customCueInstruction, setCustomCueInstruction] = useState("");
  const [customNotes, setCustomNotes] = useState("");
  const [customDialogOpen, setCustomDialogOpen] = useState(false);
  const [customInsertionIndex, setCustomInsertionIndex] = useState<number | null>(null);
  const [editingItem, setEditingItem] = useState<SetListItem | null>(null);
  const [convertingToLibrary, setConvertingToLibrary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [playerAction, setPlayerAction] = useState<PlayerAction>(null);
  const [linkStatus, setLinkStatus] = useState<PublicPlayerLinkStatus | null>(null);
  const [linkStatusError, setLinkStatusError] = useState<string | null>(null);
  const [activePlayerLink, setActivePlayerLink] = useState<PublicPlayerLink | null>(null);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [musicQuery, setMusicQuery] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  const inFlightSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const draftRevisionRef = useRef(0);
  const lastSaveRevisionRef = useRef(-1);
  const selectedEventIdRef = useRef("");

  function setDirty(next: boolean): void {
    dirtyRef.current = next;
    setDirtyState(next);
  }

  function setSelectedEventId(eventId: string): void {
    selectedEventIdRef.current = eventId;
    setSelectedEventIdState(eventId);
    setLinkStatus(null);
    setLinkStatusError(null);
    setActivePlayerLink(null);
    setQrDialogOpen(false);
    setQrUrl("");
  }

  useSetListSelectionInitializer({
    allResourcesReady,
    calendarTimezone,
    enabled,
    eventsData,
    initialEventId,
    onInitialize: (nextEvent, nextError) => {
      const nextId = nextEvent?.id ?? "";
      selectedEventIdRef.current = nextId;
      setSelectedEventIdState(nextId);
      setItems(normalizeItems(nextEvent?.setList ?? []));
      setApproved(nextEvent?.setListApproved ?? false);
      setDefaultTransitionSeconds(nextEvent?.setListDefaultTransitionSeconds ?? 0);
      setMusicQuery("");
      setCopyEventId("");
      setError(nextError);
      setMessage(null);
      setDirty(false);
      setLinkStatus(null);
      setLinkStatusError(null);
      setActivePlayerLink(null);
      setQrDialogOpen(false);
      setQrUrl("");
    },
    selectedEventId,
  });

  const effectiveError =
    error ?? (hasResourceError ? "Set-list resources could not be loaded." : null);

  const performances = useMemo(
    () =>
      resources.events
        .filter(({ type }) => type === "Performance")
        .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt)),
    [resources.events],
  );
  const selectedEvent = performances.find(({ id }) => id === selectedEventId) ?? null;
  const selectedEventIdForAutosave = selectedEvent?.id ?? null;
  const selectedEventIdForStatus = selectedEvent?.id ?? null;

  useEffect(() => {
    if (!enabled || !selectedEventIdForStatus) return;

    const controller = new AbortController();

    getPublicPlayerLinkStatus(selectedEventIdForStatus, controller.signal)
      .then((status) => {
        setLinkStatus(status);
        setLinkStatusError(null);
      })
      .catch((caught: unknown) => {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) {
          setLinkStatusError("Practice player link status could not be loaded.");
        }
      });

    return () => {
      controller.abort();
    };
  }, [enabled, selectedEventIdForStatus]);

  const timing = useMemo(
    () => setListTiming(items, resources.music, defaultTransitionSeconds),
    [items, defaultTransitionSeconds, resources.music],
  );
  const {
    songsDuration,
    intermissionsDuration,
    defaultTransitionCount,
    defaultTransitionDuration,
    estimatedRuntime,
    missingDurationCustomCount,
    quickCueCount,
  } = timing;
  const totalDuration = estimatedRuntime;

  const filteredMusic = useMemo(() => {
    const query = musicQuery.trim().toLocaleLowerCase();
    if (!query) return resources.music;
    return resources.music.filter(({ composer, title }) =>
      `${title} ${composer}`.toLocaleLowerCase().includes(query),
    );
  }, [musicQuery, resources.music]);

  function updateDraftItems(updater: (current: SetListItem[]) => SetListItem[]): void {
    setItems(updater);
    draftRevisionRef.current += 1;
    setDirty(true);
  }

  function markDraftDirty(): void {
    draftRevisionRef.current += 1;
    setDirty(true);
  }

  function addMusicPiece(piece: OrganizationMusicPiece, insertionIndex = items.length): boolean {
    const existingIds = new Set(items.map(({ pieceId }) => pieceId));
    const additions = expandMusicSelections([piece], resources.music).filter(
      (candidate) => !existingIds.has(candidate.id),
    );
    if (additions.length === 0) {
      setError("That music piece is already in this set list.");
      return false;
    }
    updateDraftItems((current) => [
      ...current.slice(0, insertionIndex),
      ...additions.map((candidate) => ({
        composer: candidate.composer || undefined,
        duration: durationFromSeconds(candidate.durationSeconds),
        id: crypto.randomUUID(),
        pieceId: candidate.id,
        title: candidate.title,
        type: "song" as const,
      })),
      ...current.slice(insertionIndex),
    ]);
    setMusicQuery("");
    setError(null);
    return true;
  }

  function addCustomItem(): void {
    if (
      customType === "intermission" &&
      !canInsertSetListCustomEntryAt(items, customInsertionIndex ?? items.length)
    ) {
      setError("A custom entry cannot be placed directly before or after a Quick Cue.");
      return;
    }
    if (!customTitle.trim()) {
      setError("Enter a title for the set-list item.");
      return;
    }
    const isIntermission = customType === "intermission";
    const isQuick = isIntermission && customCueKind === "quick";
    if (!isQuick && customDuration.trim() && parseSetListDuration(customDuration) === null) {
      setError("Duration must be minutes, minutes:seconds, hours:minutes:seconds, or named units.");
      return;
    }
    updateDraftItems((current) => [
      ...current.slice(0, customInsertionIndex ?? current.length),
      {
        composer: customType === "song" ? customComposer.trim() || undefined : undefined,
        cueInstruction: isQuick ? customCueInstruction.trim() || undefined : undefined,
        cueKind: isIntermission ? customCueKind : undefined,
        duration: isQuick ? undefined : normalizeSetListDuration(customDuration),
        id: crypto.randomUUID(),
        notes: customNotes.trim() || undefined,
        title: customTitle.trim(),
        type: customType,
      },
      ...current.slice(customInsertionIndex ?? current.length),
    ]);
    setCustomTitle("");
    setCustomComposer("");
    setCustomDuration("");
    setCustomNotes("");
    setCustomCueInstruction("");
    setCustomCueKind("timed");
    setError(null);
    setCustomDialogOpen(false);
  }

  function openCustomItem(title = "", duration = "", type: "intermission" | "song" = "song"): void {
    setCustomInsertionIndex(null);
    setCustomType(type);
    setCustomTitle(type === "intermission" && !title.trim() ? "Intermission" : title);
    setCustomComposer("");
    setCustomDuration(duration);
    setCustomNotes("");
    setCustomCueKind("timed");
    setCustomCueInstruction("");
    setError(null);
    setCustomDialogOpen(true);
  }

  function insertCustomItem(index: number): void {
    if (!canInsertSetListCustomEntryAt(items, index)) {
      setError("A custom entry cannot be placed directly before or after a Quick Cue.");
      return;
    }
    openCustomItem("", "", "intermission");
    setCustomInsertionIndex(index);
  }

  function openItemEditor(index: number): void {
    const item = items[index];
    if (!item) return;
    setEditingItem({ ...item });
    setError(null);
  }

  function closeItemEditor(): void {
    setEditingItem(null);
  }

  function saveItemEdit(destination: string): void {
    if (!editingItem) return;
    const validationError = setListItemEditError(editingItem, resources.music);
    if (validationError) {
      setError(validationError);
      return;
    }
    const fromIndex = items.findIndex(({ id }) => id === editingItem.id);
    if (setListItemDestinationIndex(items, fromIndex, destination) < 0) {
      setError(
        "The set list changed. Reopen the item to choose a position in the current set list.",
      );
      return;
    }
    const updated = setListItemForEdit(editingItem, resources.music);
    updateDraftItems((current) => {
      const index = current.findIndex(({ id }) => id === editingItem.id);
      const target = setListItemDestinationIndex(current, index, destination);
      if (target < 0) return current;
      const edited = [...current];
      edited[index] = updated;
      return index === target ? edited : moveItemToIndex(edited, index, target);
    });
    closeItemEditor();
    setError(null);
  }

  function copyMissingItems(): void {
    const source = performances.find(({ id }) => id === copyEventId);
    if (!source) return;
    let copied = 0;
    const additions = source.setList.flatMap((sourceItem) => {
      if (sourceItem.pieceId && hasSetListPiece(items, sourceItem.pieceId)) return [];
      copied += 1;
      return [{ ...sourceItem, id: crypto.randomUUID() }];
    });
    updateDraftItems((current) => [...current, ...additions]);
    setMessage(`${String(copied)} item(s) copied; linked duplicates were skipped.`);
    setCopyEventId("");
  }

  async function save(overrideItems?: readonly SetListItem[]): Promise<boolean> {
    if (inFlightSavePromiseRef.current) {
      return inFlightSavePromiseRef.current;
    }
    if (!selectedEvent) return true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const itemsToSave = overrideItems ? [...overrideItems] : items;
    if (itemsToSave.some((item) => item.duration && parseSetListDuration(item.duration) === null)) {
      setError("Correct invalid item durations before saving.");
      return false;
    }
    const eventId = selectedEvent.id;
    const saveRevision = draftRevisionRef.current;
    const request = eventRequestFrom(
      selectedEvent,
      itemsToSave,
      approved,
      defaultTransitionSeconds,
    );
    lastSaveRevisionRef.current = saveRevision;
    setBusy(true);
    setError(null);
    setMessage(null);

    const savePromise = (async () => {
      try {
        const saved = await updateOrganizationEvent(eventId, request);
        queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
          (current ?? []).map((event) => (event.id === saved.id ? saved : event)),
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
        if (selectedEventIdRef.current === eventId) {
          if (draftRevisionRef.current === saveRevision) {
            setItems(normalizeItems(saved.setList));
            setApproved(saved.setListApproved);
            setDefaultTransitionSeconds(saved.setListDefaultTransitionSeconds);
            setDirty(false);
            setMessage("Set list saved.");
          } else {
            setDirty(true);
            setMessage("Set list saved; newer edits remain unsaved.");
          }
        }
        return true;
      } catch (caught: unknown) {
        if (selectedEventIdRef.current === eventId) {
          setError(
            caught instanceof AuthApiError ? caught.message : "The set list could not be saved.",
          );
        }
        return false;
      } finally {
        setBusy(false);
        inFlightSavePromiseRef.current = null;
      }
    })();

    inFlightSavePromiseRef.current = savePromise;
    return savePromise;
  }

  async function convertItemToLibraryPiece(item: SetListItem): Promise<boolean> {
    if (convertingToLibrary) return false;
    const prepared = libraryPieceRequestFromSetListItem(item);
    if ("error" in prepared) {
      setError(prepared.error);
      return false;
    }

    setConvertingToLibrary(true);
    setError(null);
    setMessage(null);
    try {
      const created = await createOrganizationMusicPiece(prepared.request);
      queryClient.setQueryData<readonly OrganizationMusicPiece[]>(
        queryKeys.organization.music,
        (current) =>
          [...(current ?? []).filter((piece) => piece.id !== created.id), created].toSorted(
            (a, b) => a.title.localeCompare(b.title),
          ),
      );
      const linkedItem: SetListItem = {
        ...item,
        composer: created.composer || undefined,
        duration: durationFromSeconds(created.durationSeconds),
        notes: undefined,
        pieceId: created.id,
        title: created.title,
      };
      const nextItems = items.map((candidate) =>
        candidate.id === item.id ? linkedItem : candidate,
      );
      updateDraftItems(() => nextItems);
      closeItemEditor();
      const saved = await save(nextItems);
      setMessage(
        saved
          ? `Added "${created.title}" to the music library and linked it.`
          : `Added "${created.title}" to the music library. Save the set list to finish linking it.`,
      );
      return true;
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The music piece could not be added to the library.",
      );
      return false;
    } finally {
      setConvertingToLibrary(false);
    }
  }

  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (
      !dirty ||
      busy ||
      selectedEventIdForAutosave === null ||
      draftRevisionRef.current === lastSaveRevisionRef.current
    )
      return;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveRef.current();
    }, 900);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [busy, dirty, items, approved, defaultTransitionSeconds, selectedEventIdForAutosave]);

  function updateDefaultTransitionSeconds(value: number): void {
    const safe = Math.max(0, Math.min(3_600, Math.floor(value) || 0));
    setDefaultTransitionSeconds(safe);
    draftRevisionRef.current += 1;
    setDirty(true);
  }

  async function copyListText(): Promise<boolean> {
    if (!selectedEvent) return false;
    const text = setListDocumentText(
      selectedEvent,
      items,
      resources.music,
      showNotes,
      defaultTransitionSeconds,
      resources.venues,
      timezone,
    );
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Set list copied as text.");
      return true;
    } catch {
      setError("The set list could not be copied. Check clipboard permissions.");
      return false;
    }
  }

  const isPracticePlayerEligible = Boolean(
    selectedEvent && approved && setListHasLearningTrack(items, resources.music),
  );

  async function ensureActiveLink(): Promise<PublicPlayerLink | null> {
    if (!selectedEvent || !isPracticePlayerEligible) return null;
    const expiresAtMs =
      activePlayerLink && activePlayerLink.expiresAt < 10_000_000_000
        ? activePlayerLink.expiresAt * 1000
        : (activePlayerLink?.expiresAt ?? 0);
    if (activePlayerLink && expiresAtMs > Date.now()) {
      return activePlayerLink;
    }
    const link = await generatePublicPlayerToken(selectedEvent.id);
    setActivePlayerLink(link);
    setLinkStatus({
      active: true,
      eventId: selectedEvent.id,
      expiresAt: link.expiresAt,
      issuedAt: link.issuedAt,
      status: "active",
    });
    return link;
  }

  async function openPracticePlayer(): Promise<void> {
    if (!selectedEvent || busy || playerAction !== null || !isPracticePlayerEligible) return;
    if (linkStatus?.status === "expired") {
      setError("The practice player link has expired. Renew the link before opening.");
      return;
    }
    setPlayerAction("open");
    setError(null);
    try {
      const link = await ensureActiveLink();
      if (!link) return;
      window.location.assign(link.url);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The no-login practice player could not be opened.",
      );
    } finally {
      setPlayerAction(null);
    }
  }

  function applyEventSwitch(eventId: string, onSwitched?: () => void): boolean {
    const nextEvent = performances.find(({ id }) => id === eventId);
    setSelectedEventId(nextEvent?.id ?? "");
    setItems(normalizeItems(nextEvent?.setList ?? []));
    setApproved(nextEvent?.setListApproved ?? false);
    setDefaultTransitionSeconds(nextEvent?.setListDefaultTransitionSeconds ?? 0);
    draftRevisionRef.current = 0;
    lastSaveRevisionRef.current = -1;
    setDirty(false);
    setMusicQuery("");
    setCopyEventId("");
    setError(null);
    setMessage(null);
    onSwitched?.();
    return true;
  }

  function switchEvent(eventId: string, onSwitched?: () => void): Promise<boolean> {
    if (eventId === selectedEventIdRef.current) return Promise.resolve(false);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!inFlightSavePromiseRef.current && !dirtyRef.current) {
      return Promise.resolve(applyEventSwitch(eventId, onSwitched));
    }
    return (async () => {
      if (inFlightSavePromiseRef.current) {
        const inFlightOk = await inFlightSavePromiseRef.current;
        if (!inFlightOk) return false;
      }
      if (dirtyRef.current && !(await save())) return false;
      return applyEventSwitch(eventId, onSwitched);
    })();
  }

  async function copyPracticePlayerLink(): Promise<boolean> {
    if (!selectedEvent || busy || playerAction !== null || !isPracticePlayerEligible) return false;
    if (linkStatus?.status === "expired") {
      setError("The practice player link has expired. Renew the link before copying.");
      return false;
    }
    setPlayerAction("copy");
    setError(null);
    try {
      const link = await ensureActiveLink();
      if (!link) return false;
      const baseOrigin = resolveShareBaseOrigin(undefined, configuredPublicOrigin);
      const absoluteUrl = new URL(link.shareUrl ?? link.url, baseOrigin).toString();
      await copyPlainTextUrl(absoluteUrl);
      setMessage("Practice player link copied.");
      return true;
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The practice player link could not be copied.",
      );
      return false;
    } finally {
      setPlayerAction(null);
    }
  }

  async function openPlayerQrCode(): Promise<void> {
    if (!selectedEvent || busy || playerAction !== null || !isPracticePlayerEligible) return;
    if (linkStatus?.status === "expired") {
      setError("The practice player link has expired. Renew the link before viewing QR code.");
      return;
    }
    setPlayerAction("qr");
    setError(null);
    try {
      const link = await ensureActiveLink();
      if (!link) return;
      const baseOrigin = resolveShareBaseOrigin(undefined, configuredPublicOrigin);
      const absoluteUrl = new URL(link.shareUrl ?? link.url, baseOrigin).toString();
      setQrUrl(absoluteUrl);
      setQrDialogOpen(true);
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The practice player QR code could not be prepared.",
      );
    } finally {
      setPlayerAction(null);
    }
  }

  async function renewPracticePlayerLink(): Promise<void> {
    if (!selectedEvent || busy || playerAction !== null || !isPracticePlayerEligible) return;
    setPlayerAction("renew");
    setError(null);
    try {
      const link = await generatePublicPlayerToken(selectedEvent.id);
      setActivePlayerLink(link);
      setLinkStatus({
        active: true,
        eventId: selectedEvent.id,
        expiresAt: link.expiresAt,
        issuedAt: link.issuedAt,
        status: "active",
      });
      setMessage("Practice player link renewed.");
    } catch (caught: unknown) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "The practice player link could not be renewed.",
      );
    } finally {
      setPlayerAction(null);
    }
  }

  function moveDraggedItem(toIndex: number): void {
    if (dragIndex === null || dragIndex === toIndex) return;
    const moved = items[dragIndex];
    updateDraftItems((current) => moveItemToIndex(current, dragIndex, toIndex));
    setDragIndex(null);
    if (moved) setMessage(`Moved ${moved.title} to position ${String(toIndex + 1)}.`);
  }
  return {
    addCustomItem,
    addMusicPiece,
    approved,
    busy,
    closeItemEditor,
    convertItemToLibraryPiece,
    convertingToLibrary,
    copyEventId,
    copyListText,
    copyMissingItems,
    customComposer,
    customCueInstruction,
    customCueKind,
    customDialogOpen,
    customInsertionIndex,
    customDuration,
    customNotes,
    customTitle,
    customType,
    defaultTransitionCount,
    defaultTransitionDuration,
    defaultTransitionSeconds,
    dirty,
    dragIndex,
    editingItem,
    enabled,
    error: effectiveError,
    estimatedRuntime,
    filteredMusic,
    intermissionsDuration,
    items,
    loaded,
    markDraftDirty,
    message,
    missingDurationCustomCount,
    moveDraggedItem,
    musicQuery,
    openCustomItem,
    insertCustomItem,
    openItemEditor,
    copyPracticePlayerLink,
    linkStatus,
    linkStatusError,
    openPlayerQrCode,
    openPracticePlayer,
    performances,
    performerLabelPlural,
    playerAction,
    playerBusy: playerAction !== null,
    qrDialogOpen,
    qrUrl,
    quickCueCount,
    renewPracticePlayerLink,
    resources,
    retryResources: () => {
      setError(null);
      refetchAll();
    },
    save,
    saveItemEdit,
    selectedEvent,
    selectedEventId,
    setApproved,
    setCopyEventId,
    setCustomComposer,
    setCustomCueInstruction,
    setCustomCueKind,
    setCustomDialogOpen,
    setCustomDuration,
    setCustomNotes,
    setCustomTitle,
    setCustomType,
    setDefaultTransitionSeconds,
    setDirty,
    setDragIndex,
    setEditingItem,
    setError,
    setItems,
    setMessage,
    setMusicQuery,
    setQrDialogOpen,
    setSelectedEventId,
    setShowNotes,
    showNotes,
    songsDuration,
    switchEvent,
    timezone,
    totalDuration,
    updateDefaultTransitionSeconds,
    updateDraftItems,
  };
}

export type SetListManagerModel = ReturnType<typeof useSetListManagerController>;
