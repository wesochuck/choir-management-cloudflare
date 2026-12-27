import type { SingerEvent } from "@choir/contracts";

export interface PerformanceSeriesGroup {
  readonly kind: "series";
  readonly seriesId: string;
  readonly seriesName: string;
  readonly events: readonly SingerEvent[];
  readonly earliestStartsAt: string;
  readonly sharedVenueName: string | null;
  readonly sharedVenueAddress: string | null;
  readonly sharedDurationMinutes: number | null;
  readonly sharedRsvpDeadlineDate: string | null;
  readonly sharedRsvpDeadlineAt: string | null;
  readonly sharedRsvpDeadlinePassed: boolean;
  readonly openEventIds: readonly string[];
  readonly yesCount: number;
  readonly noCount: number;
  readonly pendingCount: number;
  readonly openPendingCount: number;
}

export interface StandaloneScheduleItem {
  readonly kind: "event";
  readonly event: SingerEvent;
  readonly earliestStartsAt: string;
}

export type ScheduleListItem = PerformanceSeriesGroup | StandaloneScheduleItem;

function uniformValue<T>(values: readonly T[]): T | null {
  if (values.length === 0) return null;
  const first = values[0];
  if (first === undefined) return null;
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== first) return null;
  }
  return first;
}

function buildSeriesGroup(
  seriesId: string,
  seriesEvents: readonly SingerEvent[],
): PerformanceSeriesGroup | null {
  const sorted = [...seriesEvents].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const first = sorted[0];
  if (!first) return null;

  const sharedVenueName = uniformValue(sorted.map((e) => e.venueName || e.location));
  const sharedVenueAddress = uniformValue(sorted.map((e) => e.venueAddress));
  const sharedDurationMinutes = uniformValue(sorted.map((e) => e.durationMinutes));
  const sharedRsvpDeadlineDate = uniformValue(sorted.map((e) => e.rsvpDeadlineDate));
  const sharedRsvpDeadlineAt = uniformValue(sorted.map((e) => e.rsvpDeadlineAt));
  const sharedRsvpDeadlinePassed = sorted.every((e) => e.rsvpDeadlinePassed);

  let yesCount = 0;
  let noCount = 0;
  let pendingCount = 0;
  let openPendingCount = 0;
  const openEventIds: string[] = [];

  for (const event of sorted) {
    if (event.resolvedRsvp === "Yes") yesCount += 1;
    else if (event.resolvedRsvp === "No") noCount += 1;
    else {
      pendingCount += 1;
      if (event.rsvpSelfServiceOpen) openPendingCount += 1;
    }
    if (event.rsvpSelfServiceOpen) openEventIds.push(event.id);
  }

  return {
    earliestStartsAt: first.startsAt,
    events: sorted,
    kind: "series",
    noCount,
    openEventIds,
    openPendingCount,
    pendingCount,
    seriesId,
    seriesName: first.seriesName ?? first.title,
    sharedDurationMinutes,
    sharedRsvpDeadlineAt,
    sharedRsvpDeadlineDate,
    sharedRsvpDeadlinePassed,
    sharedVenueAddress,
    sharedVenueName,
    yesCount,
  };
}

/**
 * Partition member events into standalone items and grouped Performance Series cards
 * in O(n) time using a Map, preserving chronological order by earliest night.
 */
export function groupEventsByPerformanceSeries(
  events: readonly SingerEvent[],
): readonly ScheduleListItem[] {
  const bySeries = new Map<string, SingerEvent[]>();
  const standalone: SingerEvent[] = [];

  for (const event of events) {
    if (event.type === "Performance" && event.seriesId) {
      const list = bySeries.get(event.seriesId);
      if (list) list.push(event);
      else bySeries.set(event.seriesId, [event]);
    } else {
      standalone.push(event);
    }
  }

  const items: ScheduleListItem[] = [];

  for (const [seriesId, seriesEvents] of bySeries.entries()) {
    if (seriesEvents.length < 2) {
      const solo = seriesEvents[0];
      if (solo) {
        items.push({ earliestStartsAt: solo.startsAt, event: solo, kind: "event" });
      }
      continue;
    }
    const group = buildSeriesGroup(seriesId, seriesEvents);
    if (group) items.push(group);
  }

  for (const event of standalone) {
    items.push({ earliestStartsAt: event.startsAt, event, kind: "event" });
  }

  items.sort((a, b) => a.earliestStartsAt.localeCompare(b.earliestStartsAt));
  return items;
}

export function formatSeriesAggregateLabel(group: PerformanceSeriesGroup): string {
  const total = group.events.length;
  if (group.yesCount === total) return `ATTENDING ALL ${String(total)}`;
  if (group.noCount === total) return `DECLINED ALL ${String(total)}`;
  if (group.pendingCount === total) {
    return group.openPendingCount === 0
      ? "NO RESPONSE"
      : `${String(group.openPendingCount)} PENDING`;
  }
  if (group.yesCount > 0 && group.openPendingCount === 0) {
    return `ATTENDING ${String(group.yesCount)} OF ${String(total)}`;
  }
  const responded = group.yesCount + group.noCount;
  return `${String(responded)} OF ${String(total)} RESPONDED`;
}
