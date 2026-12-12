import { describe, expect, it } from "vitest";

import {
  organizationAttendanceRowSchema,
  organizationAttendanceUpdateSchema,
  organizationEventFieldsSchema,
  organizationEventRequestSchema,
  organizationEventSchema,
  organizationRosterConfigurationRequestSchema,
  publicQuickRsvpRequestSchema,
  publicRsvpDetailsResponseSchema,
  singerEventSchema,
  singerRsvpRequestSchema,
} from "./index";

describe("organization event contracts", () => {
  const venueId = "22222222-2222-4222-8222-222222222222";
  const baseValidEvent = {
    rsvpDeadlineDate: "2026-10-10",
    startsAt: "2026-10-15T19:30:00Z",
    title: "Fall Concert",
    type: "Performance" as const,
    venueId,
  };

  it("accepts immediate sales and requires a scheduled opening before a ticketed performance", () => {
    const event = { ...baseValidEvent, isTicketingEnabled: true };
    const opening = new Date(Date.parse(event.startsAt) - 60000).toISOString();
    expect(organizationEventRequestSchema.parse(event).ticketSalesOpenAt).toBeUndefined();
    expect(
      organizationEventRequestSchema.parse({ ...event, ticketSalesOpenAt: null }).ticketSalesOpenAt,
    ).toBeNull();
    expect(
      organizationEventRequestSchema.parse({ ...event, ticketSalesOpenAt: opening })
        .ticketSalesOpenAt,
    ).toBe(opening);
    for (const ticketSalesOpenAt of [
      "invalid",
      event.startsAt,
      new Date(Date.parse(event.startsAt) + 60000).toISOString(),
    ]) {
      expect(
        organizationEventRequestSchema.safeParse({ ...event, ticketSalesOpenAt }).success,
      ).toBe(false);
    }
    expect(
      organizationEventRequestSchema.safeParse({ ...baseValidEvent, ticketSalesOpenAt: opening })
        .success,
    ).toBe(false);
  });

  it("defaults setListDefaultTransitionSeconds to 0 when omitted", () => {
    const parsedFields = organizationEventFieldsSchema.parse(baseValidEvent);
    expect(parsedFields.setListDefaultTransitionSeconds).toBe(0);

    const parsedRequest = organizationEventRequestSchema.parse(baseValidEvent);
    expect(parsedRequest.setListDefaultTransitionSeconds).toBe(0);

    const parsedEvent = organizationEventSchema.parse({
      ...baseValidEvent,
      createdAt: "2026-10-01T00:00:00Z",
      id: "11111111-1111-4111-8111-111111111111",
      updatedAt: "2026-10-01T00:00:00Z",
    });
    expect(parsedEvent.setListDefaultTransitionSeconds).toBe(0);
  });

  it("persists valid integer seconds", () => {
    const parsed = organizationEventRequestSchema.parse({
      ...baseValidEvent,
      setListDefaultTransitionSeconds: 45,
    });
    expect(parsed.setListDefaultTransitionSeconds).toBe(45);

    const upper = organizationEventRequestSchema.parse({
      ...baseValidEvent,
      setListDefaultTransitionSeconds: 3_600,
    });
    expect(upper.setListDefaultTransitionSeconds).toBe(3_600);
  });

  it("rejects negative values", () => {
    expect(() =>
      organizationEventRequestSchema.parse({
        ...baseValidEvent,
        setListDefaultTransitionSeconds: -1,
      }),
    ).toThrow();
  });

  it("rejects out-of-range values", () => {
    expect(() =>
      organizationEventRequestSchema.parse({
        ...baseValidEvent,
        setListDefaultTransitionSeconds: 3_601,
      }),
    ).toThrow();
  });

  it("rejects non-integer values", () => {
    expect(() =>
      organizationEventRequestSchema.parse({
        ...baseValidEvent,
        setListDefaultTransitionSeconds: 15.5,
      }),
    ).toThrow();
  });

  it("requires a saved venue on new Performance saves", () => {
    const missing = organizationEventRequestSchema.safeParse({
      ...baseValidEvent,
      venueId: null,
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues.some((issue) => issue.path.join(".") === "venueId")).toBe(true);
    }
    const omitted = organizationEventRequestSchema.safeParse({
      advancePriceCents: 0,
      callTime: "",
      dayOfPriceCents: 0,
      details: "",
      doorsOpenTime: "",
      durationMinutes: null,
      isTicketingEnabled: false,
      location: "",
      parentPerformanceId: null,
      publicDetails: "",
      publicGraphicFileId: null,
      publishOnWebsite: false,
      rsvpDeadlineDate: "2026-10-10",
      rsvpFollowUpLeadHours: null,
      rsvpFollowUpMode: "inherit",
      setList: [],
      setListApproved: false,
      setListDefaultTransitionSeconds: 0,
      startsAt: "2026-10-15T19:30:00Z",
      ticketCapacity: null,
      title: "No Venue",
      type: "Performance",
    });
    // venueId defaults to null, which must be rejected with a venueId path.
    expect(omitted.success).toBe(false);
    if (!omitted.success) {
      expect(omitted.error.issues.some((issue) => issue.path.join(".") === "venueId")).toBe(true);
    }
  });

  it("requires a saved venue on new Rehearsal saves", () => {
    const result = organizationEventRequestSchema.safeParse({
      startsAt: "2026-10-16T19:00:00Z",
      title: "Sectional",
      type: "Rehearsal",
      venueId: null,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "venueId")).toBe(true);
    }
  });

  it("keeps ancillary ticket fields optional when ticketing is enabled", () => {
    const parsed = organizationEventRequestSchema.parse({
      ...baseValidEvent,
      isTicketingEnabled: true,
      ticketCapacity: null,
    });
    expect(parsed.ticketCapacity).toBeNull();
    expect(parsed.advancePriceCents).toBe(0);
  });

  it("enforces conditional RSVP logic for Performances", () => {
    const missingDeadline = organizationEventRequestSchema.safeParse({
      ...baseValidEvent,
      rsvpDeadlineDate: null,
    });
    expect(missingDeadline.success).toBe(false);

    const rehearsalWithDeadline = organizationEventRequestSchema.safeParse({
      startsAt: "2026-10-16T19:00:00Z",
      title: "Rehearsal",
      type: "Rehearsal",
      venueId,
      rsvpDeadlineDate: "2026-10-10",
    });
    expect(rehearsalWithDeadline.success).toBe(false);
  });

  it("accepts historical null venues on the read schema", () => {
    const parsedFields = organizationEventFieldsSchema.parse({
      ...baseValidEvent,
      venueId: null,
    });
    expect(parsedFields.venueId).toBeNull();

    const parsedEvent = organizationEventSchema.parse({
      ...baseValidEvent,
      createdAt: "2026-10-01T00:00:00Z",
      id: "11111111-1111-4111-8111-111111111111",
      updatedAt: "2026-10-01T00:00:00Z",
      venueId: null,
    });
    expect(parsedEvent.venueId).toBeNull();
  });
});

describe("member event score availability", () => {
  it.each([undefined, false, true])("preserves optional availability %s", (scoreAvailable) => {
    const item = singerEventSchema.shape.setList.parse([
      { title: "Opening Song", scoreAvailable },
    ])[0];
    expect(item?.scoreAvailable).toBe(scoreAvailable);
  });

  it("rejects non-boolean availability", () => {
    expect(
      singerEventSchema.shape.setList.safeParse([{ title: "Opening Song", scoreAvailable: "yes" }])
        .success,
    ).toBe(false);
  });
});

describe("attendance warning response compatibility", () => {
  const row = {
    attendance: "Pending",
    displayName: "Singer",
    profileId: "11111111-1111-4111-8111-111111111111",
    rsvp: "Yes",
    updatedAt: null,
  };
  it.each([
    undefined,
    null,
    { missedRehearsals: 3, threshold: 2, totalRehearsals: 5, status: "warning" },
  ])("accepts warning state %j", (attendanceWarning) => {
    expect(
      organizationAttendanceRowSchema.parse({ ...row, attendanceWarning }).attendanceWarning,
    ).toEqual(attendanceWarning);
  });
  it("accepts older responses with no warning field", () => {
    expect(organizationAttendanceRowSchema.parse(row).attendanceWarning).toBeUndefined();
  });
  it("rejects malformed warning counts", () => {
    expect(
      organizationAttendanceRowSchema.safeParse({
        ...row,
        attendanceWarning: {
          missedRehearsals: -1,
          threshold: 2,
          totalRehearsals: 5,
          status: "warning",
        },
      }).success,
    ).toBe(false);
  });

  describe("organizationAttendanceUpdateSchema", () => {
    const validProfileId = "33333333-3333-4333-8333-333333333333";

    it("accepts update without expectedUpdatedAt", () => {
      const parsed = organizationAttendanceUpdateSchema.parse({
        attendance: "Present",
        profileId: validProfileId,
      });
      expect(parsed).toEqual({
        attendance: "Present",
        profileId: validProfileId,
      });
    });

    it("accepts update with null or ISO datetime expectedUpdatedAt", () => {
      const withNull = organizationAttendanceUpdateSchema.parse({
        attendance: "Pending",
        expectedUpdatedAt: null,
        profileId: validProfileId,
      });
      expect(withNull.expectedUpdatedAt).toBeNull();

      const withIso = organizationAttendanceUpdateSchema.parse({
        attendance: "Absent",
        expectedUpdatedAt: "2026-10-28T18:00:00.000Z",
        profileId: validProfileId,
      });
      expect(withIso.expectedUpdatedAt).toBe("2026-10-28T18:00:00.000Z");
    });

    it("rejects invalid expectedUpdatedAt", () => {
      expect(
        organizationAttendanceUpdateSchema.safeParse({
          attendance: "Present",
          expectedUpdatedAt: "not-a-datetime",
          profileId: validProfileId,
        }).success,
      ).toBe(false);
    });
  });

  describe("emergency cancellation RSVP contracts", () => {
    it("defaults rsvpEmergencyCancelEnabled to true when omitted and preserves explicit false", () => {
      const baseConfig = {
        rosterStructure: "sections_only" as const,
        sections: [{ code: "S", color: "#1b4d3e", name: "Sopranos", trackOnly: false }],
      };
      expect(
        organizationRosterConfigurationRequestSchema.parse(baseConfig).rsvpEmergencyCancelEnabled,
      ).toBe(true);
      expect(
        organizationRosterConfigurationRequestSchema.parse({
          ...baseConfig,
          rsvpEmergencyCancelEnabled: false,
        }).rsvpEmergencyCancelEnabled,
      ).toBe(false);
    });

    it("defaults emergencyCancel to false on singer and public quick RSVP requests", () => {
      expect(singerRsvpRequestSchema.parse({ rsvp: "No" }).emergencyCancel).toBe(false);
      expect(
        singerRsvpRequestSchema.parse({ emergencyCancel: true, rsvp: "No", rsvpNote: "Sick" })
          .emergencyCancel,
      ).toBe(true);
      expect(publicQuickRsvpRequestSchema.parse({ rsvp: "No", token: "tok" }).emergencyCancel).toBe(
        false,
      );
      expect(
        publicQuickRsvpRequestSchema.parse({
          emergencyCancel: true,
          rsvp: "No",
          rsvpNote: "Car trouble",
          token: "tok",
        }).emergencyCancel,
      ).toBe(true);
    });

    it("defaults canEmergencyCancel to false on public RSVP details responses", () => {
      const baseDetails = {
        canSubmit: false,
        event: {
          callTime: "18:30",
          details: "",
          durationMinutes: 120,
          id: "11111111-1111-4111-8111-111111111111",
          location: "Hall",
          startsAt: "2026-10-15T19:30:00Z",
          timezone: "America/New_York",
          title: "Fall Concert",
          type: "Performance" as const,
          venueAddress: "123 Main St",
          venueName: "Hall",
        },
        profileId: "22222222-2222-4222-8222-222222222222",
        profileName: "Pat Singer",
        rsvp: "Yes" as const,
        rsvpNote: "",
      };
      expect(publicRsvpDetailsResponseSchema.parse(baseDetails).canEmergencyCancel).toBe(false);
      expect(
        publicRsvpDetailsResponseSchema.parse({ ...baseDetails, canEmergencyCancel: true })
          .canEmergencyCancel,
      ).toBe(true);
    });
  });

  describe("Performance processing exemptions", () => {
    const validPerformance = {
      startsAt: "2027-06-20T19:00:00Z",
      title: "Optional Summer Sing",
      type: "Performance" as const,
      venueId: "33333333-3333-4333-8333-333333333333",
    };

    it("defaults both exemption flags to false", () => {
      const parsed = organizationEventFieldsSchema.parse({
        ...validPerformance,
        rsvpDeadlineDate: "2027-06-13",
      });
      expect(parsed.exemptFromDonationsProcessing).toBe(false);
      expect(parsed.exemptFromRsvpProcessing).toBe(false);
    });

    it("allows a Performance exempt from RSVP processing without an RSVP deadline", () => {
      const parsed = organizationEventRequestSchema.parse({
        ...validPerformance,
        exemptFromDonationsProcessing: true,
        exemptFromRsvpProcessing: true,
        rsvpDeadlineDate: null,
      });
      expect(parsed.exemptFromDonationsProcessing).toBe(true);
      expect(parsed.exemptFromRsvpProcessing).toBe(true);
      expect(parsed.rsvpDeadlineDate).toBeNull();
    });

    it("rejects RSVP deadline or enabled RSVP follow-up on an RSVP-exempt Performance", () => {
      const withDeadline = organizationEventRequestSchema.safeParse({
        ...validPerformance,
        exemptFromRsvpProcessing: true,
        rsvpDeadlineDate: "2027-06-13",
      });
      expect(withDeadline.success).toBe(false);

      const withFollowUp = organizationEventRequestSchema.safeParse({
        ...validPerformance,
        exemptFromRsvpProcessing: true,
        rsvpDeadlineDate: null,
        rsvpFollowUpLeadHours: 24,
        rsvpFollowUpMode: "enabled",
      });
      expect(withFollowUp.success).toBe(false);
    });

    it("rejects processing exemptions on Rehearsal and Other events", () => {
      const rehearsalExempt = organizationEventRequestSchema.safeParse({
        ...validPerformance,
        exemptFromDonationsProcessing: true,
        type: "Rehearsal",
      });
      expect(rehearsalExempt.success).toBe(false);

      const otherExempt = organizationEventRequestSchema.safeParse({
        ...validPerformance,
        exemptFromRsvpProcessing: true,
        type: "Other",
      });
      expect(otherExempt.success).toBe(false);
    });
  });
});
