import { describe, expect, it } from "vitest";
import {
  defaultDonationTaxAcknowledgmentStatement,
  donationCheckoutRequestSchema,
  donationRecordSchema,
  donationSettingsSchema,
  donationTaxAcknowledgmentSettingsSchema,
  donationThankYouBulkSendRequestSchema,
  donationThankYouEmailSendRequestSchema,
  donationThankYouPreviewRequestSchema,
  manualDonationCreateRequestSchema,
  publicDonationReceiptResponseSchema,
} from "./donations";

describe("Donation tribute contracts", () => {
  const baseCheckoutRequest = {
    amountCents: 2500,
    anonymous: false,
    buyerEmail: "donor@example.com",
    buyerName: "Jane Donor",
    checkoutRequestId: "11111111-1111-4111-8111-111111111111",
  };

  const baseManualRequest = {
    amountCents: 5000,
    anonymous: false,
    buyerEmail: "donor@example.com",
    buyerName: "John Donor",
  };

  const baseRecord = {
    amountCents: 2500,
    anonymous: false,
    buyerEmail: "donor@example.com",
    buyerName: "Jane Donor",
    createdAt: "2026-09-22T12:00:00.000Z",
    expiredAt: null,
    feeCents: 0,
    id: "22222222-2222-4222-8222-222222222222",
    marketingConsent: false,
    patronId: null,
    paymentMethod: "stripe" as const,
    paymentReference: "",
    refundRequested: false,
    status: "paid" as const,
    thankYouSentAt: null,
    tributeName: "",
    tributeNotifyEmail: "",
    updatedAt: "2026-09-22T12:00:00.000Z",
  };

  it("accepts none, honor, and memory for new checkout requests and defaults to none", () => {
    const defaulted = donationCheckoutRequestSchema.parse(baseCheckoutRequest);
    expect(defaulted.tributeType).toBe("none");

    const honor = donationCheckoutRequestSchema.parse({
      ...baseCheckoutRequest,
      tributeName: "Alice",
      tributeType: "honor",
    });
    expect(honor.tributeType).toBe("honor");

    const memory = donationCheckoutRequestSchema.parse({
      ...baseCheckoutRequest,
      tributeName: "Bob",
      tributeType: "memory",
    });
    expect(memory.tributeType).toBe("memory");
  });

  it("rejects tributeType 'anonymous' for new checkout requests", () => {
    const result = donationCheckoutRequestSchema.safeParse({
      ...baseCheckoutRequest,
      tributeType: "anonymous",
    });
    expect(result.success).toBe(false);
  });

  it("accepts none, honor, and memory for manual donation requests and defaults to none", () => {
    const defaulted = manualDonationCreateRequestSchema.parse(baseManualRequest);
    expect(defaulted.tributeType).toBe("none");

    const honor = manualDonationCreateRequestSchema.parse({
      ...baseManualRequest,
      tributeName: "Alice",
      tributeType: "honor",
    });
    expect(honor.tributeType).toBe("honor");
  });

  it("rejects tributeType 'anonymous' for manual donation requests", () => {
    const result = manualDonationCreateRequestSchema.safeParse({
      ...baseManualRequest,
      tributeType: "anonymous",
    });
    expect(result.success).toBe(false);
  });

  it("accepts historical 'anonymous' tributeType in stored donation records", () => {
    const historical = donationRecordSchema.parse({
      ...baseRecord,
      tributeType: "anonymous",
    });
    expect(historical.tributeType).toBe("anonymous");
  });

  it("keeps donor anonymity boolean completely independent from tribute type", () => {
    const anonWithHonor = donationCheckoutRequestSchema.parse({
      ...baseCheckoutRequest,
      anonymous: true,
      tributeName: "Alice",
      tributeType: "honor",
    });
    expect(anonWithHonor.anonymous).toBe(true);
    expect(anonWithHonor.tributeType).toBe("honor");

    const nonAnonNoTribute = donationCheckoutRequestSchema.parse({
      ...baseCheckoutRequest,
      anonymous: false,
      tributeType: "none",
    });
    expect(nonAnonNoTribute.anonymous).toBe(false);
    expect(nonAnonNoTribute.tributeType).toBe("none");
  });
});

describe("online donation checkout amount", () => {
  const request = {
    anonymous: false,
    buyerEmail: "donor@example.com",
    buyerName: "Jane Donor",
    checkoutRequestId: "11111111-1111-4111-8111-111111111111",
  };

  it("requires the same one-dollar minimum used by the public donation form", () => {
    expect(donationCheckoutRequestSchema.safeParse({ ...request, amountCents: 99 }).success).toBe(
      false,
    );
    expect(donationCheckoutRequestSchema.safeParse({ ...request, amountCents: 100 }).success).toBe(
      true,
    );
  });

  it("keeps manual and offline donation amounts separate from online checkout", () => {
    expect(
      manualDonationCreateRequestSchema.safeParse({
        amountCents: 1,
        anonymous: false,
        buyerEmail: "",
        buyerName: "Walk-in Donor",
      }).success,
    ).toBe(true);
  });
});

describe("Donation settings", () => {
  it("supplies the default thank-you message for existing settings", () => {
    const parsed = donationSettingsSchema.parse({
      buttonText: "Support our Music",
      description: "Your gift supports our program.",
      levels: [],
    });

    expect(parsed.thankYouMessage).toBe(
      "Your support helps us continue our programs and share our music with the community.",
    );
  });

  it("limits the plain-text thank-you message length", () => {
    const result = donationSettingsSchema.safeParse({
      buttonText: "Support our Music",
      description: "Your gift supports our program.",
      levels: [],
      thankYouMessage: "x".repeat(2_001),
    });

    expect(result.success).toBe(false);
  });

  it("parses nonprofit tax acknowledgment settings with safe defaults", () => {
    const parsed = donationTaxAcknowledgmentSettingsSchema.parse({});
    expect(parsed).toEqual({
      enabled: false,
      legalName: "",
      statement: defaultDonationTaxAcknowledgmentStatement,
      taxId: "",
    });

    const configured = donationSettingsSchema.parse({
      buttonText: "Support our Music",
      description: "Your gift supports our program.",
      levels: [],
      taxAcknowledgment: {
        enabled: true,
        legalName: "Cascade Chorale Inc.",
        statement: "501(c)(3) tax-deductible receipt.",
        taxId: "12-3456789",
      },
    });
    expect(configured.taxAcknowledgment).toEqual({
      enabled: true,
      legalName: "Cascade Chorale Inc.",
      statement: "501(c)(3) tax-deductible receipt.",
      taxId: "12-3456789",
    });
  });
});

describe("Donation thank-you email contracts", () => {
  const donationId = "33333333-3333-4333-8333-333333333333";
  const notificationId = "44444444-4444-4444-8444-444444444444";

  it("requires a donor email when sending a thank-you email for a manual donation", () => {
    expect(
      manualDonationCreateRequestSchema.safeParse({
        amountCents: 5_000,
        anonymous: false,
        buyerEmail: "",
        buyerName: "Cash Donor",
        sendThankYouEmail: true,
      }).success,
    ).toBe(false);

    const valid = manualDonationCreateRequestSchema.parse({
      amountCents: 5_000,
      anonymous: false,
      buyerEmail: "donor@example.com",
      buyerName: "Check Donor",
      sendThankYouEmail: true,
    });
    expect(valid.sendThankYouEmail).toBe(true);
  });

  it("accepts preview, single-send, and bulk-send payloads and enforces bounds", () => {
    expect(donationThankYouPreviewRequestSchema.parse({ donationId })).toEqual({
      donationId,
      personalNote: "",
    });
    expect(
      donationThankYouEmailSendRequestSchema.parse({
        contentMarkdown: "Thank you so much!",
        donationId,
        subject: "Thank you!",
      }),
    ).toMatchObject({
      contentMarkdown: "Thank you so much!",
      donationId,
      personalNote: "",
      subject: "Thank you!",
    });
    expect(donationThankYouBulkSendRequestSchema.safeParse({ donationIds: [] }).success).toBe(
      false,
    );
    expect(
      donationThankYouBulkSendRequestSchema.safeParse({ donationIds: [donationId] }).success,
    ).toBe(true);
  });

  it("strips staff thank-you email delivery state from public signed receipts", () => {
    const parsedRecord = donationRecordSchema.parse({
      amountCents: 10_000,
      anonymous: false,
      buyerEmail: "donor@example.com",
      buyerName: "Jane Donor",
      createdAt: "2026-09-22T12:00:00.000Z",
      expiredAt: null,
      feeCents: 0,
      id: donationId,
      marketingConsent: false,
      patronId: null,
      paymentMethod: "stripe",
      paymentReference: "",
      refundRequested: false,
      status: "paid",
      thankYouEmailFailureDetail: "Temporary bounce",
      thankYouEmailProviderStatus: "bounced",
      thankYouEmailStatus: "sent",
      thankYouMethod: "email",
      thankYouNotificationId: notificationId,
      thankYouSentAt: "2026-09-23T12:00:00.000Z",
      tributeName: "",
      tributeNotifyEmail: "",
      tributeType: "none",
      updatedAt: "2026-09-23T12:00:00.000Z",
    });
    expect(parsedRecord.thankYouMethod).toBe("email");
    expect(parsedRecord.thankYouEmailProviderStatus).toBe("bounced");

    const publicReceipt = publicDonationReceiptResponseSchema.parse({
      ...parsedRecord,
      requestId: notificationId,
    });
    expect(publicReceipt).not.toHaveProperty("thankYouMethod");
    expect(publicReceipt).not.toHaveProperty("thankYouEmailStatus");
    expect(publicReceipt).not.toHaveProperty("thankYouEmailProviderStatus");
    expect(publicReceipt).not.toHaveProperty("thankYouEmailFailureDetail");
    expect(publicReceipt).not.toHaveProperty("thankYouNotificationId");
  });
});
