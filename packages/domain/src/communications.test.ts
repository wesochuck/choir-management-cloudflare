import { describe, expect, it } from "vitest";

import {
  CommunicationRenderLimitError,
  ORGANIZATION_LOGO_RENDER_TOKEN,
  communicationDeliveryIssueGuidance,
  communicationDeliveryIssueKind,
  communicationDeliveryIssueLabel,
  communicationFailureCategory,
  communicationReach,
  formatCommunicationCalendarDate,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  formatCommunicationSetList,
  maskCommunicationDestination,
  renderCommunicationTemplate,
  renderOrganizationLogoPlaceholder,
  resolveCommunicationSetList,
  summarizeCommunicationDeliveries,
} from "./communications";
import { replaceUpcomingPerformancesPlaceholder } from "./upcomingPerformances";

describe("Organization communications", () => {
  it("calculates channel-specific reach without counting unreachable recipients", () => {
    const recipients = [
      { email: "email@example.test", phone: "" },
      { email: "", phone: "+1 555 123 4567" },
      { email: "both@example.test", phone: "+1 555 987 6543" },
      { email: "", phone: "" },
    ];
    expect(communicationReach(recipients, "Email")).toEqual({
      audienceOverLimit: false,
      both: 1,
      email: 2,
      sms: 2,
      ticketBuyerPurchasesOverLimit: 0,
      total: 2,
      undeliverableTicketBuyerPurchases: 0,
      unreachable: 2,
    });
    expect(communicationReach(recipients, "Both").total).toBe(3);
    expect(communicationReach(recipients, "Email", 2, 3).ticketBuyerPurchasesOverLimit).toBe(3);
  });

  it("masks destinations and categorizes raw provider failures", () => {
    expect(maskCommunicationDestination("person@example.test", "email")).toBe("p***@example.test");
    expect(maskCommunicationDestination("+1 (555) 123-4567", "sms")).toBe("***4567");
    expect(communicationFailureCategory("429 provider rate limit")).toBe("rate-limit");
    expect(communicationFailureCategory("credential unauthorized")).toBe("authentication");
  });

  it("renders canonical recipient names literally without replacement-token interpretation", () => {
    expect(renderCommunicationTemplate("Hello {recipientName}", "$& $1 $$")).toBe("Hello $& $1 $$");
    expect(renderCommunicationTemplate("Hello {recipientName}", "{buyerName}")).toBe(
      "Hello {buyerName}",
    );
  });

  it("supports both scalar placeholder styles", () => {
    expect(
      renderCommunicationTemplate(
        "Hello {recipientName}; {{recipientName}}; {{eventTitle}}",
        "Ada Alto",
        {
          eventTitle: "Spring Concert",
        },
      ),
    ).toBe("Hello Ada Alto; Ada Alto; Spring Concert");
  });

  it("supports both legacy recipient aliases in both brace styles", () => {
    expect(
      renderCommunicationTemplate(
        "Hi {singerName}, {{singerName}}; thank you {buyerName}, {{buyerName}}.",
        "Jane Buyer",
      ),
    ).toBe("Hi Jane Buyer, Jane Buyer; thank you Jane Buyer, Jane Buyer.");
  });

  it("renders eventInternalDetails and legacy eventDetails when populated and omits an empty Event details section", () => {
    const canonicalTemplate =
      "Hi {recipientName},\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\nThank you,\nChoir Management";
    const legacyTemplate =
      "Hi {recipientName},\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventDetails}\n\nThank you,\nChoir Management";

    expect(
      renderCommunicationTemplate(canonicalTemplate, "Ada Alto", {
        eventInternalDetails: "Bring black folders and enter through the side door.",
      }),
    ).toBe(
      "Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\n### Event details\n\nBring black folders and enter through the side door.\n\nThank you,\nChoir Management",
    );

    // Works when callers pass the legacy eventDetails key into a canonical template and vice versa.
    expect(
      renderCommunicationTemplate(canonicalTemplate, "Ada Alto", {
        eventDetails: "Bring black folders and enter through the side door.",
      }),
    ).toBe(
      "Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\n### Event details\n\nBring black folders and enter through the side door.\n\nThank you,\nChoir Management",
    );
    expect(
      renderCommunicationTemplate(legacyTemplate, "Ada Alto", {
        eventInternalDetails: "Bring black folders and enter through the side door.",
      }),
    ).toBe(
      "Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\n### Event details\n\nBring black folders and enter through the side door.\n\nThank you,\nChoir Management",
    );

    expect(
      renderCommunicationTemplate(canonicalTemplate, "Ada Alto", { eventInternalDetails: "" }),
    ).toBe("Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management");

    expect(
      renderCommunicationTemplate(legacyTemplate, "Ada Alto", { eventDetails: "   \n  " }),
    ).toBe("Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\nThank you,\nChoir Management");

    // Leaves the section intact when neither key is supplied in this render pass.
    expect(renderCommunicationTemplate(canonicalTemplate, "Ada Alto", {})).toBe(
      "Hi Ada Alto,\n\n{{RSVP_LINKS}}\n\n### Event details\n\n{eventInternalDetails}\n\nThank you,\nChoir Management",
    );

    // Inline placeholder without a heading still substitutes normally.
    expect(
      renderCommunicationTemplate("Notes: {eventInternalDetails}", "Ada Alto", {
        eventDetails: "",
      }),
    ).toBe("Notes: ");
  });

  it("renders organization logo placeholder with image, fallback text, or plain text for SMS", () => {
    expect(ORGANIZATION_LOGO_RENDER_TOKEN).toBe("\uE002ORGANIZATION_LOGO\uE003");

    expect(
      renderOrganizationLogoPlaceholder({
        channel: "email",
        logoUrl: "https://example.com/logo.png",
        organizationName: "Seattle Chorale",
      }),
    ).toContain('<img src="https://example.com/logo.png" alt="Seattle Chorale"');

    expect(
      renderOrganizationLogoPlaceholder({
        channel: "email",
        logoUrl: "/api/public/logo?v=1&org=2",
        organizationName: 'A & B "Choir" <test>',
      }),
    ).toBe(
      '<img src="/api/public/logo?v=1&amp;org=2" alt="A &amp; B &quot;Choir&quot; &lt;test&gt;" style="max-width:200px;height:auto;display:block;" />',
    );

    for (const unsafeUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//evil.example/logo.png",
      "/api/logo\\evil",
      "/api/logo\nevil",
      "/not-api/logo.png",
    ]) {
      expect(
        renderOrganizationLogoPlaceholder({
          channel: "email",
          logoUrl: unsafeUrl,
          organizationName: "A & B <Chorale>",
        }),
      ).toBe(
        '<span style="font-size:18px;font-weight:bold;color:#1b4d3e;">A &amp; B &lt;Chorale&gt;</span>',
      );
    }

    expect(
      renderOrganizationLogoPlaceholder({
        channel: "email",
        logoUrl: null,
        organizationName: "Seattle Chorale",
      }),
    ).toContain(
      '<span style="font-size:18px;font-weight:bold;color:#1b4d3e;">Seattle Chorale</span>',
    );

    expect(
      renderOrganizationLogoPlaceholder({
        channel: "sms",
        logoUrl: "https://example.com/logo.png",
        organizationName: "Seattle & Chorale <SMS>",
      }),
    ).toBe("Seattle & Chorale <SMS>");
  });

  it("summarizes delivery state without exposing raw errors or destinations", () => {
    const summary = summarizeCommunicationDeliveries("message-1", [
      {
        attempts: 1,
        channel: "email",
        destination: "person@example.test",
        failureDetail: "provider rejected secret payload",
        status: "failed",
        updatedAt: "2026-07-22T12:00:00.000Z",
      },
      {
        attempts: 1,
        channel: "sms",
        destination: "+15551234567",
        failureDetail: "",
        status: "sent",
        updatedAt: "2026-07-22T12:01:00.000Z",
      },
    ]);
    expect(summary.state).toBe("partial");
    expect(summary.failures[0]).toMatchObject({
      category: "provider-rejected",
      maskedDestination: "p***@example.test",
    });
    expect(JSON.stringify(summary)).not.toContain("secret payload");
    expect(JSON.stringify(summary)).not.toContain("person@example.test");
  });

  it("classifies delivery issue kinds, labels, and plain-English guidance", () => {
    expect(communicationDeliveryIssueKind("sent", "bounced")).toBe("bounced");
    expect(communicationDeliveryIssueKind("sent", "complained")).toBe("complained");
    expect(communicationDeliveryIssueKind("sent", "rejected")).toBe("rejected");
    expect(communicationDeliveryIssueKind("sent", "failed")).toBe("provider_failed");
    expect(communicationDeliveryIssueKind("failed", null)).toBe("failed");
    expect(communicationDeliveryIssueKind("sent", "delivered")).toBeNull();
    expect(communicationDeliveryIssueKind("sent", "deferred")).toBeNull();
    expect(communicationDeliveryIssueKind("suppressed", null)).toBeNull();

    expect(communicationDeliveryIssueLabel("bounced")).toBe("Bounced");
    expect(communicationDeliveryIssueLabel("complained")).toBe("Complained");
    expect(communicationDeliveryIssueLabel("rejected")).toBe("Rejected");
    expect(communicationDeliveryIssueLabel("provider_failed")).toBe("Provider failed");
    expect(communicationDeliveryIssueLabel("failed")).toBe("Failed");

    expect(
      communicationDeliveryIssueGuidance({ category: "invalid-destination", issueKind: "bounced" }),
    ).toContain("bounced");
    expect(
      communicationDeliveryIssueGuidance({
        category: "provider-rejected",
        issueKind: "complained",
      }),
    ).toContain("automatically suppressed");
    expect(
      communicationDeliveryIssueGuidance({ category: "rate-limit", issueKind: "failed" }),
    ).toContain("retry");
  });

  it("formats communication set lists with numbered songs, unnumbered intermissions, and empty fallback", () => {
    expect(
      formatCommunicationSetList([
        { title: " Adeste Fideles ", type: "song" },
        { title: "" },
        { title: 123 },
        { title: "No Announcements", type: "intermission" },
        { title: "God Rest You Merry, Gentlemen" },
      ]),
    ).toBe("**1.** Adeste Fideles\n— *No Announcements*\n**2.** God Rest You Merry, Gentlemen");

    expect(formatCommunicationSetList([])).toBe("Set list not published");
    expect(formatCommunicationSetList(null)).toBe("Set list not published");
    expect(formatCommunicationSetList(undefined)).toBe("Set list not published");
    expect(formatCommunicationSetList([{ title: "   " }])).toBe("Set list not published");
    expect(formatCommunicationSetList([], "")).toBe("");
  });

  it("falls back to the linked performance's published set list for rehearsals without a published set list", () => {
    const parentPublished = {
      isCanceled: false,
      setList: [{ title: "Winter Song" }, { title: "Finale" }],
      setListApproved: true,
      type: "Performance",
    };

    // Rehearsal with no set list inherits published parent set list
    expect(
      resolveCommunicationSetList(
        {
          parentPerformanceId: "perf-1",
          setList: [],
          setListApproved: false,
          type: "Rehearsal",
        },
        parentPublished,
      ),
    ).toEqual(parentPublished.setList);

    // Rehearsal with unpublished draft items also falls back to published parent set list
    expect(
      resolveCommunicationSetList(
        {
          parentPerformanceId: "perf-1",
          setList: [{ title: "Draft Warmup" }],
          setListApproved: false,
          type: "Rehearsal",
        },
        parentPublished,
      ),
    ).toEqual(parentPublished.setList);

    // Rehearsal with its own published set list keeps its own set list
    expect(
      resolveCommunicationSetList(
        {
          parentPerformanceId: "perf-1",
          setList: [{ title: "Sectional Focus" }],
          setListApproved: true,
          type: "Rehearsal",
        },
        parentPublished,
      ),
    ).toEqual([{ title: "Sectional Focus" }]);

    // Does not fall back when parent set list is unpublished or parent is canceled
    expect(
      resolveCommunicationSetList(
        {
          parentPerformanceId: "perf-1",
          setList: [],
          setListApproved: false,
          type: "Rehearsal",
        },
        { ...parentPublished, setListApproved: false },
      ),
    ).toEqual([]);
    expect(
      resolveCommunicationSetList(
        {
          parentPerformanceId: "perf-1",
          setList: [],
          setListApproved: false,
          type: "Rehearsal",
        },
        { ...parentPublished, isCanceled: true },
      ),
    ).toEqual([]);
  });

  it("enforces rendered-size budgets for body, subject, and upcoming performance expansions (SEC-01)", () => {
    const exactBody = renderCommunicationTemplate(
      "Hi {recipientName}: {setlist}",
      "Ada",
      { setlist: "- Song A\n- Song B" },
      { field: "body", maxLength: 25 },
    );
    expect(exactBody).toBe("Hi Ada: - Song A\n- Song B");
    expect(exactBody.length).toBe(25);

    expect(() =>
      renderCommunicationTemplate(
        "Hi {recipientName}: {setlist}!",
        "Ada",
        { setlist: "- Song A\n- Song B" },
        { field: "body", maxLength: 25 },
      ),
    ).toThrow(CommunicationRenderLimitError);

    try {
      renderCommunicationTemplate(
        "{setlist}".repeat(500),
        "Ada",
        { setlist: "X".repeat(100) },
        { field: "body", maxLength: 250 },
      );
      expect.unreachable("Expected repeated placeholder expansion to throw");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CommunicationRenderLimitError);
      if (error instanceof CommunicationRenderLimitError) {
        expect(error.code).toBe("communication_render_limit_exceeded");
        expect(error.field).toBe("body");
        expect(error.limit).toBe(250);
      }
    }

    const exactSubject = renderCommunicationTemplate(
      "Re: {eventTitle}",
      "Ada",
      { eventTitle: "Spring Gala" },
      { field: "subject", maxLength: 15 },
    );
    expect(exactSubject).toBe("Re: Spring Gala");
    expect(exactSubject.length).toBe(15);

    expect(() =>
      renderCommunicationTemplate(
        "Re: {eventTitle}!",
        "Ada",
        { eventTitle: "Spring Gala" },
        { field: "subject", maxLength: 15 },
      ),
    ).toThrow(CommunicationRenderLimitError);

    const exactUpcoming = replaceUpcomingPerformancesPlaceholder(
      "Shows:\n{{UPCOMING_PERFORMANCES}}",
      "- Gala",
      13,
    );
    expect(exactUpcoming).toBe("Shows:\n- Gala");
    expect(() =>
      replaceUpcomingPerformancesPlaceholder("Shows:\n{{UPCOMING_PERFORMANCES}}!", "- Gala", 13),
    ).toThrow(CommunicationRenderLimitError);
  });

  it("formats {eventLocation} with venue name, address, and markdown-safe Google Maps link", () => {
    expect(
      formatCommunicationEventLocation({
        venueAddress: "163 E Wheeling St\nLancaster, OH 43130",
        venueName: "First United Methodist Church - Choir Room (Upstairs)",
      }),
    ).toBe(
      "First United Methodist Church - Choir Room (Upstairs), 163 E Wheeling St Lancaster, OH 43130 ([Google Maps](https://www.google.com/maps/search/?api=1&query=163%20E%20Wheeling%20St%20Lancaster%2C%20OH%2043130))",
    );

    expect(
      formatCommunicationEventLocation(
        {
          venueAddress: "163 E Wheeling St, Lancaster, OH 43130",
          venueName: "First United Methodist Church - Sanctuary Main Floor",
        },
        { includeMapLink: false },
      ),
    ).toBe(
      "First United Methodist Church - Sanctuary Main Floor, 163 E Wheeling St, Lancaster, OH 43130",
    );

    expect(formatCommunicationEventLocation({ location: "TBD" })).toBe("TBD");
    expect(formatCommunicationEventLocation({})).toBe("");
  });

  it("formats communication event dates with day of the week in the target timezone", () => {
    expect(formatCommunicationEventDate("2026-08-20T23:00:00.000Z", "America/New_York")).toBe(
      "Thursday, August 20, 2026 at 7:00 PM",
    );
    expect(formatCommunicationEventDate("2026-12-14T00:30:00.000Z", "America/New_York")).toBe(
      "Sunday, December 13, 2026 at 7:30 PM",
    );
    expect(formatCommunicationEventDate("not-a-date", "America/New_York")).toBe("not-a-date");
  });

  it("formats calendar dates with day of the week without timezone drift", () => {
    expect(formatCommunicationCalendarDate("2026-05-15")).toBe("Friday, May 15, 2026");
    expect(formatCommunicationCalendarDate("2026-02-30")).toBe("2026-02-30");
    expect(formatCommunicationCalendarDate("Not recorded")).toBe("Not recorded");
  });

  it("preserves line breaks in eventInternalDetails for standalone blocks and bullet items", () => {
    const details = "Call time is 6:00 PM.\r\nWear concert black.\r\n\r\nEnter via east door.";
    expect(
      renderCommunicationTemplate("### Event details\n\n{eventInternalDetails}", "Ada Alto", {
        eventInternalDetails: details,
      }),
    ).toBe(
      "### Event details\n\nCall time is 6:00 PM.\nWear concert black.\n\nEnter via east door.",
    );

    expect(
      renderCommunicationTemplate("- **Notes:** {eventInternalDetails}", "Ada Alto", {
        eventInternalDetails: details,
      }),
    ).toBe("- **Notes:** Call time is 6:00 PM.\n  Wear concert black.\n\n  Enter via east door.");
  });
});
