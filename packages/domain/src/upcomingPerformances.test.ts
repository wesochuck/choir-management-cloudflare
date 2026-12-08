import { describe, expect, it } from "vitest";

import {
  UPCOMING_PERFORMANCES_EMPTY_FALLBACK,
  filterUpcomingPerformances,
  formatUpcomingPerformancesList,
  replaceUpcomingPerformancesPlaceholder,
  shouldIncludeUnpublishedUpcomingPerformances,
  usesUpcomingPerformancesPlaceholder,
  type UpcomingPerformanceListItem,
} from "./upcomingPerformances";

const BASE_NOW_MS = Date.parse("2026-11-10T15:00:00.000Z");

function isoOffsetDays(days: number, hourOffset = 0): string {
  return new Date(BASE_NOW_MS + days * 86_400_000 + hourOffset * 3_600_000).toISOString();
}

function makeEvent(
  overrides: Partial<UpcomingPerformanceListItem> & { readonly id: string; readonly title: string },
): UpcomingPerformanceListItem {
  return {
    isArchived: false,
    isCanceled: false,
    isTicketingEnabled: false,
    location: "",
    publishOnWebsite: true,
    startsAt: isoOffsetDays(10),
    ticketSlug: null,
    type: "Performance",
    venueAddress: "",
    venueName: "",
    ...overrides,
  };
}

describe("upcomingPerformances domain logic", () => {
  it("detects and replaces upcoming performances placeholders without special regex expansion", () => {
    expect(usesUpcomingPerformancesPlaceholder("Upcoming:\n{{UPCOMING_PERFORMANCES}}")).toBe(true);
    expect(usesUpcomingPerformancesPlaceholder("{{upcoming_performances}}")).toBe(true);
    expect(usesUpcomingPerformancesPlaceholder("{UPCOMING_PERFORMANCES}")).toBe(false);
    expect(
      replaceUpcomingPerformancesPlaceholder(
        "Season lineup:\n\n{{upcoming_performances}}",
        "- **$5 Showcase**",
      ),
    ).toBe("Season lineup:\n\n- **$5 Showcase**");
  });

  it("includes unpublished performances only when the target audience is strictly Members", () => {
    expect(shouldIncludeUnpublishedUpcomingPerformances(["Members"])).toBe(true);
    expect(shouldIncludeUnpublishedUpcomingPerformances(["Contacts"])).toBe(false);
    expect(shouldIncludeUnpublishedUpcomingPerformances(["Members", "Contacts"])).toBe(false);
    expect(shouldIncludeUnpublishedUpcomingPerformances(["Ticket Buyers"])).toBe(false);
    expect(shouldIncludeUnpublishedUpcomingPerformances(["Donors"])).toBe(false);
    expect(shouldIncludeUnpublishedUpcomingPerformances([])).toBe(false);
  });

  it("filters out past, canceled, archived, and non-performance events and sorts chronologically", () => {
    const events: UpcomingPerformanceListItem[] = [
      makeEvent({ id: "past", title: "Past Concert", startsAt: isoOffsetDays(-1) }),
      makeEvent({ id: "canceled", title: "Canceled Concert", isCanceled: true }),
      makeEvent({ id: "archived", title: "Archived Concert", isArchived: true }),
      makeEvent({ id: "rehearsal", title: "Dress Rehearsal", type: "Rehearsal" }),
      makeEvent({ id: "other", title: "Fundraiser Gala", type: "Other" }),
      makeEvent({
        id: "internal",
        title: "School Run-out",
        publishOnWebsite: false,
        startsAt: isoOffsetDays(5),
      }),
      makeEvent({
        id: "ticketed-implicit",
        title: "Ticketed Gala",
        publishOnWebsite: false,
        isTicketingEnabled: true,
        startsAt: isoOffsetDays(15),
      }),
      makeEvent({
        id: "tie-b",
        title: "Beta Concert",
        startsAt: isoOffsetDays(7),
      }),
      makeEvent({
        id: "tie-a",
        title: "Alpha Concert",
        startsAt: isoOffsetDays(7),
      }),
    ];

    const externalVisible = filterUpcomingPerformances(events, {
      includeUnpublished: false,
      nowMs: BASE_NOW_MS,
    });
    expect(externalVisible.map((event) => event.id)).toEqual([
      "tie-a",
      "tie-b",
      "ticketed-implicit",
    ]);

    const memberVisible = filterUpcomingPerformances(events, {
      includeUnpublished: true,
      nowMs: BASE_NOW_MS,
    });
    expect(memberVisible.map((event) => event.id)).toEqual([
      "internal",
      "tie-a",
      "tie-b",
      "ticketed-implicit",
    ]);
  });

  it("formats heading + bulleted blocks with timezone-aware date/time, doors open, Google Maps location links, and ticket links", () => {
    const formatted = formatUpcomingPerformancesList(
      [
        makeEvent({
          doorsOpenTime: "20:30",
          id: "perf-1",
          isTicketingEnabled: true,
          location: "Legacy Hall",
          publicDetails: "Join us for our spring repertoire.\nReception follows.",
          startsAt: "2027-05-02T01:00:00.000Z",
          ticketSlug: "spring-concert",
          title: "Spring\nConcert",
          venueAddress: "12 Main St",
          venueName: "Community Hall",
        }),
        makeEvent({
          id: "perf-2",
          isTicketingEnabled: false,
          location: "Downtown Stage",
          startsAt: "2027-06-02T01:00:00.000Z",
          title: "Summer Showcase",
          venueAddress: "",
          venueName: "Downtown Stage",
        }),
        makeEvent({
          id: "perf-3",
          isTicketingEnabled: true,
          location: "",
          startsAt: "2027-07-02T01:00:00.000Z",
          ticketSlug: null,
          title: "TBD Venue Concert",
          venueAddress: "",
          venueName: "TBD",
        }),
      ],
      {
        canonicalOrigin: "https://alpha.example.test",
        timezone: "America/New_York",
      },
    );

    expect(formatted).toBe(
      [
        "### Spring Concert\n- **Date and time:** Saturday, May 1, 2027 at 9:00 PM\n- **Doors open:** 8:30 PM\n- **Location:** Community Hall, 12 Main St ([Google Maps](https://www.google.com/maps/search/?api=1&query=Community%20Hall%2C%2012%20Main%20St))\n- **Tickets:** [Buy tickets](https://alpha.example.test/tickets/spring-concert)\n- **Details:** Join us for our spring repertoire. Reception follows.",
        "### Summer Showcase\n- **Date and time:** Tuesday, June 1, 2027 at 9:00 PM\n- **Location:** Downtown Stage ([Google Maps](https://www.google.com/maps/search/?api=1&query=Downtown%20Stage))",
        "### TBD Venue Concert\n- **Date and time:** Thursday, July 1, 2027 at 9:00 PM\n- **Location:** TBD\n- **Tickets:** [Buy tickets](https://alpha.example.test/tickets/perf-3)",
      ].join("\n\n"),
    );
  });

  it("supports relative ticket links when requested and omits unsafe or missing origins", () => {
    const item = makeEvent({
      id: "perf-1",
      isTicketingEnabled: true,
      ticketSlug: "spring-concert",
      title: "Spring Concert",
    });

    expect(
      formatUpcomingPerformancesList([item], {
        allowRelativeLinks: true,
        canonicalOrigin: null,
        timezone: "UTC",
      }),
    ).toContain("- **Tickets:** [Buy tickets](/tickets/spring-concert)");

    expect(
      formatUpcomingPerformancesList([item], {
        allowRelativeLinks: false,
        canonicalOrigin: null,
        timezone: "UTC",
      }),
    ).not.toContain("Buy tickets");

    expect(
      formatUpcomingPerformancesList([item], {
        allowRelativeLinks: false,
        canonicalOrigin: "javascript:alert(1)",
        timezone: "UTC",
      }),
    ).not.toContain("Buy tickets");
  });

  it("returns the readable empty fallback when no performances remain", () => {
    expect(formatUpcomingPerformancesList([], { timezone: "UTC" })).toBe(
      UPCOMING_PERFORMANCES_EMPTY_FALLBACK,
    );
  });

  it("includes call time, RSVP deadline, and sanitized internal notes only when includeInternalNotes is enabled, and public details only for external audiences", () => {
    const items = [
      makeEvent({
        callTime: "18:00",
        details: "  Wear concert black.\nBring black folder.  ",
        doorsOpenTime: "20:30",
        id: "perf-notes",
        isTicketingEnabled: true,
        location: "Main Hall",
        publicDetails: "An evening of choral classics.",
        rsvpDeadlineDate: "2027-04-20",
        startsAt: "2027-05-02T01:00:00.000Z",
        ticketSlug: "spring-concert",
        title: "Spring Concert",
      }),
      makeEvent({
        callTime: "",
        details: "   \n  ",
        id: "perf-blank",
        location: "Side Chapel",
        rsvpDeadlineDate: "2027-05-15",
        startsAt: "2027-06-02T01:00:00.000Z",
        title: "Blank Notes Concert",
      }),
      makeEvent({
        details: undefined,
        id: "perf-none",
        location: "Courtyard",
        rsvpDeadlineDate: null,
        startsAt: "2027-07-02T01:00:00.000Z",
        title: "No Notes Concert",
      }),
    ];

    const withNotes = formatUpcomingPerformancesList(items, {
      canonicalOrigin: "https://alpha.example.test",
      includeInternalNotes: true,
      nowMs: Date.parse("2027-04-25T15:00:00.000Z"),
      timezone: "America/New_York",
    });
    expect(withNotes).toBe(
      [
        "### Spring Concert\n- **Date and time:** Saturday, May 1, 2027 at 9:00 PM\n- **Call time:** 6:00 PM\n- **Doors open:** 8:30 PM\n- **Location:** Main Hall ([Google Maps](https://www.google.com/maps/search/?api=1&query=Main%20Hall))\n- **RSVP deadline:** Tuesday, April 20, 2027 (closed)\n- **Tickets:** [Buy tickets](https://alpha.example.test/tickets/spring-concert)\n- **Notes:** Wear concert black.\n  Bring black folder.",
        "### Blank Notes Concert\n- **Date and time:** Tuesday, June 1, 2027 at 9:00 PM\n- **Location:** Side Chapel ([Google Maps](https://www.google.com/maps/search/?api=1&query=Side%20Chapel))\n- **RSVP deadline:** Saturday, May 15, 2027",
        "### No Notes Concert\n- **Date and time:** Thursday, July 1, 2027 at 9:00 PM\n- **Location:** Courtyard ([Google Maps](https://www.google.com/maps/search/?api=1&query=Courtyard))",
      ].join("\n\n"),
    );

    const defaultOmitted = formatUpcomingPerformancesList(items, {
      canonicalOrigin: "https://alpha.example.test",
      nowMs: Date.parse("2027-04-25T15:00:00.000Z"),
      timezone: "America/New_York",
    });
    expect(defaultOmitted).not.toContain("**Call time:**");
    expect(defaultOmitted).not.toContain("**RSVP deadline:**");
    expect(defaultOmitted).not.toContain("Wear concert black.");
    expect(defaultOmitted).not.toContain("**Notes:**");
    expect(defaultOmitted).toContain("- **Doors open:** 8:30 PM");
    expect(defaultOmitted).toContain("- **Details:** An evening of choral classics.");

    const explicitlyDisabled = formatUpcomingPerformancesList(items, {
      canonicalOrigin: "https://alpha.example.test",
      includeInternalNotes: false,
      timezone: "America/New_York",
    });
    expect(explicitlyDisabled).not.toContain("**Call time:**");
    expect(explicitlyDisabled).not.toContain("**RSVP deadline:**");
    expect(explicitlyDisabled).not.toContain("Wear concert black.");
    expect(explicitlyDisabled).not.toContain("**Notes:**");
    expect(explicitlyDisabled).toContain("- **Details:** An evening of choral classics.");
  });

  it("includes practice player links and inline approved set lists only for internal (Members-only) audiences", () => {
    const items = [
      makeEvent({
        hasPracticeTracks: true,
        id: "perf-tracks",
        location: "Main Hall",
        setList: [
          { title: "  Messiah  ", type: "piece" },
          { title: "Intermission", type: "intermission" },
          { title: "Hallelujah\nChorus" },
          { title: "   " },
        ],
        setListApproved: true,
        startsAt: "2027-05-02T01:00:00.000Z",
        title: "Spring Concert",
      }),
      makeEvent({
        hasPracticeTracks: false,
        id: "perf-setlist-only",
        location: "Chapel",
        setList: [{ title: "Ave Verum Corpus" }],
        setListApproved: true,
        startsAt: "2027-06-02T01:00:00.000Z",
        title: "Chapel Recital",
      }),
      makeEvent({
        hasPracticeTracks: false,
        id: "perf-unapproved",
        location: "Courtyard",
        setList: [{ title: "Secret Encore" }],
        setListApproved: false,
        startsAt: "2027-07-02T01:00:00.000Z",
        title: "Unapproved Concert",
      }),
    ];

    const emailMembers = formatUpcomingPerformancesList(items, {
      canonicalOrigin: "https://alpha.example.test",
      includeInternalNotes: true,
      practiceLinkNoLoginNotice: true,
      practiceLinksByEventId: new Map([
        ["perf-tracks", "https://alpha.example.test/player?token=signed-tok"],
      ]),
      timezone: "America/New_York",
    });
    expect(emailMembers).toContain(
      "- **Practice player:** [Open practice player](https://alpha.example.test/player?token=signed-tok) (No login required.)",
    );
    expect(emailMembers).toContain(
      "- **Set list:** 1. Messiah; *Intermission*; 2. Hallelujah Chorus",
    );
    expect(emailMembers).toContain("- **Set list:** 1. Ave Verum Corpus");
    expect(emailMembers).not.toContain("Secret Encore");
    // Only one Practice player link (for perf-tracks, not perf-setlist-only)
    expect(emailMembers.match(/\*\*Practice player:\*\*/g)).toHaveLength(1);

    const bulletinMembers = formatUpcomingPerformancesList(items, {
      allowRelativeLinks: true,
      includeInternalNotes: true,
      timezone: "America/New_York",
    });
    expect(bulletinMembers).toContain(
      "- **Practice player:** [Open practice player](/practice?eventId=perf-tracks)",
    );
    expect(bulletinMembers).not.toContain("No login required.");

    const externalAudience = formatUpcomingPerformancesList(items, {
      allowRelativeLinks: true,
      canonicalOrigin: "https://alpha.example.test",
      includeInternalNotes: false,
      practiceLinkNoLoginNotice: true,
      practiceLinksByEventId: new Map([
        ["perf-tracks", "https://alpha.example.test/player?token=signed-tok"],
      ]),
      timezone: "America/New_York",
    });
    expect(externalAudience).not.toContain("**Practice player:**");
    expect(externalAudience).not.toContain("**Set list:**");
    expect(externalAudience).not.toContain("Messiah");
    expect(externalAudience).not.toContain("/player?token=");
  });

  it("preserves single and paragraph line breaks in internal notes", () => {
    const item = makeEvent({
      details: "Arrive at 6:00 PM\r\nWear concert black\r\n\r\nPark in the east lot.",
      id: "perf-multiline",
      location: "Main Hall",
      startsAt: "2027-05-02T01:00:00.000Z",
      title: "Spring Concert",
    });

    const formatted = formatUpcomingPerformancesList([item], {
      includeInternalNotes: true,
      timezone: "America/New_York",
    });
    expect(formatted).toContain(
      "- **Notes:** Arrive at 6:00 PM\n  Wear concert black\n\n  Park in the east lot.",
    );
  });
});
