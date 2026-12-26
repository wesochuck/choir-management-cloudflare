import { pendingRsvpLabel } from "../RsvpManager/rsvpFormat";
import { type OrganizationAttendanceRow, type OrganizationEvent } from "@choir/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DataTable } from "@choir/ui";
import { listOrganizationEventAttendance } from "../../../api/events";
import { queryKeys } from "../../../api/queryKeys";
import { EventPicker, Status, type LoadState } from "./shared";
import { downloadCsv, reportEvents } from "./reportHelpers";
import { getLastName } from "../../nameFormatting";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

type RsvpFilter = "All" | OrganizationAttendanceRow["rsvp"];

export function RsvpReport({
  timezone,
  events,
  onChange,
  performerLabel,
  selectedId,
}: {
  readonly timezone: string | undefined;
  readonly events: readonly OrganizationEvent[];
  readonly onChange: (id: string) => void;
  readonly performerLabel: string;
  readonly selectedId: string;
}) {
  const { partLabel } = useOrganizationTerminology();
  const [filter, setFilter] = useState<RsvpFilter>("All");
  const performances = useMemo(() => reportEvents(events), [events]);
  const selected = events.find((event) => event.id === selectedId);
  const label = (value: RsvpFilter) =>
    value === "Pending" ? pendingRsvpLabel(selected?.rsvpDeadlinePassed) : value;
  const attendanceQuery = useQuery({
    enabled: Boolean(selected),
    queryFn: ({ signal }) => listOrganizationEventAttendance(selectedId, signal),
    queryKey: queryKeys.organization.attendance(selectedId),
  });
  const state: LoadState = attendanceQuery.isError
    ? "error"
    : attendanceQuery.isPending
      ? "loading"
      : "ready";
  const rows = attendanceQuery.data ?? [];
  const counts = { All: rows.length, Yes: 0, No: 0, Pending: 0 };
  for (const row of rows) counts[row.rsvp] += 1;
  const visibleRows = filter === "All" ? rows : rows.filter((row) => row.rsvp === filter);

  return (
    <>
      <div className="reports-toolbar">
        <EventPicker
          events={performances}
          onChange={(id) => {
            setFilter("All");
            onChange(id);
          }}
          selectedId={selectedId}
        />
        <button
          className="button button--secondary button--control-height"
          disabled={!timezone || !selected || state !== "ready" || visibleRows.length === 0}
          onClick={() => {
            if (!timezone) return;
            downloadCsv(
              "rsvp-report.csv",
              [
                ["Name", "Last Name", performerLabel, "RSVP", "Performance Attendance"],
                ...visibleRows.map((row) => [
                  row.displayName,
                  getLastName(row.displayName),
                  row.voicePart,
                  row.rsvp,
                  row.attendance,
                ]),
              ],
              timezone,
            );
          }}
          type="button"
        >
          Export CSV
        </button>
      </div>
      {!selected ? (
        <Status state="ready" empty="Choose a performance to view RSVP responses." />
      ) : state !== "ready" ? (
        <Status state={state} />
      ) : (
        <>
          <fieldset className="reports-summary-fieldset">
            <legend className="sr-only">RSVP summary</legend>
            <header className="panel-card-header panel-card-header--flush">
              <h3>RSVP summary</h3>
            </header>
            <div className="reports-kpi-grid reports-kpi-grid--compact">
              {(["All", "Yes", "No", "Pending"] as const).map((value) => (
                <button
                  aria-pressed={filter === value}
                  className="reports-kpi reports-kpi--filter"
                  key={value}
                  onClick={() => {
                    setFilter(value);
                  }}
                  type="button"
                >
                  <strong>{counts[value]}</strong>
                  <span>{value === "All" ? "Total responses" : label(value)}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <p className="sr-only" role="status">
            Showing {visibleRows.length} of {rows.length} roster profiles
            {filter === "All" ? "." : ` with RSVP ${label(filter)}.`}
          </p>
          <DataTable
            emptyMessage={
              rows.length === 0
                ? "No roster profiles are available for this event."
                : filter === "Pending" && selected.rsvpDeadlinePassed
                  ? "No unanswered RSVPs for this performance."
                  : `No ${filter} RSVP responses for this performance.`
            }
            columns={[
              {
                header: "Name",
                id: "name",
                render: (row) => <strong>{row.displayName}</strong>,
                sortValue: (row) => row.displayName,
              },
              {
                header: partLabel,
                id: "voicePart",
                render: (row) => row.voicePart || "—",
                sortValue: (row) => row.voicePart,
              },
              {
                header: "RSVP",
                id: "rsvp",
                render: (row) => (
                  <span
                    className={
                      row.rsvp === "Pending" && selected.rsvpDeadlinePassed
                        ? "status-pill"
                        : `status-pill status-pill--${row.rsvp.toLowerCase()}`
                    }
                  >
                    {label(row.rsvp)}
                  </span>
                ),
                sortValue: (row) => row.rsvp,
              },
              {
                header: "Performance Attendance",
                id: "attendance",
                render: (row) => row.attendance,
                sortValue: (row) => row.attendance,
              },
            ]}
            initialSort={{ columnId: "name", direction: "asc" }}
            keySelector={(row) => row.profileId}
            rows={visibleRows}
          />
        </>
      )}
    </>
  );
}
