import type {
  ApplyToSeriesFields,
  DayOfWeek,
  OrganizationEvent,
  OrganizationEventRequest,
  OrganizationVenue,
} from "@choir/contracts";
import { utcToZonedLocalDateTime, zonedLocalDateTimeToUtc } from "@choir/domain";
import { DropdownMenu, Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { getOrganizationAuditionSettings } from "../../../api/auditions";
import { queryKeys } from "../../../api/queryKeys";
import { AuthApiError } from "../../../api/client";
import {
  archiveOrganizationEvent,
  cancelOrganizationEvent,
  createOrganizationEvent,
  groupPerformanceSeries,
  renamePerformanceSeries,
  ungroupPerformanceSeries,
  updateOrganizationEvent,
} from "../../../api/events";
import { deletePrivateOrganizationFile, uploadPrivateOrganizationFile } from "../../../api/files";
import {
  organizationCalendarSettingsQueryOptions,
  organizationEventsQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "../../hooks/organizationQueries";
import { OrganizationMfaPrompt } from "../../OrganizationMfaPrompt";

import { AppLink } from "../AuthenticatedShell/navigation";
import {
  emptyEvent,
  eventRequestFrom,
  eventReturnLinkLabel,
  isAuditionsReturnTo,
  isRsvpReturnTo,
  isTicketingReturnTo,
  shouldShowPageError,
  type BulkRehearsalMode,
  MAX_BULK_REHEARSALS,
  rehearsalDatesBeforePerformance,
  rehearsalDatesFromStartDate,
} from "./utils";

import { EventList } from "./shared";

import type { EventsState, EventTab } from "./types";

import {
  EventEditorDialog,
  ArchiveEventDialog,
  BulkArchiveEventsDialog,
  CancelEventDialog,
} from "./dialogs";

import { BulkRehearsalDialog } from "./bulkRehearsals";
import { CreateSeriesDialog } from "./CreateSeriesDialog";

function suggestSeriesName(
  events: readonly OrganizationEvent[],
  fallbackPlaceholder = true,
): string {
  const wordsList = events.map((entry) => entry.title.trim().split(/\s+/));
  const firstWords = wordsList[0] ?? [];
  const prefix: string[] = [];
  for (let index = 0; index < firstWords.length; index++) {
    const word = firstWords[index];
    if (!word) break;
    if (wordsList.every((words) => words[index]?.toLowerCase() === word.toLowerCase())) {
      prefix.push(word);
    } else {
      break;
    }
  }
  const suggested = prefix
    .join(" ")
    .replace(/[-–—:(]+$/, "")
    .trim();
  if (suggested) return suggested;
  return fallbackPlaceholder ? "Series name…" : "";
}

function buildEventReturnUrl(returnTo: string, eventId: string): string {
  const [pathname = "", search] = returnTo.split("?");
  const searchParams = new URLSearchParams(search ?? "");
  searchParams.set("eventId", eventId);
  const queryString = searchParams.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
}

const REGULAR_DAY_INDEX: Readonly<Record<DayOfWeek, string>> = {
  friday: "5",
  monday: "1",
  saturday: "6",
  sunday: "0",
  thursday: "4",
  tuesday: "2",
  wednesday: "3",
};

function resolveBulkRehearsalDefaults(
  venues: readonly OrganizationVenue[],
  auditionSettings:
    | {
        readonly rehearsalSchedule: readonly {
          readonly dayOfWeek: DayOfWeek;
          readonly startTime: string;
          readonly venueId: string | null;
        }[];
        readonly startDate: string | null;
      }
    | undefined,
) {
  const tbd = venues.find((venue) => venue.name.trim().toLocaleLowerCase() === "tbd");
  const defaultSession = auditionSettings?.rehearsalSchedule[0];
  const defaultStartDate = auditionSettings?.startDate ?? "";
  const sessionVenueId = defaultSession?.venueId ?? null;
  const venueId =
    sessionVenueId && venues.some((venue) => venue.id === sessionVenueId)
      ? sessionVenueId
      : (tbd?.id ?? "");
  const startTime =
    defaultSession && defaultSession.startTime.length > 0 ? defaultSession.startTime : "19:00";
  return {
    dayOfWeek: defaultSession ? REGULAR_DAY_INDEX[defaultSession.dayOfWeek] : "",
    mode: defaultStartDate ? ("start-date" as const) : ("count" as const),
    startDate: defaultStartDate,
    startTime,
    venueId,
  };
}

// eslint-disable-next-line complexity -- the main events manager screen coordinates multiple modals, bulk actions, and filters.
export function EventsPage({
  canManageSetLists = true,
  canManageTicketing = true,
  enabled,
  initialAction = null,
  initialEventId = null,
  initialSection = null,
  initialType = null,
  navigate,
  returnTo = null,
}: {
  readonly canManageSetLists?: boolean | undefined;
  readonly canManageTicketing?: boolean | undefined;
  readonly enabled: boolean;
  readonly initialAction?: "create" | null | undefined;
  readonly initialEventId?: string | null | undefined;
  readonly initialSection?: string | null | undefined;
  readonly initialType?: "Performance" | "Rehearsal" | "Other" | null | undefined;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly returnTo?: string | null | undefined;
}) {
  const queryClient = useQueryClient();
  const [handledInitialEventKey, setHandledInitialEventKey] = useState<string | null>(null);
  const [archiveCandidate, setArchiveCandidate] = useState<OrganizationEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);
  const [bulkRehearsalOpen, setBulkRehearsalOpen] = useState(false);
  const [cancelCandidate, setCancelCandidate] = useState<OrganizationEvent | null>(null);
  const [bulkRehearsalCount, setBulkRehearsalCount] = useState("8");
  const [bulkRehearsalDay, setBulkRehearsalDay] = useState("");
  const [bulkRehearsalMode, setBulkRehearsalMode] = useState<BulkRehearsalMode>("count");
  const [bulkRehearsalPerformanceId, setBulkRehearsalPerformanceId] = useState("");
  const [bulkRehearsalStartDate, setBulkRehearsalStartDate] = useState("");
  const [bulkRehearsalTime, setBulkRehearsalTime] = useState("19:00");
  const [bulkRehearsalTitle, setBulkRehearsalTitle] = useState("");
  const [bulkRehearsalVenueId, setBulkRehearsalVenueId] = useState("");
  const [selectedEventIds, setSelectedEventIds] = useState<ReadonlySet<string>>(() => new Set());
  const [dialogOpen, setDialogOpen] = useState(initialAction === "create");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorInitialSection, setEditorInitialSection] = useState<string | null>(
    initialSection ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [event, setEvent] = useState<OrganizationEventRequest>(() => ({
    ...emptyEvent,
    type: initialType ?? emptyEvent.type,
  }));
  const [eventStart, setEventStart] = useState("");
  const [createSeriesOpen, setCreateSeriesOpen] = useState(false);
  const [groupSeriesName, setGroupSeriesName] = useState("");
  const groupSeriesNameInputRef = useRef<HTMLInputElement>(null);
  const [renamingSeriesId, setRenamingSeriesId] = useState<string | null>(null);
  const [renamingSeriesName, setRenamingSeriesName] = useState("");
  const [graphicFile, setGraphicFile] = useState<File | null>(null);
  const [eventTab, setEventTab] = useState<EventTab>(
    initialType === "Performance"
      ? "performances"
      : initialType === "Rehearsal"
        ? "rehearsals"
        : initialType === "Other"
          ? "other"
          : "all",
  );
  const [currentTime] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [promotionPromptEventId, setPromotionPromptEventId] = useState<string | null>(null);

  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const venuesQuery = useQuery({ ...organizationVenuesQueryOptions(), enabled });
  const calendarSettingsQuery = useQuery({
    ...organizationCalendarSettingsQueryOptions(),
    enabled,
  });
  const rosterConfigQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });
  const auditionSettingsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationAuditionSettings(signal),
    queryKey: queryKeys.organization.auditionSettings,
  });

  const state: EventsState = useMemo(() => {
    if (
      eventsQuery.isError ||
      venuesQuery.isError ||
      calendarSettingsQuery.isError ||
      rosterConfigQuery.isError
    ) {
      return { status: "error" };
    }
    if (
      eventsQuery.data !== undefined &&
      venuesQuery.data !== undefined &&
      calendarSettingsQuery.data !== undefined &&
      rosterConfigQuery.data !== undefined
    ) {
      return {
        events: eventsQuery.data.toSorted((left, right) =>
          left.startsAt.localeCompare(right.startsAt),
        ),
        rsvpExpiryEnabled: rosterConfigQuery.data.rsvpExpiryEnabled,
        rsvpFollowUpEnabled: rosterConfigQuery.data.rsvpFollowUpEnabled,
        rsvpFollowUpLeadHours: rosterConfigQuery.data.rsvpFollowUpLeadHours,
        status: "ready",
        timezone: calendarSettingsQuery.data.timezone,
        venues: venuesQuery.data,
      };
    }
    return { status: "loading" };
  }, [
    calendarSettingsQuery.data,
    calendarSettingsQuery.isError,
    eventsQuery.data,
    eventsQuery.isError,
    rosterConfigQuery.data,
    rosterConfigQuery.isError,
    venuesQuery.data,
    venuesQuery.isError,
  ]);

  if (enabled && state.status === "ready" && initialEventId) {
    const requestKey = `${initialEventId}:${initialSection ?? ""}`;
    if (handledInitialEventKey !== requestKey) {
      setHandledInitialEventKey(requestKey);
      const candidate = state.events.find((entry) => entry.id === initialEventId);
      if (!candidate) {
        setError(
          initialSection === "rsvp" || initialSection === "schedule"
            ? "The requested event could not be found. It may have been deleted or archived."
            : "The requested performance could not be found. It may have been deleted or archived.",
        );
      } else if (
        initialSection === "schedule"
          ? false
          : initialSection === "rsvp"
            ? candidate.type !== "Performance" && candidate.type !== "Other"
            : candidate.type !== "Performance" && candidate.type !== "Rehearsal"
      ) {
        setError(
          initialSection === "rsvp"
            ? "Rehearsals do not have separate RSVP settings."
            : "The requested event is not a performance.",
        );
      } else {
        setEventTab(
          candidate.type === "Other"
            ? "other"
            : candidate.type === "Rehearsal"
              ? "rehearsals"
              : "performances",
        );
        setEditingId(candidate.id);
        setEvent(eventRequestFrom(candidate));
        setEventStart(utcToZonedLocalDateTime(candidate.startsAt, state.timezone) ?? "");
        setGraphicFile(null);
        setError(null);
        setSuccess(null);
        setDialogOpen(true);
      }
    }
  }

  const filteredEvents = useMemo(() => {
    if (state.status !== "ready") return [];
    const normalized = query.trim().toLocaleLowerCase();
    return state.events
      .filter((candidate) => {
        const matchesTab =
          eventTab === "all" ||
          (eventTab === "performances" && candidate.type === "Performance") ||
          (eventTab === "rehearsals" && candidate.type === "Rehearsal") ||
          (eventTab === "other" && candidate.type === "Other");
        const matchesPast = showPastEvents || new Date(candidate.startsAt).getTime() >= currentTime;
        const matchesQuery =
          !normalized ||
          [candidate.title, candidate.type, candidate.location]
            .join(" ")
            .toLocaleLowerCase()
            .includes(normalized);
        return matchesTab && matchesPast && matchesQuery;
      })
      .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));
  }, [currentTime, eventTab, query, showPastEvents, state]);

  function closeDialog() {
    if (busy) return;
    setDialogOpen(false);
    setEditingId(null);
    setEditorInitialSection(initialSection ?? null);
    setEvent(emptyEvent);
    setEventStart("");
    setGraphicFile(null);
    setError(null);
    if (initialEventId && returnTo && navigate) {
      navigate(returnTo);
    }
  }

  function openCreate() {
    const defaultSession = auditionSettingsQuery.data?.rehearsalSchedule[0];
    setEditingId(null);
    setEditorInitialSection(null);
    setEvent({
      ...emptyEvent,
      venueId: defaultSession?.venueId ?? emptyEvent.venueId,
    });
    setEventStart("");
    setGraphicFile(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }

  function handleVenueCreated(venue: OrganizationVenue): void {
    queryClient.setQueryData<OrganizationVenue[]>(queryKeys.organization.venues, (current) => {
      const existing = current ?? [];
      if (existing.some((candidate) => candidate.id === venue.id)) return existing;
      return [...existing, venue].toSorted((left, right) => left.name.localeCompare(right.name));
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.organization.venues });
  }

  const selectedVisibleEvents = useMemo(
    () => filteredEvents.filter((candidate) => selectedEventIds.has(candidate.id)),
    [filteredEvents, selectedEventIds],
  );

  function toggleEventSelection(eventId: string, selected: boolean) {
    setSelectedEventIds((current) => {
      const next = new Set(current);
      if (selected) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  }

  function toggleVisibleSelection(eventIds: readonly string[], selected: boolean) {
    setSelectedEventIds((current) => {
      const next = new Set(current);
      for (const id of eventIds) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  const bulkRehearsalPerformances = useMemo(() => {
    if (state.status !== "ready") return [];
    return state.events.filter(
      (candidate) =>
        candidate.type === "Performance" &&
        (showPastEvents || new Date(candidate.startsAt).getTime() >= currentTime),
    );
  }, [currentTime, showPastEvents, state]);

  function openBulkRehearsals(preselectedPerformance?: OrganizationEvent) {
    if (state.status !== "ready") return;
    const upcomingTarget = bulkRehearsalPerformances.find(
      (candidate) => new Date(candidate.startsAt).getTime() >= currentTime,
    );
    const target = preselectedPerformance ?? upcomingTarget ?? bulkRehearsalPerformances[0];
    const defaults = resolveBulkRehearsalDefaults(state.venues, auditionSettingsQuery.data);
    setBulkRehearsalPerformanceId(target?.id ?? "");
    setBulkRehearsalVenueId(defaults.venueId);
    setBulkRehearsalDay(defaults.dayOfWeek);
    setBulkRehearsalCount("8");
    setBulkRehearsalMode(defaults.mode);
    setBulkRehearsalStartDate(defaults.startDate);
    setBulkRehearsalTime(defaults.startTime);
    setBulkRehearsalTitle(target ? `${target.title} rehearsal` : "");
    setError(null);
    setSuccess(null);
    setBulkRehearsalOpen(true);
  }

  function openEdit(candidate: OrganizationEvent, section: string | null = null) {
    if (state.status !== "ready") return;
    setEditingId(candidate.id);
    setEditorInitialSection(section);
    setEvent(eventRequestFrom(candidate));
    setEventStart(utcToZonedLocalDateTime(candidate.startsAt, state.timezone) ?? "");
    setGraphicFile(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }

  function openClone(candidate: OrganizationEvent) {
    if (state.status !== "ready") return;
    setEditingId(null);
    setEditorInitialSection(null);
    setEvent({
      ...eventRequestFrom(candidate),
      isTicketingEnabled: false,
      ticketSalesOpenAt: null,
      parentPerformanceId: null,
      publicGraphicFileId: null,
      publishOnWebsite: false,
      setList: [],
      setListApproved: false,
      title: `${candidate.title} copy`,
    });
    setEventStart(utcToZonedLocalDateTime(candidate.startsAt, state.timezone) ?? "");
    setGraphicFile(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }

  // eslint-disable-next-line complexity -- saveEvent handles graphic upload/cleanup, updates vs creation, and returnTo navigation.
  async function saveEvent(
    eventDraft: OrganizationEventRequest = event,
    applyToSeriesFields?: ApplyToSeriesFields,
  ) {
    if (state.status !== "ready") return;
    const startsAt = zonedLocalDateTimeToUtc(eventStart, state.timezone);
    if (!startsAt) {
      setError("Enter a valid date and time.");
      return;
    }
    if (!eventDraft.venueId) {
      setError(
        "Select a saved venue before saving this event. Use TBD when the location is unknown.",
      );
      return;
    }
    if (!state.venues.some((venue) => venue.id === eventDraft.venueId)) {
      setError("The selected venue is no longer available. Choose another venue.");
      return;
    }
    setBusy(true);
    setError(null);
    let uploadedGraphicId: string | null = null;
    const previousEvent = editingId
      ? (state.events.find((candidate) => candidate.id === editingId) ?? null)
      : null;
    const previousGraphicId = previousEvent?.publicGraphicFileId ?? null;
    try {
      if (graphicFile) uploadedGraphicId = (await uploadPrivateOrganizationFile(graphicFile)).id;
      const request: OrganizationEventRequest = {
        ...eventDraft,
        publicGraphicFileId: uploadedGraphicId ?? eventDraft.publicGraphicFileId,
        startsAt,
      };
      const saved = editingId
        ? applyToSeriesFields && applyToSeriesFields.length > 0
          ? await updateOrganizationEvent(editingId, request, applyToSeriesFields)
          : await updateOrganizationEvent(editingId, request)
        : await createOrganizationEvent(request);
      if (applyToSeriesFields && applyToSeriesFields.length > 0) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
      }
      const newlyPromotionReady =
        saved.type === "Performance" &&
        saved.isTicketingEnabled &&
        saved.publishOnWebsite &&
        Date.parse(saved.startsAt) > currentTime &&
        (!previousEvent ||
          !previousEvent.isTicketingEnabled ||
          !previousEvent.publishOnWebsite ||
          previousEvent.isCanceled);
      queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
        (editingId
          ? (current ?? []).map((candidate) => (candidate.id === saved.id ? saved : candidate))
          : [...(current ?? []), saved]
        ).toSorted((left, right) => left.startsAt.localeCompare(right.startsAt)),
      );
      if (previousGraphicId && previousGraphicId !== saved.publicGraphicFileId) {
        await deletePrivateOrganizationFile(previousGraphicId).catch(() => undefined);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
      if (editingId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.organization.attendance(saved.id),
        });
      }
      setSuccess(editingId ? "Event updated." : "Event created.");
      setPromotionPromptEventId(newlyPromotionReady ? saved.id : null);
      setDialogOpen(false);
      setEditingId(null);
      setEvent(emptyEvent);
      setEventStart("");
      setGraphicFile(null);
      // Create flows return for every returnTo origin (legacy behavior).
      // Edit-save auto-return applies to Ticketing and RSVP deep-links so existing
      // seating/setlist edit flows keep their stay-in-editor behavior.
      if (
        returnTo &&
        navigate &&
        (!editingId ||
          isTicketingReturnTo(returnTo) ||
          isRsvpReturnTo(returnTo) ||
          isAuditionsReturnTo(returnTo))
      ) {
        navigate(buildEventReturnUrl(returnTo, saved.id));
      }
    } catch (saveError: unknown) {
      if (uploadedGraphicId)
        await deletePrivateOrganizationFile(uploadedGraphicId).catch(() => undefined);
      setError(
        saveError instanceof AuthApiError
          ? saveError.message
          : `The event could not be ${editingId ? "updated" : "created"}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function archiveEvent() {
    if (!archiveCandidate) return;
    setBusy(true);
    setError(null);
    try {
      await archiveOrganizationEvent(archiveCandidate.id);
      queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
        (current ?? []).filter((candidate) => candidate.id !== archiveCandidate.id),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
      setArchiveCandidate(null);
      setSuccess("Event archived.");
    } catch (archiveError: unknown) {
      setError(
        archiveError instanceof AuthApiError
          ? archiveError.message
          : "The event could not be archived.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancelEvent() {
    if (!cancelCandidate) return;
    setBusy(true);
    setError(null);
    try {
      await cancelOrganizationEvent(cancelCandidate.id);
      queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
        (current ?? []).map((candidate) =>
          candidate.id === cancelCandidate.id ||
          candidate.parentPerformanceId === cancelCandidate.id
            ? { ...candidate, isCanceled: true }
            : candidate,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
      setCancelCandidate(null);
      setSuccess("Event canceled.");
    } catch (cancelError: unknown) {
      setError(
        cancelError instanceof AuthApiError
          ? cancelError.message
          : "The event could not be canceled.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function bulkArchiveEvents() {
    if (selectedVisibleEvents.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const targets = selectedVisibleEvents;
    try {
      const outcomes = await Promise.allSettled(
        targets.map((candidate) => archiveOrganizationEvent(candidate.id)),
      );
      const archivedIds = new Set<string>();
      for (let index = 0; index < outcomes.length; index += 1) {
        if (outcomes[index]?.status === "fulfilled") {
          const target = targets[index];
          if (target) archivedIds.add(target.id);
        }
      }
      const failedCount = targets.length - archivedIds.size;
      if (archivedIds.size > 0) {
        queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
          (current ?? []).filter((candidate) => !archivedIds.has(candidate.id)),
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
        setSelectedEventIds((current) => {
          const next = new Set(current);
          for (const id of archivedIds) next.delete(id);
          return next;
        });
      }
      if (failedCount === 0) {
        setBulkArchiveOpen(false);
        setSuccess(
          `${String(archivedIds.size)} ${archivedIds.size === 1 ? "event" : "events"} archived.`,
        );
      } else {
        setError(
          archivedIds.size > 0
            ? `${String(archivedIds.size)} archived, ${String(failedCount)} could not be archived. Try again.`
            : "The selected events could not be archived.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function validateBulkRehearsalVenue(venueId: string): string | null {
    if (state.status !== "ready") return null;
    if (!venueId) {
      return "Select a rehearsal venue before generating. Use TBD when the location is unknown.";
    }
    if (!state.venues.some((venue) => venue.id === venueId)) {
      return "The selected rehearsal venue is no longer available. Choose another venue.";
    }
    return null;
  }

  function validateBulkRehearsals():
    | {
        readonly count: number;
        readonly dayOfWeek: number;
        readonly mode: "count";
        readonly target: OrganizationEvent;
        readonly title: string;
      }
    | {
        readonly dayOfWeek: number;
        readonly mode: "start-date";
        readonly startDate: string;
        readonly target: OrganizationEvent;
        readonly title: string;
      }
    | null {
    if (state.status !== "ready") return null;
    const target = state.events.find(({ id }) => id === bulkRehearsalPerformanceId);
    const dayOfWeek = Number.parseInt(bulkRehearsalDay, 10);
    const title = bulkRehearsalTitle.trim();
    if (target?.type !== "Performance") {
      setError("Choose a target Performance.");
      return null;
    }
    if (!title) {
      setError("Enter a rehearsal title before generating.");
      return null;
    }
    const venueError = validateBulkRehearsalVenue(bulkRehearsalVenueId);
    if (venueError) {
      setError(venueError);
      return null;
    }
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      setError("Choose a day of the week.");
      return null;
    }
    if (!/^\d{2}:\d{2}$/.test(bulkRehearsalTime)) {
      setError("Enter a valid rehearsal time.");
      return null;
    }
    if (bulkRehearsalMode === "count") {
      const count = Number.parseInt(bulkRehearsalCount, 10);
      if (!Number.isInteger(count) || count < 1 || count > MAX_BULK_REHEARSALS) {
        setError(`Choose between 1 and ${String(MAX_BULK_REHEARSALS)} rehearsals.`);
        return null;
      }
      return { count, dayOfWeek, mode: "count", target, title };
    }
    if (!bulkRehearsalStartDate) {
      setError("Choose a start date.");
      return null;
    }
    return { dayOfWeek, mode: "start-date", startDate: bulkRehearsalStartDate, target, title };
  }

  async function bulkAddRehearsals() {
    if (state.status !== "ready") return;
    const validated = validateBulkRehearsals();
    if (!validated) return;
    const { dayOfWeek, target } = validated;
    let startsAt: readonly string[];
    if (validated.mode === "count") {
      const computed = rehearsalDatesBeforePerformance(
        target,
        validated.count,
        dayOfWeek,
        bulkRehearsalTime,
        state.timezone,
      );
      if (!computed) {
        setError("The rehearsal dates could not be created in the Organization timezone.");
        return;
      }
      startsAt = computed;
    } else {
      const result = rehearsalDatesFromStartDate(
        target,
        validated.startDate,
        dayOfWeek,
        bulkRehearsalTime,
        state.timezone,
      );
      if (result.status !== "ok") {
        setError(
          result.status === "invalid-date"
            ? "Enter a valid start date."
            : result.status === "not-before-performance"
              ? "No rehearsals fall between that start date and the target Performance."
              : `That start date creates more than ${String(MAX_BULK_REHEARSALS)} rehearsals. Choose a later start date.`,
        );
        return;
      }
      startsAt = result.dates;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await Promise.all(
        startsAt.map((start) =>
          createOrganizationEvent({
            ...emptyEvent,
            parentPerformanceId: target.id,
            startsAt: start,
            title: validated.title,
            type: "Rehearsal",
            venueId: bulkRehearsalVenueId,
          }),
        ),
      );
      queryClient.setQueryData<OrganizationEvent[]>(queryKeys.organization.events, (current) =>
        [...(current ?? []), ...created].toSorted((left, right) =>
          left.startsAt.localeCompare(right.startsAt),
        ),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.events });
      setBulkRehearsalOpen(false);
      setSuccess(`${String(created.length)} rehearsals created leading up to ${target.title}.`);
    } catch (bulkError: unknown) {
      setError(
        bulkError instanceof AuthApiError
          ? bulkError.message
          : "The rehearsal series could not be created.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) {
    return <OrganizationMfaPrompt message="Verify Organization MFA to manage events." />;
  }

  const readyState = state.status === "ready" ? state : null;
  return (
    <>
      {returnTo ? (
        <div className="music-library-return">
          <AppLink
            className="button button--secondary"
            href={returnTo}
            onNavigate={
              navigate ??
              ((href) => {
                window.location.assign(href);
              })
            }
          >
            {eventReturnLinkLabel(returnTo)}
          </AppLink>
        </div>
      ) : null}
      <Tabs onValueChange={setEventTab} value={eventTab}>
        <TabsList
          aria-label="Event sections"
          as="nav"
          className="ticketing-tabs event-manager-tabs"
        >
          {(
            [
              ["all", "All Events"],
              ["performances", "Performances"],
              ["rehearsals", "Rehearsals"],
              ["other", "Other Events"],
            ] as const
          ).map(([value, label]) => (
            <TabsTrigger
              aria-controls={`events-${value}-panel`}
              id={`events-${value}-tab`}
              key={value}
              value={value}
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent
          aria-labelledby={`events-${eventTab}-tab`}
          id={`events-${eventTab}-panel`}
          value={eventTab}
        >
          <div className="page-toolbar event-manager-toolbar">
            <label className="checkbox-label event-manager-toolbar__past">
              <input
                checked={showPastEvents}
                onChange={(change) => {
                  setShowPastEvents(change.target.checked);
                }}
                type="checkbox"
              />
              Show past events
            </label>
            <div className="page-toolbar__actions">
              <button
                className="button button--secondary"
                disabled={state.status !== "ready" || bulkRehearsalPerformances.length === 0}
                onClick={() => {
                  openBulkRehearsals();
                }}
                type="button"
              >
                Bulk add rehearsals
              </button>
              <button
                className="button button--secondary"
                disabled={state.status !== "ready"}
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setCreateSeriesOpen(true);
                }}
                title="Create a multi-night run of the same concert (not a full season)"
                type="button"
              >
                New series
              </button>
              <button
                className="button button--primary"
                disabled={state.status !== "ready"}
                onClick={openCreate}
                type="button"
              >
                New event
              </button>
            </div>
          </div>
          <div className="page-toolbar event-manager-search">
            <label className="search-field event-manager-search__field">
              <span className="sr-only">Search events</span>
              <input
                onChange={(change) => {
                  setQuery(change.target.value);
                }}
                placeholder="Search events"
                type="search"
                value={query}
              />
            </label>
            <button
              aria-pressed={showPastEvents}
              className="button button--secondary button--control-height event-manager-mobile-past"
              onClick={() => {
                setShowPastEvents((current) => !current);
              }}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="event-manager-mobile-past__icon"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <span>Past</span>
            </button>
            <DropdownMenu
              accessibleLabel="Create event"
              items={[
                {
                  disabled: state.status !== "ready",
                  id: "single-event",
                  label: "New event",
                  onSelect: openCreate,
                },
                {
                  disabled: state.status !== "ready",
                  id: "performance-series",
                  label: "New performance series",
                  onSelect: () => {
                    setError(null);
                    setSuccess(null);
                    setCreateSeriesOpen(true);
                  },
                },
                {
                  disabled: state.status !== "ready" || bulkRehearsalPerformances.length === 0,
                  id: "bulk-rehearsals",
                  label: "Bulk add rehearsals",
                  onSelect: () => {
                    openBulkRehearsals();
                  },
                },
              ]}
              trigger={
                <button
                  className="button button--primary button--control-height event-manager-mobile-new"
                  disabled={state.status !== "ready"}
                  type="button"
                >
                  <span aria-hidden="true">+</span>
                  <span>New</span>
                </button>
              }
            />
          </div>
          {!bulkArchiveOpen &&
          shouldShowPageError(error, dialogOpen, archiveCandidate, cancelCandidate) ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}
          {success ? (
            <p className="notice notice--success" role="status">
              {success}
            </p>
          ) : null}
          {promotionPromptEventId ? (
            <div className="notice notice--info" role="status">
              <p>
                <strong>Your event is ready. Invite past ticket buyers.</strong>
              </p>
              <button
                className="button button--secondary"
                onClick={() => {
                  const candidate = readyState?.events.find(
                    (entry) => entry.id === promotionPromptEventId,
                  );
                  if (candidate) {
                    setPromotionPromptEventId(null);
                    openEdit(candidate, "promotion");
                  }
                }}
                type="button"
              >
                Prepare announcement
              </button>
            </div>
          ) : null}
          {state.status === "loading" ? <p role="status">Loading events…</p> : null}
          {state.status === "error" ? (
            <p className="notice notice--error" role="alert">
              Events could not be loaded.
            </p>
          ) : null}
          {readyState
            ? (() => {
                const seriesSummaryMap = new Map<
                  string,
                  {
                    hasUpcomingNight: boolean;
                    id: string;
                    name: string;
                    nightCount: number;
                    rehearsalCount: number;
                  }
                >();
                for (const entry of readyState.events) {
                  if (entry.type === "Performance" && entry.seriesId) {
                    const isUpcoming = new Date(entry.startsAt).getTime() >= currentTime;
                    const existing = seriesSummaryMap.get(entry.seriesId);
                    if (existing) {
                      existing.nightCount += 1;
                      if (isUpcoming) existing.hasUpcomingNight = true;
                    } else {
                      seriesSummaryMap.set(entry.seriesId, {
                        hasUpcomingNight: isUpcoming,
                        id: entry.seriesId,
                        name: entry.seriesName ?? entry.title,
                        nightCount: 1,
                        rehearsalCount: 0,
                      });
                    }
                  }
                }
                for (const entry of readyState.events) {
                  if (entry.type === "Rehearsal" && entry.linkedSeriesId) {
                    const target = seriesSummaryMap.get(entry.linkedSeriesId);
                    if (target) target.rehearsalCount += 1;
                  }
                }
                const seriesList = [...seriesSummaryMap.values()].filter(
                  (series) => showPastEvents || series.hasUpcomingNight,
                );
                if (seriesList.length === 0) return null;
                return (
                  <div
                    aria-label="Active performance series"
                    className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
                    role="region"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-xs font-semibold text-[var(--color-text)]">
                        Performance series ({String(seriesList.length)})
                      </strong>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {seriesList.map((series) => (
                        <div
                          className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)]/40 px-2.5 py-1.5 text-xs"
                          key={series.id}
                        >
                          {renamingSeriesId === series.id ? (
                            <>
                              <input
                                aria-label={`New name for ${series.name}`}
                                className="h-7 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)] w-40"
                                disabled={busy}
                                onChange={(change) => {
                                  setRenamingSeriesName(change.target.value);
                                }}
                                type="text"
                                value={renamingSeriesName}
                              />
                              <button
                                className="button button--primary button--small"
                                disabled={busy || !renamingSeriesName.trim()}
                                onClick={() => {
                                  void (async () => {
                                    setBusy(true);
                                    setError(null);
                                    try {
                                      await renamePerformanceSeries(
                                        series.id,
                                        renamingSeriesName.trim(),
                                      );
                                      await queryClient.invalidateQueries({
                                        queryKey: queryKeys.organization.events,
                                      });
                                      setRenamingSeriesId(null);
                                      setSuccess(
                                        `Renamed performance series to "${renamingSeriesName.trim()}".`,
                                      );
                                    } catch (caught) {
                                      setError(
                                        caught instanceof AuthApiError
                                          ? caught.message
                                          : "Could not rename the performance series.",
                                      );
                                    } finally {
                                      setBusy(false);
                                    }
                                  })();
                                }}
                                type="button"
                              >
                                Save
                              </button>
                              <button
                                className="button button--secondary button--small"
                                disabled={busy}
                                onClick={() => {
                                  setRenamingSeriesId(null);
                                }}
                                type="button"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <span className="font-semibold text-[var(--color-text)]">
                                {series.name}
                              </span>
                              <span className="text-[var(--color-text-muted)]">
                                {String(series.nightCount)} nights
                                {series.rehearsalCount > 0
                                  ? ` · ${String(series.rehearsalCount)} linked rehearsal${series.rehearsalCount === 1 ? "" : "s"}`
                                  : ""}
                              </span>
                              <button
                                className="button button--secondary button--small"
                                disabled={busy}
                                onClick={() => {
                                  setRenamingSeriesId(series.id);
                                  setRenamingSeriesName(series.name);
                                }}
                                type="button"
                              >
                                Rename
                              </button>
                              <button
                                className="button button--secondary button--small"
                                disabled={busy}
                                onClick={() => {
                                  void (async () => {
                                    setBusy(true);
                                    setError(null);
                                    try {
                                      const result = await ungroupPerformanceSeries(series.id);
                                      await queryClient.invalidateQueries({
                                        queryKey: queryKeys.organization.events,
                                      });
                                      setSuccess(
                                        result.detachedRehearsalCount > 0
                                          ? `Ungrouped "${series.name}" and detached ${String(result.detachedRehearsalCount)} linked rehearsal${result.detachedRehearsalCount === 1 ? "" : "s"}.`
                                          : `Ungrouped "${series.name}". All performances and RSVPs were kept.`,
                                      );
                                    } catch (caught) {
                                      setError(
                                        caught instanceof AuthApiError
                                          ? caught.message
                                          : "Could not ungroup the performance series.",
                                      );
                                    } finally {
                                      setBusy(false);
                                    }
                                  })();
                                }}
                                type="button"
                              >
                                Ungroup
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            : null}
          {readyState && selectedVisibleEvents.length > 0 ? (
            <div
              aria-label="Bulk event actions"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)]/40 px-3.5 py-2"
              role="region"
            >
              <span className="text-sm font-medium text-[var(--color-text)]">
                {String(selectedVisibleEvents.length)}{" "}
                {selectedVisibleEvents.length === 1 ? "event" : "events"} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="button button--secondary button--small"
                  disabled={busy}
                  onClick={() => {
                    setSelectedEventIds(new Set());
                    setGroupSeriesName("");
                  }}
                  type="button"
                >
                  Clear selection
                </button>
                {selectedVisibleEvents.length >= 2 &&
                selectedVisibleEvents.every(
                  (entry) => entry.type === "Performance" && !entry.seriesId,
                ) ? (
                  <>
                    {(() => {
                      const timestamps = selectedVisibleEvents.map((entry) =>
                        Date.parse(entry.startsAt),
                      );
                      const spanDays =
                        (Math.max(...timestamps) - Math.min(...timestamps)) / (1000 * 60 * 60 * 24);
                      if (spanDays <= 14) return null;
                      return (
                        <span className="text-xs text-[var(--color-warning)]">
                          Span is {String(Math.round(spanDays))} days — best for multi-night runs,
                          not full seasons.
                        </span>
                      );
                    })()}
                    <input
                      aria-label="Series name"
                      className="h-8 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)] w-44"
                      disabled={busy}
                      onChange={(change) => {
                        setGroupSeriesName(change.target.value);
                      }}
                      placeholder={suggestSeriesName(selectedVisibleEvents)}
                      ref={groupSeriesNameInputRef}
                      type="text"
                      value={groupSeriesName}
                    />
                    <button
                      className="button button--primary button--small"
                      disabled={busy}
                      onClick={() => {
                        const resolvedName =
                          groupSeriesName.trim() || suggestSeriesName(selectedVisibleEvents, false);
                        if (!resolvedName) {
                          setError(
                            "Enter a series name before grouping the selected performances.",
                          );
                          groupSeriesNameInputRef.current?.focus();
                          return;
                        }
                        void (async () => {
                          setBusy(true);
                          setError(null);
                          setSuccess(null);
                          try {
                            const createdSeries = await groupPerformanceSeries({
                              eventIds: selectedVisibleEvents.map((entry) => entry.id),
                              name: resolvedName,
                            });
                            await queryClient.invalidateQueries({
                              queryKey: queryKeys.organization.events,
                            });
                            setSelectedEventIds(new Set());
                            setGroupSeriesName("");
                            setSuccess(
                              `Grouped ${String(createdSeries.eventIds.length)} performances into "${createdSeries.name}".`,
                            );
                          } catch (caught) {
                            setError(
                              caught instanceof AuthApiError
                                ? caught.message
                                : "Could not group the selected performances.",
                            );
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                      type="button"
                    >
                      Group into series
                    </button>
                  </>
                ) : null}
                <button
                  className="button button--danger button--small"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setSuccess(null);
                    setBulkArchiveOpen(true);
                  }}
                  type="button"
                >
                  Archive selected
                </button>
              </div>
            </div>
          ) : null}
          {readyState ? (
            <EventList
              canManageSetLists={canManageSetLists}
              events={readyState.events}
              filteredEvents={filteredEvents}
              navigate={navigate}
              onArchive={(candidate) => {
                setError(null);
                setSuccess(null);
                setArchiveCandidate(candidate);
              }}
              onBulkAddRehearsals={(candidate) => {
                openBulkRehearsals(candidate);
              }}
              onCancel={(candidate) => {
                setError(null);
                setSuccess(null);
                setCancelCandidate(candidate);
              }}
              onClone={openClone}
              onEdit={openEdit}
              onToggleEventSelection={toggleEventSelection}
              onToggleVisibleSelection={toggleVisibleSelection}
              selectedEventIds={selectedEventIds}
              timezone={readyState.timezone}
              venues={readyState.venues}
            />
          ) : null}
        </TabsContent>
      </Tabs>
      <EventEditorDialog
        busy={busy}
        canManageSetLists={canManageSetLists}
        canManageTicketing={canManageTicketing}
        dialogOpen={dialogOpen}
        editingId={editingId}
        error={error}
        event={event}
        eventStart={eventStart}
        graphicFile={graphicFile}
        initialSection={editorInitialSection}
        key={`${dialogOpen ? "open" : "closed"}:${editingId ?? "new"}:${editorInitialSection ?? "default"}`}
        navigate={navigate}
        onClose={closeDialog}
        onSubmit={(eventDraft, applyToSeriesFields) => {
          void saveEvent(eventDraft, applyToSeriesFields);
        }}
        onVenueCreated={handleVenueCreated}
        returnTo={returnTo}
        setEvent={setEvent}
        setEventStart={setEventStart}
        setGraphicFile={setGraphicFile}
        state={state}
      />
      <ArchiveEventDialog
        archiveCandidate={archiveCandidate}
        busy={busy}
        error={error}
        onArchive={() => {
          void archiveEvent();
        }}
        onClose={() => {
          if (!busy) setArchiveCandidate(null);
        }}
      />
      <BulkArchiveEventsDialog
        busy={busy}
        error={error}
        events={selectedVisibleEvents}
        onArchive={() => {
          void bulkArchiveEvents();
        }}
        onClose={() => {
          if (!busy) setBulkArchiveOpen(false);
        }}
        open={bulkArchiveOpen}
      />
      <CancelEventDialog
        busy={busy}
        cancelCandidate={cancelCandidate}
        error={error}
        onCancel={() => {
          void cancelEvent();
        }}
        onClose={() => {
          if (!busy) setCancelCandidate(null);
        }}
      />
      <BulkRehearsalDialog
        busy={busy}
        count={bulkRehearsalCount}
        dayOfWeek={bulkRehearsalDay}
        error={error}
        mode={bulkRehearsalMode}
        onClose={() => {
          if (!busy) setBulkRehearsalOpen(false);
        }}
        onSubmit={() => {
          void bulkAddRehearsals();
        }}
        onVenueCreated={handleVenueCreated}
        open={bulkRehearsalOpen}
        performanceId={bulkRehearsalPerformanceId}
        performances={bulkRehearsalPerformances}
        rehearsalTime={bulkRehearsalTime}
        setCount={setBulkRehearsalCount}
        setDayOfWeek={setBulkRehearsalDay}
        setMode={setBulkRehearsalMode}
        setPerformanceId={setBulkRehearsalPerformanceId}
        setRehearsalTime={setBulkRehearsalTime}
        setStartDate={setBulkRehearsalStartDate}
        setTitle={setBulkRehearsalTitle}
        setVenueId={setBulkRehearsalVenueId}
        startDate={bulkRehearsalStartDate}
        timezone={readyState?.timezone}
        title={bulkRehearsalTitle}
        venueId={bulkRehearsalVenueId}
        venues={readyState?.venues ?? []}
      />
      {readyState && createSeriesOpen ? (
        <CreateSeriesDialog
          onClose={() => {
            setCreateSeriesOpen(false);
          }}
          onCreated={(seriesName) => {
            setCreateSeriesOpen(false);
            setSuccess(`Created performance series "${seriesName}".`);
            void queryClient.invalidateQueries({
              queryKey: queryKeys.organization.events,
            });
          }}
          open={createSeriesOpen}
          timezone={readyState.timezone}
          venues={readyState.venues}
        />
      ) : null}
    </>
  );
}
