import type { ContactList, OrganizationEvent } from "@choir/contracts";
import { contactListSchema, organizationEventSchema } from "@choir/contracts";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { RecipientContextPanel } from "./RecipientContextPanel";
import { audienceOptions, defaultAudience } from "./utils";

const LIST_NEWSLETTER = "33333333-3333-4333-8333-333333333333";
const LIST_AUDIENCE = "44444444-4444-4444-8444-444444444444";

function listFixture(id: string, name: string): ContactList {
  return contactListSchema.parse({
    createdAt: "2026-08-01T00:00:00.000Z",
    description: null,
    id,
    name,
    updatedAt: "2026-08-02T00:00:00.000Z",
  });
}

const contactLists = [
  listFixture(LIST_NEWSLETTER, "Newsletter"),
  listFixture(LIST_AUDIENCE, "2026 Audience"),
];

function renderPanel(overrides: Partial<Parameters<typeof RecipientContextPanel>[0]> = {}): string {
  return renderToString(
    <RecipientContextPanel
      audience={defaultAudience}
      audienceOptions={audienceOptions}
      channel="Email"
      contactLists={contactLists}
      events={[]}
      expanded
      onChannelChange={vi.fn()}
      onToggleExpanded={vi.fn()}
      onUpdateAudience={vi.fn()}
      reachState={{ data: null, error: null, loading: false }}
      rosterConfiguration={null}
      selectedEvent={null}
      {...overrides}
    />,
  );
}

describe("RecipientContextPanel Contacts audience", () => {
  it("offers the three-option recipient radio selector by default", () => {
    const html = renderPanel();
    expect(html).toContain('type="radio"');
    expect(html).toContain("Members");
    expect(html).toContain("Contacts &amp; Lists");
    expect(html).toContain("Ticket-holder notice");
  });

  it("groups auto-managed and custom lists with Preview and Edit links", () => {
    const autoList = contactListSchema.parse({
      createdAt: "2026-08-01T00:00:00.000Z",
      description: null,
      id: "55555555-5555-4555-8555-555555555555",
      name: "Marketing Opt-In",
      systemKeyKind: "marketing_opt_in",
      systemManaged: true,
      updatedAt: "2026-08-02T00:00:00.000Z",
    });
    const html = renderPanel({
      audience: {
        ...defaultAudience,
        contactListIds: [LIST_NEWSLETTER],
        targetAudiences: ["Contacts"],
      },
      contactLists: [autoList, ...contactLists],
    });
    expect(html).toContain("Contact lists");
    expect(html).toContain("Auto-managed lists");
    expect(html).toContain("Custom lists");
    expect(html).toContain("Marketing Opt-In");
    expect(html).toContain("Newsletter");
    expect(html).toContain("2026 Audience");
    expect(html).toContain("Manage lists");
    expect(html).toContain("Preview");
    expect(html).toContain("Edit");
  });

  it("hides past concert and closed publication lists by default and warns on multiple concerts", () => {
    const pastConcert = contactListSchema.parse({
      createdAt: "2026-08-01T00:00:00.000Z",
      description: null,
      eventId: "11111111-1111-4111-8111-111111111111",
      eventStartsAt: "2026-09-01T00:00:00.000Z",
      id: "66666666-6666-4666-8666-666666666666",
      name: "Fall Concert — Ticket Purchasers",
      systemKeyKind: "event_ticket_purchasers",
      systemManaged: true,
      updatedAt: "2026-08-02T00:00:00.000Z",
    });
    const closedPublication = contactListSchema.parse({
      createdAt: "2026-08-01T00:00:00.000Z",
      description: null,
      id: "77777777-7777-4777-8777-777777777777",
      name: "2025 Season Program — Donors",
      publicationClosedAt: "2026-10-01T00:00:00.000Z",
      systemKeyKind: "donation_publication_donors",
      systemManaged: true,
      updatedAt: "2026-08-02T00:00:00.000Z",
    });
    const upcomingConcert = contactListSchema.parse({
      createdAt: "2026-08-01T00:00:00.000Z",
      description: null,
      eventId: "22222222-2222-4222-8222-222222222222",
      eventStartsAt: "2027-02-01T00:00:00.000Z",
      id: "88888888-8888-4888-8888-888888888888",
      name: "Winter Gala — Ticket Purchasers",
      systemKeyKind: "event_ticket_purchasers",
      systemManaged: true,
      updatedAt: "2026-08-02T00:00:00.000Z",
    });
    const html = renderPanel({
      audience: {
        ...defaultAudience,
        contactListIds: [pastConcert.id, upcomingConcert.id],
        targetAudiences: ["Contacts"],
      },
      contactLists: [pastConcert, closedPublication, upcomingConcert],
      nowMs: Date.parse("2026-12-04T15:00:00.000Z"),
    });
    expect(html).toContain("Show past &amp; closed lists (2)");
    expect(html).not.toContain("2025 Season Program — Donors");
    expect(html).toContain("Multiple concert lists are selected");
    expect(html).toContain("{{UPCOMING_PERFORMANCES}}");
  });

  it("hides list selection until Contacts is selected", () => {
    const html = renderPanel({
      audience: { ...defaultAudience, targetAudiences: ["Members"] },
    });
    expect(html).not.toContain("Contact lists");
  });

  it("explains the empty-list state without hiding the Contacts audience", () => {
    const html = renderPanel({
      audience: { ...defaultAudience, targetAudiences: ["Contacts"] },
      contactLists: [],
    });
    expect(html).toContain("Contacts");
    expect(html).toContain("No contact lists yet");
  });

  it("previews recipient counts where the architecture supports it", () => {
    const html = renderPanel({
      audience: { ...defaultAudience, targetAudiences: ["Members", "Contacts"] },
      reachState: {
        data: {
          audienceOverLimit: false,
          both: 1,
          email: 2,
          sms: 1,
          ticketBuyerPurchasesOverLimit: 0,
          total: 2,
          undeliverableTicketBuyerPurchases: 0,
          unreachable: 0,
        },
        error: null,
        loading: false,
      },
    });
    expect(html).toContain("Reach:");
    expect(html).toContain("2 people can");
  });

  it("explains the explicit service mode and requires a performance selection", () => {
    const html = renderPanel({
      audience: {
        ...defaultAudience,
        eventId: null,
        targetAudiences: ["Ticket Buyers"],
        ticketBuyerMode: "ticket_service",
      },
    });
    expect(html).toContain("Ticket-holder service notice:");
    expect(html).toContain("even if they did not opt in to marketing email");
    expect(html).toContain("Performance (required)");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Select the affected performance to contact its ticket holders.");
  });

  it("keeps Ticket Buyers in marketing mode until staff choose a service notice", () => {
    const html = renderPanel({
      audience: { ...defaultAudience, targetAudiences: ["Ticket Buyers"] },
    });
    expect(html).toContain(
      'type="radio" name="communication-ticket-buyer-mode" checked="" value="marketing"',
    );
    expect(html).toContain("Marketing / general communication");
    expect(html).toContain('value="ticket_service"');
  });

  it("does not enable ticket-service mode for SMS delivery", () => {
    const html = renderPanel({
      audience: { ...defaultAudience, targetAudiences: ["Ticket Buyers"] },
      channel: "SMS",
    });
    expect(html).toContain("Switch delivery channel to Email to enable ticket-holder notices.");
    expect(html).toContain('value="ticket_service"');
    expect(html).toContain('disabled=""');
  });

  it("shows unresolved orders and audience-limit counts for service notices", () => {
    const html = renderPanel({
      audience: {
        ...defaultAudience,
        eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        targetAudiences: ["Ticket Buyers"],
        ticketBuyerMode: "ticket_service",
      },
      reachState: {
        data: {
          audienceOverLimit: false,
          both: 0,
          email: 998,
          sms: 0,
          ticketBuyerPurchasesOverLimit: 2,
          total: 998,
          undeliverableTicketBuyerPurchases: 1,
          unreachable: 2,
        },
        error: null,
        loading: false,
      },
    });
    expect(html).toContain("1 paid ticket orders have no matching Contact or usable email");
    expect(html).toContain(
      "2 paid ticket orders exceed the 10,000-order message limit; sending is blocked",
    );
  });

  it("orders upcoming events soonest-first and hides past events behind a toggle unless selected", () => {
    const makeEvent = (id: string, title: string, startsAt: string): OrganizationEvent =>
      organizationEventSchema.parse({
        createdAt: "2026-08-01T00:00:00.000Z",
        id,
        startsAt,
        title,
        type: "Performance",
        updatedAt: "2026-08-01T00:00:00.000Z",
      });

    const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
    const events = [
      makeEvent(
        "11111111-1111-4111-8111-111111111111",
        "Far Future Concert",
        "2026-12-14T19:00:00.000Z",
      ),
      makeEvent(
        "22222222-2222-4222-8222-222222222222",
        "Next Up Concert",
        "2026-12-05T19:00:00.000Z",
      ),
      makeEvent(
        "33333333-3333-4333-8333-333333333333",
        "Old Past Rehearsal",
        "2026-09-21T19:00:00.000Z",
      ),
      makeEvent(
        "44444444-4444-4444-8444-444444444444",
        "Recent Past Rehearsal",
        "2026-11-30T19:00:00.000Z",
      ),
    ];
    const html = renderPanel({ events, nowMs, timezone: "America/New_York" });

    expect(html).toContain("Show past events (2)");
    expect(html.indexOf("Next Up Concert")).toBeLessThan(html.indexOf("Far Future Concert"));
    expect(html).not.toContain("Old Past Rehearsal");
    expect(html).not.toContain("Recent Past Rehearsal");

    const withSelectedPast = renderPanel({
      audience: {
        ...defaultAudience,
        eventId: "33333333-3333-4333-8333-333333333333",
      },
      events,
      nowMs,
      timezone: "America/New_York",
    });
    expect(withSelectedPast).toContain('<optgroup label="Upcoming events">');
    expect(withSelectedPast).toContain('<optgroup label="Past events">');
    expect(withSelectedPast).toContain("Old Past Rehearsal");
    expect(withSelectedPast).not.toContain("Recent Past Rehearsal");
  });
});
