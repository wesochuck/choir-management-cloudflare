import type {
  AuditionStatus,
  OrganizationAudition,
  OrganizationAuditionCreateRequest,
  OrganizationAuditionSettings,
  OrganizationVenue,
} from "@choir/contracts";
import { utcToZonedLocalDateTime, zonedLocalDateTimeToUtc } from "@choir/domain";

export const STATUS_LABELS: Record<AuditionStatus, string> = {
  cancelled: "Cancelled",
  completed: "Completed",
  contacted: "Contacted",
  no_show: "No Show",
  pending: "Pending Review",
  scheduled: "Scheduled",
};

export const STATUS_OPTIONS: readonly { readonly label: string; readonly value: AuditionStatus }[] =
  [
    { label: "Pending Review", value: "pending" },
    { label: "Contacted", value: "contacted" },
    { label: "Scheduled", value: "scheduled" },
    { label: "Completed", value: "completed" },
    { label: "Cancelled", value: "cancelled" },
    { label: "No Show", value: "no_show" },
  ];

export const fallbackSettings: OrganizationAuditionSettings = {
  adminNotifyEnabled: false,
  adminNotifyUsers: [],
  confirmationMessage: "Thank you for your interest. We will be in touch soon.",
  defaultPerformanceId: null,
  enabled: true,
  migrationReviews: [],
  mode: "audition",
  placementOptionSource: "sections",
  rehearsalNotes: "",
  rehearsalSchedule: [],
  slots: [],
  startDate: null,
  venueId: null,
};

export const emptyCreate: OrganizationAuditionCreateRequest = {
  availabilityNotes: "",
  email: "",
  experience: "",
  name: "",
  performanceId: null,
  phone: "",
  requestedSlots: [],
  scheduledTimeSlot: null,
  status: "pending",
  voicePart: "",
};

export function formatDate(value: string | null | undefined, timezone?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (!timezone) return date.toLocaleString();
  try {
    return date.toLocaleString(undefined, { timeZone: timezone });
  } catch {
    return date.toLocaleString();
  }
}

export function requestedScheduleValue(
  scheduleTime: string,
  requestedSlots: readonly string[] | undefined,
  timezone: string,
): string {
  return requestedSlots?.some((slot) => utcToZonedLocalDateTime(slot, timezone) === scheduleTime)
    ? scheduleTime
    : "";
}

export function requestedSlotState(
  requestedSlots: readonly string[] | undefined,
  now = Date.now(),
): { readonly passedCount: number; readonly remainingCount: number } {
  const slots = requestedSlots ?? [];
  const passedCount = slots.filter((slot) => {
    const timestamp = Date.parse(slot);
    return !Number.isNaN(timestamp) && timestamp <= now;
  }).length;
  return { passedCount, remainingCount: slots.length - passedCount };
}

export function localScheduleInputValue(
  value: string | null | undefined,
  timezone: string,
): string {
  return value ? (utcToZonedLocalDateTime(value, timezone) ?? "") : "";
}

function normalizedDateInputValue(value: string): string | null {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (isoMatch) return value.trim();
  const localizedMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value.trim());
  if (!localizedMatch) return null;
  const month = localizedMatch[1];
  const day = localizedMatch[2];
  const year = localizedMatch[3];
  if (month === undefined || day === undefined || year === undefined) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function normalizedTimeInputValue(value: string): string | null {
  const match = /(?:^|T)(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(AM|PM)?$/i.exec(value.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "AM" && hour === 12) hour = 0;
    if (meridiem === "PM" && hour < 12) hour += 12;
  } else if (hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function dateInputStateValue(input: HTMLInputElement): string {
  const normalized = normalizedDateInputValue(input.value);
  if (normalized) return normalized;
  const date = input.valueAsDate;
  if (date) {
    return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  return "";
}

export function timeInputStateValue(input: HTMLInputElement): string {
  const normalized = normalizedTimeInputValue(input.value);
  if (normalized) return normalized;
  const date = input.valueAsDate;
  if (date) {
    return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
  }
  return "";
}

export function slotUtcValue(date: string, time: string, timezone: string): string | null {
  const normalizedDate = normalizedDateInputValue(date);
  const normalizedTime = normalizedTimeInputValue(time);
  if (!normalizedDate || !normalizedTime) return null;
  return zonedLocalDateTimeToUtc(`${normalizedDate}T${normalizedTime}`, timezone);
}

function formatTime12h(timeStr: string): string {
  if (!timeStr) return "";
  const [hoursStr, minutesStr] = timeStr.split(":");
  const hours = parseInt(hoursStr ?? "0", 10);
  const minutes = parseInt(minutesStr ?? "0", 10);
  if (Number.isNaN(hours)) return timeStr;
  const period = hours >= 12 ? "PM" : "AM";
  const formattedHours = String(hours % 12 === 0 ? 12 : hours % 12);
  const formattedMinutes = minutes < 10 ? `0${String(minutes)}` : String(minutes);
  return `${formattedHours}:${formattedMinutes} ${period}`;
}

export function buildDefaultInquiryMessage(
  audition: OrganizationAudition,
  settings: OrganizationAuditionSettings,
  venues: readonly OrganizationVenue[],
): { readonly contentMarkdown: string; readonly subject: string } {
  const firstName = audition.name.trim().split(/\s+/)[0] ?? audition.name.trim();
  if (settings.mode === "open_inquiry") {
    const venueById = new Map(venues.map((venue) => [venue.id, venue]));
    const scheduleLines = settings.rehearsalSchedule.map((session) => {
      const day = session.dayOfWeek.charAt(0).toUpperCase() + session.dayOfWeek.slice(1);
      const venue = session.venueId ? venueById.get(session.venueId) : undefined;
      const location = venue
        ? [venue.name, venue.address].filter((part) => part.trim().length > 0).join(", ")
        : session.locationName.trim();
      const timeRange = `${formatTime12h(session.startTime)}–${formatTime12h(session.endTime)}`;
      return location ? `- **${day}s**, ${timeRange} (${location})` : `- **${day}s**, ${timeRange}`;
    });
    const parts = [
      `Hi ${firstName},`,
      "",
      "Thanks for reaching out about singing with us! We would love to welcome you to a rehearsal.",
    ];
    if (scheduleLines.length > 0) {
      parts.push("", "### Regular rehearsals", ...scheduleLines);
    }
    if (settings.rehearsalNotes.trim()) {
      parts.push("", settings.rehearsalNotes.trim());
    }
    parts.push("", "Please reply to this email if you have any questions or plan to stop by.");
    return {
      contentMarkdown: parts.join("\n"),
      subject: "Welcome! Rehearsal details for singing with us",
    };
  }
  return {
    contentMarkdown: [
      `Hi ${firstName},`,
      "",
      "Thanks for submitting your audition inquiry! We wanted to follow up about next steps.",
      "",
      "Please reply to this email with any questions or let us know what times work best for you.",
    ].join("\n"),
    subject: "Following up on your audition inquiry",
  };
}
