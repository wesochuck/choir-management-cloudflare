import { organizationEventSchema, type OrganizationEvent } from "@choir/contracts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

import * as api_events from "../../../api/events";
import { AttendanceReport } from "./AttendanceReport";
import * as reportHelpers from "./reportHelpers";

const basePerformance: OrganizationEvent = organizationEventSchema.parse({
  createdAt: "2026-09-01T12:00:00Z",
  durationMinutes: 120,
  id: "11111111-1111-4111-8111-111111111111",
  isCanceled: false,
  location: "Concert Hall",
  parentPerformanceId: null,
  rsvpDeadlineDate: "2026-10-01",
  startsAt: "2026-10-15T19:00:00Z",
  title: "Fall Concert",
  type: "Performance",
  updatedAt: "2026-09-01T12:00:00Z",
});

const basePerformance2: OrganizationEvent = organizationEventSchema.parse({
  ...basePerformance,
  id: "22222222-2222-4222-8222-222222222222",
  title: "Winter Concert",
});

const linkedRehearsal1: OrganizationEvent = organizationEventSchema.parse({
  ...basePerformance,
  id: "33333333-3333-4333-8333-333333333333",
  parentPerformanceId: basePerformance.id,
  rsvpDeadlineDate: null,
  startsAt: "2026-10-01T19:00:00Z",
  title: "Rehearsal 1",
  type: "Rehearsal",
});

const linkedRehearsal2: OrganizationEvent = organizationEventSchema.parse({
  ...basePerformance,
  id: "44444444-4444-4444-8444-444444444444",
  parentPerformanceId: basePerformance.id,
  rsvpDeadlineDate: null,
  startsAt: "2026-10-08T19:00:00Z",
  title: "Rehearsal 2",
  type: "Rehearsal",
});

const canceledRehearsal: OrganizationEvent = organizationEventSchema.parse({
  ...basePerformance,
  id: "55555555-5555-4555-8555-555555555555",
  isCanceled: true,
  parentPerformanceId: basePerformance.id,
  rsvpDeadlineDate: null,
  startsAt: "2026-10-05T19:00:00Z",
  title: "Canceled Rehearsal",
  type: "Rehearsal",
});

const perf2Rehearsal: OrganizationEvent = organizationEventSchema.parse({
  ...basePerformance,
  id: "66666666-6666-4666-8666-666666666666",
  parentPerformanceId: basePerformance2.id,
  rsvpDeadlineDate: null,
  startsAt: "2026-11-01T19:00:00Z",
  title: "Winter Rehearsal",
  type: "Rehearsal",
});

describe("report performance defaults", () => {
  const winter = { ...basePerformance2, startsAt: "2026-12-15T19:00:00Z" };
  const beforeFall = Date.parse("2026-10-10T19:00:00Z");

  it("skips canceled rehearsals only for attendance and keeps all performances selectable", () => {
    const events = [winter, basePerformance, canceledRehearsal, perf2Rehearsal];
    expect(reportHelpers.reportPerformanceDefaults(events, beforeFall)).toEqual({
      attendance: winter.id,
      rsvp: basePerformance.id,
    });
    expect(reportHelpers.reportEvents(events)).toEqual([basePerformance, winter]);
  });

  it("prefers the next linked performance and falls back to the latest linked past one", () => {
    const events = [winter, basePerformance, linkedRehearsal1, perf2Rehearsal];
    expect(reportHelpers.reportPerformanceDefaults(events, beforeFall).attendance).toBe(
      basePerformance.id,
    );
    const afterFall = Date.parse("2026-11-15T19:00:00Z");
    expect(reportHelpers.reportPerformanceDefaults(events, afterFall).attendance).toBe(winter.id);
    expect(
      reportHelpers.reportPerformanceDefaults(
        [winter, basePerformance, linkedRehearsal1],
        afterFall,
      ),
    ).toEqual({ attendance: basePerformance.id, rsvp: winter.id });
  });

  it("keeps the usual default without links and ignores canceled performances", () => {
    expect(
      reportHelpers.reportPerformanceDefaults(
        [basePerformance, { ...winter, isCanceled: true }, perf2Rehearsal],
        beforeFall,
      ).attendance,
    ).toBe(basePerformance.id);
    expect(reportHelpers.reportPerformanceDefaults([], beforeFall).attendance).toBe("");
  });
});

const sampleRows = [
  {
    absences: 2,
    name: "Bob Singer",
    present: 0,
    profileId: "aaaa1111-1111-4111-8111-111111111111",
    total: 2,
    voicePart: "Tenor",
  },
  {
    absences: 0,
    name: "Alice Singer",
    present: 2,
    profileId: "bbbb2222-2222-4222-8222-222222222222",
    total: 2,
    voicePart: "Soprano",
  },
];

describe("AttendanceReport UI", () => {
  it("renders empty state without making a network request when no performance is selected", () => {
    const reportSpy = vi.spyOn(api_events, "getOrganizationEventAttendanceReport");
    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, linkedRehearsal1]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId=""
      />,
    );

    expect(screen.getByRole("combobox", { name: "Linked performance" })).toBeInTheDocument();
    expect(
      screen.getByText("Choose a performance to see attendance for its linked rehearsals."),
    ).toBeInTheDocument();
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it("renders empty state without making a network request when performance has no rehearsals", () => {
    const reportSpy = vi.spyOn(api_events, "getOrganizationEventAttendanceReport");
    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, canceledRehearsal]} // canceled rehearsal is ignored
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );

    expect(screen.getByText("No rehearsals are linked to this performance.")).toBeInTheDocument();
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it("fetches attendance summary with exactly one server request and displays KPIs and table", async () => {
    const reportSpy = vi
      .spyOn(api_events, "getOrganizationEventAttendanceReport")
      .mockResolvedValueOnce({
        eventId: basePerformance.id,
        requestId: "req-1",
        rows: sampleRows,
        totalRehearsals: 2,
      });

    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, linkedRehearsal1, linkedRehearsal2, canceledRehearsal]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );

    // Exactly one request was made for the performance, not per-rehearsal fanout
    expect(reportSpy).toHaveBeenCalledTimes(1);
    expect(reportSpy).toHaveBeenCalledWith(basePerformance.id, expect.any(AbortSignal));

    await waitFor(() => {
      expect(screen.getAllByText("Bob Singer").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Alice Singer").length).toBeGreaterThan(0);
    });

    // KPI verification
    expect(screen.getByRole("group", { name: "Rehearsal attendance summary" })).toBeInTheDocument();
    expect(screen.getByText("Profiles tracked")).toBeInTheDocument();
    expect(screen.getByText("Profiles tracked").parentElement).toHaveTextContent("2");
    expect(screen.getByText("50.0%")).toBeInTheDocument();
  });

  it("prevents late previous selection from replacing current result", async () => {
    let resolveFirst!: (value: {
      eventId: string;
      requestId: string;
      rows: typeof sampleRows;
      totalRehearsals: number;
    }) => void;
    const firstPromise = new Promise<{
      eventId: string;
      requestId: string;
      rows: typeof sampleRows;
      totalRehearsals: number;
    }>((resolve) => {
      resolveFirst = resolve;
    });

    const reportSpy = vi.spyOn(api_events, "getOrganizationEventAttendanceReport");
    reportSpy.mockImplementation((id: string) => {
      if (id === basePerformance.id) {
        return firstPromise;
      }
      return Promise.resolve({
        eventId: basePerformance2.id,
        requestId: "req-2",
        rows: [
          {
            absences: 1,
            name: "Winter Performer",
            present: 0,
            profileId: "cccc3333-3333-4333-8333-333333333333",
            total: 1,
            voicePart: "Bass",
          },
        ],
        totalRehearsals: 1,
      });
    });

    const { rerender } = render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, basePerformance2, linkedRehearsal1, perf2Rehearsal]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );

    expect(screen.getByText("Loading report…")).toBeInTheDocument();

    // User switches to Winter Concert (basePerformance2) before first request resolves
    rerender(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, basePerformance2, linkedRehearsal1, perf2Rehearsal]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance2.id}
      />,
    );

    // Second request resolves
    await waitFor(() => {
      expect(screen.getAllByText("Winter Performer").length).toBeGreaterThan(0);
    });

    // Now first request resolves late
    act(() => {
      resolveFirst({
        eventId: basePerformance.id,
        requestId: "req-1",
        rows: sampleRows,
        totalRehearsals: 2,
      });
    });

    // Winter Performer is still displayed; Bob Singer from late response was discarded
    expect(screen.getAllByText("Winter Performer").length).toBeGreaterThan(0);
    expect(screen.queryByText("Bob Singer")).not.toBeInTheDocument();
  });

  it("explains an empty report when no one RSVP'd Yes", async () => {
    vi.spyOn(api_events, "getOrganizationEventAttendanceReport").mockResolvedValueOnce({
      eventId: basePerformance.id,
      requestId: "req-empty",
      rows: [],
      totalRehearsals: 2,
    });
    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, linkedRehearsal1, linkedRehearsal2]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );
    expect(
      await screen.findByText("No one has RSVP'd Yes to this performance."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("displays error notice on network failure", async () => {
    vi.spyOn(api_events, "getOrganizationEventAttendanceReport").mockRejectedValueOnce(
      new Error("Network failure"),
    );

    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, linkedRehearsal1]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("This report could not be loaded. Try again.")).toBeInTheDocument();
    });
  });

  it("exports CSV with attendance summary rows", async () => {
    const downloadCsvSpy = vi
      .spyOn(reportHelpers, "downloadCsv")
      .mockImplementation(() => undefined);
    vi.spyOn(api_events, "getOrganizationEventAttendanceReport").mockResolvedValueOnce({
      eventId: basePerformance.id,
      requestId: "req-1",
      rows: sampleRows,
      totalRehearsals: 2,
    });

    render(
      <AttendanceReport
        timezone="America/New_York"
        events={[basePerformance, linkedRehearsal1]}
        onChange={() => undefined}
        performerLabel="Singer"
        selectedId={basePerformance.id}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Export CSV")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByText("Export CSV"));

    expect(downloadCsvSpy).toHaveBeenCalledWith(
      "attendance-report.csv",
      expect.arrayContaining([
        [
          "Name",
          "Last Name",
          "Singer",
          "Absences",
          "Present",
          "Total rehearsals",
          "Attendance rate",
        ],
        ["Bob Singer", "Singer", "Tenor", 2, 0, 2, "0.0%"],
        ["Alice Singer", "Singer", "Soprano", 0, 2, 2, "100.0%"],
      ]),
      "America/New_York",
    );
  });
});
