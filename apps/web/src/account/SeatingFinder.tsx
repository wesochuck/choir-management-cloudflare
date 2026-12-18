import "../styles/components/seating-editor-layout.css";
import type { SingerSeatingProfile } from "@choir/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { queryKeys } from "../api/queryKeys";
import { getMyEventSeating, getMySchedule } from "../api/singer";

function seatDetail(
  profile: SingerSeatingProfile | null | undefined,
  suggestion: string | undefined,
  seat: number,
): string {
  if (profile && profile.voicePart !== "") return profile.voicePart;
  return suggestion ?? `Seat ${String(seat + 1)}`;
}

function useSeatingFinderData(enabled: boolean, selectedEventId: string, selectedChartId: string) {
  const scheduleQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getMySchedule(signal),
    queryKey: [...queryKeys.organization.mySchedule, false] as const,
  });

  const events = useMemo(
    () => (scheduleQuery.data?.events ?? []).filter(({ type }) => type === "Performance"),
    [scheduleQuery.data],
  );
  const eventId =
    selectedEventId && events.some((event) => event.id === selectedEventId)
      ? selectedEventId
      : (events[0]?.id ?? "");

  const seatingQuery = useQuery({
    enabled: enabled && Boolean(eventId),
    queryFn: ({ signal }) => getMyEventSeating(eventId, signal),
    queryKey: queryKeys.organization.seatingCharts(eventId),
  });

  const charts = useMemo(() => seatingQuery.data?.charts ?? [], [seatingQuery.data]);
  const profiles = useMemo(() => seatingQuery.data?.profiles ?? [], [seatingQuery.data]);
  const selfProfileId = seatingQuery.data?.selfProfileId ?? "";
  const chartId =
    selectedChartId && charts.some((chart) => chart.id === selectedChartId)
      ? selectedChartId
      : (charts[0]?.id ?? "");

  const error = scheduleQuery.isError
    ? "Your seating schedule could not be loaded."
    : seatingQuery.isError
      ? "Seating is available only after you are added to this performance roster."
      : null;

  return { chartId, charts, error, eventId, events, profiles, selfProfileId };
}

export function SeatingFinder({ enabled }: { readonly enabled: boolean }) {
  const [selectedEventId, setEventId] = useState("");
  const [selectedChartId, setChartId] = useState("");
  const { chartId, charts, error, eventId, events, profiles, selfProfileId } = useSeatingFinderData(
    enabled,
    selectedEventId,
    selectedChartId,
  );

  if (!enabled) return null;
  const chart = charts.find(({ id }) => id === chartId) ?? charts[0] ?? null;
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));

  return (
    <section className="account-section account-section--seating" aria-label="Seating finder">
      {error ? (
        <p className="notice notice--warning" role="status">
          {error}
        </p>
      ) : null}
      {events.length === 0 ? (
        <p className="empty-state">No upcoming performance seating is available.</p>
      ) : (
        <>
          <div className="seating-finder-controls">
            <label className="field">
              Performance
              <select
                aria-label="Seating finder performance"
                value={eventId}
                onChange={(event) => {
                  setEventId(event.target.value);
                }}
              >
                {events.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
            {charts.length > 1 ? (
              <label className="field">
                Chart
                <select
                  aria-label="Seating finder chart"
                  value={chartId}
                  onChange={(event) => {
                    setChartId(event.target.value);
                  }}
                >
                  {charts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          {!chart ? (
            <p className="empty-state">No seating chart has been published for this performance.</p>
          ) : (
            <div className="seating-grid seating-grid--finder" aria-label={chart.name}>
              {[...chart.rowCounts]
                .map((_, offset) => chart.rowCounts.length - offset - 1)
                .map((row) => (
                  <div className="seating-row" key={String(row)}>
                    <span className="seating-row-label">Row {String(row + 1)}</span>
                    {Array.from({ length: chart.rowCounts[row] ?? 0 }, (_, seat) => {
                      const key = `${String(row)}-${String(seat)}`;
                      const profileId = chart.assignments[key];
                      const profile = profileId ? profilesById.get(profileId) : null;
                      const self = profileId === selfProfileId;
                      return (
                        <div
                          className={self ? "seating-seat seating-seat--self" : "seating-seat"}
                          key={key}
                          aria-label={
                            self
                              ? `Your seat, row ${String(row + 1)} seat ${String(seat + 1)}`
                              : undefined
                          }
                        >
                          <strong>{profile?.displayName ?? "Empty"}</strong>
                          <span>{seatDetail(profile, chart.sectionSuggestions[key], seat)}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
