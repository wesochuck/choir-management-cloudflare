import type {
  DayOfWeek,
  OrganizationEvent,
  OrganizationVenue,
  RehearsalSession,
} from "@choir/contracts";
import { utcToZonedLocalDateTime } from "@choir/domain";
import { capitalizeDay, formatTime12h } from "./utils";

const DAY_NAMES: readonly DayOfWeek[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface RehearsalCheckFinding {
  readonly actionHref?: string;
  readonly actionLabel?: string;
  readonly id: string;
  readonly message: string;
  readonly severity: "info" | "warning";
  readonly title: string;
}

export interface SuggestedRehearsalPattern {
  readonly sessions: readonly RehearsalSession[];
  readonly startDate: string | null;
}

export interface RehearsalCheckResult {
  readonly findings: readonly RehearsalCheckFinding[];
  readonly matchedEventCount: number;
  readonly status: "empty" | "issues" | "ok";
  readonly suggestedPattern: SuggestedRehearsalPattern | null;
}

interface ParsedRehearsalEvent {
  readonly dayOfWeek: DayOfWeek;
  readonly endTime: string | null;
  readonly id: string;
  readonly localDate: string;
  readonly locationLabel: string;
  readonly normalizedLocation: string;
  readonly startTime: string;
  readonly title: string;
  readonly venueId: string | null;
}

const RETURN_TO_AUDITIONS_PARAM = "returnTo=%2Fadmin%2Fauditions%3Ftab%3Dsettings";
const CREATE_REHEARSAL_HREF = `/admin/events?action=create&type=Rehearsal&${RETURN_TO_AUDITIONS_PARAM}`;
const VIEW_EVENTS_HREF = `/admin/events?${RETURN_TO_AUDITIONS_PARAM}`;

export function dayOfWeekForIsoDate(isoDate: string): DayOfWeek | null {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return DAY_NAMES[date.getUTCDay()] ?? null;
}

export function formatIsoDateWithWeekday(isoDate: string): string | null {
  const day = dayOfWeekForIsoDate(isoDate);
  if (!day) return null;
  return `${capitalizeDay(day)}, ${formatIsoDateLabel(isoDate)}`;
}

function formatIsoDateLabel(isoDate: string): string {
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  });
}

function formatTimeRange(startTime: string, endTime: string | null): string {
  const startLabel = formatTime12h(startTime);
  return endTime ? `${startLabel} – ${formatTime12h(endTime)}` : startLabel;
}

function formatList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0] ?? ""} and ${items[1] ?? ""}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1] ?? ""}`;
}

function normalizeLocation(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function resolveSessionLocation(
  session: RehearsalSession,
  venueNamesById: ReadonlyMap<string, string>,
): { readonly label: string; readonly normalized: string; readonly venueId: string | null } {
  if (session.venueId) {
    const venueName = venueNamesById.get(session.venueId) ?? session.locationName.trim();
    return {
      label: venueName || "Selected venue",
      normalized: normalizeLocation(venueName),
      venueId: session.venueId,
    };
  }
  const fallback = session.locationName.trim();
  return {
    label: fallback,
    normalized: normalizeLocation(fallback),
    venueId: null,
  };
}

function parseRehearsalEvents(
  events: readonly OrganizationEvent[],
  timezone: string,
  venueNamesById: ReadonlyMap<string, string>,
): readonly ParsedRehearsalEvent[] {
  const parsed: ParsedRehearsalEvent[] = [];

  for (const event of events) {
    if (event.type !== "Rehearsal" || event.isCanceled) continue;
    const localStart = utcToZonedLocalDateTime(event.startsAt, timezone);
    if (!localStart) continue;
    const localDate = localStart.slice(0, 10);
    const startTime = localStart.slice(11, 16);
    const dayOfWeek = dayOfWeekForIsoDate(localDate);
    if (!dayOfWeek) continue;

    let endTime: string | null = null;
    if (event.durationMinutes !== null && event.durationMinutes > 0) {
      const startMs = Date.parse(event.startsAt);
      if (!Number.isNaN(startMs)) {
        const localEnd = utcToZonedLocalDateTime(
          new Date(startMs + event.durationMinutes * 60_000).toISOString(),
          timezone,
        );
        if (localEnd) {
          endTime = localEnd.slice(11, 16);
        }
      }
    }

    const locationLabel = event.venueId
      ? (venueNamesById.get(event.venueId) ?? event.location.trim())
      : event.location.trim();

    parsed.push({
      dayOfWeek,
      endTime,
      id: event.id,
      localDate,
      locationLabel,
      normalizedLocation: normalizeLocation(locationLabel),
      startTime,
      title: event.title,
      venueId: event.venueId,
    });
  }

  return parsed.toSorted((a, b) =>
    a.localDate === b.localDate
      ? a.startTime.localeCompare(b.startTime)
      : a.localDate.localeCompare(b.localDate),
  );
}

function locationsMatch(
  sessionLoc: { readonly normalized: string; readonly venueId: string | null },
  event: ParsedRehearsalEvent,
): boolean {
  if (sessionLoc.venueId && event.venueId) {
    return sessionLoc.venueId === event.venueId;
  }
  if (!sessionLoc.normalized || !event.normalizedLocation) {
    return false;
  }
  return sessionLoc.normalized === event.normalizedLocation;
}

function summarizeCalendarPattern(events: readonly ParsedRehearsalEvent[]): {
  readonly daySummary: string;
  readonly locationSummary: string;
  readonly timeSummary: string;
} {
  const days = [...new Set(events.map((event) => capitalizeDay(event.dayOfWeek)))];
  const times = [...new Set(events.map((event) => formatTime12h(event.startTime)))];
  const locations = [
    ...new Set(events.map((event) => event.locationLabel).filter((label) => label.length > 0)),
  ];
  return {
    daySummary: formatList(days.slice(0, 3)),
    locationSummary: formatList(locations.slice(0, 2)),
    timeSummary: formatList(times.slice(0, 2)),
  };
}

function buildNoRehearsalEventsResult(
  hasConfiguredAuditionSchedule: boolean,
): RehearsalCheckResult {
  return {
    findings: [
      {
        actionHref: CREATE_REHEARSAL_HREF,
        actionLabel: "Create rehearsal event",
        id: "no-rehearsal-events",
        message: hasConfiguredAuditionSchedule
          ? "No rehearsal events are set up on the Events calendar yet. Add matching Rehearsal events so prospective members, attendance, and RSVP reminders stay in sync."
          : "No rehearsal events or regular rehearsal schedule are set up yet. Add your regular schedule above or create Rehearsal events on the calendar.",
        severity: hasConfiguredAuditionSchedule ? "warning" : "info",
        title: hasConfiguredAuditionSchedule
          ? "No rehearsal events on calendar"
          : "No rehearsals set up yet",
      },
    ],
    matchedEventCount: 0,
    status: hasConfiguredAuditionSchedule ? "issues" : "empty",
    suggestedPattern: null,
  };
}

function buildStartDateMissingFinding(
  normalizedStartDate: string,
  startDateDay: DayOfWeek,
  allRehearsals: readonly ParsedRehearsalEvent[],
  rehearsalsFromStart: readonly ParsedRehearsalEvent[],
): RehearsalCheckFinding | null {
  const hasEventOnStartDate = allRehearsals.some(
    (event) => event.localDate === normalizedStartDate,
  );
  if (hasEventOnStartDate) return null;

  const nextAfterStart = rehearsalsFromStart[0];
  const nextHint = nextAfterStart
    ? ` The next rehearsal on the calendar is "${nextAfterStart.title}" on ${formatIsoDateLabel(nextAfterStart.localDate)} (${capitalizeDay(nextAfterStart.dayOfWeek)}) at ${formatTime12h(nextAfterStart.startTime)}.`
    : " Add a rehearsal event for this date or update the start date above.";

  return {
    actionHref: nextAfterStart
      ? `/admin/events?eventId=${encodeURIComponent(nextAfterStart.id)}&${RETURN_TO_AUDITIONS_PARAM}`
      : CREATE_REHEARSAL_HREF,
    actionLabel: nextAfterStart ? "View event" : "Create rehearsal event",
    id: "start-date-missing-event",
    message: `No rehearsal event is scheduled on ${formatIsoDateLabel(normalizedStartDate)} (${capitalizeDay(startDateDay)}).${nextHint}`,
    severity: "warning",
    title: "Start date not on Events calendar",
  };
}

function buildMissingScheduleHint(
  comparisonPool: readonly ParsedRehearsalEvent[],
): RehearsalCheckFinding {
  const { daySummary, locationSummary, timeSummary } = summarizeCalendarPattern(comparisonPool);
  const details = [
    daySummary,
    timeSummary ? `at ${timeSummary}` : "",
    locationSummary ? `(${locationSummary})` : "",
  ]
    .filter((part) => part.length > 0)
    .join(" ");
  const eventWord = comparisonPool.length === 1 ? "event" : "events";
  return {
    actionHref: VIEW_EVENTS_HREF,
    actionLabel: "View events",
    id: "missing-regular-schedule",
    message: `Your Events calendar has ${String(comparisonPool.length)} rehearsal ${eventWord}${details ? ` — ${details}` : ""} — but no regular rehearsal schedule is listed here yet. Add matching days above so prospective members see them on the public form.`,
    severity: "info",
    title: "Regular rehearsal schedule missing",
  };
}

function buildSessionFindings(
  session: RehearsalSession,
  index: number,
  eventsByDay: ReadonlyMap<DayOfWeek, readonly ParsedRehearsalEvent[]>,
  venueNamesById: ReadonlyMap<string, string>,
): readonly RehearsalCheckFinding[] {
  const dayLabel = capitalizeDay(session.dayOfWeek);
  const matchingDayEvents = eventsByDay.get(session.dayOfWeek) ?? [];

  if (matchingDayEvents.length === 0) {
    const calendarDays = formatList([...eventsByDay.keys()].map((day) => capitalizeDay(day)));
    return [
      {
        actionHref: CREATE_REHEARSAL_HREF,
        actionLabel: "Create rehearsal event",
        id: `session-day-missing-${session.dayOfWeek}-${String(index)}`,
        message: `No rehearsal events are scheduled on ${dayLabel}s on the Events calendar${calendarDays ? ` (calendar rehearsals are on ${calendarDays})` : ""}.`,
        severity: "warning",
        title: "Day of week mismatch",
      },
    ];
  }

  const findings: RehearsalCheckFinding[] = [];

  const hasMatchingTime = matchingDayEvents.some((event) => {
    if (event.startTime !== session.startTime) return false;
    return event.endTime === null || !session.endTime || event.endTime === session.endTime;
  });
  if (!hasMatchingTime) {
    const calendarTimes = formatList(
      [
        ...new Set(
          matchingDayEvents.map((event) => formatTimeRange(event.startTime, event.endTime)),
        ),
      ].slice(0, 3),
    );
    const sessionTime = formatTimeRange(session.startTime, session.endTime || null);
    findings.push({
      actionHref: VIEW_EVENTS_HREF,
      actionLabel: "View events",
      id: `session-time-mismatch-${session.dayOfWeek}-${String(index)}`,
      message: `${dayLabel} rehearsals are listed as ${sessionTime} here, but calendar events on ${dayLabel}s are scheduled for ${calendarTimes}.`,
      severity: "warning",
      title: "Time difference",
    });
  }

  const sessionLoc = resolveSessionLocation(session, venueNamesById);
  if (!sessionLoc.venueId && !sessionLoc.normalized) {
    findings.push({
      id: `session-location-missing-${session.dayOfWeek}-${String(index)}`,
      message: `Your ${dayLabel} regular rehearsal does not have a venue selected yet.`,
      severity: "info",
      title: "Venue missing",
    });
    return findings;
  }

  const hasMatchingLocation = matchingDayEvents.some((event) => locationsMatch(sessionLoc, event));
  if (!hasMatchingLocation) {
    const calendarLocations = [
      ...new Set(
        matchingDayEvents.map((event) => event.locationLabel).filter((label) => label.length > 0),
      ),
    ];
    const calendarLocSummary =
      calendarLocations.length > 0
        ? `use ${formatList(calendarLocations.slice(0, 2))}`
        : "have no location set";
    findings.push({
      actionHref: VIEW_EVENTS_HREF,
      actionLabel: "View events",
      id: `session-location-mismatch-${session.dayOfWeek}-${String(index)}`,
      message: `${dayLabel} rehearsals list ${sessionLoc.label} here, but calendar events on ${dayLabel}s ${calendarLocSummary}.`,
      severity: "warning",
      title: "Location difference",
    });
  }

  return findings;
}

function groupEventsByDay(
  events: readonly ParsedRehearsalEvent[],
): Map<DayOfWeek, ParsedRehearsalEvent[]> {
  const eventsByDay = new Map<DayOfWeek, ParsedRehearsalEvent[]>();
  for (const event of events) {
    const bucket = eventsByDay.get(event.dayOfWeek);
    if (bucket) {
      bucket.push(event);
    } else {
      eventsByDay.set(event.dayOfWeek, [event]);
    }
  }
  return eventsByDay;
}

function addMinutesToTime(startTime: string, minutesToAdd: number): string {
  const [hoursStr, minutesStr] = startTime.split(":");
  const hours = Number.parseInt(hoursStr ?? "0", 10);
  const minutes = Number.parseInt(minutesStr ?? "0", 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return "21:00";
  const total = (hours * 60 + minutes + minutesToAdd) % (24 * 60);
  const nextHours = Math.floor(total / 60);
  const nextMinutes = total % 60;
  return `${String(nextHours).padStart(2, "0")}:${String(nextMinutes).padStart(2, "0")}`;
}

function buildSuggestedPattern(
  events: readonly ParsedRehearsalEvent[],
): SuggestedRehearsalPattern | null {
  if (events.length === 0) return null;
  const seen = new Set<string>();
  const sessions: RehearsalSession[] = [];
  for (const event of events) {
    const endTime = event.endTime ?? addMinutesToTime(event.startTime, 120);
    const key = `${event.dayOfWeek}|${event.startTime}|${endTime}|${event.venueId ?? event.normalizedLocation}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sessions.push({
      dayOfWeek: event.dayOfWeek,
      endTime,
      locationName: event.venueId ? "" : event.locationLabel,
      startTime: event.startTime,
      venueId: event.venueId,
    });
  }
  return {
    sessions,
    startDate: events[0]?.localDate ?? null,
  };
}

function statusForFindings(findings: readonly RehearsalCheckFinding[]): "issues" | "ok" {
  return findings.some((finding) => finding.severity === "warning") ? "issues" : "ok";
}

function buildStartDateDayMismatchFinding(
  normalizedStartDate: string | null,
  startDateDay: DayOfWeek | null,
  scheduleDays: ReadonlySet<DayOfWeek>,
): RehearsalCheckFinding | null {
  if (!normalizedStartDate || !startDateDay || scheduleDays.has(startDateDay)) return null;
  const listedDays = formatList([...scheduleDays].map((day) => capitalizeDay(day)));
  return {
    id: "start-date-day-mismatch",
    message: `The start date (${formatIsoDateLabel(normalizedStartDate)}) falls on a ${capitalizeDay(startDateDay)}, which does not match your regular rehearsal schedule (${listedDays}).`,
    severity: "warning",
    title: "Start date weekday mismatch",
  };
}

/**
 * Cross-references the audition settings' optional rehearsal start date and regular
 * rehearsal schedule against non-canceled Rehearsal events on the Organization calendar.
 */
export function checkRehearsalScheduleAgainstEvents({
  events,
  rehearsalSchedule,
  startDate,
  timezone,
  venues,
}: {
  readonly events: readonly OrganizationEvent[];
  readonly rehearsalSchedule: readonly RehearsalSession[];
  readonly startDate: string | null;
  readonly timezone: string;
  readonly venues: readonly OrganizationVenue[];
}): RehearsalCheckResult {
  const venueNamesById = new Map(venues.map((venue) => [venue.id, venue.name]));
  const allRehearsals = parseRehearsalEvents(events, timezone, venueNamesById);
  const normalizedStartDate =
    startDate && ISO_DATE_PATTERN.test(startDate.trim()) ? startDate.trim() : null;
  const startDateDay = normalizedStartDate ? dayOfWeekForIsoDate(normalizedStartDate) : null;

  if (allRehearsals.length === 0) {
    return buildNoRehearsalEventsResult(
      normalizedStartDate !== null || rehearsalSchedule.length > 0,
    );
  }

  // Prefer events on or after the configured start date when any exist; otherwise fall back to all rehearsals.
  const rehearsalsFromStart = normalizedStartDate
    ? allRehearsals.filter((event) => event.localDate >= normalizedStartDate)
    : allRehearsals;
  const comparisonPool = rehearsalsFromStart.length > 0 ? rehearsalsFromStart : allRehearsals;
  const findings: RehearsalCheckFinding[] = [];

  if (normalizedStartDate && startDateDay) {
    const missingStart = buildStartDateMissingFinding(
      normalizedStartDate,
      startDateDay,
      allRehearsals,
      rehearsalsFromStart,
    );
    if (missingStart) findings.push(missingStart);
  }

  const suggestedPattern = buildSuggestedPattern(comparisonPool);

  if (rehearsalSchedule.length === 0) {
    findings.push(buildMissingScheduleHint(comparisonPool));
    return {
      findings,
      matchedEventCount: comparisonPool.length,
      status: statusForFindings(findings),
      suggestedPattern,
    };
  }

  const scheduleDays = new Set<DayOfWeek>(rehearsalSchedule.map((session) => session.dayOfWeek));
  const dayMismatch = buildStartDateDayMismatchFinding(
    normalizedStartDate,
    startDateDay,
    scheduleDays,
  );
  if (dayMismatch) findings.push(dayMismatch);

  const eventsByDay = groupEventsByDay(comparisonPool);
  rehearsalSchedule.forEach((session, index) => {
    findings.push(...buildSessionFindings(session, index, eventsByDay, venueNamesById));
  });

  const unlistedCalendarDays = [...eventsByDay.keys()].filter((day) => !scheduleDays.has(day));
  if (unlistedCalendarDays.length > 0) {
    findings.push({
      actionHref: VIEW_EVENTS_HREF,
      actionLabel: "View events",
      id: "unlisted-calendar-days",
      message: `Your Events calendar also has rehearsal events on ${formatList(unlistedCalendarDays.map((day) => capitalizeDay(day)))} that are not listed in your regular schedule above.`,
      severity: "info",
      title: "Extra calendar rehearsal days",
    });
  }

  return {
    findings,
    matchedEventCount: comparisonPool.length,
    status: statusForFindings(findings),
    suggestedPattern,
  };
}
