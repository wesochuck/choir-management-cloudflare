import { describe, expect, it } from "vitest";

import {
  determineCommunicationPlaceholderContext,
  extractCommunicationPlaceholders,
  getRsvpClosedCommunicationWarning,
  getRsvpIneligibleRecipientsWarning,
  isPlaceholderCompatibleWithAudience,
  isPlaceholderCompatibleWithChannel,
  removeCommunicationPlaceholder,
  templateMatchesCommunicationContext,
  validateCommunicationContext,
  visibleCommunicationPlaceholders,
  findCommunicationPlaceholderDefinition,
  type CommunicationAudienceLike,
} from "./communicationPlaceholders";

function audience(
  targetAudiences: CommunicationAudienceLike["targetAudiences"],
  eventId: string | null = null,
): CommunicationAudienceLike {
  return {
    eventId,
    targetAudiences,
  };
}

function getDef(tag: string) {
  const def = findCommunicationPlaceholderDefinition(tag);
  if (!def) {
    throw new Error(`Missing placeholder definition for ${tag}`);
  }
  return def;
}

describe("communicationPlaceholders domain logic", () => {
  describe("safe intersection audience compatibility", () => {
    it("allows member-only RSVP link for Members only, but rejects for Ticket Buyers or mixed audiences", () => {
      const rsvpDef = getDef("{{RSVP_LINKS}}");
      expect(rsvpDef).toBeDefined();

      expect(isPlaceholderCompatibleWithAudience(rsvpDef, ["Members"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(rsvpDef, ["Ticket Buyers"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(rsvpDef, ["Donors"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(rsvpDef, ["Members", "Ticket Buyers"])).toBe(
        false,
      );
      expect(isPlaceholderCompatibleWithAudience(rsvpDef, ["Members", "Donors"])).toBe(false);
    });

    it("allows practice player link for Members only and rejects for mixed audiences", () => {
      const playerDef = getDef("{{PLAYER_LINK}}");
      expect(playerDef).toBeDefined();

      expect(isPlaceholderCompatibleWithAudience(playerDef, ["Members"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(playerDef, ["Ticket Buyers"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(playerDef, ["Members", "Ticket Buyers"])).toBe(
        false,
      );
    });

    it("restricts internal event details to Members only and rejects Contacts, Ticket Buyers, Donors, and mixed audiences", () => {
      const detailsDef = getDef("{eventInternalDetails}");
      expect(detailsDef.label).toBe("Internal details");
      expect(findCommunicationPlaceholderDefinition("{eventDetails}")?.tag).toBe(
        "{eventInternalDetails}",
      );
      expect(findCommunicationPlaceholderDefinition("{{eventDetails}}")?.tag).toBe(
        "{eventInternalDetails}",
      );
      expect(findCommunicationPlaceholderDefinition("{{eventInternalDetails}}")?.tag).toBe(
        "{eventInternalDetails}",
      );

      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Members"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Contacts"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Ticket Buyers"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Donors"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Members", "Contacts"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(detailsDef, ["Members", "Ticket Buyers"])).toBe(
        false,
      );
    });

    it("allows shared event fields for Members, Ticket Buyers, Contacts, and mixed audiences", () => {
      const eventTitleDef = getDef("{eventTitle}");
      const eventDateDef = getDef("{eventDate}");

      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Members"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Ticket Buyers"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Contacts"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Members", "Ticket Buyers"])).toBe(
        true,
      );
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Contacts", "Members"])).toBe(
        true,
      );
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Donors"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(eventTitleDef, ["Members", "Donors"])).toBe(false);

      expect(isPlaceholderCompatibleWithAudience(eventDateDef, ["Members", "Ticket Buyers"])).toBe(
        true,
      );
      expect(isPlaceholderCompatibleWithAudience(eventDateDef, ["Contacts"])).toBe(true);
    });

    it("allows ticket fields only for Ticket Buyers", () => {
      const ticketLinkDef = getDef("{{TICKET_LINK}}");
      const ticketEventListDef = getDef("{{TICKET_EVENT_LIST}}");
      const ticketQtyDef = getDef("{ticketQuantity}");

      expect(isPlaceholderCompatibleWithAudience(ticketLinkDef, ["Ticket Buyers"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(ticketEventListDef, ["Ticket Buyers"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(ticketLinkDef, ["Members"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(ticketEventListDef, ["Members"])).toBe(false);
      expect(isPlaceholderCompatibleWithAudience(ticketLinkDef, ["Members", "Ticket Buyers"])).toBe(
        false,
      );

      expect(isPlaceholderCompatibleWithAudience(ticketQtyDef, ["Ticket Buyers"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(ticketQtyDef, ["Members", "Ticket Buyers"])).toBe(
        false,
      );
    });

    it("describes bundle concerts with venue details and exposes the list only for bundle messages", () => {
      const content = "{{TICKET_EVENT_LIST}}";
      const context = determineCommunicationPlaceholderContext(content);
      const definition = getDef("{{TICKET_EVENT_LIST}}");
      const placeholders = visibleCommunicationPlaceholders(
        audience(["Ticket Buyers"]),
        "Email",
        context,
        content,
      );

      expect(context).toBe("bundle");
      expect(definition.description).toContain("date and time");
      expect(definition.description).toContain("address or event-location fallback");
      expect(placeholders.map(({ tag }) => tag)).toContain("{{TICKET_EVENT_LIST}}");
    });

    it("allows universal placeholders for any audience combination", () => {
      const recipientNameDef = getDef("{recipientName}");
      const orgNameDef = getDef("{organizationName}");

      expect(isPlaceholderCompatibleWithAudience(recipientNameDef, ["Members"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(recipientNameDef, ["Contacts"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(recipientNameDef, ["Ticket Buyers"])).toBe(true);
      expect(isPlaceholderCompatibleWithAudience(recipientNameDef, ["Donors"])).toBe(true);
      expect(
        isPlaceholderCompatibleWithAudience(recipientNameDef, [
          "Members",
          "Contacts",
          "Ticket Buyers",
          "Donors",
        ]),
      ).toBe(true);

      expect(isPlaceholderCompatibleWithAudience(orgNameDef, ["Members", "Ticket Buyers"])).toBe(
        true,
      );
    });

    it("recognizes legacy recipient tokens as the canonical recipient placeholder", () => {
      const recipientNameDef = getDef("{recipientName}");
      for (const token of [
        "{singerName}",
        "{{singerName}}",
        "{buyerName}",
        "{{buyerName}}",
        "{{recipientName}}",
      ]) {
        expect(findCommunicationPlaceholderDefinition(token)).toEqual(recipientNameDef);
      }
      expect(
        extractCommunicationPlaceholders(
          "Hi {recipientName}, {singerName}, {{singerName}}, {buyerName}, and {{buyerName}}",
        ),
      ).toEqual([
        "{recipientName}",
        "{singerName}",
        "{{singerName}}",
        "{buyerName}",
        "{{buyerName}}",
      ]);
    });
  });

  describe("channel compatibility", () => {
    it("validates channel restrictions for email-only placeholders", () => {
      const rsvpDef = getDef("{{RSVP_LINKS}}");
      expect(isPlaceholderCompatibleWithChannel(rsvpDef, "Email")).toBe(true);
      expect(isPlaceholderCompatibleWithChannel(rsvpDef, "SMS")).toBe(false);
      expect(isPlaceholderCompatibleWithChannel(rsvpDef, "Both")).toBe(false);
    });

    it("allows universal placeholders on all channels", () => {
      const recipientNameDef = getDef("{recipientName}");
      expect(isPlaceholderCompatibleWithChannel(recipientNameDef, "Email")).toBe(true);
      expect(isPlaceholderCompatibleWithChannel(recipientNameDef, "SMS")).toBe(true);
      expect(isPlaceholderCompatibleWithChannel(recipientNameDef, "Both")).toBe(true);
    });
  });

  describe("visibleCommunicationPlaceholders", () => {
    it("shows one canonical recipient token for each audience and mixed audiences", () => {
      for (const targetAudiences of [
        ["Members"],
        ["Contacts"],
        ["Ticket Buyers"],
        ["Donors"],
        ["Members", "Ticket Buyers", "Donors"],
      ]) {
        const recipientTags = visibleCommunicationPlaceholders(
          audience(targetAudiences),
          "Email",
          "standard",
        )
          .filter(({ category }) => category === "Recipient")
          .map(({ tag }) => tag);
        expect(recipientTags).toEqual(["{recipientName}"]);
      }
    });

    it("returns RSVP and player links for Members with an event on Email", () => {
      const placeholders = visibleCommunicationPlaceholders(
        audience(["Members"], "event-123"),
        "Email",
        "standard",
      );
      const tags = placeholders.map((p) => p.tag);
      expect(tags).toContain("{{RSVP_LINKS}}");
      expect(tags).toContain("{{PLAYER_LINK}}");
      expect(tags).toContain("{eventTitle}");
      expect(tags).toContain("{eventDate}");
      expect(tags).not.toContain("{{TICKET_LINK}}");
    });

    it("offers the public event ticket page to Ticket Buyers and Contacts with event context", () => {
      const placeholders = visibleCommunicationPlaceholders(
        audience(["Ticket Buyers", "Contacts"], null),
        "Email",
        "standard",
        "",
        "77777777-7777-4777-8777-777777777777",
      );
      expect(placeholders.map(({ tag }) => tag)).toContain("{{EVENT_TICKET_LINK}}");
      expect(placeholders.map(({ tag }) => tag)).not.toContain("{{TICKET_LINK}}");
    });

    it("excludes RSVP and player links when event is missing", () => {
      const placeholders = visibleCommunicationPlaceholders(
        audience(["Members"], null),
        "Email",
        "standard",
      );
      const tags = placeholders.map((p) => p.tag);
      expect(tags).not.toContain("{{RSVP_LINKS}}");
      expect(tags).not.toContain("{{PLAYER_LINK}}");
      expect(tags).not.toContain("{eventTitle}");
      expect(tags).toContain("{recipientName}");
      expect(tags).not.toContain("{singerName}");
      expect(tags).not.toContain("{buyerName}");
      expect(tags).toContain("{organizationName}");
    });

    it("excludes RSVP when Ticket Buyers are included in mixed audience", () => {
      const placeholders = visibleCommunicationPlaceholders(
        audience(["Members", "Ticket Buyers"], "event-123"),
        "Email",
        "standard",
      );
      const tags = placeholders.map((p) => p.tag);
      expect(tags).not.toContain("{{RSVP_LINKS}}");
      expect(tags).not.toContain("{{PLAYER_LINK}}");
      expect(tags).toContain("{eventTitle}");
      expect(tags).toContain("{eventDate}");
      expect(tags).not.toContain("{{TICKET_LINK}}");
    });

    it("shows upcoming performances for all Email audiences without requiring an event and hides it on SMS or Both", () => {
      for (const targetAudiences of [
        ["Members"],
        ["Contacts"],
        ["Ticket Buyers"],
        ["Donors"],
        ["Members", "Contacts"],
      ]) {
        const emailTags = visibleCommunicationPlaceholders(
          audience(targetAudiences, null),
          "Email",
          "standard",
        ).map(({ tag }) => tag);
        expect(emailTags).toContain("{{UPCOMING_PERFORMANCES}}");
      }

      for (const channel of ["SMS", "Both"] as const) {
        const tags = visibleCommunicationPlaceholders(
          audience(["Members", "Contacts"], null),
          channel,
          "standard",
        ).map(({ tag }) => tag);
        expect(tags).not.toContain("{{UPCOMING_PERFORMANCES}}");
      }
    });
  });

  describe("validateCommunicationContext", () => {
    it("allows upcoming performances on Email without an event when upcoming performances exist", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Members", "Contacts"], null),
        channel: "Email",
        contentMarkdown: "Here is our season:\n\n{{UPCOMING_PERFORMANCES}}",
        subject: "Upcoming performances",
        upcomingPerformanceCount: 2,
      });
      expect(issues).toEqual([]);
    });

    it("flags upcoming performances when no matching upcoming performances exist", () => {
      const externalIssues = validateCommunicationContext({
        audience: audience(["Members", "Contacts"], null),
        channel: "Email",
        contentMarkdown: "{{UPCOMING_PERFORMANCES}}",
        subject: "Upcoming performances",
        upcomingPerformanceCount: 0,
      });
      expect(externalIssues).toHaveLength(1);
      expect(externalIssues[0]?.code).toBe("no_upcoming_performances");
      expect(externalIssues[0]?.placeholder).toBe("{{UPCOMING_PERFORMANCES}}");
      expect(externalIssues[0]?.message).toContain("Publish a performance");

      const memberIssues = validateCommunicationContext({
        audience: audience(["Members"], null),
        channel: "Email",
        contentMarkdown: "{{UPCOMING_PERFORMANCES}}",
        subject: "Upcoming performances",
        upcomingPerformanceCount: 0,
      });
      expect(memberIssues).toHaveLength(1);
      expect(memberIssues[0]?.code).toBe("no_upcoming_performances");
      expect(memberIssues[0]?.message).toContain("Add a performance");
    });

    it("flags upcoming performances when used in the subject line or on SMS/Both", () => {
      const subjectIssues = validateCommunicationContext({
        audience: audience(["Members"], null),
        channel: "Email",
        contentMarkdown: "See below.",
        subject: "Season: {{UPCOMING_PERFORMANCES}}",
        upcomingPerformanceCount: 2,
      });
      expect(subjectIssues).toHaveLength(1);
      expect(subjectIssues[0]?.code).toBe("incompatible_context");
      expect(subjectIssues[0]?.message).toContain("subject line");

      const smsIssues = validateCommunicationContext({
        audience: audience(["Members"], null),
        channel: "SMS",
        contentMarkdown: "{{UPCOMING_PERFORMANCES}}",
        subject: "",
        upcomingPerformanceCount: 2,
      });
      expect(smsIssues).toHaveLength(1);
      expect(smsIssues[0]?.code).toBe("incompatible_channel");
    });
    it("returns no issues for valid message with Members, event, and RSVP", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Members"], "event-123"),
        channel: "Email",
        contentMarkdown: "Please RSVP: {{RSVP_LINKS}} for {eventTitle}",
        subject: "Rehearsal notice",
      });
      expect(issues).toHaveLength(0);
    });

    it("uses the promotion target as event placeholder context without coupling it to the audience filter", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Ticket Buyers", "Contacts"]),
        channel: "Email",
        contentMarkdown: "Join us for {eventTitle} on {eventDate}.",
        eventId: "event-123",
        subject: "Invitation",
      });
      expect(issues).toEqual([]);
      expect(
        visibleCommunicationPlaceholders(
          audience(["Ticket Buyers", "Contacts"]),
          "Email",
          "standard",
          "",
          "event-123",
        ).map((placeholder) => placeholder.tag),
      ).toContain("{eventTitle}");
    });

    it("uses eventPromotion metadata to provide event context for event placeholders and ticket page links", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Ticket Buyers", "Contacts"], null),
        channel: "Email",
        contentMarkdown: "Join us for {eventTitle} on {eventDate}.\n\n{{EVENT_TICKET_LINK}}",
        eventPromotion: {
          announcementKind: "initial",
          eventId: "event-456",
          parentMessageId: null,
        },
        subject: "Tickets for {eventTitle}",
      });
      expect(issues).toEqual([]);
    });

    it("flags EVENT_TICKET_LINK as event_required when no event context or promotion is present", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Ticket Buyers", "Contacts"], null),
        channel: "Email",
        contentMarkdown: "Join us: {{EVENT_TICKET_LINK}}",
        subject: "Tickets",
      });
      expect(issues).toHaveLength(1);
      expect(issues[0]?.code).toBe("event_required");
      expect(issues[0]?.placeholder).toBe("{{EVENT_TICKET_LINK}}");
    });

    it("returns no issues for legacy recipient aliases with buyer and donor audiences", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Ticket Buyers", "Donors"]),
        channel: "Email",
        contentMarkdown: "Hello {{singerName}} and {buyerName}.",
        subject: "Hello {singerName}",
      });
      expect(issues).toEqual([]);
    });

    it("returns incompatible_audience issue when mixed audience contains RSVP", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Members", "Ticket Buyers"], "event-123"),
        channel: "Email",
        contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
        subject: "Notice",
      });
      expect(issues).toHaveLength(1);
      const firstIssue = issues[0];
      expect(firstIssue).toBeDefined();
      expect(firstIssue?.code).toBe("incompatible_audience");
      expect(firstIssue?.placeholder).toBe("{{RSVP_LINKS}}");
      expect(firstIssue?.message).toContain("Ticket Buyers");
    });

    it("returns event_required issue when event is removed after inserting event placeholder", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Members"], null),
        channel: "Email",
        contentMarkdown: "Please RSVP: {{RSVP_LINKS}} for {eventTitle}",
        subject: "Notice",
      });
      expect(issues).toHaveLength(2);
      expect(issues.map((i) => i.code)).toEqual(["event_required", "event_required"]);
    });

    it("returns incompatible_channel issue when channel changed to SMS for email-only placeholder", () => {
      const issues = validateCommunicationContext({
        audience: audience(["Members"], "event-123"),
        channel: "SMS",
        contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
        subject: "Notice",
      });
      expect(issues).toHaveLength(1);
      const firstIssue = issues[0];
      expect(firstIssue).toBeDefined();
      expect(firstIssue?.code).toBe("incompatible_channel");
    });
  });

  describe("templateMatchesCommunicationContext", () => {
    it("matches template with RSVP for Members + Email + event", () => {
      const template = {
        channel: "Email" as const,
        contentMarkdown: "Hi {recipientName}, please RSVP: {{RSVP_LINKS}}",
        subject: "RSVP for {eventTitle}",
        title: "Rehearsal RSVP",
      };
      expect(
        templateMatchesCommunicationContext(template, audience(["Members"], "event-123"), "Email"),
      ).toBe(true);
      expect(
        templateMatchesCommunicationContext(
          template,
          audience(["Members", "Ticket Buyers"], "event-123"),
          "Email",
        ),
      ).toBe(false);
      expect(
        templateMatchesCommunicationContext(template, audience(["Members"], null), "Email"),
      ).toBe(false);
      expect(
        templateMatchesCommunicationContext(template, audience(["Members"], "event-123"), "SMS"),
      ).toBe(false);
    });

    it("matches saved templates that use either legacy recipient alias", () => {
      for (const token of [
        "{singerName}",
        "{{singerName}}",
        "{buyerName}",
        "{{buyerName}}",
      ] as const) {
        const template = {
          channel: "Email" as const,
          contentMarkdown: `Hello ${token}`,
          subject: "General announcement",
          title: "General Announcement",
        };
        expect(
          templateMatchesCommunicationContext(
            template,
            audience(["Members", "Ticket Buyers", "Donors"]),
            "Email",
          ),
        ).toBe(true);
      }
    });

    it("matches universal template for mixed audiences", () => {
      const template = {
        channel: "Email" as const,
        contentMarkdown: "Hi {singerName}, message from {organizationName}",
        subject: "General announcement",
        title: "General Announcement",
      };
      expect(
        templateMatchesCommunicationContext(
          template,
          audience(["Members", "Ticket Buyers"]),
          "Email",
        ),
      ).toBe(true);
    });
  });

  describe("removeCommunicationPlaceholder", () => {
    it("cleanly removes a placeholder from content", () => {
      const text = "Hello {recipientName},\n\nPlease RSVP: {{RSVP_LINKS}}\n\nThank you!";
      expect(removeCommunicationPlaceholder(text, "{{RSVP_LINKS}}")).toBe(
        "Hello {recipientName},\n\nPlease RSVP:\n\nThank you!",
      );
    });

    it("removes the exact legacy alias found in message content", () => {
      const text = "Hello {{singerName}}\n\nThank you {buyerName}!";
      const token = extractCommunicationPlaceholders(text).find((tag) => tag.startsWith("{{"));
      expect(token).toBe("{{singerName}}");
      expect(removeCommunicationPlaceholder(text, token ?? "")).toBe(
        "Hello\n\nThank you {buyerName}!",
      );
    });
  });

  describe("getRsvpClosedCommunicationWarning", () => {
    it("returns null when no event is selected, RSVP is open, or no RSVP placeholder is present", () => {
      expect(
        getRsvpClosedCommunicationWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          selectedEvent: null,
          subject: "Concert",
        }),
      ).toBeNull();

      expect(
        getRsvpClosedCommunicationWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          selectedEvent: {
            rsvpDeadlineDate: "2026-12-10",
            rsvpDeadlinePassed: false,
            rsvpSelfServiceOpen: true,
            title: "Winter Concert",
          },
          subject: "Concert",
        }),
      ).toBeNull();

      expect(
        getRsvpClosedCommunicationWarning({
          contentMarkdown: "Reminder for {eventTitle}",
          selectedEvent: {
            rsvpDeadlineDate: "2026-11-20",
            rsvpDeadlinePassed: true,
            rsvpSelfServiceOpen: false,
            title: "Winter Concert",
          },
          subject: "Concert",
        }),
      ).toBeNull();
    });

    it("returns a warning with the deadline date when the RSVP deadline has passed", () => {
      const warning = getRsvpClosedCommunicationWarning({
        contentMarkdown: "Please respond: {{RSVP_LINKS}}",
        selectedEvent: {
          rsvpDeadlineDate: "2026-11-20",
          rsvpDeadlinePassed: true,
          rsvpSelfServiceOpen: false,
          title: "Winter Concert",
        },
        subject: "Concert reminder",
      });

      expect(warning).toEqual({
        message:
          "Self-service RSVP is closed for Winter Concert (deadline was 2026-11-20). Recipients who open this link will see their recorded response and a closed-RSVP notice instead of the form.",
        placeholders: ["{{RSVP_LINKS}}"],
      });
    });

    it("returns a warning without a deadline date when self-service RSVP is closed without a deadline date", () => {
      const warning = getRsvpClosedCommunicationWarning({
        contentMarkdown: "Check your status: {rsvpLinks}",
        selectedEvent: {
          rsvpDeadlineDate: null,
          rsvpDeadlinePassed: false,
          rsvpSelfServiceOpen: false,
          title: "Dress Rehearsal",
        },
        subject: "Rehearsal",
      });

      expect(warning).toEqual({
        message:
          "Self-service RSVP is closed for Dress Rehearsal. Recipients who open this link will see their recorded response and a closed-RSVP notice instead of the form.",
        placeholders: ["{rsvpLinks}"],
      });
    });

    it("suppresses the warning when a blocking context issue already covers the same RSVP placeholder", () => {
      const warning = getRsvpClosedCommunicationWarning({
        contentMarkdown: "Please respond: {{RSVP_LINKS}}",
        contextIssues: [
          {
            code: "incompatible_channel",
            message: "RSVP link (no login) is only available for Email delivery.",
            placeholder: "{{RSVP_LINKS}}",
          },
        ],
        selectedEvent: {
          rsvpDeadlineDate: "2026-11-20",
          rsvpDeadlinePassed: true,
          rsvpSelfServiceOpen: false,
          title: "Winter Concert",
        },
        subject: "Concert reminder",
      });

      expect(warning).toBeNull();
    });

    it("returns a canceled-event message when the event is canceled", () => {
      const warning = getRsvpClosedCommunicationWarning({
        contentMarkdown: "Please respond: {{RSVP_LINKS}}",
        selectedEvent: {
          isCanceled: true,
          rsvpSelfServiceOpen: false,
          title: "Winter Concert",
          type: "Performance",
        },
        subject: "Update",
      });

      expect(warning).toEqual({
        message:
          "Winter Concert has been canceled, so RSVP responses are closed. Recipients who open this link will see a closed-RSVP notice instead of the form.",
        placeholders: ["{{RSVP_LINKS}}"],
      });
    });

    it("returns a turned-off message for Other events when otherEventRsvpMode is off", () => {
      const warning = getRsvpClosedCommunicationWarning({
        contentMarkdown: "Please respond: {{RSVP_LINKS}}",
        selectedEvent: {
          otherEventRsvpMode: "off",
          rsvpSelfServiceOpen: false,
          title: "Uniform Fitting",
          type: "Other",
        },
        subject: "Fitting info",
      });

      expect(warning).toEqual({
        message:
          "RSVPs are turned off for Uniform Fitting. Recipients who open this link will see a closed-RSVP notice instead of the form.",
        placeholders: ["{{RSVP_LINKS}}"],
      });
    });
  });

  describe("getRsvpIneligibleRecipientsWarning", () => {
    const oneRecipient = {
      missingVoicePartCount: 1,
      recipients: [
        {
          displayName: "Alex Rivera",
          profileId: "11111111-1111-4111-8111-111111111111",
          reason: "missing_voice_part" as const,
        },
      ],
    };

    const twoRecipients = {
      missingVoicePartCount: 2,
      recipients: [
        ...oneRecipient.recipients,
        {
          displayName: "Jordan Lee",
          profileId: "22222222-2222-4222-8222-222222222222",
          reason: "missing_voice_part" as const,
        },
      ],
    };

    it("returns a singular warning for Performance and plural warning for Rehearsal", () => {
      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          rsvpIneligible: oneRecipient,
          selectedEvent: { title: "Winter Concert", type: "Performance" },
          subject: "Concert reminder",
        }),
      ).toEqual({
        message:
          "1 email recipient in this audience has no voice part assigned and will be blocked from submitting an RSVP for Winter Concert. Assign a voice part to their profile or remove them from this message.",
        missingVoicePartCount: 1,
        placeholders: ["{{RSVP_LINKS}}"],
        recipients: oneRecipient.recipients,
      });

      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {rsvpLinks}",
          rsvpIneligible: twoRecipients,
          selectedEvent: { title: "Dress Rehearsal", type: "Rehearsal" },
          subject: "Rehearsal reminder",
        }),
      ).toEqual({
        message:
          "2 email recipients in this audience have no voice part assigned and will be blocked from submitting an RSVP for Dress Rehearsal. Assign a voice part to their profiles or remove them from this message.",
        missingVoicePartCount: 2,
        placeholders: ["{rsvpLinks}"],
        recipients: twoRecipients.recipients,
      });
    });

    it("returns null for Other events, zero count, missing event, or missing placeholder", () => {
      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          rsvpIneligible: oneRecipient,
          selectedEvent: { title: "Board Social", type: "Other" },
          subject: "Social",
        }),
      ).toBeNull();

      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          rsvpIneligible: { missingVoicePartCount: 0, recipients: [] },
          selectedEvent: { title: "Winter Concert", type: "Performance" },
          subject: "Concert",
        }),
      ).toBeNull();

      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          rsvpIneligible: oneRecipient,
          selectedEvent: null,
          subject: "Concert",
        }),
      ).toBeNull();

      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Just a reminder for {eventTitle}.",
          rsvpIneligible: oneRecipient,
          selectedEvent: { title: "Winter Concert", type: "Performance" },
          subject: "Concert",
        }),
      ).toBeNull();
    });

    it("suppresses the warning when a blocking context issue already covers the RSVP placeholder", () => {
      expect(
        getRsvpIneligibleRecipientsWarning({
          contentMarkdown: "Please RSVP: {{RSVP_LINKS}}",
          contextIssues: [
            {
              code: "incompatible_channel",
              message: "RSVP link (no login) is only available for Email delivery.",
              placeholder: "{{RSVP_LINKS}}",
            },
          ],
          rsvpIneligible: oneRecipient,
          selectedEvent: { title: "Winter Concert", type: "Performance" },
          subject: "Concert",
        }),
      ).toBeNull();
    });
  });
});
