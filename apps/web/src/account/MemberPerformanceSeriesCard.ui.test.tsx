import type { SingerEvent } from "@choir/contracts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  formatSeriesAggregateLabel,
  groupEventsByPerformanceSeries,
  type PerformanceSeriesGroup,
} from "./eventSeriesGrouping";
import { MemberPerformanceSeriesCard } from "./MemberPerformanceSeriesCard";

function makeSeriesEvent(overrides: Partial<SingerEvent> = {}): SingerEvent {
  return {
    attendanceWarning: null,
    callTime: "",
    details: "",
    directRsvp: "Pending",
    durationMinutes: 90,
    featuredAssignments: [],
    id: "00000000-0000-4000-8000-000000000001",
    inheritedFromParent: false,
    location: "Main Hall",
    practice: { sourceEventId: null, status: "not_published", trackCount: 0 },
    resolvedRsvp: "Pending",
    rsvpDeadlineAt: "2026-12-24T23:59:59.000Z",
    rsvpDeadlineDate: "2026-12-24",
    rsvpDeadlinePassed: true,
    rsvpNote: "",
    rsvpSelfServiceOpen: false,
    seating: { status: "not_published" },
    seriesId: "series-1",
    seriesName: "Winter Concert",
    setList: [],
    startsAt: "2027-01-01T12:00:00.000Z",
    title: "Winter Concert Night 1",
    type: "Performance",
    venueAddress: "",
    venueName: "Main Hall",
    ...overrides,
  };
}

function buildGroup(events: readonly SingerEvent[]): PerformanceSeriesGroup {
  const grouped = groupEventsByPerformanceSeries(events);
  const first = grouped[0];
  if (first?.kind !== "series") {
    throw new Error("Expected a performance series group");
  }
  return first;
}

describe("MemberPerformanceSeriesCard closed unanswered RSVPs", () => {
  it("renders neutral No response pills when all nights are closed and unanswered", () => {
    const group = buildGroup([
      makeSeriesEvent({
        id: "night-1",
        rsvpDeadlineAt: "2026-12-24T23:59:59.000Z",
        rsvpDeadlineDate: "2026-12-24",
        rsvpDeadlinePassed: true,
        rsvpSelfServiceOpen: false,
        startsAt: "2027-01-01T12:00:00.000Z",
      }),
      makeSeriesEvent({
        id: "night-2",
        rsvpDeadlineAt: "2026-12-25T23:59:59.000Z",
        rsvpDeadlineDate: "2026-12-25",
        rsvpDeadlinePassed: true,
        rsvpSelfServiceOpen: false,
        startsAt: "2027-01-02T12:00:00.000Z",
      }),
    ]);

    expect(formatSeriesAggregateLabel(group)).toBe("NO RESPONSE");

    render(
      <MemberPerformanceSeriesCard
        busy={false}
        group={group}
        onBulkRsvp={vi.fn()}
        onOpenDetails={vi.fn()}
        onSingleRsvp={vi.fn()}
        timezone="UTC"
      />,
    );

    const headerPill = screen.getByText("NO RESPONSE").closest(".pill");
    expect(headerPill).not.toBeNull();
    expect(headerPill?.className).toContain("pill--neutral");
    expect(screen.queryByText(/PENDING/i)).toBeNull();

    const rowLabels = screen.getAllByText("No response");
    expect(rowLabels).toHaveLength(2);
    for (const label of rowLabels) {
      expect(label.closest(".pill")?.className).toContain("pill--neutral");
    }
    expect(screen.getAllByText("RSVP closed")).toHaveLength(2);
  });

  it("counts only open unanswered nights as pending when a series is partially closed", () => {
    const group = buildGroup([
      makeSeriesEvent({
        id: "night-1",
        rsvpDeadlinePassed: true,
        rsvpSelfServiceOpen: false,
        startsAt: "2027-01-01T12:00:00.000Z",
      }),
      makeSeriesEvent({
        id: "night-2",
        rsvpDeadlineAt: "2027-01-01T23:59:59.000Z",
        rsvpDeadlineDate: "2027-01-01",
        rsvpDeadlinePassed: false,
        rsvpSelfServiceOpen: true,
        startsAt: "2027-01-02T12:00:00.000Z",
      }),
    ]);

    expect(formatSeriesAggregateLabel(group)).toBe("1 PENDING");

    render(
      <MemberPerformanceSeriesCard
        busy={false}
        group={group}
        onBulkRsvp={vi.fn()}
        onOpenDetails={vi.fn()}
        onSingleRsvp={vi.fn()}
        timezone="UTC"
      />,
    );

    expect(screen.getByText("1 PENDING").closest(".pill")?.className).toContain("pill--warning");
    expect(screen.getByText("No response").closest(".pill")?.className).toContain("pill--neutral");
    expect(screen.getByText("Pending").closest(".pill")?.className).toContain("pill--warning");
  });

  it("uses neutral aggregate styling when attending one night and the other closed unanswered", () => {
    const group = buildGroup([
      makeSeriesEvent({
        directRsvp: "Yes",
        id: "night-1",
        resolvedRsvp: "Yes",
        rsvpDeadlinePassed: true,
        rsvpSelfServiceOpen: false,
        startsAt: "2027-01-01T12:00:00.000Z",
      }),
      makeSeriesEvent({
        id: "night-2",
        rsvpDeadlinePassed: true,
        rsvpSelfServiceOpen: false,
        startsAt: "2027-01-02T12:00:00.000Z",
      }),
    ]);

    expect(formatSeriesAggregateLabel(group)).toBe("ATTENDING 1 OF 2");

    render(
      <MemberPerformanceSeriesCard
        busy={false}
        group={group}
        onBulkRsvp={vi.fn()}
        onOpenDetails={vi.fn()}
        onSingleRsvp={vi.fn()}
        timezone="UTC"
      />,
    );

    expect(screen.getByText("ATTENDING 1 OF 2").closest(".pill")?.className).toContain(
      "pill--neutral",
    );
  });

  it("keeps warning pending pills when all nights are still open", () => {
    const group = buildGroup([
      makeSeriesEvent({
        id: "night-1",
        rsvpDeadlinePassed: false,
        rsvpSelfServiceOpen: true,
        startsAt: "2027-01-01T12:00:00.000Z",
      }),
      makeSeriesEvent({
        id: "night-2",
        rsvpDeadlinePassed: false,
        rsvpSelfServiceOpen: true,
        startsAt: "2027-01-02T12:00:00.000Z",
      }),
    ]);

    expect(formatSeriesAggregateLabel(group)).toBe("2 PENDING");

    render(
      <MemberPerformanceSeriesCard
        busy={false}
        group={group}
        onBulkRsvp={vi.fn()}
        onOpenDetails={vi.fn()}
        onSingleRsvp={vi.fn()}
        timezone="UTC"
      />,
    );

    expect(screen.getByText("2 PENDING").closest(".pill")?.className).toContain("pill--warning");
    expect(screen.getAllByText("Pending")).toHaveLength(2);
  });
});
