import { describe, expect, it } from "vitest";
import { renderCommunicationTemplate } from "@choir/domain";
import {
  ticketMessageTemplates,
  withDefaultTicketDoorsOpenTime,
} from "../../organization/ticketMessageTemplates";
import { buildGiftBuyerConfirmationEmail } from "./tickets";
import {
  addTicketWalletHint,
  renderSafeTicketSnapshotContent,
  ticketNotificationJobSchema,
} from "./shared";

const notification = {
  amountPaidCents: 1500,
  bundleTitle: null,
  buyerName: "Ticket Buyer",
  contentMarkdown: "Confirmation",
  currency: "usd",
  destination: "buyer@example.test",
  eventStartsAt: "2027-05-02T01:00:00Z",
  eventTitle: "Concert",
  id: "11111111-1111-4111-8111-111111111111",
  kind: "confirmation",
  providerEventAt: null,
  providerMessageId: null,
  providerReason: "",
  providerStatus: null,
  purchaseId: "22222222-2222-4222-8222-222222222222",
  quantity: 1,
  refundDate: null,
  status: "queued",
  subject: "Tickets confirmed",
  timezone: "America/New_York",
};

describe("purchase email wallet instructions", () => {
  it.each(["confirmation", "bundle_confirmation"] as const)(
    "explains wallet delivery beside the %s receipt link",
    (kind) => {
      const content =
        ticketMessageTemplates.find((template) => template.kind === kind)?.contentMarkdown ?? "";
      const rendered = renderSafeTicketSnapshotContent(addTicketWalletHint(content, true));
      expect(rendered).toContain("[View ticket / QR code](#)\n\nTo save your ticket");
      expect(rendered).toContain("WalletWallet");
      expect(addTicketWalletHint(content, false)).toBe(content);
    },
  );
  it("preserves custom content without an admission link", () => {
    expect(addTicketWalletHint("Contact the box office.", true)).toBe("Contact the box office.");
  });
});

describe("optional ticket doors-open details", () => {
  it.each(["confirmation", "reminder"] as const)(
    "adds optional details to the default %s without changing custom templates",
    (kind) => {
      const template = ticketMessageTemplates.find((entry) => entry.kind === kind);
      if (!template) throw new Error("Missing default template");
      const rendered = renderCommunicationTemplate(
        withDefaultTicketDoorsOpenTime(template.contentMarkdown, kind, "18:30"),
        "Buyer",
        { eventDate: "Concert date" },
      );
      expect(rendered).toContain("**Date:** Concert date\n- **Doors open:** 18:30");
      expect(withDefaultTicketDoorsOpenTime(template.contentMarkdown, kind, "")).toBe(
        template.contentMarkdown,
      );
      const custom = `${template.contentMarkdown}\nCustom admission instructions`;
      expect(withDefaultTicketDoorsOpenTime(custom, kind, "18:30")).toBe(custom);
    },
  );

  it.each(["18:30", "", null, undefined])(
    "accepts optional doors-open fields across notification payloads: %s",
    (doorsOpenTime) => {
      const result = ticketNotificationJobSchema.parse({
        ...notification,
        doorsOpenTime,
        bundleEvents: [{ doorsOpenTime, startsAt: notification.eventStartsAt, title: "Concert" }],
      });
      expect(result.doorsOpenTime).toBe(doorsOpenTime ?? "");
      expect(result.bundleEvents[0]?.doorsOpenTime).toBe(doorsOpenTime ?? "");
    },
  );

  it("defaults omitted fields for jobs from the preceding Worker and rejects invalid times", () => {
    expect(ticketNotificationJobSchema.parse(notification).doorsOpenTime).toBe("");
    expect(
      ticketNotificationJobSchema.parse({
        ...notification,
        bundleEvents: [{ startsAt: notification.eventStartsAt, title: "Concert" }],
      }).bundleEvents[0]?.doorsOpenTime,
    ).toBe("");
    expect(
      ticketNotificationJobSchema.safeParse({ ...notification, doorsOpenTime: "25:00" }).success,
    ).toBe(false);
    expect(
      ticketNotificationJobSchema.safeParse({
        ...notification,
        bundleEvents: [
          { startsAt: notification.eventStartsAt, title: "Concert", doorsOpenTime: "18:90" },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("gift buyer confirmation email", () => {
  const baseGiftNotification = {
    amountPaidCents: 2000,
    buyerName: "Wes Buyer",
    currency: "usd",
    doorsOpenTime: "14:30",
    eventLocation: "",
    eventStartsAt: "2026-12-13T20:00:00Z",
    eventTitle: "2026 Christmas Concert",
    giftMessage: "Enjoy the show!",
    quantity: 2,
    recipientEmail: "alex@example.test",
    recipientName: "Alex Recipient",
    timezone: "America/New_York",
    venueAddress: "1965 N Columbus St, Lancaster, OH 43130",
    venueName: "Fairfield Christian Church",
  };

  it("formats emailed gift buyer receipts without attendee QR or wallet instructions", () => {
    const email = buildGiftBuyerConfirmationEmail({
      ...baseGiftNotification,
      giftMode: "email",
    });
    expect(email.subject).toBe("Gift ticket receipt: 2026 Christmas Concert");
    expect(email.orderLinkLabel).toBe("View gift order receipt");
    expect(email.contentMarkdown).toContain("Hi Wes Buyer,");
    expect(email.contentMarkdown).toContain("## Your gift ticket order is confirmed");
    expect(email.contentMarkdown).toContain("- **Gift for:** Alex Recipient");
    expect(email.contentMarkdown).toContain("- **Delivery:** Emailed to alex@example.test");
    expect(email.contentMarkdown).toContain("- **Doors open:** 2:30 PM");
    expect(email.contentMarkdown).toContain("**Your gift message:** Enjoy the show!");
    expect(email.contentMarkdown).toContain("without showing the price");
    expect(email.contentMarkdown).not.toContain("View ticket / QR code");
    expect(email.contentMarkdown).not.toContain("We look forward to seeing you");

    const snapshot = renderSafeTicketSnapshotContent(
      addTicketWalletHint(email.contentMarkdown, false),
      false,
      email.orderLinkLabel,
    );
    expect(snapshot).toContain("[View gift order receipt](#)");
    expect(snapshot).not.toContain("WalletWallet");
  });

  it("formats self-shared gift buyer receipts to point back to the order page without leaking recipient email", () => {
    const email = buildGiftBuyerConfirmationEmail({
      ...baseGiftNotification,
      giftMode: "share",
      recipientEmail: "private-claimed@example.test",
    });
    expect(email.subject).toBe("Gift ticket receipt: 2026 Christmas Concert");
    expect(email.orderLinkLabel).toBe("View gift order & share link");
    expect(email.contentMarkdown).toContain(
      "- **Delivery:** Shareable gift link (ready to copy on your order page)",
    );
    expect(email.contentMarkdown).not.toContain("private-claimed@example.test");

    const snapshot = renderSafeTicketSnapshotContent(
      email.contentMarkdown,
      false,
      email.orderLinkLabel,
    );
    expect(snapshot).toContain("[View gift order & share link](#)");
  });

  it("renders customized gift buyer confirmation templates and preserves the order link", () => {
    const email = buildGiftBuyerConfirmationEmail(
      {
        ...baseGiftNotification,
        giftMode: "email",
      },
      {
        contentMarkdown: "Thanks {recipientName} for gifting {eventTitle} to {giftRecipientName}.",
        subject: "Custom gift receipt: {eventTitle}",
      },
    );
    expect(email.subject).toBe("Custom gift receipt: 2026 Christmas Concert");
    expect(email.contentMarkdown).toBe(
      "Thanks Wes Buyer for gifting 2026 Christmas Concert to Alex Recipient.\n\n{{TICKET_ORDER_LINK}}",
    );
  });

  it("defaults omitted gift fields in ticketNotificationJobSchema for older payloads", () => {
    const legacy = ticketNotificationJobSchema.parse(notification);
    expect(legacy.giftMode).toBeNull();
    expect(legacy.recipientName).toBe("");
    expect(legacy.recipientEmail).toBe("");
    expect(legacy.giftMessage).toBe("");

    const withGift = ticketNotificationJobSchema.parse({
      ...notification,
      giftMode: "email",
      recipientName: "Alex Recipient",
      recipientEmail: "alex@example.test",
      giftMessage: "Happy holidays!",
    });
    expect(withGift.giftMode).toBe("email");
    expect(withGift.recipientName).toBe("Alex Recipient");
    expect(withGift.recipientEmail).toBe("alex@example.test");
    expect(withGift.giftMessage).toBe("Happy holidays!");
  });
});
