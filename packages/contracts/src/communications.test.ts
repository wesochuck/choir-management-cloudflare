import { describe, expect, it } from "vitest";

import { communicationOverviewItemSchema } from "./communicationOverview";
import {
  communicationDeliveryIssueSchema,
  communicationDeliverySummarySchema,
  communicationResolveDeliveryEmailRequestSchema,
  communicationResolveDeliveryEmailResponseSchema,
  communicationReviewIssuesResponseSchema,
  communicationScheduledMessageSchema,
  COMMUNICATION_AUDIENCE_CONTACT_IDS_MAX,
  COMMUNICATION_AUDIENCE_CONTACT_LISTS_MAX,
  communicationAudienceRequestSchema,
  communicationDraftRequestSchema,
  communicationMessageSchema,
  communicationReachResponseSchema,
  communicationRecipientSubjectFromLegacy,
  communicationRecipientSubjectId,
  communicationRecipientSubjectSchema,
  communicationTestEmailRequestSchema,
  communicationTestEmailResponseSchema,
} from "./communications";

const PROFILE_ID = "11111111-1111-4111-8111-111111111111";
const CONTACT_ID = "22222222-2222-4222-8222-222222222222";
const PURCHASE_ID = "33333333-3333-4333-8333-333333333333";
const DONATION_ID = "44444444-4444-4444-8444-444444444444";
const LIST_NEWSLETTER = "55555555-5555-4555-8555-555555555555";
const LIST_AUDIENCE = "66666666-6666-4666-8666-666666666666";

function uuidFor(index: number): string {
  return `aaaaaaaa-aaaa-4aaa-8aaa-${index.toString(16).padStart(12, "0")}`;
}

describe("Communication audience contracts", () => {
  it("parses a Contacts audience with lists, IDs, and source/status filters", () => {
    expect(
      communicationAudienceRequestSchema.parse({
        contactEmailStatus: "subscribed",
        contactIds: [CONTACT_ID],
        contactListIds: [LIST_NEWSLETTER, LIST_AUDIENCE],
        contactSmsStatus: null,
        contactSource: "2026 import",
        targetAudiences: ["Members", "Contacts", "Ticket Buyers", "Donors"],
      }),
    ).toMatchObject({
      contactEmailStatus: "subscribed",
      contactIds: [CONTACT_ID],
      contactListIds: [LIST_NEWSLETTER, LIST_AUDIENCE],
      contactSource: "2026 import",
      targetAudiences: ["Members", "Contacts", "Ticket Buyers", "Donors"],
    });
  });

  it("defaults Contact selection fields so historical audiences still parse", () => {
    // Pre-Contacts scheduled messages and history rows carry none of the new
    // keys; expand/contract requires them to parse with safe defaults.
    expect(
      communicationAudienceRequestSchema.parse({
        eventId: null,
        globalStatuses: ["Active"],
        profileIds: [],
        rsvp: "All",
        targetAudiences: ["Members"],
        voiceParts: [],
      }),
    ).toMatchObject({
      contactEmailStatus: null,
      contactIds: [],
      contactListIds: [],
      contactSmsStatus: null,
      contactSource: null,
      targetAudiences: ["Members"],
    });
    expect(communicationAudienceRequestSchema.parse({})).toMatchObject({
      contactIds: [],
      contactListIds: [],
      targetAudiences: ["Members"],
      ticketBuyerMode: "marketing",
    });
  });

  it("accepts event promotion context and paired persisted draft revision fields", () => {
    const eventPromotion = {
      announcementKind: "initial" as const,
      eventId: "77777777-7777-4777-8777-777777777777",
      parentMessageId: null,
    };
    const base = {
      audience: {
        contactListIds: [LIST_NEWSLETTER],
        excludeTicketBuyersForEventId: eventPromotion.eventId,
        targetAudiences: ["Ticket Buyers", "Contacts"],
        ticketBuyerPastEventsOnly: true,
      },
      channel: "Email" as const,
      contentMarkdown: "Join us for the next concert.",
      eventPromotion,
      subject: "Tickets are now available",
    };
    expect(
      communicationDraftRequestSchema.parse({
        ...base,
        expectedRevision: 2,
        messageId: "88888888-8888-4888-8888-888888888888",
      }),
    ).toMatchObject({
      eventPromotion,
      expectedRevision: 2,
      messageId: "88888888-8888-4888-8888-888888888888",
    });
    expect(
      communicationDraftRequestSchema.parse({
        ...base,
        messageId: "88888888-8888-4888-8888-888888888888",
      }),
    ).toMatchObject({
      eventPromotion,
      messageId: "88888888-8888-4888-8888-888888888888",
    });
    expect(
      communicationDraftRequestSchema.safeParse({
        ...base,
        eventPromotion: null,
        messageId: "88888888-8888-4888-8888-888888888888",
      }).success,
    ).toBe(false);
  });

  it("allows the explicit choice to include current-event ticket buyers", () => {
    const request = {
      audience: {
        excludeTicketBuyersForEventId: null,
        targetAudiences: ["Contacts"],
      },
      channel: "Email" as const,
      contentMarkdown: "Join us for the next concert.",
      eventPromotion: {
        announcementKind: "initial" as const,
        eventId: "77777777-7777-4777-8777-777777777777",
        parentMessageId: null,
      },
      subject: "Tickets are now available",
    };
    expect(communicationDraftRequestSchema.safeParse(request).success).toBe(true);
    expect(
      communicationDraftRequestSchema.safeParse({
        ...request,
        audience: {
          ...request.audience,
          excludeTicketBuyersForEventId: "88888888-8888-4888-8888-888888888888",
        },
      }).success,
    ).toBe(false);
  });

  it("defaults old ticket-buyer audiences to marketing and validates service combinations", () => {
    expect(
      communicationAudienceRequestSchema.parse({ targetAudiences: ["Ticket Buyers"] })
        .ticketBuyerMode,
    ).toBe("marketing");
    const serviceAudience = {
      eventId: "77777777-7777-4777-8777-777777777777",
      targetAudiences: ["Ticket Buyers"],
      ticketBuyerMode: "ticket_service",
    };
    expect(communicationAudienceRequestSchema.safeParse(serviceAudience).success).toBe(true);
    expect(
      communicationAudienceRequestSchema.safeParse({
        ...serviceAudience,
        eventId: null,
      }).success,
    ).toBe(false);
    expect(
      communicationAudienceRequestSchema.safeParse({
        ...serviceAudience,
        targetAudiences: ["Ticket Buyers", "Contacts"],
      }).success,
    ).toBe(false);
    expect(
      communicationDraftRequestSchema.safeParse({
        audience: serviceAudience,
        channel: "Both",
        contentMarkdown: "Notice",
        subject: "Performance update",
      }).success,
    ).toBe(false);
  });

  it("parses historical message audiences and reach snapshots with safe defaults", () => {
    const historical = communicationMessageSchema.parse({
      audience: {
        eventId: "77777777-7777-4777-8777-777777777777",
        targetAudiences: ["Ticket Buyers"],
      },
      channel: "Email",
      contentMarkdown: "Historical message",
      createdAt: "2026-08-01T00:00:00.000Z",
      id: "88888888-8888-4888-8888-888888888888",
      reach: { both: 0, email: 0, sms: 0, total: 0, unreachable: 0 },
      sentAt: null,
      status: "Draft",
      subject: "Historical message",
      updatedAt: "2026-08-01T00:00:00.000Z",
    });
    expect(historical.audience.ticketBuyerMode).toBe("marketing");
    expect(historical.reach).toMatchObject({
      ticketBuyerPurchasesOverLimit: 0,
      undeliverableTicketBuyerPurchases: 0,
    });
  });

  it("accepts null, undefined, and omitted Contact filter fields", () => {
    for (const value of [null, undefined] as const) {
      expect(
        communicationAudienceRequestSchema.parse({
          contactEmailStatus: value,
          contactSmsStatus: value,
          contactSource: value,
          targetAudiences: ["Contacts"],
        }),
      ).toMatchObject({ contactEmailStatus: null, contactSmsStatus: null, contactSource: null });
    }
    expect(
      communicationAudienceRequestSchema.parse({ targetAudiences: ["Contacts"] }),
    ).toMatchObject({ contactEmailStatus: null, contactSmsStatus: null, contactSource: null });
  });

  it("rejects oversized or malformed Contact selections", () => {
    expect(
      communicationAudienceRequestSchema.safeParse({
        contactIds: Array.from({ length: COMMUNICATION_AUDIENCE_CONTACT_IDS_MAX + 1 }, (_, index) =>
          uuidFor(index),
        ),
        targetAudiences: ["Contacts"],
      }).success,
    ).toBe(false);
    expect(
      communicationAudienceRequestSchema.safeParse({
        contactListIds: Array.from(
          { length: COMMUNICATION_AUDIENCE_CONTACT_LISTS_MAX + 1 },
          (_, index) => uuidFor(index),
        ),
        targetAudiences: ["Contacts"],
      }).success,
    ).toBe(false);
    expect(
      communicationAudienceRequestSchema.safeParse({
        contactIds: ["not-a-uuid"],
        targetAudiences: ["Contacts"],
      }).success,
    ).toBe(false);
    expect(
      communicationAudienceRequestSchema.safeParse({
        contactListIds: ["not-a-uuid"],
        targetAudiences: ["Contacts"],
      }).success,
    ).toBe(false);
    // Foreign IDs stay well-formed UUIDs here; tenancy is enforced by
    // Organization-scoped storage, which matches nothing cross-tenant.
    expect(
      communicationAudienceRequestSchema.safeParse({
        contactIds: [CONTACT_ID],
        contactListIds: [LIST_NEWSLETTER],
        targetAudiences: ["Contacts"],
      }).success,
    ).toBe(true);
  });

  it("rejects empty or oversized audience selections", () => {
    expect(communicationAudienceRequestSchema.safeParse({ targetAudiences: [] }).success).toBe(
      false,
    );
    expect(
      communicationAudienceRequestSchema.safeParse({
        targetAudiences: ["Members", "Contacts", "Ticket Buyers", "Donors", "Members"],
      }).success,
    ).toBe(false);
  });
});

describe("Communication recipient subjects", () => {
  it("parses every recipient kind", () => {
    expect(
      communicationRecipientSubjectSchema.parse({ kind: "profile", profileId: PROFILE_ID }),
    ).toEqual({ kind: "profile", profileId: PROFILE_ID });
    expect(
      communicationRecipientSubjectSchema.parse({ kind: "contact", contactId: CONTACT_ID }),
    ).toEqual({ kind: "contact", contactId: CONTACT_ID });
    expect(
      communicationRecipientSubjectSchema.parse({
        kind: "ticket_purchase",
        purchaseId: PURCHASE_ID,
      }),
    ).toEqual({ kind: "ticket_purchase", purchaseId: PURCHASE_ID });
    expect(
      communicationRecipientSubjectSchema.parse({ kind: "donation", donationId: DONATION_ID }),
    ).toEqual({ kind: "donation", donationId: DONATION_ID });
    expect(communicationRecipientSubjectSchema.parse({ kind: "user", userId: "user-123" })).toEqual(
      { kind: "user", userId: "user-123" },
    );
  });

  it("rejects unknown kinds and malformed IDs", () => {
    expect(
      communicationRecipientSubjectSchema.safeParse({ kind: "household", id: PROFILE_ID }).success,
    ).toBe(false);
    expect(
      communicationRecipientSubjectSchema.safeParse({ kind: "contact", contactId: "bad" }).success,
    ).toBe(false);
    expect(
      communicationRecipientSubjectSchema.safeParse({ kind: "profile", profileId: CONTACT_ID })
        .success,
    ).toBe(true);
  });

  it("adapts legacy carrier IDs to profile subjects without breaking history", () => {
    expect(communicationRecipientSubjectFromLegacy(PROFILE_ID)).toEqual({
      kind: "profile",
      profileId: PROFILE_ID,
    });
    expect(communicationRecipientSubjectId({ kind: "profile", profileId: PROFILE_ID })).toBe(
      PROFILE_ID,
    );
    expect(communicationRecipientSubjectId({ kind: "contact", contactId: CONTACT_ID })).toBe(
      CONTACT_ID,
    );
    expect(
      communicationRecipientSubjectId({ kind: "ticket_purchase", purchaseId: PURCHASE_ID }),
    ).toBe(PURCHASE_ID);
    expect(communicationRecipientSubjectId({ kind: "donation", donationId: DONATION_ID })).toBe(
      DONATION_ID,
    );
  });
});

describe("upcoming communication compatibility", () => {
  const message = {
    eventId: null,
    eventTitle: "Concert",
    id: PROFILE_ID,
    kind: "event_reminder",
    recipientCount: 0,
    scheduledAt: "2024-03-10T12:00:00Z",
    status: "Scheduled",
    subject: "Reminder",
  };
  it("accepts existing messages and additive projection metadata", () => {
    expect(communicationScheduledMessageSchema.safeParse(message).success).toBe(true);
    expect(
      communicationScheduledMessageSchema.safeParse({
        ...message,
        projected: undefined,
        timezone: undefined,
      }).success,
    ).toBe(true);
    expect(
      communicationScheduledMessageSchema.safeParse({
        ...message,
        id: `planned:event-reminder:${PROFILE_ID}`,
        projected: true,
        timezone: "America/New_York",
      }).success,
    ).toBe(true);
    expect(
      communicationScheduledMessageSchema.safeParse({
        ...message,
        eventId: PROFILE_ID,
        id: `planned:ticket-closeout:${PROFILE_ID}`,
        kind: "ticket_closeout",
        projected: true,
        timezone: "America/New_York",
      }).success,
    ).toBe(true);
    expect(
      communicationScheduledMessageSchema.safeParse({
        ...message,
        eventId: PROFILE_ID,
        id: "planned:ticket-closeout:invalid!",
        kind: "ticket_closeout",
      }).success,
    ).toBe(false);
    expect(
      communicationScheduledMessageSchema.safeParse({ ...message, projected: false }).success,
    ).toBe(true);
    expect(
      communicationScheduledMessageSchema.safeParse({ ...message, projected: null }).success,
    ).toBe(false);
    expect(
      communicationScheduledMessageSchema.safeParse({ ...message, timezone: null }).success,
    ).toBe(false);
    expect(
      communicationScheduledMessageSchema.safeParse({ ...message, id: "unrelated-string" }).success,
    ).toBe(false);
  });
});

describe("communication delivery issue resolution contracts", () => {
  const MESSAGE_ID = "10000000-0000-4000-8000-000000000010";
  const DELIVERY_ID = "10000000-0000-4000-8000-000000000011";
  const REQUEST_ID = "10000000-0000-4000-8000-000000000012";

  it("parses delivery issues and preserves backward-compatible summary defaults", () => {
    const baseSummary = {
      email: { failed: 0, processing: 0, queued: 0, sent: 1, suppressed: 0, total: 1 },
      failures: [],
      hasMoreFailures: false,
      lastActivity: "2026-11-11T21:52:00.000Z",
      messageId: MESSAGE_ID,
      provider: {
        accepted: 0,
        bounced: 1,
        complained: 0,
        deferred: 0,
        delivered: 0,
        failed: 0,
        rejected: 0,
        total: 1,
      },
      recipients: [],
      sms: { failed: 0, processing: 0, queued: 0, sent: 0, suppressed: 0, total: 0 },
      state: "sent",
      total: { failed: 0, processing: 0, queued: 0, sent: 1, suppressed: 0, total: 1 },
    };

    expect(communicationDeliverySummarySchema.safeParse(baseSummary).success).toBe(true);

    const issue = communicationDeliveryIssueSchema.parse({
      attempts: 1,
      canEditEmail: true,
      category: "invalid-destination",
      channel: "email",
      deliveryId: DELIVERY_ID,
      destination: "typo@example.test",
      failureDetail: "",
      issueKind: "bounced",
      lastSeen: "2026-11-11T21:53:00.000Z",
      providerReason: "550 5.1.1 User unknown",
      providerStatus: "bounced",
      recipientId: PROFILE_ID,
      recipientKind: "profile",
      recipientName: "Alex Singer",
      status: "sent",
    });

    const parsed = communicationDeliverySummarySchema.parse({
      ...baseSummary,
      hasMoreIssues: false,
      issues: [issue],
      issuesReviewedAt: null,
      unresolvedIssueCount: 1,
    });
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.unresolvedIssueCount).toBe(1);
    expect(parsed.issuesReviewedAt).toBeNull();
  });

  it("validates resolve-email and review-issues payloads and overview issueCount", () => {
    expect(
      communicationResolveDeliveryEmailRequestSchema.parse({ email: "  fixed@example.test  " }),
    ).toEqual({
      email: "fixed@example.test",
      resend: true,
    });
    expect(communicationResolveDeliveryEmailRequestSchema.parse({ action: "clear_email" })).toEqual(
      {
        action: "clear_email",
      },
    );
    expect(
      communicationResolveDeliveryEmailRequestSchema.parse({ action: "delete_contact" }),
    ).toEqual({
      action: "delete_contact",
    });
    expect(
      communicationResolveDeliveryEmailRequestSchema.parse({ action: "archive_profile" }),
    ).toEqual({
      action: "archive_profile",
    });
    expect(
      communicationResolveDeliveryEmailRequestSchema.safeParse({ email: "not-an-email" }).success,
    ).toBe(false);
    expect(
      communicationResolveDeliveryEmailResponseSchema.safeParse({
        action: "clear_email",
        clearedBounceSuppression: true,
        deliveryId: DELIVERY_ID,
        email: null,
        messageId: MESSAGE_ID,
        requestId: REQUEST_ID,
        resent: false,
      }).success,
    ).toBe(true);
    expect(
      communicationResolveDeliveryEmailResponseSchema.safeParse({
        clearedBounceSuppression: true,
        deliveryId: DELIVERY_ID,
        email: "fixed@example.test",
        messageId: MESSAGE_ID,
        requestId: REQUEST_ID,
        resent: true,
      }).success,
    ).toBe(true);
    expect(
      communicationReviewIssuesResponseSchema.safeParse({
        issuesReviewedAt: "2026-11-12T12:00:00.000Z",
        messageId: MESSAGE_ID,
        requestId: REQUEST_ID,
      }).success,
    ).toBe(true);
    expect(
      communicationOverviewItemSchema.safeParse({
        automatic: false,
        channel: "Email",
        href: `/admin/communications?tab=messages&messageId=${MESSAGE_ID}`,
        id: MESSAGE_ID,
        issueCount: 3,
        message: null,
        projected: false,
        recipientCount: 356,
        source: "message",
        status: "Sent with issues",
        subject: "Christmas concert",
        timestamp: "2026-11-11T21:52:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      communicationOverviewItemSchema.safeParse({
        automatic: false,
        channel: "Email",
        href: "/admin/donations",
        id: MESSAGE_ID,
        message: null,
        projected: false,
        recipientCount: 1,
        source: "payment",
        status: "Sent",
        subject: "Thank you for your donation",
        timestamp: "2026-11-11T21:52:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      communicationOverviewItemSchema.safeParse({
        automatic: true,
        channel: "Email",
        href: "/admin/tickets",
        id: MESSAGE_ID,
        message: null,
        projected: false,
        recipientCount: 1,
        source: "transactional",
        status: "Sent",
        subject: "Your tickets for Choir",
        timestamp: "2026-11-11T21:52:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      communicationOverviewItemSchema.safeParse({
        automatic: true,
        channel: "Email",
        href: "/admin/tickets",
        id: MESSAGE_ID,
        message: null,
        projected: false,
        recipientCount: 1,
        source: "unknown_source",
        status: "Sent",
        subject: "Invalid source",
        timestamp: "2026-11-11T21:52:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("communicationReachResponseSchema", () => {
  it("parses reach responses with and without rsvpIneligible", () => {
    const base = {
      audienceOverLimit: false,
      both: 1,
      email: 2,
      requestId: "99999999-9999-4999-8999-999999999999",
      sms: 1,
      ticketBuyerPurchasesOverLimit: 0,
      total: 2,
      undeliverableTicketBuyerPurchases: 0,
      unreachable: 0,
    };

    expect(communicationReachResponseSchema.parse(base).rsvpIneligible).toBeUndefined();

    const withIneligible = communicationReachResponseSchema.parse({
      ...base,
      rsvpIneligible: {
        missingVoicePartCount: 1,
        recipients: [
          {
            displayName: "Alex Rivera",
            profileId: PROFILE_ID,
            reason: "missing_voice_part",
          },
        ],
      },
    });
    expect(withIneligible.rsvpIneligible).toEqual({
      missingVoicePartCount: 1,
      recipients: [
        {
          displayName: "Alex Rivera",
          profileId: PROFILE_ID,
          reason: "missing_voice_part",
        },
      ],
    });

    expect(
      communicationReachResponseSchema.safeParse({
        ...base,
        rsvpIneligible: {
          missingVoicePartCount: 1,
          recipients: [
            {
              displayName: "Alex Rivera",
              profileId: PROFILE_ID,
              reason: "unknown_reason",
            },
          ],
        },
      }).success,
    ).toBe(false);
  });
});

describe("communicationTestEmailRequestSchema", () => {
  it("accepts either email or profileId and rejects when both are missing", () => {
    const base = {
      contentMarkdown: "Hello {recipientName}",
      subject: "Test subject",
    };

    expect(
      communicationTestEmailRequestSchema.safeParse({ ...base, email: "admin@example.test" })
        .success,
    ).toBe(true);
    expect(
      communicationTestEmailRequestSchema.safeParse({ ...base, profileId: PROFILE_ID }).success,
    ).toBe(true);
    expect(communicationTestEmailRequestSchema.safeParse(base).success).toBe(false);

    expect(
      communicationTestEmailResponseSchema.parse({
        destination: "admin@example.test",
        requestId: "99999999-9999-4999-8999-999999999999",
        sent: true,
      }).destination,
    ).toBe("admin@example.test");
  });
});
