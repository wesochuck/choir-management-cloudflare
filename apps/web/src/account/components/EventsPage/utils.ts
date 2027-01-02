import type { OrganizationEvent, OrganizationEventRequest } from "@choir/contracts";
import {
  formatTimezoneName,
  utcToZonedLocalDateTime,
  zonedLocalDateTimeToUtc,
} from "@choir/domain";
import type { EventsState } from "./types";

export const emptyEvent: OrganizationEventRequest = {
  advancePriceCents: 0,
  callTime: "",
  dayOfPriceCents: 0,
  details: "",
  doorsOpenTime: "",
  durationMinutes: null,
  exemptFromDonationsProcessing: false,
  exemptFromRsvpProcessing: false,
  isTicketingEnabled: false,
  location: "",
  otherEventAudience: { type: "everyone" },
  otherEventRsvpMode: "off",
  otherEventStaffingGoal: null,
  parentPerformanceId: null,
  publicDetails: "",
  publicGraphicFileId: null,
  publishOnWebsite: false,
  rsvpDeadlineDate: null,
  rsvpFollowUpLeadHours: null,
  rsvpFollowUpMode: "inherit",
  setList: [],
  setListApproved: false,
  setListDefaultTransitionSeconds: 0,
  startsAt: new Date(0).toISOString(),
  ticketSalesOpenAt: null,
  ticketCapacity: null,
  title: "",
  type: "Rehearsal",
  venueId: null,
};

export const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export function readRsvpFollowUpMode(value: string): OrganizationEventRequest["rsvpFollowUpMode"] {
  if (value === "enabled" || value === "disabled") return value;
  return "inherit";
}

export function eventRequestFrom(event: OrganizationEvent): OrganizationEventRequest {
  return {
    advancePriceCents: event.advancePriceCents,
    callTime: event.callTime,
    dayOfPriceCents: event.dayOfPriceCents,
    details: event.details,
    doorsOpenTime: event.doorsOpenTime,
    durationMinutes: event.durationMinutes,
    exemptFromDonationsProcessing: event.exemptFromDonationsProcessing,
    exemptFromRsvpProcessing: event.exemptFromRsvpProcessing,
    isTicketingEnabled: event.isTicketingEnabled,
    location: event.location,
    otherEventAudience: event.otherEventAudience,
    otherEventRsvpMode: event.otherEventRsvpMode,
    otherEventStaffingGoal: event.otherEventStaffingGoal,
    linkedSeriesId: event.type === "Rehearsal" ? (event.linkedSeriesId ?? null) : null,
    parentPerformanceId: event.type === "Rehearsal" ? event.parentPerformanceId : null,
    publicDetails: event.publicDetails,
    publicGraphicFileId: event.publicGraphicFileId,
    publishOnWebsite: event.publishOnWebsite,
    rsvpFollowUpLeadHours: event.rsvpFollowUpLeadHours,
    rsvpDeadlineDate: event.rsvpDeadlineDate,
    rsvpFollowUpMode: event.rsvpFollowUpMode,
    setList: event.setList,
    setListApproved: event.setListApproved,
    setListDefaultTransitionSeconds: event.setListDefaultTransitionSeconds,
    startsAt: event.startsAt,
    ticketSalesOpenAt: event.ticketSalesOpenAt ?? null,
    ticketCapacity: event.ticketCapacity,
    title: event.title,
    type: event.type,
    venueId: event.venueId,
  };
}

export function displayEventDate(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

export function displayEventDateBadge(
  value: string,
  timezone: string,
): { readonly day: string; readonly month: string } {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
  }).formatToParts(date);
  const month = (parts.find((part) => part.type === "month")?.value ?? "").toLocaleUpperCase();
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return { day, month };
}

export function displayEventMobileDateTime(value: string, timezone: string): string {
  const date = new Date(value);
  const dayPart = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    weekday: "short",
  }).format(date);
  const timePart = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(date);
  return `${dayPart} · ${timePart}`;
}

export function displayRsvpDeadline(event: OrganizationEvent, timezone: string): string | null {
  if (!event.rsvpDeadlineAt || !event.rsvpDeadlineDate) return null;
  return displayRsvpDeadlineAt(event.rsvpDeadlineAt, event.rsvpDeadlinePassed, timezone);
}

export function displayRsvpDeadlineAt(value: string, passed: boolean, timezone: string): string {
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: timezone,
  }).format(new Date(value));
  return passed ? `RSVP deadline passed · ${date}` : `RSVP by ${date}`;
}

export function optionalInteger(value: string): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function currencyDraftFromCents(cents: number): string {
  return (Math.max(0, cents) / 100).toFixed(2);
}

export function currencyCentsFromDraft(value: string): number {
  const normalized = value.trim().replace(/^\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d*)?$/.test(normalized)) return 0;
  const parsed = Number(normalized.replaceAll(",", ""));
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : 0;
}

export function eventDialogDescription(state: EventsState): string {
  return state.status === "ready"
    ? `Times are entered in ${formatTimezoneName(state.timezone)}.`
    : "Create or update an Organization event.";
}

export function eventDialogTitle(editingId: string | null, title: string): string {
  if (editingId) return "Edit event";
  return title.endsWith(" copy") ? "Clone event" : "Create event";
}

export function shouldShowPageError(
  error: string | null,
  dialogOpen: boolean,
  archiveCandidate: OrganizationEvent | null,
  cancelCandidate: OrganizationEvent | null,
): boolean {
  return error !== null && !dialogOpen && archiveCandidate === null && cancelCandidate === null;
}

export function eventSaveLabel(busy: boolean, editingId: string | null): string {
  if (busy) return "Saving…";
  return editingId ? "Save event" : "Create event";
}

export const MAX_BULK_REHEARSALS = 52;

export type BulkRehearsalMode = "count" | "start-date";

function parseLocalDateMidday(dateString: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return null;
  const date = new Date(`${dateString}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10) === dateString ? date : null;
}

export function localDayOfWeek(dateString: string): number | null {
  const date = parseLocalDateMidday(dateString);
  return date ? date.getUTCDay() : null;
}

export function rehearsalDatesBeforePerformance(
  performance: OrganizationEvent,
  count: number,
  dayOfWeek: number,
  time: string,
  timezone: string,
): readonly string[] | null {
  const localPerformanceStart = utcToZonedLocalDateTime(performance.startsAt, timezone);
  if (!localPerformanceStart) return null;
  const performanceDate = localPerformanceStart.slice(0, 10);
  const cursor = parseLocalDateMidday(performanceDate);
  if (!cursor) return null;
  while (cursor.getUTCDay() !== dayOfWeek) cursor.setUTCDate(cursor.getUTCDate() - 1);
  if (cursor.getTime() >= new Date(`${performanceDate}T00:00:00Z`).getTime()) {
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  const dates: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const date = cursor.toISOString().slice(0, 10);
    const startsAt = zonedLocalDateTimeToUtc(`${date}T${time}`, timezone);
    if (!startsAt) return null;
    dates.push(startsAt);
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  return dates.reverse();
}

export function rehearsalDatesFromStartDate(
  performance: OrganizationEvent,
  startDate: string,
  dayOfWeek: number,
  time: string,
  timezone: string,
):
  | { readonly dates: readonly string[]; readonly status: "ok"; readonly shiftedFromStart: boolean }
  | { readonly status: "invalid-date" | "not-before-performance" | "too-many" } {
  const localPerformanceStart = utcToZonedLocalDateTime(performance.startsAt, timezone);
  if (!localPerformanceStart) return { status: "invalid-date" };
  const performanceDate = localPerformanceStart.slice(0, 10);
  const performanceMidday = parseLocalDateMidday(performanceDate);
  const cursor = parseLocalDateMidday(startDate);
  if (!performanceMidday || !cursor) return { status: "invalid-date" };
  if (cursor.getTime() >= performanceMidday.getTime()) {
    return { status: "not-before-performance" };
  }
  const shiftedFromStart = cursor.getUTCDay() !== dayOfWeek;
  while (cursor.getUTCDay() !== dayOfWeek) cursor.setUTCDate(cursor.getUTCDate() + 1);
  if (cursor.getTime() >= performanceMidday.getTime()) {
    return { status: "not-before-performance" };
  }
  const dates: string[] = [];
  while (cursor.getTime() < performanceMidday.getTime()) {
    if (dates.length >= MAX_BULK_REHEARSALS) {
      return { status: "too-many" };
    }
    const date = cursor.toISOString().slice(0, 10);
    const startsAt = zonedLocalDateTimeToUtc(`${date}T${time}`, timezone);
    if (!startsAt) return { status: "invalid-date" };
    dates.push(startsAt);
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return dates.length > 0
    ? { dates, shiftedFromStart, status: "ok" }
    : { status: "not-before-performance" };
}

export function formatBulkRehearsalDate(isoString: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    weekday: "short",
    year: "numeric",
  }).format(new Date(isoString));
}

export function formatBulkRehearsalDateInput(isoString: string, timezone: string): string {
  const local = utcToZonedLocalDateTime(isoString, timezone);
  return local ? local.slice(0, 10) : "";
}

export type BulkRehearsalPreview =
  | { readonly status: "incomplete"; readonly message: string }
  | { readonly status: "invalid"; readonly message: string }
  | {
      readonly count: number;
      readonly dates: readonly string[];
      readonly firstDate: string;
      readonly lastDate: string;
      readonly shiftedFromStart: boolean;
      readonly status: "ready";
    };

function readyPreviewFromDates(
  dates: readonly string[] | null,
  shiftedFromStart: boolean,
  fallbackError: string,
): BulkRehearsalPreview {
  const firstDate = dates?.[0];
  const lastDate = dates && dates.length > 0 ? dates[dates.length - 1] : undefined;
  if (!dates || !firstDate || !lastDate) {
    return { message: fallbackError, status: "invalid" };
  }
  return {
    count: dates.length,
    dates,
    firstDate,
    lastDate,
    shiftedFromStart,
    status: "ready",
  };
}

function previewFromCount(
  performance: OrganizationEvent,
  count: string,
  parsedDay: number,
  rehearsalTime: string,
  timezone: string,
): BulkRehearsalPreview {
  const parsedCount = Number.parseInt(count, 10);
  if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > MAX_BULK_REHEARSALS) {
    return {
      message: `Enter a count between 1 and ${String(MAX_BULK_REHEARSALS)}.`,
      status: "invalid",
    };
  }
  return readyPreviewFromDates(
    rehearsalDatesBeforePerformance(performance, parsedCount, parsedDay, rehearsalTime, timezone),
    false,
    "Rehearsal dates could not be calculated in the Organization timezone.",
  );
}

function previewFromStartDate(
  performance: OrganizationEvent,
  startDate: string,
  parsedDay: number,
  rehearsalTime: string,
  timezone: string,
): BulkRehearsalPreview {
  if (!startDate) {
    return { message: "Choose a start date to preview dates.", status: "incomplete" };
  }
  const result = rehearsalDatesFromStartDate(
    performance,
    startDate,
    parsedDay,
    rehearsalTime,
    timezone,
  );
  if (result.status === "ok") {
    return readyPreviewFromDates(
      result.dates,
      result.shiftedFromStart,
      "Enter a valid start date.",
    );
  }
  if (result.status === "invalid-date") {
    return { message: "Enter a valid start date.", status: "invalid" };
  }
  if (result.status === "not-before-performance") {
    return {
      message: `No ${DAYS_OF_WEEK[parsedDay] ?? "matching"} rehearsals fall between that start date and the performance.`,
      status: "invalid",
    };
  }
  return {
    message: `That start date creates more than ${String(MAX_BULK_REHEARSALS)} rehearsals. Choose a later start date.`,
    status: "invalid",
  };
}

export function computeBulkRehearsalPreview({
  count,
  dayOfWeek,
  mode,
  performance,
  rehearsalTime,
  startDate,
  timezone,
}: {
  readonly count: string;
  readonly dayOfWeek: string;
  readonly mode: BulkRehearsalMode;
  readonly performance: OrganizationEvent | undefined;
  readonly rehearsalTime: string;
  readonly startDate: string;
  readonly timezone: string | undefined;
}): BulkRehearsalPreview {
  if (!performance || !timezone) {
    return { message: "Select a target performance to preview dates.", status: "incomplete" };
  }
  const parsedDay = Number.parseInt(dayOfWeek, 10);
  if (!Number.isInteger(parsedDay) || parsedDay < 0 || parsedDay > 6) {
    return { message: "Choose a day of the week to preview dates.", status: "incomplete" };
  }
  if (!/^\d{2}:\d{2}$/.test(rehearsalTime)) {
    return { message: "Enter a valid rehearsal time to preview dates.", status: "incomplete" };
  }
  return mode === "count"
    ? previewFromCount(performance, count, parsedDay, rehearsalTime, timezone)
    : previewFromStartDate(performance, startDate, parsedDay, rehearsalTime, timezone);
}

function matchesRoutePrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}?`) || path.startsWith(`${prefix}/`);
}

export function isTicketingReturnTo(returnTo: string): boolean {
  return (
    matchesRoutePrefix(returnTo, "/admin/tickets") ||
    matchesRoutePrefix(returnTo, "/admin/ticketing")
  );
}

export function isRsvpReturnTo(returnTo: string): boolean {
  return matchesRoutePrefix(returnTo, "/admin/rsvp");
}

export function isAuditionsReturnTo(returnTo: string): boolean {
  return matchesRoutePrefix(returnTo, "/admin/auditions");
}

export function eventReturnLinkLabel(returnTo: string): string {
  if (matchesRoutePrefix(returnTo, "/admin/setlists")) return "← Back to set lists";
  if (matchesRoutePrefix(returnTo, "/admin/seating")) return "← Back to seating";
  if (isTicketingReturnTo(returnTo)) return "← Back to Ticketing";
  if (isRsvpReturnTo(returnTo)) return "← Back to RSVPs";
  if (isAuditionsReturnTo(returnTo)) return "← Back to Auditions";
  return "← Back";
}

export function eventEditorReturnButtonLabel(returnTo: string | null | undefined): string | null {
  if (!returnTo) return null;
  if (isTicketingReturnTo(returnTo)) return "Back to Ticketing";
  if (isRsvpReturnTo(returnTo)) return "Back to RSVPs";
  if (isAuditionsReturnTo(returnTo)) return "Back to Auditions";
  return null;
}
