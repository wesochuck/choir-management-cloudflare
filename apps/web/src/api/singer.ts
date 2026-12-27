import {
  calendarFeedUrlsResponseSchema,
  memberSeriesRsvpResponseSchema,
  singerSeatingResponseSchema,
  organizationRsvpSchema,
  singerEventsResponseSchema,
  type CalendarFeedUrlsResponse,
  type MemberSeriesRsvpRequest,
  type MemberSeriesRsvpResponse,
  type SingerSeatingResponse,
  type OrganizationRsvp,
  type SingerEventsResponse,
} from "@choir/contracts";

import { request } from "./client";

export async function getCalendarFeedUrls(signal?: AbortSignal): Promise<CalendarFeedUrlsResponse> {
  const response = await request("/api/singer/calendar-feed-url", { signal: signal ?? null });
  return calendarFeedUrlsResponseSchema.parse(await response.json());
}

export async function resetCalendarFeedUrls(): Promise<CalendarFeedUrlsResponse> {
  const response = await request("/api/singer/calendar-feed-url/reset", {
    body: JSON.stringify({}),
    method: "POST",
  });
  return calendarFeedUrlsResponseSchema.parse(await response.json());
}

export async function getMyEventSeating(
  eventId: string,
  signal?: AbortSignal,
): Promise<SingerSeatingResponse> {
  const response = await request(`/api/singer/events/${encodeURIComponent(eventId)}/seating`, {
    signal: signal ?? null,
  });
  return singerSeatingResponseSchema.parse(await response.json());
}

export async function getMySchedule(
  signal?: AbortSignal,
  includePast = false,
  includePublishedSetList = false,
): Promise<SingerEventsResponse> {
  const params = new URLSearchParams();
  if (includePast) params.set("includePast", "true");
  if (includePublishedSetList) params.set("includePublishedSetList", "true");
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await request(`/api/singer/events${query}`, { signal: signal ?? null });
  return singerEventsResponseSchema.parse(await response.json());
}

export async function setMyEventRsvp(
  eventId: string,
  rsvp: "No" | "Pending" | "Yes",
  rsvpNote = "",
  emergencyCancel = false,
): Promise<OrganizationRsvp> {
  const response = await request(`/api/singer/events/${encodeURIComponent(eventId)}/rsvp`, {
    body: JSON.stringify({
      rsvp,
      rsvpNote,
      ...(emergencyCancel ? { emergencyCancel: true } : {}),
    }),
    method: "PUT",
  });
  return organizationRsvpSchema.parse(await response.json());
}

export async function setMySeriesRsvp(
  seriesId: string,
  updates: MemberSeriesRsvpRequest["updates"],
): Promise<MemberSeriesRsvpResponse> {
  const response = await request(`/api/singer/events/series/${encodeURIComponent(seriesId)}/rsvp`, {
    body: JSON.stringify({ updates }),
    method: "POST",
  });
  return memberSeriesRsvpResponseSchema.parse(await response.json());
}
