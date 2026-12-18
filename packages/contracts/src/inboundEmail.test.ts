import { describe, expect, it } from "vitest";
import {
  inboundEmailAliasCreateRequestSchema,
  inboundEmailAliasSchema,
  inboundEmailRoutingTagSchema,
} from "./inboundEmail";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

describe("inboundEmail contracts", () => {
  it("accepts a valid event_rsvp alias create request with default Yes filter", () => {
    const parsed = inboundEmailAliasCreateRequestSchema.parse({
      eventId: EVENT_ID,
      kind: "event_rsvp",
      label: "Winter Concert — Attending",
    });
    expect(parsed.rsvpFilter).toBe("Yes");
    expect(parsed.globalStatuses).toEqual(["Active"]);
    expect(parsed.enabled).toBe(true);
  });

  it("rejects event_rsvp without eventId", () => {
    const result = inboundEmailAliasCreateRequestSchema.safeParse({
      eventId: null,
      kind: "event_rsvp",
      label: "Missing Event",
    });
    expect(result.success).toBe(false);
  });

  it("rejects roster_group with an eventId or non-All rsvpFilter", () => {
    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        eventId: EVENT_ID,
        kind: "roster_group",
        label: "Sopranos",
        rsvpFilter: "All",
      }).success,
    ).toBe(false);

    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        eventId: null,
        kind: "roster_group",
        label: "Sopranos",
        rsvpFilter: "Yes",
      }).success,
    ).toBe(false);

    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        eventId: null,
        kind: "roster_group",
        label: "Sopranos",
        rsvpFilter: "All",
        voiceParts: ["Soprano 1"],
      }).success,
    ).toBe(true);
  });

  it("accepts a valid contact_list alias and rejects mismatched fields", () => {
    const listId = "33333333-3333-4333-8333-333333333333";
    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        contactListId: listId,
        eventId: null,
        kind: "contact_list",
        label: "Marketing Opt-In",
        rsvpFilter: "All",
      }).success,
    ).toBe(true);

    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        contactListId: null,
        eventId: null,
        kind: "contact_list",
        label: "Missing list",
        rsvpFilter: "All",
      }).success,
    ).toBe(false);

    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        contactListId: listId,
        eventId: EVENT_ID,
        kind: "contact_list",
        label: "Has event",
        rsvpFilter: "All",
      }).success,
    ).toBe(false);

    expect(
      inboundEmailAliasCreateRequestSchema.safeParse({
        contactListId: listId,
        eventId: null,
        kind: "roster_group",
        label: "Wrong kind",
        rsvpFilter: "All",
      }).success,
    ).toBe(false);
  });

  it("validates routing tags and alias shape", () => {
    expect(inboundEmailRoutingTagSchema.safeParse("winter-concert-k7m2x9pq").success).toBe(true);
    expect(inboundEmailRoutingTagSchema.safeParse("UPPER-CASE").success).toBe(false);
    expect(inboundEmailRoutingTagSchema.safeParse("has+plus").success).toBe(false);

    const alias = inboundEmailAliasSchema.parse({
      createdAt: "2026-12-13T12:00:00.000Z",
      createdBy: "user-1",
      emailAddress: "groups+winter-concert-k7m2x9pq@musicsite.org",
      enabled: true,
      eventId: EVENT_ID,
      eventStartsAt: "2026-12-20T19:00:00.000Z",
      eventTitle: "Winter Concert",
      eventType: "Performance",
      eventUnavailable: false,
      globalStatuses: ["Active"],
      id: "22222222-2222-4222-8222-222222222222",
      kind: "event_rsvp",
      label: "Winter Concert — Attending",
      lastUsedAt: null,
      routingTag: "winter-concert-k7m2x9pq",
      rsvpFilter: "Yes",
      updatedAt: "2026-12-13T12:00:00.000Z",
      voiceParts: [],
    });
    expect(alias.emailAddress).toBe("groups+winter-concert-k7m2x9pq@musicsite.org");
  });
});
