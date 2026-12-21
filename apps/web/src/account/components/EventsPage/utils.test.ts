import { organizationEventSchema } from "@choir/contracts";
import { describe, expect, it } from "vitest";
import {
  computeBulkRehearsalPreview,
  formatBulkRehearsalDateInput,
  localDayOfWeek,
  rehearsalDatesBeforePerformance,
  rehearsalDatesFromStartDate,
} from "./utils";

const performance = organizationEventSchema.parse({
  advancePriceCents: 0,
  callTime: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  dayOfPriceCents: 0,
  details: "",
  doorsOpenTime: "",
  durationMinutes: null,
  exemptFromDonationsProcessing: false,
  exemptFromRsvpProcessing: false,
  id: "11111111-1111-4111-8111-111111111111",
  isCanceled: false,
  isTicketingEnabled: false,
  location: "Main Hall",
  otherEventAudience: { type: "everyone" },
  otherEventRsvpMode: "off",
  otherEventStaffingGoal: null,
  parentPerformanceId: null,
  publicDetails: "",
  publicGraphicFileId: null,
  publishOnWebsite: false,
  rsvpDeadlineAt: null,
  rsvpDeadlineDate: null,
  rsvpDeadlinePassed: false,
  rsvpFollowUpLeadHours: null,
  rsvpFollowUpMode: "inherit",
  setList: [],
  setListApproved: false,
  setListDefaultTransitionSeconds: 0,
  startsAt: "2027-05-06T23:00:00.000Z", // Thu May 6, 2027 7:00 PM EDT
  ticketCapacity: null,
  ticketSalesOpenAt: null,
  title: "Ham & Eggs 2027 Thursday",
  type: "Performance",
  updatedAt: "2026-01-01T00:00:00.000Z",
  venueId: null,
});

const TIMEZONE = "America/New_York";

describe("bulk rehearsal date calculations", () => {
  it("computes weekly rehearsals leading up to a performance in count mode", () => {
    const dates = rehearsalDatesBeforePerformance(performance, 8, 1, "19:30", TIMEZONE);
    expect(dates).not.toBeNull();
    expect(dates).toHaveLength(8);
    expect(dates?.map((iso) => formatBulkRehearsalDateInput(iso, TIMEZONE))).toEqual([
      "2027-03-15",
      "2027-03-22",
      "2027-03-29",
      "2027-04-05",
      "2027-04-12",
      "2027-04-19",
      "2027-04-26",
      "2027-05-03",
    ]);
  });

  it("matches count mode when given the same first rehearsal start date", () => {
    const countDates = rehearsalDatesBeforePerformance(performance, 8, 1, "19:30", TIMEZONE);
    const startResult = rehearsalDatesFromStartDate(
      performance,
      "2027-03-15",
      1,
      "19:30",
      TIMEZONE,
    );
    expect(startResult).toEqual({
      dates: countDates,
      shiftedFromStart: false,
      status: "ok",
    });
  });

  it("advances to the first matching weekday when start date is on another day", () => {
    // 2027-03-12 is a Friday; next Monday is 2027-03-15
    expect(localDayOfWeek("2027-03-12")).toBe(5);
    const result = rehearsalDatesFromStartDate(performance, "2027-03-12", 1, "19:30", TIMEZONE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.shiftedFromStart).toBe(true);
    expect(result.dates).toHaveLength(8);
    expect(formatBulkRehearsalDateInput(result.dates[0] ?? "", TIMEZONE)).toBe("2027-03-15");
    expect(formatBulkRehearsalDateInput(result.dates[7] ?? "", TIMEZONE)).toBe("2027-05-03");
  });

  it("excludes rehearsals on or after the performance date", () => {
    // Performance is Thu 2027-05-06. Starting Thu 2027-04-29 gives exactly 1 rehearsal.
    const oneBefore = rehearsalDatesFromStartDate(performance, "2027-04-29", 4, "19:30", TIMEZONE);
    expect(oneBefore.status).toBe("ok");
    if (oneBefore.status === "ok") {
      expect(oneBefore.dates).toHaveLength(1);
      expect(formatBulkRehearsalDateInput(oneBefore.dates[0] ?? "", TIMEZONE)).toBe("2027-04-29");
    }

    // Starting on performance date yields not-before-performance
    expect(rehearsalDatesFromStartDate(performance, "2027-05-06", 4, "19:30", TIMEZONE)).toEqual({
      status: "not-before-performance",
    });

    // Starting Tue 2027-05-04 for Monday yields no Monday before Thu 2027-05-06
    expect(rehearsalDatesFromStartDate(performance, "2027-05-04", 1, "19:30", TIMEZONE)).toEqual({
      status: "not-before-performance",
    });
  });

  it("rejects start dates that would generate more than 52 rehearsals", () => {
    const result = rehearsalDatesFromStartDate(performance, "2026-01-05", 1, "19:30", TIMEZONE);
    expect(result).toEqual({ status: "too-many" });
  });

  it("keeps wall-clock time across DST spring-forward boundary", () => {
    // 2027 spring forward in America/New_York is March 14, 2027
    const result = rehearsalDatesFromStartDate(performance, "2027-03-08", 1, "19:30", TIMEZONE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    // Before DST (EST, UTC-5): 19:30 = 00:30Z next day
    expect(result.dates[0]).toBe("2027-03-09T00:30:00.000Z");
    // After DST (EDT, UTC-4): 19:30 = 23:30Z same day
    expect(result.dates[1]).toBe("2027-03-15T23:30:00.000Z");
  });

  it("computes preview states for incomplete, invalid, and ready inputs", () => {
    expect(
      computeBulkRehearsalPreview({
        count: "8",
        dayOfWeek: "",
        mode: "count",
        performance,
        rehearsalTime: "19:30",
        startDate: "",
        timezone: TIMEZONE,
      }).status,
    ).toBe("incomplete");

    const ready = computeBulkRehearsalPreview({
      count: "8",
      dayOfWeek: "1",
      mode: "count",
      performance,
      rehearsalTime: "19:30",
      startDate: "",
      timezone: TIMEZONE,
    });
    expect(ready.status).toBe("ready");
    if (ready.status === "ready") {
      expect(ready.count).toBe(8);
      expect(formatBulkRehearsalDateInput(ready.firstDate, TIMEZONE)).toBe("2027-03-15");
      expect(formatBulkRehearsalDateInput(ready.lastDate, TIMEZONE)).toBe("2027-05-03");
    }

    const tooMany = computeBulkRehearsalPreview({
      count: "8",
      dayOfWeek: "1",
      mode: "start-date",
      performance,
      rehearsalTime: "19:30",
      startDate: "2026-01-05",
      timezone: TIMEZONE,
    });
    expect(tooMany.status).toBe("invalid");
  });
});
