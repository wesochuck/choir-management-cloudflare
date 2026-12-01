import { datePartInTimeZone, zonedLocalDateTimeToUtc } from "@choir/domain";
import { z } from "zod";

const setListItemSchema = z.object({
  composer: z.string().max(300).optional(),
  isFeaturedNumber: z.boolean().optional(),
  performerCredits: z.array(z.object({ displayName: z.string().max(200).optional() })).optional(),
  soloSmallGroup: z.boolean().optional(),
  title: z.string().min(1).max(300),
  type: z.string().max(100).optional(),
});

interface CalendarProjectionEvent {
  readonly callTime: string;
  readonly details: string;
  readonly durationMinutes: number | null;
  readonly id: string;
  readonly location: string;
  readonly practicePlayerUrl?: string | null;
  readonly resolvedRsvp: "Pending" | "Yes";
  readonly setListApproved: boolean;
  readonly setListJson: string;
  readonly startsAt: string;
  readonly title: string;
  readonly type: "Performance" | "Rehearsal" | "Other";
  readonly venueAddress: string;
  readonly venueName: string;
}

interface CalendarProjection {
  readonly events: readonly CalendarProjectionEvent[];
  readonly generatedAt: Date;
  readonly organizationName: string;
  readonly profileName: string;
  readonly timezone: string;
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeIcsUri(value: string): string {
  return value.replaceAll(/[\r\n]/g, "");
}

function formatUtc(date: Date): string {
  return date
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(/\.\d{3}Z$/, "Z");
}

function formatZoned(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone: timezone,
    year: "numeric",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = Number(parts.find((part) => part.type === type)?.value);
    if (!Number.isInteger(value)) throw new Error(`Missing ${type} for timezone ${timezone}.`);
    return value;
  };
  const hour = read("hour");
  return `${String(read("year")).padStart(4, "0")}${String(read("month")).padStart(2, "0")}${String(read("day")).padStart(2, "0")}T${String(hour === 24 ? 0 : hour).padStart(2, "0")}${String(read("minute")).padStart(2, "0")}${String(read("second")).padStart(2, "0")}`;
}

function performerCredit(item: z.infer<typeof setListItemSchema>): string {
  const featured = item.isFeaturedNumber ?? item.soloSmallGroup === true;
  if (!featured || item.type === "intermission") return "";
  const names = (item.performerCredits ?? [])
    .map((credit) => credit.displayName?.trim() ?? "")
    .filter(Boolean);
  if (names.length === 0) return "Featured Number — Performers TBA";
  return `${names.length === 1 ? "Soloist" : "Soloists"} — ${names.join(", ")}`;
}

function parseSetList(value: string): z.infer<typeof setListItemSchema>[] {
  try {
    const parsed = z.array(setListItemSchema).safeParse(JSON.parse(value || "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function eventDescription(event: CalendarProjectionEvent): string {
  const description = [
    `Type: ${event.type}`,
    `Your Status: ${event.resolvedRsvp === "Yes" ? "Attending" : "Pending RSVP"}`,
  ];
  if (event.callTime) description.push(`Call Time: ${event.callTime}`);
  if (event.details) description.push(`\nDetails:\n${event.details}`);
  if (event.setListApproved && event.resolvedRsvp === "Yes") {
    const setList = parseSetList(event.setListJson);
    if (setList.length > 0) {
      description.push("\nSet List:");
      setList.forEach((item, index) => {
        description.push(
          `${String(index + 1)}. ${item.title}${item.composer ? ` (${item.composer})` : ""}`,
        );
        const credit = performerCredit(item);
        if (credit) description.push(`   ${credit}`);
      });
    }
  }
  return description.join("\n");
}

function eventHtmlDescription(event: CalendarProjectionEvent, practicePlayerUrl: string): string {
  const sections: string[] = [];
  const metaLines = [
    `Type: ${escapeHtml(event.type)}`,
    `Your Status: ${event.resolvedRsvp === "Yes" ? "Attending" : "Pending RSVP"}`,
  ];
  if (event.callTime) metaLines.push(`Call Time: ${escapeHtml(event.callTime)}`);
  sections.push(`<p>${metaLines.join("<br>")}</p>`);
  sections.push(`<p><a href="${escapeHtml(practicePlayerUrl)}">Open Practice Player</a></p>`);
  if (event.details) {
    sections.push(
      `<p><strong>Details:</strong><br>${escapeHtml(event.details).replaceAll(/\r?\n/g, "<br>")}</p>`,
    );
  }
  if (event.setListApproved && event.resolvedRsvp === "Yes") {
    const setList = parseSetList(event.setListJson);
    if (setList.length > 0) {
      const items = setList.map((item) => {
        const title = `${escapeHtml(item.title)}${item.composer ? ` (${escapeHtml(item.composer)})` : ""}`;
        const credit = performerCredit(item);
        return credit ? `<li>${title}<br>${escapeHtml(credit)}</li>` : `<li>${title}</li>`;
      });
      sections.push(`<p><strong>Set List:</strong></p><ol>${items.join("")}</ol>`);
    }
  }
  return `<!DOCTYPE HTML><HTML><BODY>${sections.join("")}</BODY></HTML>`;
}

export function renderCalendarIcs(input: CalendarProjection): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Choir Management Tool//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(input.organizationName)}`,
    `NAME:${escapeIcsText(input.organizationName)}`,
    `X-WR-TIMEZONE:${input.timezone}`,
    `X-WR-CALDESC:${escapeIcsText(`Personal schedule for ${input.profileName}`)}`,
    `DESCRIPTION:${escapeIcsText(`Personal schedule for ${input.profileName}`)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const event of input.events) {
    const start = new Date(event.startsAt);
    if (!Number.isFinite(start.getTime())) continue;
    const duration = event.durationMinutes ?? (event.type === "Performance" ? 150 : 120);
    const end = new Date(start.getTime() + duration * 60_000);
    const location = event.venueName
      ? `${event.venueName}${event.venueAddress ? `, ${event.venueAddress}` : ""}`
      : event.location;
    const uid = `event-${event.id}@choir-management.local`;
    if (event.callTime) {
      const callStartIso = zonedLocalDateTimeToUtc(
        `${datePartInTimeZone(start, input.timezone)}T${event.callTime}`,
        input.timezone,
      );
      const callStart = callStartIso ? new Date(callStartIso) : null;
      if (callStart && callStart < start) {
        lines.push(
          "BEGIN:VEVENT",
          `UID:call-${uid}`,
          `DTSTAMP:${formatUtc(input.generatedAt)}`,
          `DTSTART;TZID=${input.timezone}:${formatZoned(callStart, input.timezone)}`,
          `DTEND;TZID=${input.timezone}:${formatZoned(start, input.timezone)}`,
          `SUMMARY:Call Time: ${escapeIcsText(event.title)}`,
          `LOCATION:${escapeIcsText(location)}`,
          `DESCRIPTION:Arrival and warm-up for ${escapeIcsText(event.title)}.`,
          "END:VEVENT",
        );
      }
    }
    const practicePlayerUrl = event.practicePlayerUrl
      ? sanitizeIcsUri(event.practicePlayerUrl)
      : null;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${formatUtc(input.generatedAt)}`,
      `DTSTART;TZID=${input.timezone}:${formatZoned(start, input.timezone)}`,
      `DTEND;TZID=${input.timezone}:${formatZoned(end, input.timezone)}`,
      `SUMMARY:${escapeIcsText(event.title)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(eventDescription(event))}`,
      ...(practicePlayerUrl
        ? [
            `URL:${practicePlayerUrl}`,
            `X-ALT-DESC;FMTTYPE=text/html:${escapeIcsText(eventHtmlDescription(event, practicePlayerUrl))}`,
          ]
        : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}
