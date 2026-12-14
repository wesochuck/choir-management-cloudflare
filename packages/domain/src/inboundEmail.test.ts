import { describe, expect, it } from "vitest";
import {
  audienceFromInboundEmailAlias,
  buildInboundRoutingTag,
  formatInboundEmailAddress,
  parseInboundRecipientTag,
  summarizeInboundAliasTarget,
} from "./inboundEmail";

describe("inboundEmail domain helpers", () => {
  it("builds readable, bounded routing tags", () => {
    expect(buildInboundRoutingTag("Winter Concert — Attending!", "k7m2x9pq")).toBe(
      "winter-concert-attending-k7m2x9pq",
    );
    expect(buildInboundRoutingTag("   !!!   ", "abcd1234")).toBe("group-abcd1234");
    const longTag = buildInboundRoutingTag(
      "Very Long Annual Holiday Gala Concert With Guest Orchestra And Alumni",
      "12345678",
    );
    expect(longTag.endsWith("-12345678")).toBe(true);
    expect(longTag.length).toBeLessThanOrEqual(49);
  });

  it("formats and parses subaddressed recipient tags strictly", () => {
    const address = formatInboundEmailAddress(
      "groups@staging.musicsite.org",
      "winter-concert-k7m2x9pq",
    );
    expect(address).toBe("groups+winter-concert-k7m2x9pq@staging.musicsite.org");

    expect(
      parseInboundRecipientTag(
        "GROUPS+Winter-Concert-K7M2X9PQ@Staging.MusicSite.org",
        "groups@staging.musicsite.org",
      ),
    ).toBe("winter-concert-k7m2x9pq");

    // Wrong domain or wrong base local-part or missing tag
    expect(
      parseInboundRecipientTag(
        "groups+winter-concert-k7m2x9pq@musicsite.org",
        "groups@staging.musicsite.org",
      ),
    ).toBeNull();
    expect(
      parseInboundRecipientTag(
        "other+winter-concert-k7m2x9pq@staging.musicsite.org",
        "groups@staging.musicsite.org",
      ),
    ).toBeNull();
    expect(
      parseInboundRecipientTag("groups@staging.musicsite.org", "groups@staging.musicsite.org"),
    ).toBeNull();
    expect(
      parseInboundRecipientTag(
        "groups+bad_tag!@staging.musicsite.org",
        "groups@staging.musicsite.org",
      ),
    ).toBeNull();
  });

  it("converts aliases to canonical CommunicationAudienceRequest", () => {
    const eventId = "11111111-1111-4111-8111-111111111111";
    const eventAudience = audienceFromInboundEmailAlias({
      eventId,
      globalStatuses: ["Active"],
      kind: "event_rsvp",
      rsvpFilter: "Yes",
      voiceParts: ["Soprano 1"],
    });
    expect(eventAudience).toMatchObject({
      eventId,
      globalStatuses: ["Active"],
      rsvp: "Yes",
      targetAudiences: ["Members"],
      voiceParts: ["Soprano 1"],
    });

    const groupAudience = audienceFromInboundEmailAlias({
      eventId: null,
      globalStatuses: ["Active", "Idle"],
      kind: "roster_group",
      rsvpFilter: "All",
      voiceParts: [],
    });
    expect(groupAudience).toMatchObject({
      eventId: null,
      globalStatuses: ["Active", "Idle"],
      rsvp: "All",
      targetAudiences: ["Members"],
      voiceParts: [],
    });
  });

  it("summarizes targets with On Break terminology for Idle status", () => {
    expect(
      summarizeInboundAliasTarget({
        eventId: "11111111-1111-4111-8111-111111111111",
        eventTitle: "Winter Concert",
        globalStatuses: ["Active"],
        kind: "event_rsvp",
        rsvpFilter: "Yes",
        voiceParts: ["Tenor 1"],
      }),
    ).toBe("Winter Concert • Attending (Yes) • Tenor 1");

    expect(
      summarizeInboundAliasTarget({
        eventId: null,
        globalStatuses: ["Active", "Idle"],
        kind: "roster_group",
        rsvpFilter: "All",
        voiceParts: [],
      }),
    ).toBe("Active, On Break roster");
  });
});
