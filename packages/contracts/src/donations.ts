import { z } from "zod";
import { requestIdSchema } from "./primitives";

export const donationStatusSchema = z.enum(["pending", "paid", "refunded", "expired"]);

export const donationPaymentMethodSchema = z.enum([
  "stripe",
  "check",
  "cash",
  "bank_transfer",
  "card_offline",
  "other",
]);

export const donationTributeTypeSchema = z.enum(["honor", "memory", "anonymous", "none"]);
export const donationTributeInputSchema = z.enum(["honor", "memory", "none"]);

export const donationLevelSchema = z.object({
  amountCents: z.number().int().positive().max(10_000_000),
  artworkInstructions: z.string().trim().max(2_000).default(""),
  benefit: z.string().trim().max(1_000),
  eligibleForProgramRecognition: z.boolean().default(true),
  id: z.string().trim().min(1).max(100),
  includesProgramAd: z.boolean().default(false),
  label: z.string().trim().min(1).max(120),
});

const defaultDonationThankYouMessage =
  "Your support helps us continue our programs and share our music with the community.";

export const donationPublicationSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  recognitionDate: z.iso.date().nullable(),
  artworkDate: z.iso.date().nullable(),
  timezone: z.string().min(1).max(100),
  revision: z.number().int().positive(),
  closedAt: z.iso.datetime().nullable().optional(),
});
export const donationPublicationCloseMutationSchema = z.object({
  id: z.uuid(),
  expectedRevision: z.number().int().positive(),
  requestId: z.uuid(),
});
export const donationPublicationContextSchema = z.object({
  publication: donationPublicationSchema,
  recognitionStatus: z.enum(["unconfigured", "pending", "on_time", "after_cutoff"]),
  artworkStatus: z.enum(["unconfigured", "pending", "on_time", "after_cutoff"]),
  paidAt: z.iso.datetime().nullable(),
});
export const donationPublicationMutationSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  recognitionDate: z.iso.date().nullable(),
  artworkDate: z.iso.date().nullable(),
  expectedRevision: z.number().int().nonnegative(),
  requestId: z.uuid(),
});
export const donationInclusionMutationSchema = z.object({
  donationId: z.uuid(),
  publicationId: z.uuid().nullable(),
  expectedRevision: z.number().int().nonnegative(),
  requestId: z.uuid(),
});
export type DonationPublication = z.infer<typeof donationPublicationSchema>;
export type DonationPublicationContext = z.infer<typeof donationPublicationContextSchema>;

export const checkoutDonationSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  heading: z.string().trim().min(1).max(160).default("Support our music"),
  description: z
    .string()
    .trim()
    .max(500)
    .default("Add an optional tax-deductible donation to your ticket order."),
  suggestedAmountsCents: z
    .array(z.number().int().min(100).max(10_000_000))
    .min(1)
    .max(6)
    .default([500, 1_000, 2_500, 5_000]),
});

export const defaultDonationTaxAcknowledgmentStatement =
  "No goods or services were provided in exchange for this contribution. Please retain this acknowledgment for your tax records.";

export const donationTaxAcknowledgmentSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  legalName: z.string().trim().max(200).default(""),
  statement: z.string().trim().max(2_000).default(defaultDonationTaxAcknowledgmentStatement),
  taxId: z.string().trim().max(64).default(""),
});

export const donationSettingsSchema = z.object({
  publication: donationPublicationSchema.nullable().optional(),
  buttonText: z.string().trim().min(1).max(200),
  checkoutDonation: checkoutDonationSettingsSchema.optional(),
  description: z.string().trim().max(2_000),
  levels: z.array(donationLevelSchema).max(20),
  taxAcknowledgment: donationTaxAcknowledgmentSettingsSchema.optional(),
  thankYouMessage: z.string().trim().min(1).max(2_000).default(defaultDonationThankYouMessage),
});

export const donationSettingsResponseSchema = donationSettingsSchema.extend({
  requestId: requestIdSchema,
});

export const transactionFeeSettingsSchema = z.object({
  fixedCents: z.number().int().nonnegative().max(100_000),
  passFeeToDonor: z.boolean().default(false),
  percentage: z.number().min(0).max(99.99),
});

export const transactionFeeSettingsResponseSchema = transactionFeeSettingsSchema.extend({
  requestId: requestIdSchema,
});

const defaultAdmissionInstructions =
  "Keep this confirmation available on your phone. Present the QR code at the door if requested.";

const ticketConfirmationSettingsFields = {
  admissionInstructions: z.string().trim().max(5_000),
  pendingMessage: z.string().trim().max(5_000),
  qrCodeInstructions: z.string().trim().max(5_000),
  successMessage: z.string().trim().max(5_000),
  willCallInstructions: z.string().trim().max(5_000),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeAdmissionInstructions(raw: Record<string, unknown>): Record<string, unknown> {
  const instructions =
    typeof raw.admissionInstructions === "string" && raw.admissionInstructions.trim().length > 0
      ? raw.admissionInstructions.trim()
      : typeof raw.willCallInstructions === "string" && raw.willCallInstructions.trim().length > 0
        ? raw.willCallInstructions.trim()
        : defaultAdmissionInstructions;
  return {
    ...raw,
    admissionInstructions: instructions,
    willCallInstructions: instructions,
  };
}

export const ticketConfirmationSettingsSchema = z.preprocess(
  (val) => (isRecord(val) ? normalizeAdmissionInstructions(val) : val),
  z.object(ticketConfirmationSettingsFields),
);

export const ticketConfirmationSettingsResponseSchema = z.preprocess(
  (val) => (isRecord(val) ? normalizeAdmissionInstructions(val) : val),
  z.object({
    ...ticketConfirmationSettingsFields,
    requestId: requestIdSchema,
  }),
);

export const donationCheckoutRequestSchema = z.object({
  amountCents: z.number().int().min(100).max(10_000_000),
  anonymous: z.boolean().default(false),
  artworkFileId: z.uuid().nullable().optional(),
  buyerEmail: z.email().max(320),
  buyerName: z.string().trim().min(1).max(200),
  publicationRevision: z.number().int().positive().nullable().optional(),
  publicationId: z.uuid().nullable().optional(),
  checkoutRequestId: z.uuid(),
  levelId: z.string().trim().min(1).max(100).nullable().optional(),
  marketingConsent: z.boolean().default(false),
  recognitionDisplayName: z.string().trim().max(200).optional(),
  recognitionOptIn: z.boolean().optional(),
  sponsorName: z.string().trim().max(200).optional(),
  tributeName: z.string().trim().max(500).default(""),
  tributeNotifyEmail: z.union([z.literal(""), z.email().max(320)]).default(""),
  tributeType: donationTributeInputSchema.default("none"),
  turnstileToken: z.string().optional(),
});

export const manualDonationCreateRequestObjectSchema = z.object({
  publicationId: z.uuid().nullable().optional(),
  amountCents: z.number().int().positive().max(10_000_000),
  anonymous: z.boolean().default(false),
  artworkFileId: z.uuid().nullable().optional(),
  buyerEmail: z.union([z.literal(""), z.email().max(320)]).default(""),
  buyerName: z.string().trim().min(1).max(200),
  levelId: z.string().trim().min(1).max(100).nullable().optional(),
  marketingConsent: z.boolean().default(false),
  paymentMethod: donationPaymentMethodSchema.exclude(["stripe"]).default("check"),
  paymentReference: z.string().trim().max(500).default(""),
  receivedAt: z.iso.datetime().optional(),
  recognitionDisplayName: z.string().trim().max(200).optional(),
  recognitionOptIn: z.boolean().optional(),
  sendThankYouEmail: z.boolean().optional(),
  sponsorName: z.string().trim().max(200).optional(),
  thankYouSent: z.boolean().default(false),
  tributeName: z.string().trim().max(500).default(""),
  tributeNotifyEmail: z.union([z.literal(""), z.email().max(320)]).default(""),
  tributeType: donationTributeInputSchema.default("none"),
});

export const manualDonationCreateRequestSchema =
  manualDonationCreateRequestObjectSchema.superRefine((donation, context) => {
    if (donation.sendThankYouEmail && donation.buyerEmail.trim().length === 0) {
      context.addIssue({
        code: "custom",
        message: "A donor email address is required to send a thank-you email.",
        path: ["buyerEmail"],
      });
    }
  });

export const donationThankYouUpdateRequestSchema = z.object({
  donationId: z.uuid(),
  thankYouSent: z.boolean(),
});

export const donationThankYouMethodSchema = z.enum(["email", "manual"]);

export const donationThankYouEmailStatusSchema = z.enum([
  "queued",
  "processing",
  "sent",
  "failed",
  "suppressed",
]);

export const donationThankYouEmailProviderStatusSchema = z.enum([
  "accepted",
  "delivered",
  "deferred",
  "bounced",
  "failed",
  "rejected",
  "complained",
]);

export const donationThankYouPreviewRequestSchema = z.object({
  donationId: z.uuid(),
  personalNote: z.string().trim().max(5_000).default(""),
});

export const donationThankYouPreviewResponseSchema = z.object({
  contentMarkdown: z.string().max(100_000),
  recipientEmail: z.string().max(320),
  recipientName: z.string().max(200),
  requestId: requestIdSchema,
  subject: z.string().max(300),
  taxAcknowledgmentConfigured: z.boolean(),
  templateId: z.uuid(),
});

export const donationThankYouEmailSendRequestSchema = z.object({
  contentMarkdown: z.string().trim().min(1).max(100_000).optional(),
  donationId: z.uuid(),
  personalNote: z.string().trim().max(5_000).default(""),
  subject: z.string().trim().min(1).max(300).optional(),
});

export const donationThankYouBulkSkipReasonSchema = z.enum([
  "not_found",
  "not_paid",
  "missing_email",
  "already_sent",
]);

export const donationThankYouBulkSendRequestSchema = z.object({
  donationIds: z.array(z.uuid()).min(1).max(200),
});

export const donationRefundRequestSchema = z.object({
  donationId: z.uuid(),
});

export const donationArtworkStatusSchema = z.enum(["not_applicable", "not_received", "received"]);

export const donationRecordSchema = z.object({
  includedPublicationId: z.uuid().nullable().optional(),
  includedPublicationName: z.string().nullable().optional(),
  inclusionRevision: z.number().int().nonnegative().optional(),
  includedArtworkFileId: z.uuid().nullable().optional(),
  publicationContext: donationPublicationContextSchema.nullable().optional(),
  amountCents: z.number().int().nonnegative(),
  anonymous: z.boolean(),
  artworkFileId: z.uuid().nullable().default(null),
  artworkFileName: z.string().nullable().default(null),
  artworkInstructions: z.string().nullable().default(null),
  artworkStatus: donationArtworkStatusSchema.default("not_applicable"),
  artworkUploadedAt: z.iso.datetime().nullable().default(null),
  buyerEmail: z.string().max(320),
  buyerName: z.string().min(1).max(200),
  createdAt: z.iso.datetime(),
  expiredAt: z.iso.datetime().nullable(),
  feeCents: z.number().int().nonnegative().default(0),
  id: z.uuid(),
  includesProgramAd: z.boolean().default(false),
  marketingConsent: z.boolean(),
  patronId: z.uuid().nullable(),
  paymentMethod: donationPaymentMethodSchema.default("stripe"),
  paymentReference: z.string().max(500).default(""),
  processorFeeCents: z.number().int().nonnegative().nullable().default(null),
  processorFeeReconciledAt: z.iso.datetime().nullable().default(null),
  providerBalanceTransactionId: z.string().max(256).nullable().default(null),
  recognitionDisplayName: z.string().nullable().optional(),
  recognitionOptIn: z.boolean().nullable().optional(),
  refundRequested: z.boolean().default(false),
  selectedLevelId: z.string().nullable().default(null),
  selectedLevelName: z.string().nullable().default(null),
  sponsorName: z.string().nullable().default(null),
  status: donationStatusSchema,
  thankYouEmailFailureDetail: z.string().max(2_000).nullable().optional(),
  thankYouEmailProviderStatus: donationThankYouEmailProviderStatusSchema.nullable().optional(),
  thankYouEmailStatus: donationThankYouEmailStatusSchema.nullable().optional(),
  thankYouMethod: donationThankYouMethodSchema.nullable().optional(),
  thankYouNotificationId: z.uuid().nullable().optional(),
  thankYouSentAt: z.iso.datetime().nullable().default(null),
  ticketPurchaseId: z.uuid().nullable().optional(),
  tributeName: z.string().max(500),
  tributeNotifyEmail: z.string().max(320),
  tributeType: donationTributeTypeSchema,
  updatedAt: z.iso.datetime(),
});

export const donationResponseSchema = z.object({
  donation: donationRecordSchema,
  requestId: requestIdSchema,
});

export const donationRecordsResponseSchema = z.object({
  donations: z.array(donationRecordSchema).max(500),
  requestId: requestIdSchema,
});

export const donationThankYouBulkSendResponseSchema = z.object({
  donations: z.array(donationRecordSchema).max(200),
  queuedCount: z.number().int().nonnegative(),
  requestId: requestIdSchema,
  skipped: z.array(
    z.object({
      donationId: z.uuid(),
      reason: donationThankYouBulkSkipReasonSchema,
    }),
  ),
});

// Publication review decisions and staff thank-you email delivery state are staff-only;
// signed donor links expose original expectations.
const publicDonationRecordSchema = donationRecordSchema.omit({
  includedPublicationId: true,
  includedPublicationName: true,
  inclusionRevision: true,
  includedArtworkFileId: true,
  thankYouEmailFailureDetail: true,
  thankYouEmailProviderStatus: true,
  thankYouEmailStatus: true,
  thankYouMethod: true,
  thankYouNotificationId: true,
});
export const publicDonationReceiptResponseSchema = publicDonationRecordSchema.extend({
  requestId: requestIdSchema,
  sponsorToken: z.string().nullable().default(null),
});

export const publicSponsorArtworkUploadResponseSchema = z.object({
  contentType: z.string().min(1).max(128),
  fileId: z.uuid(),
  fileName: z.string().min(1).max(255),
  requestId: requestIdSchema,
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024),
});

export const publicSponsorDonationResponseSchema = z.object({
  publicationContext: donationPublicationContextSchema.nullable().optional(),
  amountCents: z.number().int().nonnegative(),
  artworkFileId: z.uuid().nullable(),
  artworkFileName: z.string().nullable(),
  artworkInstructions: z.string().nullable(),
  artworkStatus: donationArtworkStatusSchema,
  artworkUploadedAt: z.iso.datetime().nullable(),
  buyerName: z.string().min(1).max(200),
  donationId: z.uuid(),
  requestId: requestIdSchema,
  selectedLevelName: z.string().nullable(),
  sponsorName: z.string().nullable(),
  status: donationStatusSchema,
});

export const donationSponsorLinkResponseSchema = z.object({
  link: z.string().min(1),
  requestId: requestIdSchema,
  token: z.string().min(1),
});

export const donationAttachArtworkRequestSchema = z.object({
  artworkFileId: z.uuid(),
});

export const donationCheckoutResponseSchema = z.object({
  checkoutMode: z.enum(["fake", "stripe"]),
  donation: publicDonationRecordSchema,
  successToken: z.string().min(1).max(4096),
  url: z.url(),
});

export const patronRecordSchema = z.object({
  donationCount: z.number().int().nonnegative(),
  email: z.email().max(320),
  firstDonatedAt: z.iso.datetime(),
  id: z.uuid(),
  lastDonatedAt: z.iso.datetime(),
  name: z.string().min(1).max(200),
  totalDonatedCents: z.number().int().nonnegative(),
});

export const patronRecordsResponseSchema = z.object({
  patrons: z.array(patronRecordSchema).max(500),
  requestId: requestIdSchema,
});

export type DonationStatus = z.infer<typeof donationStatusSchema>;
export type DonationPaymentMethod = z.infer<typeof donationPaymentMethodSchema>;
export type DonationTributeType = z.infer<typeof donationTributeTypeSchema>;
export type DonationTributeInput = z.infer<typeof donationTributeInputSchema>;
export type DonationLevel = z.infer<typeof donationLevelSchema>;
export type CheckoutDonationSettings = z.infer<typeof checkoutDonationSettingsSchema>;
export type DonationTaxAcknowledgmentSettings = z.infer<
  typeof donationTaxAcknowledgmentSettingsSchema
>;
// Keep the new setting optional at call sites so older settings objects remain source-compatible.
// Parsing through donationSettingsSchema always supplies the safe default.
export type DonationSettings = z.input<typeof donationSettingsSchema> & {
  thankYouMessage?: string;
};
export type TransactionFeeSettings = z.infer<typeof transactionFeeSettingsSchema>;
export type TicketConfirmationSettings = z.infer<typeof ticketConfirmationSettingsSchema>;
export type DonationCheckoutRequest = z.infer<typeof donationCheckoutRequestSchema>;
export type ManualDonationCreateRequest = z.input<typeof manualDonationCreateRequestSchema>;
export type DonationThankYouUpdateRequest = z.infer<typeof donationThankYouUpdateRequestSchema>;
export type DonationThankYouMethod = z.infer<typeof donationThankYouMethodSchema>;
export type DonationThankYouEmailStatus = z.infer<typeof donationThankYouEmailStatusSchema>;
export type DonationThankYouEmailProviderStatus = z.infer<
  typeof donationThankYouEmailProviderStatusSchema
>;
export type DonationThankYouPreviewRequest = z.input<typeof donationThankYouPreviewRequestSchema>;
export type DonationThankYouPreviewResponse = z.infer<typeof donationThankYouPreviewResponseSchema>;
export type DonationThankYouEmailSendRequest = z.input<
  typeof donationThankYouEmailSendRequestSchema
>;
export type DonationThankYouBulkSkipReason = z.infer<typeof donationThankYouBulkSkipReasonSchema>;
export type DonationThankYouBulkSendRequest = z.infer<typeof donationThankYouBulkSendRequestSchema>;
export type DonationThankYouBulkSendResponse = z.infer<
  typeof donationThankYouBulkSendResponseSchema
>;
export type DonationRecord = z.infer<typeof donationRecordSchema>;
export type DonationRefundRequest = z.infer<typeof donationRefundRequestSchema>;
export type DonationResponse = z.infer<typeof donationResponseSchema>;
export type DonationCheckoutResponse = z.infer<typeof donationCheckoutResponseSchema>;
export type PublicDonationReceiptResponse = z.infer<typeof publicDonationReceiptResponseSchema>;
export type PatronRecord = z.infer<typeof patronRecordSchema>;
export type DonationArtworkStatus = z.infer<typeof donationArtworkStatusSchema>;
export type PublicSponsorArtworkUploadResponse = z.infer<
  typeof publicSponsorArtworkUploadResponseSchema
>;
export type PublicSponsorDonationResponse = z.infer<typeof publicSponsorDonationResponseSchema>;
export type DonationSponsorLinkResponse = z.infer<typeof donationSponsorLinkResponseSchema>;
export type DonationAttachArtworkRequest = z.infer<typeof donationAttachArtworkRequestSchema>;

export const donationPublicationsResponseSchema = z.object({
  publications: z.array(donationPublicationSchema).max(100),
  nextCursor: z.uuid().nullable(),
  current: donationPublicationSchema.nullable(),
});
export const donationPublicationReviewResponseSchema = z.object({
  donations: z.array(donationRecordSchema).max(100),
  nextCursor: z.uuid().nullable(),
});

export const recognitionListingStatusSchema = z.enum([
  "awaiting_next_program",
  "in_review",
  "included",
]);

export const recognitionListingGiftSchema = z.object({
  amountCents: z.number().int().nonnegative(),
  buyerEmail: z.string().max(320),
  buyerName: z.string().min(1).max(200),
  createdAt: z.iso.datetime(),
  donationId: z.uuid(),
  paymentMethod: donationPaymentMethodSchema,
  selectedLevelName: z.string().nullable(),
  tributeName: z.string().max(500),
  tributeType: donationTributeTypeSchema,
});

export const recognitionListingSchema = z.object({
  createdAt: z.iso.datetime(),
  displayName: z.string().trim().min(1).max(200),
  giftCount: z.number().int().positive(),
  gifts: z.array(recognitionListingGiftSchema).max(200),
  givingLevelName: z.string().nullable(),
  id: z.uuid(),
  includedAt: z.iso.datetime().nullable(),
  publicationId: z.uuid().nullable(),
  publicationName: z.string().nullable(),
  revision: z.number().int().positive(),
  status: recognitionListingStatusSchema,
  totalAmountCents: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
});

export const recognitionListingsResponseSchema = z.object({
  awaitingCount: z.number().int().nonnegative(),
  currentPublication: donationPublicationSchema.nullable(),
  includedCount: z.number().int().nonnegative(),
  inReviewCount: z.number().int().nonnegative(),
  listings: z.array(recognitionListingSchema).max(500),
  publications: z.array(donationPublicationSchema).max(100),
});

export const recognitionListingUpdateMutationSchema = z.object({
  displayName: z.string().trim().min(1).max(200),
  expectedRevision: z.number().int().positive(),
  listingId: z.uuid(),
  requestId: z.uuid(),
});

export const recognitionListingsCombineMutationSchema = z.object({
  displayName: z.string().trim().min(1).max(200).optional(),
  listingIds: z.array(z.uuid()).min(2).max(50),
  requestId: z.uuid(),
});

export const recognitionListingSplitMutationSchema = z.object({
  donationId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  listingId: z.uuid(),
  requestId: z.uuid(),
});

export const recognitionListingsIncludeMutationSchema = z.object({
  listingIds: z.array(z.uuid()).min(1).max(200),
  publicationId: z.uuid(),
  requestId: z.uuid(),
});

export type RecognitionListingStatus = z.infer<typeof recognitionListingStatusSchema>;
export type RecognitionListingGift = z.infer<typeof recognitionListingGiftSchema>;
export type RecognitionListing = z.infer<typeof recognitionListingSchema>;
export type RecognitionListingsResponse = z.infer<typeof recognitionListingsResponseSchema>;
