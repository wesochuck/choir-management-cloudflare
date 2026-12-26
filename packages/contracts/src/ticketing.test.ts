import { describe, expect, it } from "vitest";

import {
  doorAccessExchangeRequestSchema,
  doorAccessOrderSchema,
  doorAccessScanRequestSchema,
  doorAccessSnapshotResponseSchema,
  publicTicketPurchaseResponseSchema,
  recipientTicketSchema,
  ticketCheckoutRequestSchema,
  ticketBundleSchema,
  ticketDoorAccessStatusResponseSchema,
} from "./index";

it("accepts current and older ticket bundle responses and validates the effective sale end", () => {
  const bundle = {
    id: "11111111-1111-4111-8111-111111111111",
    eventIds: ["22222222-2222-4222-8222-222222222222"],
    title: "Season Pass",
    priceCents: 3000,
    saleEndAt: "2025-10-01T23:00:00.000Z",
    createdAt: "2025-07-01T23:00:00.000Z",
    updatedAt: "2025-07-01T23:00:00.000Z",
  };
  expect(ticketBundleSchema.parse(bundle).effectiveSaleEndAt).toBeUndefined();
  expect(
    ticketBundleSchema.parse({ ...bundle, effectiveSaleEndAt: null }).effectiveSaleEndAt,
  ).toBeNull();
  expect(
    ticketBundleSchema.parse({ ...bundle, effectiveSaleEndAt: bundle.saleEndAt })
      .effectiveSaleEndAt,
  ).toBe(bundle.saleEndAt);
  expect(ticketBundleSchema.safeParse({ ...bundle, effectiveSaleEndAt: "closed" }).success).toBe(
    false,
  );
  expect(
    ticketBundleSchema.safeParse({
      ...bundle,
      eventIds: [bundle.eventIds[0], bundle.eventIds[0]],
    }).success,
  ).toBe(false);
});

describe("publicTicketPurchaseResponseSchema", () => {
  const basePurchase = {
    amountPaidCents: 2000,
    buyerName: "Jane Doe",
    checkoutMode: "stripe" as const,
    currency: "usd" as const,
    eventId: "11111111-1111-4111-8111-111111111111",
    eventStartsAt: "2026-10-15T19:30:00Z",
    eventTitle: "Spring Concert",
    feeCents: 100,
    id: "22222222-2222-4222-8222-222222222222",
    quantity: 1,
    requestId: "33333333-3333-4333-8333-333333333333",
    timezone: "America/New_York",
    unitPriceCents: 1900,
  };

  it("accepts paid purchase with valid scan token", () => {
    const result = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      scanToken: "signed.scan.token",
      status: "paid",
    });
    expect(result.status).toBe("paid");
    expect(result.scanToken).toBe("signed.scan.token");
  });

  it("rejects paid purchase with null or missing scan token", () => {
    expect(() =>
      publicTicketPurchaseResponseSchema.parse({
        ...basePurchase,
        scanToken: null,
        status: "paid",
      }),
    ).toThrow(/Paid ticket order must have a scan token/);
  });

  it("accepts pending purchase with null scan token or omitted scan token", () => {
    const parsedWithNull = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      scanToken: null,
      status: "pending",
    });
    expect(parsedWithNull.status).toBe("pending");
    expect(parsedWithNull.scanToken).toBeNull();

    const parsedOmitted = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      status: "pending",
    });
    expect(parsedOmitted.status).toBe("pending");
    expect(parsedOmitted.scanToken).toBeNull();
  });

  it("rejects pending purchase with non-null scan token", () => {
    expect(() =>
      publicTicketPurchaseResponseSchema.parse({
        ...basePurchase,
        scanToken: "unexpected.token",
        status: "pending",
      }),
    ).toThrow(/Unpaid or cancelled ticket order must not have a scan token/);
  });

  it("accepts refunded and expired purchases with null scan token", () => {
    const refunded = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      scanToken: null,
      status: "refunded",
    });
    expect(refunded.status).toBe("refunded");
    expect(refunded.scanToken).toBeNull();

    const expired = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      scanToken: null,
      status: "expired",
    });
    expect(expired.status).toBe("expired");
    expect(expired.scanToken).toBeNull();
  });

  it("accepts an authoritative refund timestamp and remains compatible with null, undefined, or omitted values", () => {
    const refundedAt = "2026-09-22T19:42:00Z";
    const withTimestamp = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      refundedAt,
      scanToken: null,
      status: "refunded",
    });
    expect(withTimestamp.refundedAt).toBe(refundedAt);

    const withNullTimestamp = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      refundedAt: null,
      scanToken: null,
      status: "refunded",
    });
    expect(withNullTimestamp.refundedAt).toBeNull();

    const withUndefinedTimestamp = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      refundedAt: undefined,
      scanToken: null,
      status: "refunded",
    });
    expect(withUndefinedTimestamp.refundedAt).toBeUndefined();

    const withOmittedTimestamp = publicTicketPurchaseResponseSchema.parse({
      ...basePurchase,
      scanToken: null,
      status: "refunded",
    });
    expect(withOmittedTimestamp).not.toHaveProperty("refundedAt");
  });

  it("rejects refunded and expired purchases with non-null scan token", () => {
    expect(() =>
      publicTicketPurchaseResponseSchema.parse({
        ...basePurchase,
        scanToken: "unexpected.token",
        status: "refunded",
      }),
    ).toThrow(/Unpaid or cancelled ticket order must not have a scan token/);

    expect(() =>
      publicTicketPurchaseResponseSchema.parse({
        ...basePurchase,
        scanToken: "unexpected.token",
        status: "expired",
      }),
    ).toThrow(/Unpaid or cancelled ticket order must not have a scan token/);
  });
});

it("limits gifts to single concerts and requires an address only for email delivery", () => {
  const checkout = {
    eventId: crypto.randomUUID(),
    buyerEmail: "buyer@example.test",
    buyerName: "Buyer",
    checkoutRequestId: crypto.randomUUID(),
    quantity: 2,
  };
  const gift = { mode: "share", recipientName: "Jamie", message: "Enjoy the show!" };
  expect(ticketCheckoutRequestSchema.safeParse(checkout).success).toBe(true);
  expect(ticketCheckoutRequestSchema.safeParse({ ...checkout, gift }).success).toBe(true);
  expect(
    ticketCheckoutRequestSchema.safeParse({ ...checkout, gift: { ...gift, mode: "email" } })
      .success,
  ).toBe(false);
  expect(
    ticketCheckoutRequestSchema.parse({
      ...checkout,
      gift: { ...gift, mode: "email", recipientEmail: "JAMIE@example.test" },
    }).gift,
  ).toMatchObject({ recipientEmail: "jamie@example.test" });
  expect(
    ticketCheckoutRequestSchema.safeParse({
      ...checkout,
      eventId: undefined,
      bundleId: crypto.randomUUID(),
      gift,
    }).success,
  ).toBe(false);
});

describe("gift receipt and recipient ticket contracts", () => {
  it("parses current and legacy recipientTicketSchema payloads without price fields", () => {
    const legacyPayload = {
      sender: "Wes Buyer",
      message: "Happy holidays!",
      title: "2026 Christmas Concert",
      startsAt: "2026-12-13T20:00:00Z",
      timezone: "America/New_York",
      venue: "Fairfield Christian Church",
      quantity: 2,
      scanToken: "signed.scan.token",
      walletAvailable: true,
      canClaim: true,
    };
    const legacy = recipientTicketSchema.parse(legacyPayload);
    expect(legacy.purchaseId).toBeUndefined();
    expect(legacy.eventId).toBeUndefined();
    expect(legacy.recipientName).toBeUndefined();
    expect(legacy.doorsOpenTime).toBe("");
    expect(legacy.venueName).toBe("");
    expect(legacy.venueAddress).toBe("");
    expect(legacy.location).toBe("");

    const full = recipientTicketSchema.parse({
      ...legacyPayload,
      purchaseId: "11111111-1111-4111-8111-111111111111",
      eventId: "22222222-2222-4222-8222-222222222222",
      recipientName: "Alex Recipient",
      doorsOpenTime: "14:30",
      venueName: "Fairfield Christian Church",
      venueAddress: "1965 N Columbus St, Lancaster, OH 43130",
      location: "Main Sanctuary",
    });
    expect(full.purchaseId).toBe("11111111-1111-4111-8111-111111111111");
    expect(full.eventId).toBe("22222222-2222-4222-8222-222222222222");
    expect(full.recipientName).toBe("Alex Recipient");
    expect(full.doorsOpenTime).toBe("14:30");
    expect(full.venueAddress).toBe("1965 N Columbus St, Lancaster, OH 43130");

    expect(
      recipientTicketSchema.safeParse({ ...legacyPayload, purchaseId: "not-a-uuid" }).success,
    ).toBe(false);
    expect(
      recipientTicketSchema.safeParse({ ...legacyPayload, doorsOpenTime: "14:30:00" }).success,
    ).toBe(false);
  });

  it("parses optional gift details on publicTicketPurchaseResponseSchema", () => {
    const base = {
      amountPaidCents: 2000,
      buyerName: "Wes Buyer",
      checkoutMode: "stripe" as const,
      currency: "usd" as const,
      eventId: "11111111-1111-4111-8111-111111111111",
      eventStartsAt: "2026-12-13T20:00:00Z",
      eventTitle: "2026 Christmas Concert",
      feeCents: 100,
      id: "22222222-2222-4222-8222-222222222222",
      quantity: 1,
      requestId: "33333333-3333-4333-8333-333333333333",
      scanToken: "signed.scan.token",
      status: "paid" as const,
      timezone: "America/New_York",
      unitPriceCents: 1900,
    };

    const parsed = publicTicketPurchaseResponseSchema.parse({
      ...base,
      giftMode: "email",
      recipientName: "Alex Recipient",
      recipientEmail: "alex@example.test",
      giftMessage: "Enjoy the concert!",
    });
    expect(parsed.giftMode).toBe("email");
    expect(parsed.recipientName).toBe("Alex Recipient");
    expect(parsed.recipientEmail).toBe("alex@example.test");
    expect(parsed.giftMessage).toBe("Enjoy the concert!");

    const omitted = publicTicketPurchaseResponseSchema.parse(base);
    expect(omitted.giftMode).toBeUndefined();
    expect(omitted.recipientName).toBeUndefined();
    expect(omitted.recipientEmail).toBeUndefined();
    expect(omitted.giftMessage).toBeUndefined();
  });

  it("validates door access status, exchange, redacted snapshot, and scan contracts", () => {
    const status = ticketDoorAccessStatusResponseSchema.parse({
      active: true,
      eventId: "11111111-1111-4111-8111-111111111111",
      expiresAt: "2026-12-21T19:30:00.000Z",
      issuedAt: "2026-12-20T18:00:00.000Z",
      requestId: "33333333-3333-4333-8333-333333333333",
      revokedAt: null,
      sharePath: "/door/winter-concert#AAAAAAAAAAAAAAAAAAAAAQ",
      status: "active",
    });
    expect(status.active).toBe(true);
    expect(
      ticketDoorAccessStatusResponseSchema.parse({
        active: false,
        eventId: "11111111-1111-4111-8111-111111111111",
        expiresAt: null,
        issuedAt: null,
        requestId: "33333333-3333-4333-8333-333333333333",
        revokedAt: null,
        sharePath: null,
        status: "none",
      }).status,
    ).toBe("none");

    expect(
      doorAccessExchangeRequestSchema.safeParse({
        code: "AAAAAAAAAAAAAAAAAAAAAQ",
        slug: "winter-concert",
      }).success,
    ).toBe(true);
    expect(
      doorAccessExchangeRequestSchema.safeParse({
        code: "too-short",
        slug: "winter-concert",
      }).success,
    ).toBe(false);

    const parsedOrder = doorAccessOrderSchema.parse({
      bundleId: null,
      buyerName: "Jane Doe",
      createdAt: "2026-12-20T18:00:00.000Z",
      id: "22222222-2222-4222-8222-222222222222",
      quantity: 2,
      status: "paid",
    });
    expect(parsedOrder.bundleTitle).toBe("");
    expect(parsedOrder.refundRequested).toBe(false);
    expect("buyerEmail" in parsedOrder).toBe(false);
    expect("amountPaidCents" in parsedOrder).toBe(false);

    const snapshot = doorAccessSnapshotResponseSchema.parse({
      expiresAt: "2026-12-21T19:30:00.000Z",
      orders: [parsedOrder],
      performance: {
        id: "11111111-1111-4111-8111-111111111111",
        organizationName: "Alpha Chorale",
        startsAt: "2026-12-20T19:30:00.000Z",
        ticketCapacity: 250,
        timezone: "America/New_York",
        title: "Winter Concert",
      },
      requestId: "33333333-3333-4333-8333-333333333333",
    });
    expect(snapshot.performance.doorsOpenTime).toBe("");
    expect(snapshot.orders).toHaveLength(1);

    expect(
      doorAccessScanRequestSchema.parse({
        doorToken: "door.token",
        ticketNumber: "ABCDEF123456",
      }),
    ).toEqual({
      doorToken: "door.token",
      ticketNumber: "abcdef123456",
    });
    expect(
      doorAccessScanRequestSchema.safeParse({
        doorToken: "door.token",
        eventId: "11111111-1111-4111-8111-111111111111",
        token: "ticket.token",
      }).success,
    ).toBe(false);
  });
});
