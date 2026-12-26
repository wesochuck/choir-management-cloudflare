import { validatePublicWebsiteSettingsSize } from "./publicWebsitePages";
import { z } from "zod";
import { donationPublicationSchema } from "./donations";
import { organizationIdSchema, requestIdSchema } from "./primitives";
import {
  publicWebsiteSettingsRequestSchema,
  publicWebsiteSettingsObjectSchema,
  publicPerformanceSchema,
} from "./organization";

export const discountCodeTypeSchema = z.enum(["fixed", "percentage"]);

const discountCodeTargetFieldsSchema = z.object({
  bundleId: z.uuid().nullable().default(null),
  eventId: z.uuid().nullable().default(null),
});

export const discountCodeTargetSchema = discountCodeTargetFieldsSchema.superRefine(
  (target, context) => {
    if ((target.eventId === null) === (target.bundleId === null)) {
      context.addIssue({
        code: "custom",
        message: "A discount code must target exactly one Performance or Ticket Bundle.",
        path: [target.eventId === null ? "bundleId" : "eventId"],
      });
    }
  },
);

const discountCodeRequestFieldsSchema = z.object({
  active: z.boolean().default(true),
  bundleId: z.uuid().nullable().default(null),
  code: z.string().trim().min(1).max(64),
  discountType: discountCodeTypeSchema,
  discountValue: z.number().int().nonnegative(),
  eventId: z.uuid().nullable().default(null),
  redemptionLimit: z.number().int().positive().nullable().default(null),
});

export const discountCodeRequestSchema = discountCodeRequestFieldsSchema.superRefine(
  (code, context) => {
    if ((code.eventId === null) === (code.bundleId === null)) {
      context.addIssue({
        code: "custom",
        message: "A discount code must target exactly one Performance or Ticket Bundle.",
        path: [code.eventId === null ? "bundleId" : "eventId"],
      });
    }
    if (code.discountType === "percentage" && code.discountValue > 100) {
      context.addIssue({
        code: "custom",
        message: "Percentage discounts must be between 1% and 100%.",
        path: ["discountValue"],
      });
    }
    if (code.discountType === "percentage" && code.discountValue < 1) {
      context.addIssue({
        code: "custom",
        message: "Percentage discounts must be between 1% and 100%.",
        path: ["discountValue"],
      });
    }
  },
);

export const discountCodeSchema = z.object({
  active: z.boolean(),
  bundleId: z.uuid().nullable(),
  code: z.string().min(1).max(64),
  createdAt: z.iso.datetime(),
  deactivatedAt: z.iso.datetime().nullable(),
  discountAmountCents: z.number().int().nonnegative(),
  discountType: discountCodeTypeSchema,
  discountValue: z.number().int().nonnegative(),
  editable: z.boolean(),
  eventId: z.uuid().nullable(),
  firstRedeemedAt: z.iso.datetime().nullable(),
  id: z.uuid(),
  itemTitle: z.string().min(1).max(500),
  itemType: z.enum(["performance", "bundle"]),
  originalRevenueCents: z.number().int().nonnegative(),
  pendingReservationCount: z.number().int().nonnegative(),
  redemptionCount: z.number().int().nonnegative(),
  redemptionLimit: z.number().int().positive().nullable(),
  revenueCents: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
});

export const discountCodeListResponseSchema = z.object({
  codes: z.array(discountCodeSchema).max(500),
  requestId: requestIdSchema,
});

export const publicTicketDiscountAvailabilityRequestSchema =
  discountCodeTargetFieldsSchema.superRefine((target, context) => {
    if ((target.eventId === null) === (target.bundleId === null)) {
      context.addIssue({
        code: "custom",
        message: "A discount availability request must target exactly one item.",
        path: [target.eventId === null ? "bundleId" : "eventId"],
      });
    }
  });

export const publicTicketDiscountAvailabilityResponseSchema = z.object({
  hasRedeemableCode: z.boolean(),
});

export const ticketCheckoutDonationInputSchema = z.object({
  amountCents: z.number().int().min(100).max(10_000_000),
  recognitionDisplayName: z.string().trim().max(200).optional(),
  recognitionOptIn: z.boolean().default(false),
});

export const publicCheckoutDonationConfigSchema = z.object({
  description: z.string().max(500),
  enabled: z.boolean(),
  heading: z.string().min(1).max(160),
  publication: donationPublicationSchema.nullable().default(null),
  suggestedAmountsCents: z.array(z.number().int().min(100).max(10_000_000)).max(6),
});

const ticketCheckoutTargetFieldsSchema = z.object({
  bundleId: z.uuid().nullable().default(null),
  discountCode: z.string().trim().max(64).optional(),
  donationAmountCents: z.number().int().nonnegative().max(10_000_000).optional(),
  eventId: z.uuid().nullable().default(null),
  quantity: z.number().int().min(1).max(10),
});

export const ticketCheckoutQuoteRequestSchema = ticketCheckoutTargetFieldsSchema.superRefine(
  (target, context) => {
    if ((target.eventId === null) === (target.bundleId === null)) {
      context.addIssue({
        code: "custom",
        message: "A ticket quote must target exactly one Performance or Ticket Bundle.",
        path: [target.eventId === null ? "bundleId" : "eventId"],
      });
    }
    if (
      target.donationAmountCents !== undefined &&
      target.donationAmountCents > 0 &&
      target.donationAmountCents < 100
    ) {
      context.addIssue({
        code: "custom",
        message: "Donations must be at least $1.00.",
        path: ["donationAmountCents"],
      });
    }
  },
);

export const ticketCheckoutQuoteSchema = z.object({
  discountAmountCents: z.number().int().nonnegative(),
  discountCode: z.string().min(1).max(64).nullable(),
  discountType: discountCodeTypeSchema.nullable(),
  discountValue: z.number().int().nonnegative().nullable(),
  discountedSubtotalCents: z.number().int().nonnegative(),
  donationAmountCents: z.number().int().nonnegative().optional(),
  donationFeeCents: z.number().int().nonnegative().optional(),
  feeCents: z.number().int().nonnegative(),
  originalSubtotalCents: z.number().int().nonnegative(),
  originalUnitPriceCents: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  ticketFeeCents: z.number().int().nonnegative().optional(),
  totalCents: z.number().int().nonnegative(),
});
const ticketBuyerSchema = z.object({
  buyerEmail: z.email().max(320),
  buyerName: z.string().trim().min(1).max(200),
  checkoutRequestId: z.uuid(),
  donation: ticketCheckoutDonationInputSchema.optional(),
  marketingOptIn: z.boolean().default(false),
  quantity: z.number().int().min(1).max(10),
  discountCode: z.string().trim().max(64).optional(),
  turnstileToken: z.string().optional(),
});

const giftFields = z.object({
  recipientName: z.string().trim().min(1).max(200),
  message: z.string().trim().max(500),
});
export const concertGiftSchema = z.discriminatedUnion("mode", [
  giftFields.extend({ mode: z.literal("email"), recipientEmail: z.email().max(320).toLowerCase() }),
  giftFields.extend({ mode: z.literal("share") }),
]);
export const recipientTicketSchema = z.object({
  purchaseId: z.uuid().optional(),
  eventId: z.uuid().optional(),
  sender: z.string(),
  recipientName: z.string().max(200).optional(),
  message: z.string(),
  title: z.string(),
  startsAt: z.iso.datetime(),
  doorsOpenTime: z.string().max(5).default(""),
  timezone: z.string(),
  venue: z.string(),
  venueName: z.string().default(""),
  venueAddress: z.string().default(""),
  location: z.string().default(""),
  quantity: z.number().int().positive(),
  scanToken: z.string().min(1).max(4096),
  walletAvailable: z.boolean(),
  canClaim: z.boolean(),
});

export const ticketCheckoutRequestSchema = z.union([
  ticketBuyerSchema.extend({
    gift: concertGiftSchema.optional(),
    expectedTotalCents: z.number().int().nonnegative().optional(),
    bundleId: z.never().optional(),
    eventId: z.uuid(),
  }),
  ticketBuyerSchema.extend({
    gift: z.never().optional(),
    bundleId: z.uuid(),
    eventId: z.never().optional(),
  }),
]);

export const ticketPurchaseStatusSchema = z.enum(["pending", "paid", "refunded", "expired"]);
export const ticketCheckoutModeSchema = z.enum(["fake", "free", "stripe"]);

export const publicTicketPurchaseSchema = z.object({
  giftMessage: z.string().max(500).optional(),
  giftMode: z.enum(["email", "share"]).optional(),
  recipientEmail: z.string().max(320).optional(),
  recipientName: z.string().max(200).optional(),
  amountPaidCents: z.number().int().nonnegative(),
  bundleId: z.uuid().nullable().default(null),
  bundleTitle: z.string().max(500).default(""),
  buyerName: z.string().min(1).max(200),
  checkoutMode: ticketCheckoutModeSchema,
  currency: z.literal("usd"),
  doorsOpenTime: z.string().max(5).default(""),
  eventId: z.uuid(),
  eventStartsAt: z.iso.datetime(),
  eventTitle: z.string().min(1).max(500),
  feeCents: z.number().int().nonnegative(),
  id: z.uuid(),
  includedEvents: z
    .array(
      z.object({
        doorsOpenTime: z.string().max(5).default(""),
        id: z.uuid(),
        location: z.string().default(""),
        startsAt: z.iso.datetime(),
        title: z.string().min(1).max(500),
        venueAddress: z.string().default(""),
        venueName: z.string().default(""),
      }),
    )
    .max(100)
    .default([]),
  location: z.string().default(""),
  quantity: z.number().int().positive(),
  discountAmountCents: z.number().int().nonnegative().default(0),
  discountCode: z.string().min(1).max(64).nullable().default(null),
  discountType: discountCodeTypeSchema.nullable().default(null),
  discountValue: z.number().int().nonnegative().nullable().default(null),
  discountedSubtotalCents: z.number().int().nonnegative().default(0),
  donationAmountCents: z.number().int().nonnegative().optional(),
  donationFeeCents: z.number().int().nonnegative().optional(),
  donationId: z.uuid().nullable().optional(),
  donationPublicationName: z.string().nullable().optional(),
  donationPublicationStatus: z
    .enum(["unconfigured", "pending", "on_time", "after_cutoff"])
    .nullable()
    .optional(),
  donationRecognitionOptIn: z.boolean().nullable().optional(),
  originalSubtotalCents: z.number().int().nonnegative().default(0),
  originalUnitPriceCents: z.number().int().nonnegative().default(0),
  refundedAt: z.iso.datetime().nullable().optional(),
  status: ticketPurchaseStatusSchema,
  timezone: z.string().min(1).max(128),
  unitPriceCents: z.number().int().nonnegative(),
  venueAddress: z.string().default(""),
  venueName: z.string().default(""),
});

export const ticketCheckoutResponseSchema = z.object({
  checkoutMode: ticketCheckoutModeSchema,
  purchase: publicTicketPurchaseSchema,
  successToken: z.string().min(1).max(4096),
  url: z.url(),
});

export const publicTicketPurchaseResponseSchema = publicTicketPurchaseSchema
  .extend({
    requestId: requestIdSchema,
    giftUrl: z.url().optional(),
    walletAvailable: z.boolean().optional(),
    scanToken: z.string().min(1).max(4096).nullable().default(null),
  })
  .superRefine((purchase, context) => {
    if (purchase.status === "paid" && !purchase.scanToken) {
      context.addIssue({
        code: "custom",
        message: "Paid ticket order must have a scan token.",
        path: ["scanToken"],
      });
    }
    if (purchase.status !== "paid" && purchase.scanToken !== null) {
      context.addIssue({
        code: "custom",
        message: "Unpaid or cancelled ticket order must not have a scan token.",
        path: ["scanToken"],
      });
    }
  });

export const ticketScanRequestSchema = z.union([
  z.strictObject({ eventId: z.uuid(), token: z.string().min(1).max(4096) }),
  z.strictObject({
    eventId: z.uuid(),
    ticketNumber: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{12}$/i)
      .toLowerCase(),
  }),
]);

export const ticketScanResultSchema = z.discriminatedUnion("valid", [
  z.object({
    buyerName: z.string().min(1).max(200),
    eventId: z.uuid(),
    eventStartsAt: z.iso.datetime(),
    eventTitle: z.string().min(1).max(500),
    purchaseId: z.uuid(),
    quantity: z.number().int().positive(),
    valid: z.literal(true),
  }),
  z.object({
    reason: z.enum(["not_found", "not_paid", "wrong_event"]),
    valid: z.literal(false),
  }),
]);

export const ticketScanResponseSchema = ticketScanResultSchema.and(
  z.object({ requestId: requestIdSchema }),
);

export const organizationTicketOrderSchema = publicTicketPurchaseSchema.extend({
  recipientName: z.string().optional(),
  recipientEmail: z.string().optional(),
  buyerEmail: z.email().max(320),
  createdAt: z.iso.datetime(),
  marketingOptIn: z.boolean(),
  processorFeeCents: z.number().int().nonnegative().nullable().default(null),
  processorFeeReconciledAt: z.iso.datetime().nullable().default(null),
  providerBalanceTransactionId: z.string().max(256).nullable().default(null),
  providerPaymentId: z.string().max(256),
  providerSessionId: z.string().max(256),
  refundRequested: z.boolean().default(false),
  updatedAt: z.iso.datetime(),
});

export const organizationTicketOrdersResponseSchema = z.object({
  orders: z.array(organizationTicketOrderSchema).max(500),
  requestId: requestIdSchema,
});

export const ticketBundleRequestSchema = z
  .object({
    capacity: z.number().int().positive().max(100_000).nullable().default(null),
    eventIds: z.array(z.uuid()).min(1).max(100),
    isActive: z.boolean().default(true),
    priceCents: z.number().int().nonnegative().max(10_000_000),
    publicGraphicFileId: z.uuid().nullable().default(null),
    saleEndAt: z.iso.datetime(),
    title: z.string().trim().min(1).max(500),
  })
  .superRefine((bundle, context) => {
    const seenIds = new Set<string>();
    bundle.eventIds.forEach((eventId, index) => {
      if (seenIds.has(eventId)) {
        context.addIssue({
          code: "custom",
          message: "Bundle events must be unique.",
          path: ["eventIds", index],
        });
        return;
      }
      seenIds.add(eventId);
    });
  });

export const ticketBundleSchema = ticketBundleRequestSchema.extend({
  effectiveSaleEndAt: z.iso.datetime().nullable().optional(),
  ticketSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .nullable()
    .optional(),
  createdAt: z.iso.datetime(),
  id: z.uuid(),
  updatedAt: z.iso.datetime(),
});

export const ticketBundlesResponseSchema = z.object({
  bundles: z.array(ticketBundleSchema).max(100),
  requestId: requestIdSchema,
});

export const publicTicketBundleSchema = z.object({
  ticketSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .nullable()
    .optional(),
  capacity: z.number().int().positive().nullable(),
  eventIds: z.array(z.uuid()).min(1).max(100),
  graphicFileId: z.uuid().nullable().default(null),
  id: z.uuid(),
  priceCents: z.number().int().nonnegative(),
  saleEndAt: z.iso.datetime(),
  title: z.string().min(1).max(500),
});

export const publicWebsiteProjectionPayloadSchema = z.object({
  checkoutDonation: publicCheckoutDonationConfigSchema.optional(),
  performerLabel: z.string().trim().min(1).max(50).optional(),
  mediaFileIds: z.array(z.uuid()).max(102),
  organizationName: z.string().min(1).max(120),
  performances: z.array(publicPerformanceSchema).max(100),
  settings: publicWebsiteSettingsRequestSchema,
  ticketBundles: z.array(publicTicketBundleSchema).max(100).default([]),
  timezone: z.string().min(1).max(128),
});

export const publishedOrganizationProjectionSchema = z.object({
  generatedAt: z.iso.datetime(),
  organizationId: organizationIdSchema,
  payload: publicWebsiteProjectionPayloadSchema,
  version: z.number().int().positive().max(2_147_483_647),
});

export const publicWebsiteSettingsResponseSchema = publicWebsiteSettingsObjectSchema
  .extend({
    requestId: requestIdSchema,
  })
  .superRefine(validatePublicWebsiteSettingsSize);

export const publicWebsitePublishResponseSchema = z.object({
  publishedAt: z.iso.datetime(),
  requestId: requestIdSchema,
  version: z.number().int().positive(),
});

export type DiscountCode = z.infer<typeof discountCodeSchema>;
export type DiscountCodeRequest = z.infer<typeof discountCodeRequestSchema>;
export type PublicCheckoutDonationConfig = z.infer<typeof publicCheckoutDonationConfigSchema>;
export type TicketCheckoutDonationInput = z.infer<typeof ticketCheckoutDonationInputSchema>;
export type TicketCheckoutQuote = z.infer<typeof ticketCheckoutQuoteSchema>;
export type TicketCheckoutQuoteRequest = z.infer<typeof ticketCheckoutQuoteRequestSchema>;

export const ticketWalletResponseSchema = z.object({
  shareUrl: z
    .string()
    .max(256)
    .regex(/^https:\/\/pass\.walletwallet\.dev\/p\/[a-zA-Z0-9_-]+$/),
});

export const publicTicketLookupRequestSchema = z.object({
  email: z.email().trim().max(320),
});

export const publicTicketLookupResponseSchema = z.object({
  accepted: z.literal(true),
  requestId: requestIdSchema,
});

export const ticketDoorAccessStateSchema = z.enum(["none", "active", "expired", "revoked"]);

export const ticketDoorAccessStatusSchema = z.object({
  active: z.boolean(),
  eventId: z.uuid(),
  expiresAt: z.iso.datetime().nullable(),
  issuedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  sharePath: z.string().min(1).max(200).nullable(),
  status: ticketDoorAccessStateSchema,
});

export const ticketDoorAccessStatusResponseSchema = ticketDoorAccessStatusSchema.extend({
  requestId: requestIdSchema,
});

export const ticketDoorAccessCreateRequestSchema = z.object({
  rotate: z.boolean().default(false),
});

export const doorAccessExchangeRequestSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{21}[AQgw]$/),
  slug: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export const doorAccessExchangeResponseSchema = z.object({
  expiresAt: z.iso.datetime(),
  requestId: requestIdSchema,
  token: z.string().min(1).max(4096),
});

export const doorAccessTokenRequestSchema = z.object({
  token: z.string().min(1).max(4096),
});

export const doorAccessOrderSchema = z.object({
  bundleId: z.uuid().nullable().default(null),
  bundleTitle: z.string().max(500).default(""),
  buyerName: z.string().min(1).max(200),
  createdAt: z.iso.datetime(),
  giftMode: z.enum(["email", "share"]).optional(),
  id: z.uuid(),
  quantity: z.number().int().positive(),
  recipientName: z.string().max(200).optional(),
  refundRequested: z.boolean().default(false),
  status: ticketPurchaseStatusSchema,
});

export const doorAccessPerformanceSchema = z.object({
  doorsOpenTime: z.string().max(5).default(""),
  id: z.uuid(),
  location: z.string().default(""),
  organizationName: z.string().min(1).max(120),
  startsAt: z.iso.datetime(),
  ticketCapacity: z.number().int().positive().nullable(),
  timezone: z.string().min(1).max(128),
  title: z.string().min(1).max(500),
  venueName: z.string().default(""),
});

export const doorAccessSnapshotResponseSchema = z.object({
  expiresAt: z.iso.datetime(),
  orders: z.array(doorAccessOrderSchema).max(2_000),
  performance: doorAccessPerformanceSchema,
  requestId: requestIdSchema,
});

export const doorAccessScanRequestSchema = z.union([
  z.strictObject({
    doorToken: z.string().min(1).max(4096),
    token: z.string().min(1).max(4096),
  }),
  z.strictObject({
    doorToken: z.string().min(1).max(4096),
    ticketNumber: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{12}$/i)
      .toLowerCase(),
  }),
]);

export type TicketDoorAccessState = z.infer<typeof ticketDoorAccessStateSchema>;
export type TicketDoorAccessStatus = z.infer<typeof ticketDoorAccessStatusSchema>;
export type DoorAccessExchangeResponse = z.infer<typeof doorAccessExchangeResponseSchema>;
export type DoorAccessOrder = z.infer<typeof doorAccessOrderSchema>;
export type DoorAccessPerformance = z.infer<typeof doorAccessPerformanceSchema>;
export type DoorAccessSnapshotResponse = z.infer<typeof doorAccessSnapshotResponseSchema>;
export type DoorAccessScanRequest = z.infer<typeof doorAccessScanRequestSchema>;
