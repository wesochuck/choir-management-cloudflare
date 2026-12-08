import { formatClockTime12Hour } from "./calendarTime";
import {
  DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  formatCommunicationEventLocation,
  replaceBoundedPattern,
} from "./communications";
import { eventWebsiteVisibility } from "./eventWebsiteVisibility";
import { rsvpDeadlineFromDate } from "./statusAutomation";
import { ticketSalesPath } from "./ticketLinks";

export const UPCOMING_PERFORMANCES_PLACEHOLDER = "{{UPCOMING_PERFORMANCES}}";
export const UPCOMING_PERFORMANCES_EMPTY_FALLBACK = "No upcoming performances scheduled.";

const upcomingPerformancesPlaceholderPattern = /\{\{UPCOMING_PERFORMANCES\}\}/i;
const upcomingPerformancesReplacementPattern = /\{\{UPCOMING_PERFORMANCES\}\}/gi;

export interface UpcomingPerformanceSetListItem {
  readonly title?: string | null | undefined;
  readonly type?: string | null | undefined;
}

export interface UpcomingPerformanceListItem {
  readonly callTime?: string | undefined;
  readonly details?: string | undefined;
  readonly doorsOpenTime?: string | undefined;
  readonly hasPracticeTracks?: boolean | undefined;
  readonly id: string;
  readonly isArchived?: boolean | undefined;
  readonly isCanceled?: boolean | undefined;
  readonly isTicketingEnabled: boolean;
  readonly location: string;
  readonly publicDetails?: string | undefined;
  readonly publishOnWebsite: boolean;
  readonly rsvpDeadlineDate?: string | null | undefined;
  readonly setList?: readonly UpcomingPerformanceSetListItem[] | undefined;
  readonly setListApproved?: boolean | undefined;
  readonly startsAt: string;
  readonly ticketSlug?: string | null | undefined;
  readonly title: string;
  readonly type: "Performance" | "Rehearsal" | "Other";
  readonly venueAddress?: string | undefined;
  readonly venueName?: string | undefined;
}

export function usesUpcomingPerformancesPlaceholder(text: string): boolean {
  return upcomingPerformancesPlaceholderPattern.test(text);
}

export function replaceUpcomingPerformancesPlaceholder(
  content: string,
  replacement: string,
  maxLength = DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
): string {
  return replaceBoundedPattern(content, upcomingPerformancesReplacementPattern, () => replacement, {
    field: "body",
    limit: maxLength,
  });
}

/**
 * Only Messages targeted strictly to Members may include internal/unpublished
 * Performances. Any audience that includes external recipients (Contacts,
 * Ticket Buyers, Donors) or an empty/unknown audience is restricted to
 * Performances published on the public website or ticketing pages.
 */
export function shouldIncludeUnpublishedUpcomingPerformances(
  targetAudiences: readonly string[],
): boolean {
  return targetAudiences.length === 1 && targetAudiences[0] === "Members";
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\t ]*[\r\n]+[\t ]*/g, " ").trim();
}

function sanitizeMultilineListValue(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) return "";
  const collapsed = normalized.replace(/\n{3,}/g, "\n\n");
  const lines = collapsed.split("\n").map((line) => line.trim());
  return lines
    .map((line, index) => {
      if (index === 0) return line;
      return line.length > 0 ? `  ${line}` : "";
    })
    .join("\n");
}

const RSVP_DEADLINE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function formatUpcomingRsvpDeadline(
  deadlineDate: string | null | undefined,
  timezone: string,
  nowMs: number | undefined,
): string {
  const trimmed = deadlineDate?.trim() ?? "";
  if (!RSVP_DEADLINE_DATE_PATTERN.test(trimmed)) return "";
  const parsed = new Date(`${trimmed}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(parsed);
  if (nowMs !== undefined) {
    const deadline = rsvpDeadlineFromDate(trimmed, timezone);
    const deadlineMs = deadline ? Date.parse(deadline.deadlineAt) : Number.NaN;
    if (Number.isFinite(deadlineMs) && nowMs > deadlineMs) {
      return `${formatted} (closed)`;
    }
  }
  return formatted;
}

function buildTicketLink(
  event: UpcomingPerformanceListItem,
  canonicalOrigin: string | null | undefined,
  allowRelativeLinks: boolean,
): string | null {
  if (!event.isTicketingEnabled) return null;
  const path = ticketSalesPath({ id: event.id, ticketSlug: event.ticketSlug });
  const trimmedOrigin = canonicalOrigin?.trim();
  if (trimmedOrigin) {
    try {
      const parsed = new URL(trimmedOrigin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return new URL(path, parsed.origin).toString();
      }
    } catch {
      return null;
    }
    return null;
  }
  return allowRelativeLinks ? path : null;
}

export function filterUpcomingPerformances<T extends UpcomingPerformanceListItem>(
  events: readonly T[],
  options: {
    readonly includeUnpublished: boolean;
    readonly nowMs: number;
  },
): T[] {
  return events
    .filter((event) => {
      if (event.type !== "Performance") return false;
      if (event.isArchived || event.isCanceled) return false;
      const startsAtMs = Date.parse(event.startsAt);
      if (!Number.isFinite(startsAtMs) || startsAtMs < options.nowMs) return false;
      return options.includeUnpublished || eventWebsiteVisibility(event);
    })
    .sort((left, right) => {
      const leftStart = Date.parse(left.startsAt);
      const rightStart = Date.parse(right.startsAt);
      if (leftStart < rightStart) return -1;
      if (leftStart > rightStart) return 1;
      return compareText(left.title, right.title) || compareText(left.id, right.id);
    });
}

function formatInlineSetList(event: UpcomingPerformanceListItem): string {
  if (event.setListApproved !== true) return "";
  let songNumber = 0;
  const parts: string[] = [];
  for (const item of event.setList ?? []) {
    const title = typeof item.title === "string" ? sanitizeSingleLine(item.title) : "";
    if (!title) continue;
    if (item.type === "intermission") {
      parts.push(`*${title}*`);
    } else {
      songNumber += 1;
      parts.push(`${String(songNumber)}. ${title}`);
    }
  }
  return parts.join("; ");
}

function buildPracticeLink(
  event: UpcomingPerformanceListItem,
  options: {
    readonly allowRelativeLinks: boolean;
    readonly practiceLinkNoLoginNotice: boolean;
    readonly practiceLinksByEventId: ReadonlyMap<string, string> | undefined;
  },
): string {
  if (event.hasPracticeTracks !== true) return "";
  const explicitUrl = options.practiceLinksByEventId?.get(event.id)?.trim();
  if (explicitUrl) {
    const suffix = options.practiceLinkNoLoginNotice ? " (No login required.)" : "";
    return `[Open practice player](${explicitUrl})${suffix}`;
  }
  if (options.allowRelativeLinks) {
    return `[Open practice player](/practice?eventId=${encodeURIComponent(event.id)})`;
  }
  return "";
}

function formatUpcomingPerformanceEntry(
  event: UpcomingPerformanceListItem,
  options: {
    readonly allowRelativeLinks: boolean;
    readonly canonicalOrigin: string | null | undefined;
    readonly dateTimeFormatter: Intl.DateTimeFormat;
    readonly includeInternalNotes: boolean;
    readonly nowMs: number | undefined;
    readonly practiceLinkNoLoginNotice: boolean;
    readonly practiceLinksByEventId: ReadonlyMap<string, string> | undefined;
    readonly timezone: string;
  },
): string {
  const title = sanitizeSingleLine(event.title) || "Upcoming Performance";
  const location = formatCommunicationEventLocation(
    {
      location: event.location,
      venueAddress: event.venueAddress,
      venueName: event.venueName,
    },
    { includeMapLink: true },
  );
  const ticketUrl = buildTicketLink(event, options.canonicalOrigin, options.allowRelativeLinks);
  const practiceLink = options.includeInternalNotes ? buildPracticeLink(event, options) : "";
  const inlineSetList = options.includeInternalNotes ? formatInlineSetList(event) : "";
  const fields: readonly (readonly [string, string])[] = [
    ["Date and time", options.dateTimeFormatter.format(new Date(event.startsAt))],
    ["Call time", options.includeInternalNotes ? formatClockTime12Hour(event.callTime ?? "") : ""],
    ["Doors open", formatClockTime12Hour(event.doorsOpenTime ?? "")],
    ["Location", location],
    [
      "RSVP deadline",
      options.includeInternalNotes
        ? formatUpcomingRsvpDeadline(event.rsvpDeadlineDate, options.timezone, options.nowMs)
        : "",
    ],
    ["Tickets", ticketUrl ? `[Buy tickets](${ticketUrl})` : ""],
    ["Practice player", practiceLink],
    ["Set list", inlineSetList],
    ["Notes", options.includeInternalNotes ? sanitizeMultilineListValue(event.details ?? "") : ""],
    ["Details", options.includeInternalNotes ? "" : sanitizeSingleLine(event.publicDetails ?? "")],
  ];

  const lines = [`### ${title}`];
  for (const [label, value] of fields) {
    if (value.length > 0) lines.push(`- **${label}:** ${value}`);
  }
  return lines.join("\n");
}

export function formatUpcomingPerformancesList(
  performances: readonly UpcomingPerformanceListItem[],
  options: {
    readonly allowRelativeLinks?: boolean | undefined;
    readonly canonicalOrigin?: string | null | undefined;
    readonly emptyFallback?: string | undefined;
    readonly includeInternalNotes?: boolean | undefined;
    readonly nowMs?: number | undefined;
    readonly practiceLinkNoLoginNotice?: boolean | undefined;
    readonly practiceLinksByEventId?: ReadonlyMap<string, string> | undefined;
    readonly timezone: string;
  },
): string {
  if (performances.length === 0) {
    return options.emptyFallback ?? UPCOMING_PERFORMANCES_EMPTY_FALLBACK;
  }

  const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: options.timezone,
  });
  const entryOptions = {
    allowRelativeLinks: options.allowRelativeLinks ?? false,
    canonicalOrigin: options.canonicalOrigin,
    dateTimeFormatter,
    includeInternalNotes: options.includeInternalNotes ?? false,
    nowMs: options.nowMs,
    practiceLinkNoLoginNotice: options.practiceLinkNoLoginNotice ?? false,
    practiceLinksByEventId: options.practiceLinksByEventId,
    timezone: options.timezone,
  };

  return performances
    .map((event) => formatUpcomingPerformanceEntry(event, entryOptions))
    .join("\n\n");
}
