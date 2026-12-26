import type { OrganizationAttendanceRow } from "@choir/contracts";
import {
  DataTable,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useConfirmation,
  type DataTableColumn,
} from "@choir/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { AuthApiError } from "../api/client";
import { queryKeys } from "../api/queryKeys";
import { ProfileEditorDialog, useProfileEditor } from "./components/ProfileEditor";
import {
  RsvpHistoryTable,
  RsvpManagerFilters,
  isHistoryFilter,
  lastName,
  nearestUpcomingPerformance,
  reportableSections,
  reportableVoiceParts,
  statusText,
  rsvpBadgeClass,
  type HistoryFilter,
  type RsvpAssignmentFilter,
  type RsvpCounts,
  type RsvpFilter,
  type RsvpState,
  type RsvpView,
} from "./components/RsvpManager";
import {
  useBulkUpdateRsvpMutation,
  useEventAttendanceQuery,
  useEventRsvpHistoryQuery,
  useRsvpBootstrapQuery,
  useSetRsvpMutation,
} from "./hooks/useRsvpQueries";
import { RsvpNotificationAction } from "./components/RsvpManager/RsvpNotificationAction";
import { EventInboundEmailAction } from "./components/RsvpManager/EventInboundEmailAction";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";
import { useOrganizationTerminology } from "./organizationTerminologyContext";
import { RsvpAutomationSettings } from "./RsvpAutomationSettings";

// eslint-disable-next-line complexity -- the RSVP manager coordinates filters, per-row updates, and bulk selection in one screen state.
export function RsvpManagerPage({
  canEditProfiles = true,
  canManageEvents = true,
  enabled,
  eventId: initialEventId = null,
  initialTab = "events",
  navigate,
}: {
  readonly canEditProfiles?: boolean;
  readonly canManageEvents?: boolean;
  readonly enabled: boolean;
  readonly eventId?: string | null;
  readonly initialTab?: "events" | "automation";
  readonly navigate?: ((href: string) => void) | undefined;
}) {
  const { partLabel } = useOrganizationTerminology();
  const [activeTab, setActiveTab] = useState<"events" | "automation">(initialTab);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync active tab when initialTab prop updates
    setActiveTab(initialTab);
  }, [initialTab]);
  const [eventId, setEventId] = useState(initialEventId ?? "");
  const [filter, setFilter] = useState<RsvpFilter>("Yes");
  const [assignmentFilter, setAssignmentFilter] = useState<RsvpAssignmentFilter | null>(null);
  const [view, setView] = useState<RsvpView>("roster");
  const [query, setQuery] = useState("");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("All");
  const [historyQuery, setHistoryQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);
  const [selectedProfileIds, setSelectedProfileIds] = useState<readonly string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const { confirm, confirmationDialog } = useConfirmation();

  useEffect(() => {
    if (feedback?.type !== "success") return;
    const timer = setTimeout(() => {
      setFeedback(null);
    }, 5000);
    return () => {
      clearTimeout(timer);
    };
  }, [feedback]);

  const bootstrapQuery = useRsvpBootstrapQuery(enabled);

  useEffect(() => {
    if (!bootstrapQuery.data) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync default selected event ID when bootstrap data loads
    setEventId((current) => {
      if (current && bootstrapQuery.data.events.some((event) => event.id === current))
        return current;
      if (
        initialEventId &&
        bootstrapQuery.data.events.some((event) => event.id === initialEventId)
      ) {
        return initialEventId;
      }
      return nearestUpcomingPerformance(bootstrapQuery.data.events);
    });
  }, [bootstrapQuery.data, initialEventId]);

  const attendanceQuery = useEventAttendanceQuery(eventId, enabled && bootstrapQuery.isSuccess);
  const historyQueryData = useEventRsvpHistoryQuery(eventId, enabled && bootstrapQuery.isSuccess);
  const setRsvpMutation = useSetRsvpMutation(eventId);
  const bulkRsvpMutation = useBulkUpdateRsvpMutation(eventId);

  const state: RsvpState = useMemo(() => {
    if (bootstrapQuery.isError) return { status: "error" };
    if (bootstrapQuery.data) {
      return {
        events: bootstrapQuery.data.events,
        profiles: bootstrapQuery.data.profiles,
        roster: bootstrapQuery.data.roster,
        status: "ready",
      };
    }
    return { status: "loading" };
  }, [bootstrapQuery.data, bootstrapQuery.isError]);

  const rows = useMemo(() => attendanceQuery.data ?? [], [attendanceQuery.data]);
  const history = useMemo(() => historyQueryData.data ?? [], [historyQueryData.data]);
  const rowsLoading = attendanceQuery.isLoading;
  const historyLoading = historyQueryData.isLoading;
  const rowsError = attendanceQuery.error
    ? attendanceQuery.error instanceof AuthApiError
      ? attendanceQuery.error.message
      : "The RSVP roster could not be loaded."
    : null;
  const historyError = historyQueryData.error
    ? historyQueryData.error instanceof AuthApiError
      ? historyQueryData.error.message
      : "The RSVP history could not be loaded."
    : null;

  const selectedEvent =
    state.status === "ready"
      ? (state.events.find((candidate) => candidate.id === eventId) ?? null)
      : null;
  const isOtherEvent = selectedEvent?.type === "Other";
  const deadlinePassed = selectedEvent?.rsvpDeadlinePassed;
  const profileById = useMemo(
    () =>
      new Map(
        (state.status === "ready" ? state.profiles : []).map((profile) => [profile.id, profile]),
      ),
    [state],
  );
  const queryClient = useQueryClient();
  const profileOpenerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [profileOpenError, setProfileOpenError] = useState<string | null>(null);

  const invalidateRsvpForEvent = (targetEventId: string) => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.organization.attendance(targetEventId),
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.organization.rsvpHistory(targetEventId),
    });
  };

  const profileEditor = useProfileEditor({
    onRsvpChanged: (changedEventId) => {
      invalidateRsvpForEvent(changedEventId);
      if (eventId && changedEventId !== eventId) invalidateRsvpForEvent(eventId);
    },
    onSaved: () => {
      setFeedback({ type: "success", message: "Profile updated." });
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles });
      if (eventId) invalidateRsvpForEvent(eventId);
    },
    rosterConfiguration: state.status === "ready" ? state.roster : undefined,
  });

  const handleProfileCloseAutoFocus = (closeEvent: Event) => {
    closeEvent.preventDefault();
    const opener = profileOpenerRef.current;
    if (opener && document.contains(opener)) {
      opener.focus({ preventScroll: true });
      return;
    }
    // Edited singer left the filtered list (e.g. status change): fall back to
    // the RSVP search input rather than focusing an unmounted element.
    searchInputRef.current?.focus({ preventScroll: true });
  };

  const openProfileFromRow = (row: OrganizationAttendanceRow, opener: HTMLElement) => {
    const record = profileById.get(row.profileId);
    if (!record) {
      setProfileOpenError(
        "That Profile could not be found. It may have been removed — refresh the RSVP list and try again.",
      );
      return;
    }
    setProfileOpenError(null);
    setFeedback(null);
    profileOpenerRef.current = opener;
    profileEditor.openProfile(record);
  };
  const activeRows = useMemo(
    () => rows.filter((row) => profileById.get(row.profileId)?.globalStatus === "Active"),
    [profileById, rows],
  );
  const alwaysEmailedProfileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, profile] of profileById) {
      if (profile.receiveAllCommunications) ids.add(id);
    }
    return ids;
  }, [profileById]);
  const counts: RsvpCounts = useMemo(() => {
    let alwaysEmailed = 0;
    let attending = 0;
    let declined = 0;
    let pending = 0;
    for (const row of activeRows) {
      if (
        !isOtherEvent &&
        row.voicePart.trim() === "" &&
        alwaysEmailedProfileIds.has(row.profileId)
      ) {
        alwaysEmailed += 1;
      } else if (row.rsvp === "Yes") {
        attending += 1;
      } else if (row.rsvp === "No") {
        declined += 1;
      } else {
        pending += 1;
      }
    }
    return {
      active: activeRows.length,
      alwaysEmailed,
      attending,
      declined,
      pending,
    };
  }, [activeRows, alwaysEmailedProfileIds, isOtherEvent]);
  const effectiveFilter: RsvpFilter =
    filter === "AlwaysEmailed" && counts.alwaysEmailed === 0 ? "active" : filter;
  const balanceRows = useMemo(
    () =>
      effectiveFilter === "active"
        ? activeRows
        : effectiveFilter === "AlwaysEmailed"
          ? []
          : activeRows.filter(
              (row) =>
                !(
                  !isOtherEvent &&
                  row.voicePart.trim() === "" &&
                  alwaysEmailedProfileIds.has(row.profileId)
                ) && row.rsvp === effectiveFilter,
            ),
    [activeRows, alwaysEmailedProfileIds, effectiveFilter, isOtherEvent],
  );
  const voicePartCounts = useMemo(() => {
    const values = new Map<string, number>();
    if (state.status !== "ready") return values;
    reportableVoiceParts(state.roster).forEach(({ label }) => values.set(label, 0));
    balanceRows.forEach((row) => {
      if (values.has(row.voicePart))
        values.set(row.voicePart, (values.get(row.voicePart) ?? 0) + 1);
    });
    return values;
  }, [balanceRows, state]);
  const sectionByVoicePart = useMemo(() => {
    if (state.status !== "ready") return new Map<string, string>();
    return new Map(state.roster.voiceParts.map(({ label, sectionCode }) => [label, sectionCode]));
  }, [state]);
  const sectionCounts = useMemo(() => {
    const values = new Map<string, number>();
    if (state.status !== "ready") return values;
    reportableSections(state.roster).forEach(({ code }) => values.set(code, 0));
    balanceRows.forEach((row) => {
      const sectionCode = sectionByVoicePart.get(row.voicePart);
      if (sectionCode && values.has(sectionCode)) {
        values.set(sectionCode, (values.get(sectionCode) ?? 0) + 1);
      }
    });
    return values;
  }, [balanceRows, sectionByVoicePart, state]);
  const visibleRows = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return activeRows
      .filter((row) => {
        const isAlwaysEmailed = alwaysEmailedProfileIds.has(row.profileId);
        const isAlwaysEmailedOnly = !isOtherEvent && row.voicePart.trim() === "" && isAlwaysEmailed;
        const matchesAssignment =
          assignmentFilter === null ||
          (assignmentFilter.kind === "voicePart"
            ? row.voicePart === assignmentFilter.value
            : sectionByVoicePart.get(row.voicePart) === assignmentFilter.value);
        const matchesFilter =
          effectiveFilter === "active" ||
          (effectiveFilter === "AlwaysEmailed"
            ? isAlwaysEmailedOnly
            : !isAlwaysEmailedOnly && row.rsvp === effectiveFilter);
        const matchesQuery =
          !normalized ||
          `${row.displayName} ${row.voicePart}${isAlwaysEmailed ? " always emailed" : ""}`
            .toLocaleLowerCase()
            .includes(normalized);
        return matchesAssignment && matchesFilter && matchesQuery;
      })
      .sort((left, right) => {
        const byLastName = lastName(left.displayName).localeCompare(lastName(right.displayName));
        return byLastName === 0 ? left.displayName.localeCompare(right.displayName) : byLastName;
      });
  }, [
    activeRows,
    alwaysEmailedProfileIds,
    assignmentFilter,
    effectiveFilter,
    isOtherEvent,
    query,
    sectionByVoicePart,
  ]);
  const filteredHistory = useMemo(() => {
    const normalized = historyQuery.trim().toLocaleLowerCase();
    return history.filter((entry) => {
      const matchesFilter = historyFilter === "All" || entry.newRsvp === historyFilter;
      const searchText = [
        entry.displayName,
        entry.previousRsvp,
        entry.newRsvp,
        entry.reason,
        entry.actorType,
        entry.automatic ? "Automation" : "Manual update",
      ]
        .join(" ")
        .toLocaleLowerCase();
      return matchesFilter && (!normalized || searchText.includes(normalized));
    });
  }, [history, historyFilter, historyQuery]);

  const selectableRows = useMemo(
    () => visibleRows.filter((row) => isOtherEvent || row.voicePart.trim() !== ""),
    [isOtherEvent, visibleRows],
  );
  const selectedProfileIdsSet = useMemo(() => new Set(selectedProfileIds), [selectedProfileIds]);
  const selectedVisibleCount = useMemo(
    () => selectableRows.filter((row) => selectedProfileIdsSet.has(row.profileId)).length,
    [selectableRows, selectedProfileIdsSet],
  );
  const selectedTargetCount = useMemo(
    () =>
      activeRows.filter(
        (row) =>
          (isOtherEvent || row.voicePart.trim() !== "") && selectedProfileIdsSet.has(row.profileId),
      ).length,
    [activeRows, isOtherEvent, selectedProfileIdsSet],
  );
  const allVisibleSelected =
    selectableRows.length > 0 && selectedVisibleCount === selectableRows.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;
  const selectAllVisibleRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (selectAllVisibleRef.current)
      selectAllVisibleRef.current.indeterminate = someVisibleSelected;
  }, [someVisibleSelected]);

  function toggleProfileSelection(profileId: string, checked: boolean) {
    setSelectedProfileIds((current) =>
      checked ? [...current, profileId] : current.filter((id) => id !== profileId),
    );
  }

  function toggleVisibleProfileSelection(profileIds: readonly string[], checked: boolean) {
    setSelectedProfileIds((current) => {
      const next = new Set(current);
      for (const profileId of profileIds) {
        if (checked) next.add(profileId);
        else next.delete(profileId);
      }
      return [...next];
    });
  }

  async function applyBulkRsvp(next: "Yes" | "No" | "Pending") {
    const targets = activeRows.filter(
      (row) =>
        (isOtherEvent || row.voicePart.trim() !== "") && selectedProfileIdsSet.has(row.profileId),
    );
    if (!eventId || targets.length === 0 || bulkBusy || savingId) return;
    const confirmed = await confirm({
      confirmLabel: `Mark ${statusText(next).toLowerCase()}`,
      description: `${String(targets.length)} Profile${targets.length === 1 ? "" : "s"} will be marked ${statusText(next)}. This overwrites their current responses, records one history entry per changed RSVP, and cannot be undone.`,
      title: "Apply bulk RSVP change?",
    });
    if (!confirmed) return;
    setBulkBusy(true);
    setFeedback(null);
    try {
      const updatedRows = await bulkRsvpMutation.mutateAsync({
        updates: targets.map(({ profileId }) => ({ profileId, rsvp: next, rsvpNote: "" })),
      });
      const previousRsvpByProfile: Readonly<Record<string, "No" | "Pending" | "Yes">> =
        Object.fromEntries(targets.map(({ profileId, rsvp }) => [profileId, rsvp]));
      const changedCount = updatedRows.filter((row) => {
        const previous = previousRsvpByProfile[row.profileId];
        return previous !== undefined && previous !== row.rsvp;
      }).length;
      setSelectedProfileIds([]);
      setFeedback({
        type: "success",
        message:
          changedCount === 0
            ? "The selected RSVP responses were already up to date."
            : `RSVP updated for ${String(changedCount)} Profile${changedCount === 1 ? "" : "s"}.`,
      });
    } catch (bulkError: unknown) {
      setFeedback({
        type: "error",
        message:
          bulkError instanceof AuthApiError
            ? bulkError.message
            : "The bulk RSVP change could not be applied.",
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function updateRsvp(profileId: string, next: "Yes" | "No" | "Pending") {
    const current = rows.find((row) => row.profileId === profileId);
    if (!current || (!isOtherEvent && !current.voicePart.trim()) || savingId) return;
    setSavingId(profileId);
    setFeedback(null);
    try {
      await setRsvpMutation.mutateAsync({ profileId, rsvp: next });
      setFeedback({ type: "success", message: "RSVP updated." });
    } catch (saveError: unknown) {
      setFeedback({
        type: "error",
        message:
          saveError instanceof AuthApiError ? saveError.message : "The RSVP could not be updated.",
      });
    } finally {
      setSavingId(null);
    }
  }

  const emailTarget = useMemo(() => {
    if (view === "history" || effectiveFilter === "AlwaysEmailed") {
      return { count: counts.attending, label: "Email attending", rsvp: "Yes" as const };
    }
    switch (effectiveFilter) {
      case "active":
        return { count: counts.active, label: "Email all active", rsvp: "All" as const };
      case "No":
        return { count: counts.declined, label: "Email declined", rsvp: "No" as const };
      case "Pending":
        return { count: counts.pending, label: "Email no response", rsvp: "Pending" as const };
      case "Yes":
      default:
        return { count: counts.attending, label: "Email attending", rsvp: "Yes" as const };
    }
  }, [counts.active, counts.attending, counts.declined, counts.pending, effectiveFilter, view]);

  const emailTargetLabel = `${emailTarget.label} (${String(emailTarget.count)})`;

  function handleSetFilter(next: RsvpFilter) {
    setFilter(next);
    if (next === "AlwaysEmailed") {
      setAssignmentFilter(null);
    }
  }

  function toggleAssignmentFilter(next: RsvpAssignmentFilter) {
    setAssignmentFilter((current) =>
      current?.kind === next.kind && current.value === next.value ? null : next,
    );
    if (effectiveFilter === "AlwaysEmailed") {
      setFilter("active");
    }
    setView("roster");
  }

  const rsvpRosterColumns: readonly DataTableColumn<OrganizationAttendanceRow>[] = [
    {
      header: "Select",
      headerContent: (
        <input
          aria-label="Select all visible Profiles"
          checked={allVisibleSelected}
          disabled={selectableRows.length === 0 || bulkBusy || savingId !== null}
          onChange={(event) => {
            toggleVisibleProfileSelection(
              selectableRows.map(({ profileId }) => profileId),
              event.target.checked,
            );
          }}
          ref={selectAllVisibleRef}
          type="checkbox"
        />
      ),
      id: "selection",
      mobileLabel: "Select",
      render: (row) => (
        <input
          aria-label={`Select ${row.displayName}`}
          checked={selectedProfileIdsSet.has(row.profileId)}
          disabled={bulkBusy || savingId !== null || (!isOtherEvent && row.voicePart.trim() === "")}
          onChange={(event) => {
            toggleProfileSelection(row.profileId, event.target.checked);
          }}
          type="checkbox"
        />
      ),
    },
    {
      header: "Name",
      id: "name",
      render: (row) => {
        const isAlwaysEmailed = alwaysEmailedProfileIds.has(row.profileId);
        const isAlwaysEmailedOnly = !isOtherEvent && row.voicePart.trim() === "" && isAlwaysEmailed;
        const showInlinePill = isAlwaysEmailed && !isAlwaysEmailedOnly;
        const nameControl = canEditProfiles ? (
          <button
            aria-label={`Open profile for ${row.displayName}`}
            className="rsvp-profile-link"
            onClick={(clickEvent) => {
              clickEvent.stopPropagation();
              openProfileFromRow(row, clickEvent.currentTarget);
            }}
            type="button"
          >
            <strong>{row.displayName}</strong>
          </button>
        ) : (
          <strong>{row.displayName}</strong>
        );

        if (!showInlinePill) return nameControl;
        return (
          <span className="rsvp-name-cell">
            {nameControl}
            <span
              className="status-pill status-pill--info"
              title="Copied on all organization emails and automatic event reminders"
            >
              Always emailed
            </span>
          </span>
        );
      },
      sortValue: (row) => lastName(row.displayName),
    },
    {
      header: partLabel,
      id: "performer",
      render: (row) => row.voicePart || "—",
      sortValue: (row) => row.voicePart,
    },
    {
      header: "RSVP status",
      id: "rsvpStatus",
      render: (row) => {
        if (
          !isOtherEvent &&
          row.voicePart.trim() === "" &&
          alwaysEmailedProfileIds.has(row.profileId)
        ) {
          return (
            <span
              className="rsvp-status-badge rsvp-status-badge--AlwaysEmailed"
              title="Copied on all organization emails and automatic event reminders without a singing part or RSVP."
            >
              Always emailed
            </span>
          );
        }
        return (
          <span className={rsvpBadgeClass(row.rsvp, deadlinePassed)}>{statusText(row.rsvp)}</span>
        );
      },
      sortValue: (row) =>
        !isOtherEvent && row.voicePart.trim() === "" && alwaysEmailedProfileIds.has(row.profileId)
          ? "AlwaysEmailed"
          : row.rsvp,
    },
    {
      header: "Actions",
      id: "actions",
      render: (row) => {
        if (!isOtherEvent && !row.voicePart.trim()) {
          const message = alwaysEmailedProfileIds.has(row.profileId)
            ? "Copied on event emails (no singing part)."
            : "Assign a part before managing RSVP.";
          return (
            <div className="rsvp-row-actions">
              <span className="rsvp-row-actions__message">{message}</span>
            </div>
          );
        }
        return (
          <div className="rsvp-row-actions">
            <button
              className={
                row.rsvp === "Yes" ? "button button--sm" : "button button--secondary button--sm"
              }
              disabled={savingId !== null}
              onClick={() => void updateRsvp(row.profileId, "Yes")}
              type="button"
            >
              Attending
            </button>
            <button
              className={
                row.rsvp === "No"
                  ? "button button--danger button--sm"
                  : "button button--secondary button--sm"
              }
              disabled={savingId !== null}
              onClick={() => void updateRsvp(row.profileId, "No")}
              type="button"
            >
              Declined
            </button>
            <button
              className="button button--secondary button--sm"
              disabled={savingId !== null || row.rsvp === "Pending"}
              onClick={() => void updateRsvp(row.profileId, "Pending")}
              type="button"
            >
              Reset
            </button>
          </div>
        );
      },
    },
  ];

  if (!enabled) {
    return <OrganizationMfaPrompt message="Verify Organization MFA to manage RSVPs." />;
  }

  return (
    <div className="rsvp-manager">
      <Tabs onValueChange={setActiveTab} value={activeTab}>
        <TabsList aria-label="RSVP sections" as="nav" className="ticketing-tabs rsvp-page-tabs">
          <TabsTrigger aria-controls="rsvp-events-panel" id="rsvp-events-tab" value="events">
            Event RSVPs
          </TabsTrigger>
          <TabsTrigger
            aria-controls="rsvp-automation-panel"
            id="rsvp-automation-tab"
            value="automation"
          >
            RSVP automation
          </TabsTrigger>
        </TabsList>

        <TabsContent
          aria-labelledby="rsvp-events-tab"
          className="rsvp-manager__tab-content"
          id="rsvp-events-panel"
          value="events"
        >
          {state.status === "loading" ? (
            <p role="status">Loading RSVP roster…</p>
          ) : state.status === "error" ? (
            <p className="notice notice--error" role="alert">
              Event and roster data could not be loaded.
            </p>
          ) : (
            <>
              {rowsError ? (
                <p className="notice notice--error" role="alert">
                  {rowsError}
                </p>
              ) : null}
              {profileOpenError ? (
                <p className="notice notice--error" role="alert">
                  {profileOpenError}{" "}
                  <button
                    className="text-button"
                    onClick={() => {
                      setProfileOpenError(null);
                    }}
                    type="button"
                  >
                    Dismiss
                  </button>
                </p>
              ) : null}
              <RsvpManagerFilters
                assignmentFilter={assignmentFilter}
                canManageEvents={canManageEvents}
                counts={counts}
                eventId={eventId}
                events={state.events}
                filter={effectiveFilter}
                navigate={navigate}
                onEventChange={(nextEventId) => {
                  setEventId(nextEventId);
                  setFeedback(null);
                  setAssignmentFilter(null);
                  setView("roster");
                  setHistoryFilter("All");
                  setHistoryQuery("");
                  setSelectedProfileIds([]);
                }}
                notificationFooter={
                  selectedEvent && !rowsLoading && !rowsError ? (
                    <div className="rsvp-notification-footer">
                      {selectedEvent.type === "Performance" ? (
                        <RsvpNotificationAction
                          activePendingCount={counts.pending}
                          eventId={eventId}
                          rows={rows}
                          rsvpDeadlinePassed={selectedEvent.rsvpDeadlinePassed}
                        />
                      ) : null}
                      <div className="rsvp-notification-footer__actions">
                        {emailTarget.count === 0 ? (
                          <button
                            className="button button--secondary button--control-height rsvp-manager__email-link"
                            disabled
                            type="button"
                          >
                            {emailTargetLabel}
                          </button>
                        ) : (
                          <a
                            className="button button--secondary button--control-height rsvp-manager__email-link"
                            href={`/admin/communications?${new URLSearchParams({
                              tab: "compose",
                              attendeeEventId: selectedEvent.id,
                              attendeeRsvp: emailTarget.rsvp,
                            }).toString()}`}
                          >
                            {emailTargetLabel}
                          </a>
                        )}
                        {canManageEvents ? (
                          <EventInboundEmailAction
                            event={selectedEvent}
                            events={state.events}
                            navigate={navigate}
                            rosterConfiguration={state.roster}
                          />
                        ) : null}
                      </div>
                    </div>
                  ) : null
                }
                partLabel={partLabel}
                roster={state.roster}
                sectionCounts={sectionCounts}
                selectedEvent={selectedEvent}
                setFilter={handleSetFilter}
                setView={setView}
                toggleAssignmentFilter={toggleAssignmentFilter}
                view={view}
                voicePartCounts={voicePartCounts}
              />
              <fieldset className="surface-card rsvp-manager__roster" hidden={view !== "roster"}>
                <legend className="sr-only">RSVP roster</legend>
                <header className="panel-card-header">
                  <h3 id="rsvp-roster-title">RSVP roster</h3>
                </header>
                <div className="rsvp-manager__controls">
                  <label className="field rsvp-manager__search">
                    <span>Search active singers</span>
                    <input
                      onChange={(event) => {
                        setQuery(event.target.value);
                      }}
                      placeholder={`Name or ${partLabel.toLowerCase()}`}
                      ref={searchInputRef}
                      value={query}
                    />
                  </label>
                </div>
                <div className="rsvp-manager__table-heading">
                  <label className="checkbox-label rsvp-manager__mobile-select-all">
                    <input
                      aria-label="Select all visible Profiles"
                      checked={allVisibleSelected}
                      disabled={selectableRows.length === 0 || bulkBusy || savingId !== null}
                      onChange={(event) => {
                        toggleVisibleProfileSelection(
                          selectableRows.map(({ profileId }) => profileId),
                          event.target.checked,
                        );
                      }}
                      type="checkbox"
                    />
                    <span>Select all</span>
                  </label>
                  <span>{rowsLoading ? "Loading…" : `${String(visibleRows.length)} shown`}</span>
                </div>
                {selectedTargetCount > 0 ? (
                  <div className="roster-bulk-actions" aria-label="Bulk RSVP actions" role="region">
                    <div>
                      <strong>{selectedTargetCount} selected</strong>
                      <p>Bulk changes are applied after you confirm the action.</p>
                    </div>
                    <div className="roster-bulk-actions__buttons">
                      <button
                        className="button button--secondary"
                        disabled={bulkBusy || savingId !== null}
                        onClick={() => {
                          void applyBulkRsvp("Yes");
                        }}
                        type="button"
                      >
                        {bulkBusy ? "Updating…" : "Mark attending"}
                      </button>
                      <button
                        className="button button--secondary"
                        disabled={bulkBusy || savingId !== null}
                        onClick={() => {
                          void applyBulkRsvp("No");
                        }}
                        type="button"
                      >
                        Mark declined
                      </button>
                      <button
                        className="button button--secondary"
                        disabled={bulkBusy || savingId !== null}
                        onClick={() => {
                          void applyBulkRsvp("Pending");
                        }}
                        type="button"
                      >
                        Reset to no response
                      </button>
                      <button
                        className="text-button"
                        disabled={bulkBusy}
                        onClick={() => {
                          setSelectedProfileIds([]);
                        }}
                        type="button"
                      >
                        Clear selection
                      </button>
                    </div>
                  </div>
                ) : null}
                {visibleRows.length === 0 ? (
                  <p className="empty-state">No active profiles match this RSVP filter.</p>
                ) : (
                  <DataTable
                    columns={rsvpRosterColumns}
                    keySelector={(row) => row.profileId}
                    renderMobileCard={(row) => {
                      const isAlwaysEmailed = alwaysEmailedProfileIds.has(row.profileId);
                      const isUnassigned = !isOtherEvent && row.voicePart.trim() === "";
                      const isAlwaysEmailedOnly = isUnassigned && isAlwaysEmailed;
                      const showInlinePill = isAlwaysEmailed && !isAlwaysEmailedOnly;
                      return (
                        <div className="rsvp-mobile-card">
                          <div className="rsvp-mobile-card__top">
                            <div className="rsvp-mobile-card__identity">
                              <input
                                aria-label={`Select ${row.displayName}`}
                                checked={selectedProfileIdsSet.has(row.profileId)}
                                className="rsvp-mobile-card__checkbox"
                                disabled={bulkBusy || savingId !== null || isUnassigned}
                                onChange={(event) => {
                                  toggleProfileSelection(row.profileId, event.target.checked);
                                }}
                                type="checkbox"
                              />
                              {canEditProfiles ? (
                                <button
                                  aria-label={`Open profile for ${row.displayName}`}
                                  className="rsvp-profile-link rsvp-mobile-card__name"
                                  onClick={(clickEvent) => {
                                    clickEvent.stopPropagation();
                                    openProfileFromRow(row, clickEvent.currentTarget);
                                  }}
                                  type="button"
                                >
                                  <strong>{row.displayName}</strong>
                                </button>
                              ) : (
                                <strong className="rsvp-mobile-card__name">
                                  {row.displayName}
                                </strong>
                              )}
                              {row.voicePart.trim() ? (
                                <span className="rsvp-mobile-card__part">{row.voicePart}</span>
                              ) : null}
                              {showInlinePill ? (
                                <span
                                  className="status-pill status-pill--info"
                                  title="Copied on all organization emails and automatic event reminders"
                                >
                                  Always emailed
                                </span>
                              ) : null}
                            </div>
                            {isAlwaysEmailedOnly ? (
                              <span
                                className="rsvp-status-badge rsvp-status-badge--AlwaysEmailed rsvp-mobile-card__status"
                                title="Copied on all organization emails and automatic event reminders without a singing part or RSVP."
                              >
                                Always emailed
                              </span>
                            ) : (
                              <span
                                className={`${rsvpBadgeClass(row.rsvp, deadlinePassed)} rsvp-mobile-card__status`}
                              >
                                {statusText(row.rsvp)}
                              </span>
                            )}
                          </div>
                          {isUnassigned ? (
                            <p className="rsvp-mobile-card__message">
                              {isAlwaysEmailed
                                ? "Copied on event emails (no singing part)."
                                : "Assign a part before managing RSVP."}
                            </p>
                          ) : (
                            <div className="rsvp-mobile-card__actions">
                              <button
                                className={
                                  row.rsvp === "Yes"
                                    ? "rsvp-mobile-card__action rsvp-mobile-card__action--yes"
                                    : "rsvp-mobile-card__action"
                                }
                                disabled={savingId !== null}
                                onClick={() => void updateRsvp(row.profileId, "Yes")}
                                type="button"
                              >
                                Attending
                              </button>
                              <button
                                className={
                                  row.rsvp === "No"
                                    ? "rsvp-mobile-card__action rsvp-mobile-card__action--no"
                                    : "rsvp-mobile-card__action"
                                }
                                disabled={savingId !== null}
                                onClick={() => void updateRsvp(row.profileId, "No")}
                                type="button"
                              >
                                Declined
                              </button>
                              <button
                                className="rsvp-mobile-card__action rsvp-mobile-card__action--reset"
                                disabled={savingId !== null || row.rsvp === "Pending"}
                                onClick={() => void updateRsvp(row.profileId, "Pending")}
                                type="button"
                              >
                                Reset
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }}
                    rows={visibleRows}
                  />
                )}
              </fieldset>
              <RsvpHistoryTable
                filteredHistory={filteredHistory}
                historyError={historyError}
                historyFilter={historyFilter}
                historyLoading={historyLoading}
                historyQuery={historyQuery}
                onRetry={() => {
                  void historyQueryData.refetch();
                }}
                setHistoryFilter={(nextFilter) => {
                  if (isHistoryFilter(nextFilter)) setHistoryFilter(nextFilter);
                }}
                setHistoryQuery={setHistoryQuery}
                totalHistoryCount={history.length}
                view={view}
              />
            </>
          )}
        </TabsContent>

        <TabsContent
          aria-labelledby="rsvp-automation-tab"
          className="rsvp-manager__tab-content"
          id="rsvp-automation-panel"
          value="automation"
        >
          <RsvpAutomationSettings enabled={enabled} />
        </TabsContent>
      </Tabs>
      {canEditProfiles ? (
        <ProfileEditorDialog
          {...profileEditor.dialogProps}
          onClose={profileEditor.closeProfile}
          onCloseAutoFocus={handleProfileCloseAutoFocus}
          open={profileEditor.open}
          saveLabel="Save & Return to RSVPs"
        />
      ) : null}
      {feedback ? (
        <aside
          aria-atomic="true"
          aria-live={feedback.type === "error" ? "assertive" : "polite"}
          className="rsvp-toast-container"
        >
          <div
            className={`notice notice--${feedback.type} rsvp-toast`}
            role={feedback.type === "error" ? "alert" : "status"}
          >
            <span>{feedback.message}</span>
            <button
              aria-label="Dismiss notification"
              className="text-button rsvp-toast__dismiss"
              onClick={() => {
                setFeedback(null);
              }}
              type="button"
            >
              ✕
            </button>
          </div>
        </aside>
      ) : null}
      {confirmationDialog}
    </div>
  );
}
