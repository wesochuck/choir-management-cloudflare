import { seasonSchema, type MemberDashboardResponse } from "@choir/contracts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as authApi from "../api";
import * as authApi_memberDashboard from "../api/memberDashboard";
import * as authApi_singer from "../api/singer";
import { DashboardView } from "./DashboardView";

describe("DashboardView", () => {
  const mockDashboard: MemberDashboardResponse = {
    activeSeason: null,
    activeSeasonState: "ready",
    bulletins: [],
    bulletinsState: "ready",
    events: [],
    modules: [],
    organizationName: "Test Chorus",
    performerLabel: "Singer",
    polls: [
      {
        expiresAt: "2026-11-01T00:00:00Z",
        id: "poll-uuid-1",
        linkToken: "token-secret-abc",
        title: "Spring Repertoire Survey",
      },
    ],
    pollsState: "ready",
    profile: {
      displayName: "Pat Singer",
      id: "profile-1",
      voicePart: "Tenor",
    },
    profileLinkRequired: false,
    requestId: "req-1",
    resources: [],
    resourcesState: "ready",
    timezone: "America/New_York",
  };

  it("uses the shared member workspace loading state without requesting member data", () => {
    const dashboardRequest = vi.spyOn(authApi_memberDashboard, "getMemberDashboard");

    render(<DashboardView accessStatus="loading" enabled={false} navigate={vi.fn()} />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading your member workspace…");
    expect(dashboardRequest).not.toHaveBeenCalled();
  });

  it.each(["paid", null, "pending", "expired", "refunded"] as const)(
    "places dues appropriately and confirms payment only for status %s",
    async (duesStatus) => {
      vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce({
        ...mockDashboard,
        activeSeason: {
          duesStatus,
          season: seasonSchema.parse({
            id: "33333333-3333-4333-8333-333333333333",
            name: "Current season",
            createdAt: "2026-08-01T00:00:00.000Z",
            updatedAt: "2026-08-01T00:00:00.000Z",
            startsAt: "2026-09-01T00:00:00.000Z",
            endsAt: "2027-05-01T00:00:00.000Z",
            duesAmountCents: 2000,
            isActive: true,
          }),
        },
      });
      render(<DashboardView accessStatus="ready" enabled navigate={vi.fn()} />);
      await screen.findByText("Current season");
      const updates = screen.getByRole("complementary", { name: "Member updates" });
      const widgets = within(updates).getAllByRole("group");
      const dues = within(updates).getByRole("group", { name: "Season dues" });
      if (duesStatus === "paid") {
        expect(widgets.at(-1)).toBe(dues);
        expect(within(dues).getByText("Paid in full")).toBeVisible();
        expect(
          within(dues).getByText("Thank you! Your dues are paid for this season."),
        ).toBeVisible();
      } else {
        expect(widgets[0]).toBe(dues);
        expect(within(dues).queryByText("Paid in full")).not.toBeInTheDocument();
        expect(within(dues).queryByText(/Thank you/)).not.toBeInTheDocument();
      }
      expect(within(dues).getByRole("link", { name: "View dues details" })).toHaveAttribute(
        "href",
        "/dues",
      );
    },
  );

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("navigates to in-shell /member/polls/:id when active poll is clicked", async () => {
    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(mockDashboard);
    const navigate = vi.fn();

    render(<DashboardView accessStatus="ready" enabled={true} navigate={navigate} />);

    await waitFor(() => {
      expect(screen.getByText("Spring Repertoire Survey")).toBeInTheDocument();
    });

    const pollLink = screen.getByRole("link", { name: "Spring Repertoire Survey" });
    expect(pollLink).toHaveAttribute("href", "/member/polls/poll-uuid-1?token=token-secret-abc");

    fireEvent.click(pollLink);
    expect(navigate).toHaveBeenCalledWith("/member/polls/poll-uuid-1?token=token-secret-abc");
  });

  it.each([undefined, false, true])(
    "renders event information and only available score links (%s)",
    async (scoreAvailable) => {
      const dashboardWithEvent: MemberDashboardResponse = {
        ...mockDashboard,
        events: [
          {
            attendanceWarning: null,
            callTime: "18:45",
            details: "Main hall rehearsal",
            directRsvp: "Pending",
            durationMinutes: 120,
            featuredAssignments: [],
            id: "event-1111-2222-3333-444444444444",
            inheritedFromParent: false,
            location: "Symphony Hall - Room B",
            practice: {
              sourceEventId: "event-1111-2222-3333-444444444444",
              status: "available",
              trackCount: 4,
            },
            resolvedRsvp: "Pending",
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: "2026-10-20",
            rsvpDeadlinePassed: false,
            rsvpNote: "",
            rsvpSelfServiceOpen: true,
            seating: {
              status: "not_published",
            },
            setList: [
              {
                pieceId: "score-piece",
                title: "Opening Song",
                ...(scoreAvailable === undefined ? {} : { scoreAvailable }),
              },
              { pieceId: "no-score-piece", title: "Song without score", scoreAvailable: false },
            ],
            startsAt: "2026-10-22T23:00:00Z", // 7:00 PM EDT
            title: "Fall Concert Rehearsal",
            type: "Rehearsal",
            venueAddress: "123 Symphony St",
            venueName: "Symphony Hall",
          },
        ],
      };

      vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
        dashboardWithEvent,
      );
      const navigate = vi.fn();

      render(<DashboardView accessStatus="ready" enabled={true} navigate={navigate} />);

      await waitFor(() => {
        expect(screen.getByText("Fall Concert Rehearsal")).toBeInTheDocument();
      });

      expect(screen.queryAllByRole("link", { name: "Score (PDF)" })).toHaveLength(
        scoreAvailable ? 1 : 0,
      );
      expect(screen.queryAllByRole("link", { name: "Download all scores (ZIP)" })).toHaveLength(
        scoreAvailable ? 1 : 0,
      );
      // Date tile verification
      const dateTile = screen.getByLabelText("Thursday, October 22, 2026");
      expect(dateTile).toBeInTheDocument();
      expect(dateTile).toHaveTextContent("Thu");
      expect(dateTile).toHaveTextContent("22");
      expect(dateTile).toHaveTextContent("Oct");

      // Time range and details
      expect(screen.getByText("Starts 7:00 PM EDT")).toBeInTheDocument();
      const mapLink = screen.getByRole("link", {
        name: /Symphony Hall, 123 Symphony St on Google Maps/i,
      });
      expect(mapLink).toHaveAttribute(
        "href",
        "https://www.google.com/maps/search/?api=1&query=123%20Symphony%20St",
      );
      expect(mapLink).toHaveAttribute("target", "_blank");
      expect(mapLink).toHaveAttribute("rel", "noopener noreferrer");
      expect(screen.getByText("Symphony Hall")).toBeInTheDocument();
      expect(screen.getByText("Arrive 6:45 PM")).toBeInTheDocument();
      expect(screen.getByText("RSVP by Oct 20, 2026")).toBeInTheDocument();
      expect(screen.getByText("Next up")).toBeInTheDocument();
    },
  );

  it("renders compact practice action with track count and voice part and opens practice player", async () => {
    const dashboardWithPractice: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "",
          details: "",
          directRsvp: "Yes",
          durationMinutes: 90,
          featuredAssignments: [],
          id: "event-practice-1234",
          inheritedFromParent: false,
          location: "Rehearsal Studio",
          practice: {
            sourceEventId: "event-practice-1234",
            status: "available",
            trackCount: 6,
          },
          resolvedRsvp: "Yes",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: {
            status: "not_published",
          },
          setList: [],
          startsAt: "2026-10-25T18:00:00Z",
          title: "Sunday Rehearsal",
          type: "Rehearsal",
          venueAddress: "456 Main St",
          venueName: "Studio A",
        },
      ],
      profile: {
        displayName: "Pat Singer",
        id: "profile-1",
        voicePart: "Tenor 2",
      },
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithPractice,
    );
    const mockPracticeLink = vi
      .spyOn(authApi_memberDashboard, "getMemberPracticeLink")
      .mockResolvedValueOnce("https://test.chorus.app/practice/event-practice-1234");
    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign: assignSpy,
        hash: "",
        href: "http://localhost:3000/account",
        origin: "http://localhost:3000",
        search: "",
      },
    });

    try {
      render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Open practice player" })).toBeInTheDocument();
      });

      expect(screen.getByRole("button", { name: "Open practice player" })).toHaveAttribute(
        "title",
        "6 tracks available · Your part: Tenor 2",
      );

      const openPracticeButton = screen.getByRole("button", { name: "Open practice player" });
      fireEvent.click(openPracticeButton);

      await waitFor(() => {
        expect(mockPracticeLink).toHaveBeenCalledWith("event-practice-1234");
        expect(assignSpy).toHaveBeenCalledWith(
          "https://test.chorus.app/practice/event-practice-1234",
        );
      });
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("renders seating link when performance seating is available and omits practice strip when unavailable", async () => {
    const dashboardWithSeating: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "19:00",
          details: "",
          directRsvp: "Yes",
          durationMinutes: 120,
          featuredAssignments: [],
          id: "event-perf-5678",
          inheritedFromParent: false,
          location: "Grand Hall",
          practice: {
            sourceEventId: null,
            status: "not_published",
            trackCount: 0,
          },
          resolvedRsvp: "Yes",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: {
            status: "available",
          },
          setList: [],
          startsAt: "2026-11-01T20:00:00Z",
          title: "Winter Gala Performance",
          type: "Performance",
          venueAddress: "789 Gala Blvd",
          venueName: "Grand Hall",
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithSeating,
    );
    const navigate = vi.fn();

    render(<DashboardView accessStatus="ready" enabled={true} navigate={navigate} />);

    await waitFor(() => {
      expect(screen.getAllByText("Winter Gala Performance").length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.queryByText("Practice music")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View details" }));
    const seatingLink = screen.getByRole("link", { name: "View assigned seat" });
    expect(seatingLink).toHaveAttribute("href", "/seating/event-perf-5678");

    fireEvent.click(seatingLink);
    expect(navigate).toHaveBeenCalledWith("/seating/event-perf-5678");
  });

  it("displays server error message when RSVP update fails with AuthApiError", async () => {
    const dashboardWithOtherEvent: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "",
          details: "Volunteers welcome",
          directRsvp: "Pending",
          durationMinutes: 60,
          featuredAssignments: [],
          id: "event-other-1",
          inheritedFromParent: false,
          isInvited: true,
          location: "",
          otherEventRsvpMode: "optional",
          practice: {
            sourceEventId: null,
            status: "not_published",
            trackCount: 0,
          },
          resolvedRsvp: "Pending",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: { status: "not_published" },
          setList: [],
          startsAt: "2026-11-01T10:00:00Z",
          title: "Community Clean Up",
          type: "Other",
          venueAddress: "",
          venueName: "",
          volunteerCount: 0,
          volunteerGoal: 5,
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValue(
      dashboardWithOtherEvent,
    );
    vi.spyOn(authApi_singer, "setMyEventRsvp").mockRejectedValueOnce(
      new authApi.AuthApiError(
        "Assign a voice part before submitting an RSVP.",
        422,
        "rsvp_voice_part_required",
      ),
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Community Clean Up")).toBeInTheDocument();
    });

    const attendButton = screen.getByRole("button", { name: "Attend" });
    fireEvent.click(attendButton);

    await waitFor(() => {
      expect(
        screen.getByText("Assign a voice part before submitting an RSVP."),
      ).toBeInTheDocument();
    });
  });

  it("omits RSVP buttons and status badge for Other events when RSVP mode is off", async () => {
    const dashboardWithOffEvent: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "",
          details: "Informational event",
          directRsvp: "Pending",
          durationMinutes: 60,
          featuredAssignments: [],
          id: "event-other-off",
          inheritedFromParent: false,
          isInvited: false,
          location: "",
          otherEventRsvpMode: "off",
          practice: {
            sourceEventId: null,
            status: "not_published",
            trackCount: 0,
          },
          resolvedRsvp: "Pending",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: false,
          seating: { status: "not_published" },
          setList: [],
          startsAt: "2026-11-01T10:00:00Z",
          title: "Board Meeting Informational",
          type: "Other",
          venueAddress: "",
          venueName: "",
          volunteerCount: 0,
          volunteerGoal: null,
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithOffEvent,
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Board Meeting Informational")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Attend" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
  });

  it("enables RSVP actions for rehearsals inheriting from parent performance and allows declining with a note", async () => {
    const linkedRehearsal: MemberDashboardResponse["events"][number] = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "Pending",
      durationMinutes: 90,
      featuredAssignments: [],
      id: "linked-rehearsal-1",
      inheritedFromParent: true,
      isInvited: true,
      location: "Choir Room",
      otherEventRsvpMode: null,
      practice: { sourceEventId: null, status: "not_available", trackCount: 0 },
      publicGraphicFileId: null,
      resolvedRsvp: "Yes",
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" },
      setList: [],
      startsAt: "2026-11-10T19:00:00Z",
      title: "Linked Holiday Rehearsal",
      type: "Rehearsal",
      venueAddress: "",
      venueName: "",
      volunteerCount: 0,
      volunteerGoal: null,
    };

    const dashboardWithLinkedEvent: MemberDashboardResponse = {
      ...mockDashboard,
      events: [linkedRehearsal],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValue(
      dashboardWithLinkedEvent,
    );
    const setRsvpSpy = vi.spyOn(authApi_singer, "setMyEventRsvp").mockResolvedValue({
      eventId: "linked-rehearsal-1",
      profileId: "profile-1",
      rsvp: "No",
      rsvpNote: "Family conflict",
      updatedAt: "2026-11-05T15:00:00Z",
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Linked Holiday Rehearsal")).toBeInTheDocument();
    });

    const attendButton = screen.getByRole("button", { name: "Attend" });
    const declineButton = screen.getByRole("button", { name: "Decline" });

    expect(attendButton).not.toBeDisabled();
    expect(declineButton).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "View details" }));
    const details = screen.getByRole("dialog", { name: "Event details" });
    fireEvent.click(within(details).getByRole("button", { name: "Decline" }));
    expect(details).not.toBeInTheDocument();

    const dialog = screen.getByRole("dialog", { name: "Decline rehearsal" });
    expect(dialog).toBeInTheDocument();

    const noteInput = screen.getByLabelText(/Note/i);
    fireEvent.change(noteInput, { target: { value: "Family conflict" } });

    const submitDecline = within(dialog).getByRole("button", { name: "Decline rehearsal" });
    fireEvent.click(submitDecline);

    await waitFor(() => {
      expect(setRsvpSpy).toHaveBeenCalledWith("linked-rehearsal-1", "No", "Family conflict");
    });
  });

  it("displays the decline note for declined rehearsals", async () => {
    const declinedRehearsal: MemberDashboardResponse["events"][number] = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "No",
      durationMinutes: 90,
      featuredAssignments: [],
      id: "declined-rehearsal-1",
      inheritedFromParent: false,
      isInvited: true,
      location: "Choir Room",
      otherEventRsvpMode: null,
      practice: { sourceEventId: null, status: "not_available", trackCount: 0 },
      publicGraphicFileId: null,
      resolvedRsvp: "No",
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "Work travel",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" },
      setList: [],
      startsAt: "2026-11-10T19:00:00Z",
      title: "Declined Rehearsal",
      type: "Rehearsal",
      venueAddress: "",
      venueName: "",
      volunteerCount: 0,
      volunteerGoal: null,
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValue({
      ...mockDashboard,
      events: [declinedRehearsal],
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Declined Rehearsal")).toBeInTheDocument();
    });

    expect(screen.getByText("Work travel")).toBeInTheDocument();
    expect(screen.getByText(/Decline note:/)).toBeInTheDocument();
  });

  it.each([true, false])(
    "renders the concert hero with practice only when its set list is published (%s)",
    async (published) => {
      const dashboardWithConcert: MemberDashboardResponse = {
        ...mockDashboard,
        events: [
          {
            attendanceWarning: null,
            callTime: "18:00",
            details: "Main hall rehearsal",
            directRsvp: "Yes",
            durationMinutes: 120,
            featuredAssignments: [],
            id: "rehearsal-1",
            inheritedFromParent: false,
            location: "Rehearsal Hall",
            practice: { sourceEventId: "rehearsal-1", status: "available", trackCount: 3 },
            resolvedRsvp: "Yes",
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: null,
            rsvpDeadlinePassed: false,
            rsvpNote: "",
            rsvpSelfServiceOpen: true,
            seating: { status: "not_published" },
            setList: [],
            startsAt: "2026-11-15T19:00:00Z",
            title: "Pre-Concert Rehearsal",
            type: "Rehearsal",
            venueAddress: "100 Rehearsal Way",
            venueName: "Rehearsal Hall",
          },
          {
            attendanceWarning: {
              missedRehearsals: 0,
              status: "clear",
              threshold: 3,
              totalRehearsals: 6,
            },
            callTime: "17:00",
            details: "Formal concert attire",
            directRsvp: "Yes",
            durationMinutes: 150,
            featuredAssignments: [],
            id: "concert-1",
            inheritedFromParent: false,
            location: "Riverside Community Hall",
            practice: {
              sourceEventId: published ? "concert-1" : null,
              status: published ? "available" : "not_published",
              trackCount: published ? 8 : 0,
            },
            publicGraphicFileId: "concert-graphic-uuid",
            resolvedRsvp: "Yes",
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: "2026-11-20",
            rsvpDeadlinePassed: false,
            rsvpNote: "",
            rsvpSelfServiceOpen: true,
            seating: { status: "available" },
            setList: Array.from({ length: 5 }, (_, i) => ({
              type: "song" as const,
              title: `Song ${String(i + 1)}`,
              pieceId: `piece-${String(i)}`,
            })),
            startsAt: "2026-12-06T23:00:00Z",
            title: "Winter Concert",
            type: "Performance",
            venueAddress: "200 Riverside Dr",
            venueName: "Riverside Community Hall",
          },
        ],
      };

      vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
        dashboardWithConcert,
      );

      render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

      await waitFor(() => {
        expect(
          screen.getByRole("region", { name: "Featured performance: Winter Concert" }),
        ).toBeInTheDocument();
      });

      const hero = screen.getByRole("region", { name: "Featured performance: Winter Concert" });
      expect(within(hero).getByText("Next Performance")).toBeInTheDocument();
      expect(within(hero).getByText("Winter Concert")).toBeInTheDocument();
      expect(within(hero).getByText("Riverside Community Hall")).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: "Winter Concert" })).toHaveLength(1);
      expect(screen.queryByText("Song 5")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show all 5 items" }));
      expect(screen.getByText("Song 5")).toBeInTheDocument();
      const song = screen.queryByRole("link", { name: "Practice Song 5" });
      if (published)
        expect(song).toHaveAttribute("href", "/practice?eventId=concert-1&pieceId=piece-4");
      else expect(song).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      expect(screen.queryByText("Song 5")).not.toBeInTheDocument();
      const practiceButton = within(hero).queryByRole("button", { name: /Open Practice Player/ });
      if (published) expect(practiceButton).toBeInTheDocument();
      else expect(practiceButton).not.toBeInTheDocument();
      // Another event's practice stays available without supplying a fallback for the hero.
      expect(screen.getAllByRole("button", { name: "Open practice player" })).toHaveLength(1);

      // Verify background image applied from publicGraphicFileId
      expect(hero).toHaveClass("member-concert-hero--has-image");
      expect(hero.style.backgroundImage).toContain("/api/organization/files/concert-graphic-uuid");
    },
  );

  it("omits concert hero callout when no Performance event exists", async () => {
    const dashboardOnlyRehearsals: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "",
          details: "",
          directRsvp: "Yes",
          durationMinutes: 90,
          featuredAssignments: [],
          id: "rehearsal-1",
          inheritedFromParent: false,
          location: "Studio",
          practice: { sourceEventId: null, status: "not_available", trackCount: 0 },
          resolvedRsvp: "Yes",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: { status: "not_published" },
          setList: [],
          startsAt: "2026-11-15T19:00:00Z",
          title: "Regular Rehearsal",
          type: "Rehearsal",
          venueAddress: "",
          venueName: "Studio",
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardOnlyRehearsals,
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Regular Rehearsal")).toBeInTheDocument();
    });

    expect(screen.queryByText("Next Performance")).not.toBeInTheDocument();
    expect(screen.queryByText("Rehearsals Remaining")).not.toBeInTheDocument();
  });

  it("renders concert hero in declined state when next performance is marked declined", async () => {
    const dashboardWithDeclinedConcert: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "14:00",
          details: "Large work with strings",
          directRsvp: "No",
          durationMinutes: 120,
          featuredAssignments: [],
          id: "concert-declined-1",
          inheritedFromParent: false,
          location: "Crossroads Center",
          practice: {
            sourceEventId: "concert-declined-1",
            status: "available",
            trackCount: 4,
          },
          publicGraphicFileId: null,
          resolvedRsvp: "No",
          rsvpDeadlineAt: "2026-09-20T23:59:59Z",
          rsvpDeadlineDate: "2026-09-20",
          rsvpDeadlinePassed: true,
          rsvpNote: "",
          rsvpSelfServiceOpen: false,
          seating: { status: "declined" },
          setList: [],
          startsAt: "2026-11-15T15:00:00Z",
          title: "Earth and Sky and Sea",
          type: "Performance",
          venueAddress: "2095 W Fair Ave",
          venueName: "Crossroads Center",
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithDeclinedConcert,
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByRole("region", { name: "Featured performance: Earth and Sky and Sea" }),
      ).toBeInTheDocument();
    });

    const hero = screen.getByRole("region", {
      name: "Featured performance: Earth and Sky and Sea",
    });

    expect(within(hero).getByText("Declined")).toBeInTheDocument();
    expect(
      within(hero).getByText(
        "You are marked as not attending this performance cycle. Linked rehearsals are excluded from your schedule.",
      ),
    ).toBeInTheDocument();
    expect(
      within(hero).getByText(
        "Self-service RSVP is closed for this concert. Contact a director or roster manager if your availability has changed.",
      ),
    ).toBeInTheDocument();
    expect(within(hero).queryByText("Rehearsals Remaining")).not.toBeInTheDocument();
    expect(within(hero).queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("opens practice player when Open Practice Player button in concert hero is clicked", async () => {
    const dashboardWithConcert: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "",
          details: "",
          directRsvp: "Yes",
          durationMinutes: 120,
          featuredAssignments: [],
          id: "concert-1",
          inheritedFromParent: false,
          location: "Hall",
          practice: {
            sourceEventId: "concert-1",
            status: "available",
            trackCount: 5,
          },
          publicGraphicFileId: null,
          resolvedRsvp: "Yes",
          rsvpDeadlineAt: null,
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpNote: "",
          rsvpSelfServiceOpen: true,
          seating: { status: "not_published" },
          setList: [],
          startsAt: "2026-12-10T19:00:00Z",
          title: "Holiday Gala",
          type: "Performance",
          venueAddress: "",
          venueName: "Hall",
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValue(dashboardWithConcert);
    vi.spyOn(authApi_memberDashboard, "getMemberPracticeLink").mockResolvedValueOnce(
      "https://test.chorus.app/practice/concert-1",
    );

    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign: assignSpy,
        hash: "",
        href: "http://localhost:3000/account",
        origin: "http://localhost:3000",
        search: "",
      },
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Open Practice Player for Holiday Gala" }),
      ).toBeInTheDocument();
    });

    const heroButton = screen.getByRole("button", {
      name: "Open Practice Player for Holiday Gala",
    });
    fireEvent.click(heroButton);

    await waitFor(() => {
      expect(authApi.getMemberPracticeLink).toHaveBeenCalledWith("concert-1");
      expect(assignSpy).toHaveBeenCalledWith("https://test.chorus.app/practice/concert-1");
    });

    expect(heroButton).toBeDisabled();
    expect(heroButton).toHaveTextContent("Opening…");

    // Returning to the dashboard after closing player on mobile restores page via pageshow (bfcache)
    act(() => {
      fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    });

    await waitFor(() => {
      expect(heroButton).toBeEnabled();
    });
    expect(heroButton).toHaveTextContent("Open Practice Player");
  });

  it("resets concert hero practice button to ready state when fallback timeout fires", async () => {
    vi.useFakeTimers();
    try {
      const dashboardWithConcert: MemberDashboardResponse = {
        ...mockDashboard,
        events: [
          {
            attendanceWarning: null,
            callTime: "",
            details: "",
            directRsvp: "Yes",
            durationMinutes: 120,
            featuredAssignments: [],
            id: "concert-2",
            inheritedFromParent: false,
            location: "Hall",
            practice: {
              sourceEventId: "concert-2",
              status: "available",
              trackCount: 3,
            },
            publicGraphicFileId: null,
            resolvedRsvp: "Yes",
            rsvpDeadlineAt: null,
            rsvpDeadlineDate: null,
            rsvpDeadlinePassed: false,
            rsvpNote: "",
            rsvpSelfServiceOpen: true,
            seating: { status: "not_published" },
            setList: [],
            startsAt: "2026-12-10T19:00:00Z",
            title: "Winter Festival",
            type: "Performance",
            venueAddress: "",
            venueName: "Hall",
          },
        ],
      };

      vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValue(
        dashboardWithConcert,
      );
      vi.spyOn(authApi_memberDashboard, "getMemberPracticeLink").mockResolvedValue(
        "https://test.chorus.app/practice/concert-2",
      );

      const assignSpy = vi.fn();
      Object.defineProperty(window, "location", {
        configurable: true,
        value: {
          assign: assignSpy,
          hash: "",
          href: "http://localhost:3000/account",
          origin: "http://localhost:3000",
          search: "",
        },
      });

      render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

      await act(async () => {
        await Promise.resolve();
      });

      const heroButton = screen.getByRole("button", {
        name: "Open Practice Player for Winter Festival",
      });

      await act(async () => {
        fireEvent.click(heroButton);
        await Promise.resolve();
      });

      expect(heroButton).toBeDisabled();
      expect(heroButton).toHaveTextContent("Opening…");

      // Advance past timeout fallback
      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(heroButton).toBeEnabled();
      expect(heroButton).toHaveTextContent("Open Practice Player");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders a compact closed RSVP badge and emergency cancellation button instead of disabled Attend/Decline buttons", async () => {
    const dashboardWithClosedEvent: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          attendanceWarning: null,
          callTime: "18:30",
          details: "",
          directRsvp: "Yes",
          durationMinutes: 90,
          featuredAssignments: [],
          id: "perf-closed-1",
          inheritedFromParent: false,
          isInvited: true,
          location: "Main Hall",
          otherEventRsvpMode: "response_requested",
          practice: {
            sourceEventId: "perf-closed-1",
            status: "available",
            trackCount: 4,
          },
          resolvedRsvp: "Yes",
          rsvpDeadlineAt: "2026-10-10T23:59:59Z",
          rsvpDeadlineDate: "2026-10-10",
          rsvpDeadlinePassed: true,
          rsvpEmergencyCancelOpen: true,
          rsvpNote: "",
          rsvpSelfServiceOpen: false,
          seating: { status: "not_published" },
          setList: [],
          startsAt: "2026-10-15T19:00:00Z",
          title: "Christmas Concert",
          type: "Performance",
          venueAddress: "123 Main St",
          venueName: "Main Hall",
          volunteerCount: 0,
          volunteerGoal: null,
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithClosedEvent,
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Christmas Concert" })).toBeInTheDocument();
    });

    const card = screen.getByRole("group", { name: "Christmas Concert" });
    expect(within(card).getByText("Attending")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Attend" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Emergency cancellation" })).toBeEnabled();
  });

  it("places the next upcoming performance series at the top above rehearsals and later performances", async () => {
    const baseEvent = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "Pending" as const,
      durationMinutes: 90,
      featuredAssignments: [],
      inheritedFromParent: false,
      location: "Crossroads Ministry Center",
      practice: { sourceEventId: null, status: "not_available" as const, trackCount: 0 },
      resolvedRsvp: "Pending" as const,
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" as const },
      setList: [],
      venueAddress: "",
      venueName: "Crossroads Ministry Center",
    };

    const dashboardWithSeries: MemberDashboardResponse = {
      ...mockDashboard,
      events: [
        {
          ...baseEvent,
          id: "rehearsal-1",
          startsAt: "2027-04-26T23:30:00Z",
          title: "April Rehearsal",
          type: "Rehearsal",
          venueName: "Choir Room",
        },
        {
          ...baseEvent,
          id: "rehearsal-2",
          startsAt: "2027-05-03T23:30:00Z",
          title: "Ham & Eggs 2027 Rehearsal",
          type: "Rehearsal",
          venueName: "Choir Room",
        },
        {
          ...baseEvent,
          id: "series-night-1",
          seriesId: "series-ham-eggs",
          seriesName: "Ham & Eggs 2027",
          startsAt: "2027-05-06T23:00:00Z",
          title: "Ham & Eggs 2027 Night 1",
          type: "Performance",
        },
        {
          ...baseEvent,
          id: "series-night-2",
          seriesId: "series-ham-eggs",
          seriesName: "Ham & Eggs 2027",
          startsAt: "2027-05-07T23:00:00Z",
          title: "Ham & Eggs 2027 Night 2",
          type: "Performance",
        },
        {
          ...baseEvent,
          id: "christmas-2027",
          startsAt: "2027-12-12T20:00:00Z",
          title: "Christmas Concert 2027",
          type: "Performance",
          venueName: "Fairfield Christian Church",
        },
      ],
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce(
      dashboardWithSeries,
    );

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    const seriesCard = await screen.findByRole("article", {
      name: "Ham & Eggs 2027 performance series",
    });
    const upcomingHeading = screen.getByRole("heading", { name: "Upcoming events" });
    const firstRehearsal = screen.getByText("April Rehearsal");
    const secondRehearsal = screen.getByText("Ham & Eggs 2027 Rehearsal");
    const christmasConcert = screen.getByText("Christmas Concert 2027");

    // Series card is featured once at the top above Upcoming events, rehearsals, and Christmas Concert.
    expect(
      screen.getAllByRole("article", { name: "Ham & Eggs 2027 performance series" }),
    ).toHaveLength(1);
    expect(
      seriesCard.compareDocumentPosition(upcomingHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      upcomingHeading.compareDocumentPosition(firstRehearsal) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      firstRehearsal.compareDocumentPosition(secondRehearsal) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      secondRehearsal.compareDocumentPosition(christmasConcert) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("features an earlier standalone performance in the hero when a performance series is later", async () => {
    const baseEvent = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "Pending" as const,
      durationMinutes: 90,
      featuredAssignments: [],
      inheritedFromParent: false,
      location: "Main Hall",
      practice: { sourceEventId: null, status: "not_available" as const, trackCount: 0 },
      resolvedRsvp: "Pending" as const,
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" as const },
      setList: [],
      venueAddress: "",
      venueName: "Main Hall",
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce({
      ...mockDashboard,
      events: [
        {
          ...baseEvent,
          id: "spring-solo",
          startsAt: "2027-03-15T23:00:00Z",
          title: "Spring Showcase",
          type: "Performance",
        },
        {
          ...baseEvent,
          id: "later-series-1",
          seriesId: "series-fall",
          seriesName: "Fall Series",
          startsAt: "2027-10-10T23:00:00Z",
          title: "Fall Series Night 1",
          type: "Performance",
        },
        {
          ...baseEvent,
          id: "later-series-2",
          seriesId: "series-fall",
          seriesName: "Fall Series",
          startsAt: "2027-10-11T23:00:00Z",
          title: "Fall Series Night 2",
          type: "Performance",
        },
      ],
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    const hero = await screen.findByRole("region", {
      name: "Featured performance: Spring Showcase",
    });
    const seriesCard = screen.getByRole("article", { name: "Fall Series performance series" });
    expect(
      hero.compareDocumentPosition(seriesCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("omits the empty upcoming events section when the only events are in the featured series", async () => {
    const baseEvent = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "Pending" as const,
      durationMinutes: 90,
      featuredAssignments: [],
      inheritedFromParent: false,
      location: "Main Hall",
      practice: { sourceEventId: null, status: "not_available" as const, trackCount: 0 },
      resolvedRsvp: "Pending" as const,
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" as const },
      setList: [],
      venueAddress: "",
      venueName: "Main Hall",
    };

    vi.spyOn(authApi_memberDashboard, "getMemberDashboard").mockResolvedValueOnce({
      ...mockDashboard,
      events: [
        {
          ...baseEvent,
          id: "only-series-1",
          seriesId: "series-only",
          seriesName: "Summer Series",
          startsAt: "2027-06-10T23:00:00Z",
          title: "Summer Series Night 1",
          type: "Performance",
        },
        {
          ...baseEvent,
          id: "only-series-2",
          seriesId: "series-only",
          seriesName: "Summer Series",
          startsAt: "2027-06-11T23:00:00Z",
          title: "Summer Series Night 2",
          type: "Performance",
        },
      ],
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    await screen.findByRole("article", { name: "Summer Series performance series" });
    expect(screen.queryByText("No upcoming events.")).not.toBeInTheDocument();
  });

  it("refreshes dashboard state immediately after bulk series RSVP", async () => {
    const baseEvent = {
      attendanceWarning: null,
      callTime: "",
      details: "",
      directRsvp: "Pending" as const,
      durationMinutes: 90,
      featuredAssignments: [],
      inheritedFromParent: false,
      location: "Crossroads Ministry Center",
      practice: { sourceEventId: null, status: "not_available" as const, trackCount: 0 },
      resolvedRsvp: "Pending" as const,
      rsvpDeadlineAt: null,
      rsvpDeadlineDate: null,
      rsvpDeadlinePassed: false,
      rsvpNote: "",
      rsvpSelfServiceOpen: true,
      seating: { status: "not_published" as const },
      seriesId: "series-ham-eggs",
      seriesName: "Ham & Eggs 2027",
      setList: [],
      type: "Performance" as const,
      venueAddress: "",
      venueName: "Crossroads Ministry Center",
    };

    const pendingEvents: MemberDashboardResponse["events"] = [
      {
        ...baseEvent,
        id: "night-1",
        startsAt: "2027-05-06T23:00:00Z",
        title: "Ham & Eggs Night 1",
      },
      {
        ...baseEvent,
        id: "night-2",
        startsAt: "2027-05-07T23:00:00Z",
        title: "Ham & Eggs Night 2",
      },
      {
        ...baseEvent,
        id: "night-3",
        startsAt: "2027-05-08T19:00:00Z",
        title: "Ham & Eggs Night 3",
      },
    ];

    const attendingEvents: MemberDashboardResponse["events"] = pendingEvents.map((event) => ({
      ...event,
      directRsvp: "Yes",
      resolvedRsvp: "Yes",
    }));

    const loadSpy = vi
      .spyOn(authApi_memberDashboard, "getMemberDashboard")
      .mockResolvedValueOnce({ ...mockDashboard, events: pendingEvents })
      .mockResolvedValueOnce({ ...mockDashboard, events: attendingEvents });

    const bulkRsvpSpy = vi.spyOn(authApi_singer, "setMySeriesRsvp").mockResolvedValueOnce({
      requestId: "req-series-1",
      results: [
        { eventId: "night-1", rsvp: "Yes", status: "updated" },
        { eventId: "night-2", rsvp: "Yes", status: "updated" },
        { eventId: "night-3", rsvp: "Yes", status: "updated" },
      ],
      seriesId: "series-ham-eggs",
    });

    render(<DashboardView accessStatus="ready" enabled={true} navigate={vi.fn()} />);

    const attendAllButton = await screen.findByRole("button", { name: "Attend all 3" });
    fireEvent.click(attendAllButton);

    await waitFor(() => {
      expect(bulkRsvpSpy).toHaveBeenCalledWith("series-ham-eggs", [
        { eventId: "night-1", rsvp: "Yes", rsvpNote: "" },
        { eventId: "night-2", rsvp: "Yes", rsvpNote: "" },
        { eventId: "night-3", rsvp: "Yes", rsvpNote: "" },
      ]);
      expect(loadSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText("ATTENDING ALL 3")).toBeInTheDocument();
      expect(screen.getByText("Your RSVPs were updated.")).toBeInTheDocument();
    });
  });
});
