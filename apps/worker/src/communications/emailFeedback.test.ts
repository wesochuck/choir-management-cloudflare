import { describe, expect, it } from "vitest";

import { parseCloudflareEmailEvent } from "./emailFeedback";
import { suppressesFutureEmail } from "./emailFeedback/ingestion";

const baseEvent = {
  metadata: { eventTimestamp: "2026-08-06T12:00:00.000Z" },
  payload: {
    eventId: "0190d0c4-7e9b-7714-9004-11f0b6d9a341",
    messageId: "0101018f7d0c4d9a-msg-test",
    recipient: "Recipient@example.test",
    sender: "auth@mail.staging.musicsite.org",
    subject: "Test message",
    terminal: true,
  },
  source: { domain: "mail.staging.musicsite.org", type: "email.sending" },
};

describe("Cloudflare email provider events", () => {
  it.each([
    ["delivered", "delivered"],
    ["deferred", "deferred"],
    ["bounced", "bounced"],
    ["failed", "failed"],
    ["rejected", "rejected"],
    ["complained", "complained"],
  ] as const)("normalizes message.%s events", (eventType, expectedStatus) => {
    const parsed = parseCloudflareEmailEvent({
      ...baseEvent,
      payload: {
        ...baseEvent.payload,
        delivery: { status: expectedStatus },
        terminal: eventType !== "deferred",
      },
      type: `cf.email.sending.message.${eventType}`,
    });
    expect(parsed).toMatchObject({
      eventType: expectedStatus,
      recipient: "recipient@example.test",
      sourceDomain: "mail.staging.musicsite.org",
      terminal: eventType !== "deferred",
    });
  });

  it("retains hard-bounce metadata and bounds provider reason fields", () => {
    const parsed = parseCloudflareEmailEvent({
      ...baseEvent,
      payload: {
        ...baseEvent.payload,
        bounce: { reason: "550 5.1.1 User unknown", type: "hard" },
        delivery: {
          smtpEnhancedStatusCode: "5.1.1",
          smtpResponse: "550 5.1.1 User unknown",
          smtpStatusCode: "550",
          status: "bounced",
        },
      },
      type: "cf.email.sending.message.bounced",
    });
    expect(parsed).toMatchObject({
      bounceType: "hard",
      eventType: "bounced",
      reason: "550 5.1.1 User unknown",
      smtpEnhancedStatusCode: "5.1.1",
      smtpStatusCode: "550",
    });
  });

  it("retains recipient-scoped rejection context for suppression policy", () => {
    const parsed = parseCloudflareEmailEvent({
      ...baseEvent,
      payload: {
        ...baseEvent.payload,
        delivery: { status: "rejected" },
        rejection: { party: "recipient", reason: "policy" },
      },
      type: "cf.email.sending.message.rejected",
    });
    expect(parsed.reason).toContain("rejection_party=recipient");
  });

  it("rejects non-Email-Sending envelopes and missing required identifiers", () => {
    expect(() =>
      parseCloudflareEmailEvent({ ...baseEvent, type: "cf.email.routing.forwarded" }),
    ).toThrow("Cloudflare email event payload was invalid");
    expect(() =>
      parseCloudflareEmailEvent({
        ...baseEvent,
        payload: { ...baseEvent.payload, messageId: "" },
        type: "cf.email.sending.message.delivered",
      }),
    ).toThrow("Cloudflare email event payload was invalid");
  });

  it("rejects invalid timestamps, unapproved sending domains, and inconsistent status fields", () => {
    expect(() =>
      parseCloudflareEmailEvent(
        {
          ...baseEvent,
          metadata: { eventTimestamp: "not-a-date" },
          type: "cf.email.sending.message.delivered",
        },
        "mail.staging.musicsite.org",
      ),
    ).toThrow("timestamp was invalid");
    expect(() =>
      parseCloudflareEmailEvent(
        { ...baseEvent, type: "cf.email.sending.message.delivered" },
        "mail.production.musicsite.org",
      ),
    ).toThrow("source domain");
    expect(() =>
      parseCloudflareEmailEvent({
        ...baseEvent,
        payload: {
          ...baseEvent.payload,
          delivery: { status: "bounced" },
          terminal: true,
        },
        type: "cf.email.sending.message.delivered",
      }),
    ).toThrow("status did not match");
  });

  it("rejects a deferred event marked terminal", () => {
    expect(() =>
      parseCloudflareEmailEvent({
        ...baseEvent,
        payload: {
          ...baseEvent.payload,
          delivery: { status: "deferred" },
          terminal: true,
        },
        type: "cf.email.sending.message.deferred",
      }),
    ).toThrow("terminal flag");
  });
});

describe("suppressesFutureEmail", () => {
  const baseRow = {
    attempts: 1,
    bounceType: null,
    createdAt: "2026-08-06T12:00:00.000Z",
    eventId: "evt-1",
    eventTimestamp: "2026-08-06T12:00:00.000Z",
    eventType: "bounced" as const,
    lastError: "",
    manualRetryCount: 0,
    messageId: "msg-1",
    operatorActorUserId: null,
    operatorAt: null,
    operatorReason: "",
    operatorStatus: "open" as const,
    reason: "",
    recipient: "singer@example.test",
    rejectionParty: null,
    smtpEnhancedStatusCode: null,
    smtpResponse: "",
    smtpStatusCode: null,
    sourceDomain: "mail.staging.musicsite.org",
    state: "processing" as const,
    terminal: 1,
    updatedAt: "2026-08-06T12:00:00.000Z",
  };

  it("suppresses hard/unknown bounces but not soft bounces", () => {
    expect(suppressesFutureEmail({ ...baseRow, bounceType: "hard", eventType: "bounced" })).toBe(
      true,
    );
    expect(suppressesFutureEmail({ ...baseRow, bounceType: null, eventType: "bounced" })).toBe(
      true,
    );
    expect(suppressesFutureEmail({ ...baseRow, bounceType: "soft", eventType: "bounced" })).toBe(
      false,
    );
  });

  it("strips leading rejection_party prefix before matching recipient suppression keywords", () => {
    expect(
      suppressesFutureEmail({
        ...baseRow,
        eventType: "rejected",
        reason: "rejection_party=recipient: rate limited",
        rejectionParty: "recipient",
      }),
    ).toBe(false);
    expect(
      suppressesFutureEmail({
        ...baseRow,
        eventType: "rejected",
        reason: "rejection_party=recipient: mailbox unknown",
        rejectionParty: "recipient",
      }),
    ).toBe(true);
    expect(
      suppressesFutureEmail({
        ...baseRow,
        eventType: "rejected",
        reason: "rejection_party=recipient",
        rejectionParty: "recipient",
      }),
    ).toBe(false);
    const parsedBareRejection = parseCloudflareEmailEvent({
      ...baseEvent,
      payload: {
        ...baseEvent.payload,
        delivery: { status: "rejected" },
        rejection: { party: "recipient" },
      },
      type: "cf.email.sending.message.rejected",
    });
    expect(
      suppressesFutureEmail({
        ...baseRow,
        eventType: parsedBareRejection.eventType,
        reason: parsedBareRejection.reason,
        rejectionParty: parsedBareRejection.rejectionParty,
      }),
    ).toBe(false);
    expect(
      suppressesFutureEmail({
        ...baseRow,
        eventType: "rejected",
        reason: "rejection_party=sender: mailbox blocked",
        rejectionParty: "sender",
      }),
    ).toBe(false);
  });
});
