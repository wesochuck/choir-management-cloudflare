import "../styles/components/reports.css";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";

import { listOrganizationDonations, listOrganizationTicketOrders, queryKeys } from "../api";
import {
  organizationEventsQueryOptions,
  organizationMusicQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "./hooks/organizationQueries";
import { CommerceReport } from "./components/Reports/CommerceReport";
import { AttendanceReport } from "./components/Reports/AttendanceReport";
import { RepertoireReport } from "./components/Reports/RepertoireReport";
import { RosterReport } from "./components/Reports/RosterReport";
import { RsvpReport } from "./components/Reports/RsvpReport";
import { type LoadState, type ReportTab } from "./components/Reports/shared";
import { reportEvents, TAB_LABELS } from "./components/Reports/reportHelpers";
import { MusicFolderReport } from "./components/MusicFolderReport/view";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";

function deriveCombinedLoadState(
  enabled: boolean,
  queries: readonly { readonly data: unknown; readonly isError: boolean }[],
): LoadState {
  if (!enabled) return "ready";
  if (queries.some((query) => query.isError)) return "error";
  return queries.every((query) => query.data !== undefined) ? "ready" : "loading";
}

export function ReportsView({
  enabled,
  initialTab = "attendance",
}: {
  readonly enabled: boolean;
  readonly initialTab?: ReportTab | undefined;
}) {
  const [tab, setTab] = useState<ReportTab>(initialTab);
  const [referenceTime] = useState(() => Date.now());
  const [userSelectedPerformanceId, setUserSelectedPerformanceId] = useState<string | null>(null);
  const [musicFolderUnsaved, setMusicFolderUnsaved] = useState(false);
  const { confirm, confirmationDialog } = useConfirmation();

  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const musicQuery = useQuery({ ...organizationMusicQueryOptions(), enabled });
  const rosterConfigQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });

  const commerceEnabled = enabled && tab === "donations-tickets";
  const donationsQuery = useQuery({
    enabled: commerceEnabled,
    queryFn: ({ signal }) => listOrganizationDonations(signal),
    queryKey: queryKeys.organization.donations,
  });
  const ticketOrdersQuery = useQuery({
    enabled: commerceEnabled,
    queryFn: ({ signal }) => listOrganizationTicketOrders(signal),
    queryKey: queryKeys.organization.ticketOrders,
  });

  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);
  const profiles = useMemo(() => profilesQuery.data ?? [], [profilesQuery.data]);
  const pieces = useMemo(() => musicQuery.data ?? [], [musicQuery.data]);
  const performerLabel = rosterConfigQuery.data?.performerLabel ?? "Performer";
  const donations = useMemo(() => donationsQuery.data ?? [], [donationsQuery.data]);
  const ticketOrders = useMemo(() => ticketOrdersQuery.data ?? [], [ticketOrdersQuery.data]);

  const defaultPerformanceId = useMemo(() => {
    const nextPerformances = reportEvents(events);
    const nearest =
      nextPerformances.find((event) => new Date(event.startsAt).getTime() >= referenceTime) ??
      nextPerformances.at(-1);
    return nearest?.id ?? "";
  }, [events, referenceTime]);

  const selectedPerformanceId = userSelectedPerformanceId ?? defaultPerformanceId;
  const setSelectedPerformanceId = (nextId: string) => {
    setUserSelectedPerformanceId(nextId);
  };

  const state = deriveCombinedLoadState(enabled, [
    eventsQuery,
    profilesQuery,
    musicQuery,
    rosterConfigQuery,
  ]);
  const commerceState = deriveCombinedLoadState(commerceEnabled, [
    donationsQuery,
    ticketOrdersQuery,
  ]);

  if (!enabled) {
    return <OrganizationMfaPrompt message="Verify Organization MFA to view reports." />;
  }
  if (state === "loading") return <p className="empty-state">Loading reports…</p>;
  if (state === "error")
    return <p className="notice notice--error">Reports could not be loaded. Try again.</p>;
  function selectReportTab(nextTab: ReportTab): void {
    if (tab === "music-folders" && musicFolderUnsaved) {
      void confirm({
        confirmLabel: "Change report",
        description: "Your unsaved Folder Number changes will be discarded.",
        destructive: true,
        title: "Discard Folder Number changes?",
      }).then((shouldChange) => {
        if (shouldChange) setTab(nextTab);
      });
      return;
    }
    setTab(nextTab);
  }
  return (
    <section className="reports-view" aria-label="Reports and insights">
      <Tabs onValueChange={selectReportTab} value={tab}>
        <TabsList aria-label="Report types" as="nav" className="ticketing-tabs reports-tabs">
          {TAB_LABELS.map((item) => (
            <TabsTrigger
              aria-controls={`report-${item.id}-panel`}
              id={`report-${item.id}-tab`}
              key={item.id}
              value={item.id}
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent
          aria-labelledby="report-attendance-tab"
          className="panel reports-panel"
          id="report-attendance-panel"
          value="attendance"
        >
          <AttendanceReport
            events={events}
            onChange={setSelectedPerformanceId}
            performerLabel={performerLabel}
            selectedId={selectedPerformanceId}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-rsvp-tab"
          className="panel reports-panel"
          id="report-rsvp-panel"
          value="rsvp"
        >
          <RsvpReport
            events={events}
            onChange={setSelectedPerformanceId}
            performerLabel={performerLabel}
            selectedId={selectedPerformanceId}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-repertoire-tab"
          className="panel reports-panel"
          id="report-repertoire-panel"
          value="repertoire"
        >
          <RepertoireReport pieces={pieces} />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-roster-tab"
          className="panel reports-panel"
          id="report-roster-panel"
          value="roster"
        >
          <RosterReport performerLabel={performerLabel} profiles={profiles} />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-donations-tickets-tab"
          className="panel reports-panel"
          id="report-donations-tickets-panel"
          value="donations-tickets"
        >
          <CommerceReport donations={donations} state={commerceState} ticketOrders={ticketOrders} />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-music-folders-tab"
          className="panel reports-panel"
          id="report-music-folders-panel"
          value="music-folders"
        >
          <MusicFolderReport enabled={enabled} onUnsavedChange={setMusicFolderUnsaved} />
        </TabsContent>
      </Tabs>
      {confirmationDialog}
    </section>
  );
}
