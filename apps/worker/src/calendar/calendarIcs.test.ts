import { it, expect } from "vitest";
import { renderCalendarIcs } from "./calendarIcs";
it("preserves both instants of the repeated hour", () => {
  const body = renderCalendarIcs({
    organizationName: "Org",
    profileName: "Name",
    timezone: "America/New_York",
    generatedAt: new Date(),
    events: [
      {
        startsAt: "2026-11-01T05:30:00Z",
        durationMinutes: 60,
        id: "event",
        type: "Other",
        title: "Test",
        callTime: "",
        details: "",
        location: "",
        venueName: "",
        venueAddress: "",
        resolvedRsvp: "Yes",
        setListApproved: false,
        setListJson: "[]",
      },
    ],
  });
  expect(body).toContain("DTSTART:20261101T053000Z\r\nDTEND:20261101T063000Z");
});
