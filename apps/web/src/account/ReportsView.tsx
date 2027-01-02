import { useOrganizationTimezone } from "./useOrganizationTimezone";
import "../styles/components/reports.css";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";

import {
  organizationEventsQueryOptions,
  organizationMusicQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "./hooks/organizationQueries";
import { CommerceReportPanel } from "./components/Reports/CommerceReportPanel";
import { AttendanceReport } from "./components/Reports/AttendanceReport";
import { RepertoireReport } from "./components/Reports/RepertoireReport";
import { RosterReport } from "./components/Reports/RosterReport";
import { RsvpReport } from "./components/Reports/RsvpReport";
import { type LoadState, type ReportTab } from "./components/Reports/shared";
import { reportPerformanceDefaults, TAB_LABELS } from "./components/Reports/reportHelpers";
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
  const [prevInitialTab, setPrevInitialTab] = useState<ReportTab>(initialTab);
  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }
  const [referenceTime] = useState(() => Date.now());
  const [userSelectedPerformanceId, setUserSelectedPerformanceId] = useState<string | null>(null);
  const [musicFolderUnsaved, setMusicFolderUnsaved] = useState(false);
  const { confirm, confirmationDialog } = useConfirmation();

  const timezoneQuery = useOrganizationTimezone(enabled);
  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const musicQuery = useQuery({ ...organizationMusicQueryOptions(), enabled });
  const rosterConfigQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });

  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);
  const profiles = useMemo(() => profilesQuery.data ?? [], [profilesQuery.data]);
  const pieces = useMemo(() => musicQuery.data ?? [], [musicQuery.data]);
  const performerLabel = rosterConfigQuery.data?.performerLabel ?? "Performer";

  const defaults = useMemo(
    () => reportPerformanceDefaults(events, referenceTime),
    [events, referenceTime],
  );
  const setSelectedPerformanceId = (nextId: string) => {
    setUserSelectedPerformanceId(nextId);
  };

  const state = deriveCombinedLoadState(enabled, [
    eventsQuery,
    profilesQuery,
    musicQuery,
    rosterConfigQuery,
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
      {timezoneQuery.isError &&
        !timezoneQuery.timezone &&
        tab !== "music-folders" &&
        tab !== "donations-tickets" && (
          <p className="notice notice--error" role="alert">
            CSV export is unavailable because the organization’s time zone could not be loaded.
            Reload to try again.
          </p>
        )}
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
            timezone={timezoneQuery.timezone}
            events={events}
            onChange={setSelectedPerformanceId}
            performerLabel={performerLabel}
            selectedId={userSelectedPerformanceId ?? defaults.attendance}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-rsvp-tab"
          className="panel reports-panel"
          id="report-rsvp-panel"
          value="rsvp"
        >
          <RsvpReport
            timezone={timezoneQuery.timezone}
            events={events}
            onChange={setSelectedPerformanceId}
            performerLabel={performerLabel}
            selectedId={userSelectedPerformanceId ?? defaults.rsvp}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-repertoire-tab"
          className="panel reports-panel"
          id="report-repertoire-panel"
          value="repertoire"
        >
          <RepertoireReport timezone={timezoneQuery.timezone} pieces={pieces} />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-roster-tab"
          className="panel reports-panel"
          id="report-roster-panel"
          value="roster"
        >
          <RosterReport
            timezone={timezoneQuery.timezone}
            performerLabel={performerLabel}
            profiles={profiles}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="report-donations-tickets-tab"
          className="panel reports-panel"
          id="report-donations-tickets-panel"
          value="donations-tickets"
        >
          <CommerceReportPanel events={events} />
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
