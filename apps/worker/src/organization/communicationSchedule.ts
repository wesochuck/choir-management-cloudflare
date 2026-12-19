import {
  addCalendarDays,
  datePartInTimeZone,
  rsvpDeadlineFromDate,
  zonedLocalDateTimeToUtc,
} from "@choir/domain";
import type { OrganizationRosterConfiguration } from "@choir/contracts";

export const EVENT_REMINDER_LEAD_MS = 48 * 60 * 60 * 1000;
export const TICKET_REMINDER_LEAD_HOURS = 36;
export const TICKET_REMINDER_LEAD_MS = TICKET_REMINDER_LEAD_HOURS * 60 * 60 * 1000;
export const TICKET_REMINDER_LEAD_SQL_MODIFIER = `-${String(TICKET_REMINDER_LEAD_HOURS)} hours`;
export const ATTENDANCE_REPORT_LOOKBACK_MS = 48 * 60 * 60 * 1000;
export const TICKET_CLOSEOUT_DELAY_MS = 12 * 60 * 60 * 1000;
export const TICKET_CLOSEOUT_LOOKBACK_MS = 48 * 60 * 60 * 1000;
export const TICKET_WILL_CALL_LEAD_MS = 24 * 60 * 60 * 1000;
export const DONOR_LIST_LEAD_MS = 7 * 24 * 60 * 60 * 1000;
export const COMMUNICATION_PREVIEW_DAYS = 90;

export function eventReminderDueAt(startsAt: string): number {
  return Date.parse(startsAt) - EVENT_REMINDER_LEAD_MS;
}

export function ticketReminderDueAt(startsAt: string): number {
  return Date.parse(startsAt) - TICKET_REMINDER_LEAD_MS;
}

/**
 * Only purchases completed before the 36-hour reminder window opens receive an
 * automated reminder; buyers checking out inside that window rely on their
 * immediate confirmation email instead of receiving a staggered reminder.
 */
export function isTicketPurchaseEligibleForReminder(
  purchasedAt: string,
  eventStartsAt: string,
): boolean {
  const purchasedAtMs = Date.parse(purchasedAt);
  const dueAtMs = ticketReminderDueAt(eventStartsAt);
  return Number.isFinite(purchasedAtMs) && Number.isFinite(dueAtMs) && purchasedAtMs <= dueAtMs;
}

export function attendanceReportDueAt(startsAt: string, timezone: string): number {
  const startDate = new Date(startsAt);
  if (!Number.isFinite(startDate.getTime())) return Number.NaN;
  const eventDatePart = datePartInTimeZone(startDate, timezone);
  const nextDatePart = addCalendarDays(eventDatePart, 1);
  const dueUtcIso = zonedLocalDateTimeToUtc(`${nextDatePart}T01:00`, timezone);
  return dueUtcIso ? Date.parse(dueUtcIso) : Number.NaN;
}

export function ticketCloseoutDueAt(startsAt: string): number {
  return Date.parse(startsAt) + TICKET_CLOSEOUT_DELAY_MS;
}

export function ticketWillCallDueAt(startsAt: string): number {
  return Date.parse(startsAt) - TICKET_WILL_CALL_LEAD_MS;
}

export function donorListDueAt(startsAt: string): number {
  return Date.parse(startsAt) - DONOR_LIST_LEAD_MS;
}

export function rsvpFollowUpSchedule(
  event: {
    readonly exemptFromRsvpProcessing?: boolean | number;
    readonly rsvpFollowUpMode: "disabled" | "enabled" | "inherit";
    readonly rsvpFollowUpLeadHours: number | null;
    readonly rsvpDeadlineDate: string | null;
    readonly startsAt?: string;
    readonly type?: string;
  },
  configuration: OrganizationRosterConfiguration,
  timezone: string,
): { readonly deadlineAt: number; readonly dueAt: number } | null {
  if (
    !configuration.rsvpExpiryEnabled ||
    event.rsvpFollowUpMode === "disabled" ||
    event.exemptFromRsvpProcessing === true ||
    event.exemptFromRsvpProcessing === 1
  ) {
    return null;
  }
  const enabled =
    event.rsvpFollowUpMode === "enabled"
      ? event.rsvpFollowUpLeadHours !== null
      : configuration.rsvpFollowUpEnabled;
  const leadHours =
    event.rsvpFollowUpMode === "enabled"
      ? event.rsvpFollowUpLeadHours
      : configuration.rsvpFollowUpLeadHours;
  if (!enabled || leadHours === null) return null;
  if (event.type === "Other" && event.startsAt) {
    const deadlineAt = Date.parse(event.startsAt);
    if (!Number.isFinite(deadlineAt)) return null;
    return { deadlineAt, dueAt: deadlineAt - leadHours * 60 * 60 * 1000 };
  }
  const deadline = rsvpDeadlineFromDate(event.rsvpDeadlineDate ?? "", timezone);
  if (!deadline) return null;
  const deadlineAt = Date.parse(deadline.deadlineAt);
  return { deadlineAt, dueAt: deadlineAt - leadHours * 60 * 60 * 1000 };
}
