import type {
  OrganizationEvent,
  OrganizationEventRequest,
  OrganizationVenue,
} from "@choir/contracts";
import { utcToZonedLocalDateTime, zonedLocalDateTimeToUtc } from "@choir/domain";
import { DropdownMenu, Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { queryKeys } from "../../../api/queryKeys";
import { AuthApiError } from "../../../api/client";
import {
  archiveOrganizationEvent,
  cancelOrganizationEvent,
  createOrganizationEvent,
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
  isRsvpReturnTo,
  isTicketingReturnTo,
  shouldShowPageError,
  rehearsalDatesBeforePerformance,
} from "./utils";

import { EventList } from "./shared";

import type { EventsState, EventTab } from "./types";

import { EventEditorDialog, ArchiveEventDialog, CancelEventDialog } from "./dialogs";

import { BulkRehearsalDialog } from "./bulkRehearsals";

function buildEventReturnUrl(returnTo: string, eventId: string): string {
  const [pathname = "", search] = returnTo.split("?");
  const searchParams = new URLSearchParams(search ?? "");
  searchParams.set("eventId", eventId);
  const queryString = searchParams.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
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
  const [bulkRehearsalOpen, setBulkRehearsalOpen] = useState(false);
  const [cancelCandidate, setCancelCandidate] = useState<OrganizationEvent | null>(null);
  const [bulkRehearsalCount, setBulkRehearsalCount] = useState("8");
  const [bulkRehearsalDay, setBulkRehearsalDay] = useState("");
  const [bulkRehearsalPerformanceId, setBulkRehearsalPerformanceId] = useState("");
  const [bulkRehearsalTime, setBulkRehearsalTime] = useState("19:00");
  const [bulkRehearsalVenueId, setBulkRehearsalVenueId] = useState("");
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
          initialSection === "rsvp"
            ? "The requested event could not be found. It may have been deleted or archived."
            : "The requested performance could not be found. It may have been deleted or archived.",
        );
      } else if (
        initialSection === "rsvp"
          ? candidate.type !== "Performance" && candidate.type !== "Other"
          : candidate.type !== "Performance"
      ) {
        setError(
          initialSection === "rsvp"
            ? "Rehearsals do not have separate RSVP settings."
            : "The requested event is not a performance.",
        );
      } else {
        setEventTab(candidate.type === "Other" ? "other" : "performances");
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
    setEditingId(null);
    setEditorInitialSection(null);
    setEvent(emptyEvent);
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
    const tbd = state.venues.find((venue) => venue.name.trim().toLocaleLowerCase() === "tbd");
    setBulkRehearsalPerformanceId(target?.id ?? "");
    setBulkRehearsalVenueId(tbd?.id ?? "");
    setBulkRehearsalDay("");
    setBulkRehearsalCount("8");
    setBulkRehearsalTime("19:00");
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
  async function saveEvent(eventDraft: OrganizationEventRequest = event) {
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
        ? await updateOrganizationEvent(editingId, request)
        : await createOrganizationEvent(request);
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
        (!editingId || isTicketingReturnTo(returnTo) || isRsvpReturnTo(returnTo))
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

  function validateBulkRehearsals(): {
    readonly count: number;
    readonly dayOfWeek: number;
    readonly target: OrganizationEvent;
  } | null {
    if (state.status !== "ready") return null;
    const target = state.events.find(({ id }) => id === bulkRehearsalPerformanceId);
    const count = Number.parseInt(bulkRehearsalCount, 10);
    const dayOfWeek = Number.parseInt(bulkRehearsalDay, 10);
    if (target?.type !== "Performance") {
      setError("Choose a target Performance.");
      return null;
    }
    if (!bulkRehearsalVenueId) {
      setError("Select a rehearsal venue before generating. Use TBD when the location is unknown.");
      return null;
    }
    if (!state.venues.some((venue) => venue.id === bulkRehearsalVenueId)) {
      setError("The selected rehearsal venue is no longer available. Choose another venue.");
      return null;
    }
    if (!Number.isInteger(count) || count < 1 || count > 52) {
      setError("Choose between 1 and 52 rehearsals.");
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
    return { count, dayOfWeek, target };
  }

  async function bulkAddRehearsals() {
    if (state.status !== "ready") return;
    const validated = validateBulkRehearsals();
    if (!validated) return;
    const { count, dayOfWeek, target } = validated;
    const startsAt = rehearsalDatesBeforePerformance(
      target,
      count,
      dayOfWeek,
      bulkRehearsalTime,
      state.timezone,
    );
    if (!startsAt) {
      setError("The rehearsal dates could not be created in the Organization timezone.");
      return;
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
            title: `${target.title} rehearsal`,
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
          {shouldShowPageError(error, dialogOpen, archiveCandidate, cancelCandidate) ? (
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
        onSubmit={(eventDraft) => {
          void saveEvent(eventDraft);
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
        setPerformanceId={setBulkRehearsalPerformanceId}
        setRehearsalTime={setBulkRehearsalTime}
        setVenueId={setBulkRehearsalVenueId}
        timezone={readyState?.timezone}
        venueId={bulkRehearsalVenueId}
        venues={readyState?.venues ?? []}
      />
    </>
  );
}
