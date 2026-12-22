import { describe, expect, it } from "vitest";
import type { OrganizationEvent, OrganizationVenue, RehearsalSession } from "@choir/contracts";
import {
  checkRehearsalScheduleAgainstEvents,
  formatIsoDateWithWeekday,
} from "./rehearsalScheduleCheck";

const VENUE_MAIN: OrganizationVenue = {
  address: "100 Main St",
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "11111111-1111-4111-8111-111111111111",
  name: "Main Hall",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const VENUE_OTHER: OrganizationVenue = {
  address: "200 Oak Ave",
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "22222222-2222-4222-8222-222222222222",
  name: "Community Center",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function makeRehearsalEvent(
  overrides: Partial<OrganizationEvent> & { readonly id: string; readonly startsAt: string },
): OrganizationEvent {
  return {
    advancePriceCents: 0,
    callTime: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    dayOfPriceCents: 0,
    details: "",
    doorsOpenTime: "",
    durationMinutes: 150,
    exemptFromDonationsProcessing: false,
    exemptFromRsvpProcessing: false,
    isCanceled: false,
    isTicketingEnabled: false,
    location: "",
    parentPerformanceId: null,
    publicDetails: "",
    publicGraphicFileId: null,
    publishOnWebsite: false,
    rsvpDeadlineAt: null,
    rsvpDeadlineDate: null,
    rsvpDeadlinePassed: false,
    rsvpFollowUpLeadHours: null,
    rsvpFollowUpMode: "inherit",
    rsvpSelfServiceOpen: true,
    setList: [],
    setListApproved: false,
    setListDefaultTransitionSeconds: 0,
    ticketCapacity: null,
    title: "Weekly Rehearsal",
    type: "Rehearsal",
    updatedAt: "2026-01-01T00:00:00.000Z",
    venueId: VENUE_MAIN.id,
    ...overrides,
  };
}

const TUESDAY_SESSION: RehearsalSession = {
  dayOfWeek: "tuesday",
  endTime: "21:30",
  locationName: "",
  startTime: "19:00",
  venueId: VENUE_MAIN.id,
};

describe("checkRehearsalScheduleAgainstEvents", () => {
  const timezone = "America/New_York";
  const venues = [VENUE_MAIN, VENUE_OTHER];

  it("warns when no rehearsal events exist but audition schedule or start date is set", () => {
    const result = checkRehearsalScheduleAgainstEvents({
      events: [],
      rehearsalSchedule: [TUESDAY_SESSION],
      startDate: "2027-01-05",
      timezone,
      venues,
    });

    expect(result.status).toBe("issues");
    expect(result.matchedEventCount).toBe(0);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.severity).toBe("warning");
    expect(result.findings[0]?.id).toBe("no-rehearsal-events");
    expect(result.findings[0]?.actionHref).toBe(
      "/admin/events?action=create&type=Rehearsal&returnTo=%2Fadmin%2Fauditions%3Ftab%3Dsettings",
    );
  });

  it("shows an info hint when neither calendar rehearsals nor audition schedule exist", () => {
    const result = checkRehearsalScheduleAgainstEvents({
      events: [],
      rehearsalSchedule: [],
      startDate: null,
      timezone,
      venues,
    });

    expect(result.status).toBe("empty");
    expect(result.findings[0]?.severity).toBe("info");
  });

  it("reports ok when start date, day of week, time, and venue all match calendar rehearsals", () => {
    // 2027-01-05 is a Tuesday; 19:00 EST = 2027-01-06T00:00:00.000Z
    const event = makeRehearsalEvent({
      id: "33333333-3333-4333-8333-333333333333",
      startsAt: "2027-01-06T00:00:00.000Z",
    });

    const result = checkRehearsalScheduleAgainstEvents({
      events: [event],
      rehearsalSchedule: [TUESDAY_SESSION],
      startDate: "2027-01-05",
      timezone,
      venues,
    });

    expect(result.status).toBe("ok");
    expect(result.matchedEventCount).toBe(1);
    expect(result.findings).toHaveLength(0);
  });

  it("flags start date missing on calendar and weekday mismatch (Monday start vs Tuesday schedule)", () => {
    // 2027-01-04 is a Monday; 2027-01-05 is a Tuesday (19:00 EST = 2027-01-06T00:00:00.000Z)
    const event = makeRehearsalEvent({
      id: "44444444-4444-4444-8444-444444444444",
      startsAt: "2027-01-06T00:00:00.000Z",
    });

    const result = checkRehearsalScheduleAgainstEvents({
      events: [event],
      rehearsalSchedule: [TUESDAY_SESSION],
      startDate: "2027-01-04",
      timezone,
      venues,
    });

    expect(result.status).toBe("issues");
    const ids = result.findings.map((finding) => finding.id);
    expect(ids).toContain("start-date-missing-event");
    expect(ids).toContain("start-date-day-mismatch");
    const missing = result.findings.find((finding) => finding.id === "start-date-missing-event");
    expect(missing?.message).toContain("Monday");
    expect(missing?.message).toContain("Tuesday");
    expect(missing?.actionHref).toBe(
      "/admin/events?eventId=44444444-4444-4444-8444-444444444444&returnTo=%2Fadmin%2Fauditions%3Ftab%3Dsettings",
    );
  });

  it("flags time and location differences against same-day rehearsal events", () => {
    // Tuesday 2027-01-05 at 18:30 EST = 2027-01-05T23:30:00.000Z, different venue
    const event = makeRehearsalEvent({
      id: "55555555-5555-4555-8555-555555555555",
      startsAt: "2027-01-05T23:30:00.000Z",
      venueId: VENUE_OTHER.id,
    });

    const result = checkRehearsalScheduleAgainstEvents({
      events: [event],
      rehearsalSchedule: [TUESDAY_SESSION],
      startDate: "2027-01-05",
      timezone,
      venues,
    });

    expect(result.status).toBe("issues");
    const ids = result.findings.map((finding) => finding.id);
    expect(ids).toContain("session-time-mismatch-tuesday-0");
    expect(ids).toContain("session-location-mismatch-tuesday-0");
  });

  it("hints about existing calendar rehearsals when regular rehearsal schedule is empty", () => {
    const event = makeRehearsalEvent({
      id: "66666666-6666-4666-8666-666666666666",
      startsAt: "2027-01-06T00:00:00.000Z",
    });

    const result = checkRehearsalScheduleAgainstEvents({
      events: [event],
      rehearsalSchedule: [],
      startDate: "2027-01-05",
      timezone,
      venues,
    });

    expect(result.status).toBe("ok");
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.id).toBe("missing-regular-schedule");
    expect(result.findings[0]?.message).toContain("Tuesday");
    expect(result.findings[0]?.message).toContain("Main Hall");
    expect(result.suggestedPattern).toEqual({
      sessions: [
        {
          dayOfWeek: "tuesday",
          endTime: "21:30",
          locationName: "",
          startTime: "19:00",
          venueId: VENUE_MAIN.id,
        },
      ],
      startDate: "2027-01-05",
    });
  });

  it("formats ISO dates with their weekday in UTC", () => {
    expect(formatIsoDateWithWeekday("2027-01-04")).toContain("Monday");
    expect(formatIsoDateWithWeekday("2027-01-05")).toContain("Tuesday");
    expect(formatIsoDateWithWeekday("invalid")).toBeNull();
  });
});
