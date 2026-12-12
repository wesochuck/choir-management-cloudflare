import { completedCheckoutSchema } from "../checkoutTerms";
import { donationCheckoutRequestSchema, manualDonationCreateRequestSchema } from "@choir/contracts";
import { z } from "zod";

export const organizationContextSchema = z.object({
  organizationId: z.string().min(1).max(128),
});

export const createFakeCheckoutOperationSchema = organizationContextSchema.extend({
  action: z.literal("create_donation_checkout"),
  checkout: donationCheckoutRequestSchema,
  donationId: z.uuid(),
  providerSessionId: z.string().min(1).max(256),
});

export const createPendingCheckoutOperationSchema = organizationContextSchema.extend({
  action: z.literal("create_stripe_pending_donation"),
  checkout: donationCheckoutRequestSchema,
  donationId: z.uuid(),
  providerSessionId: z.string().min(1).max(256),
});

export const createManualDonationOperationSchema = organizationContextSchema.extend({
  action: z.literal("create_manual_donation"),
  actorUserId: z.string().min(1).max(128),
  donation: manualDonationCreateRequestSchema,
  donationId: z.uuid(),
  requestId: z.uuid(),
});

export const updateDonationThankYouOperationSchema = organizationContextSchema.extend({
  action: z.literal("update_donation_thank_you"),
  actorUserId: z.string().min(1).max(128),
  donationId: z.uuid(),
  requestId: z.uuid(),
  thankYouSent: z.boolean(),
});

export const attachStripeSessionOperationSchema = organizationContextSchema.extend({
  action: z.literal("attach_stripe_donation_session"),
  donationId: z.uuid(),
  providerSessionId: z.string().min(1).max(256),
});

export const refundOperationSchema = organizationContextSchema.extend({
  action: z.literal("refund_donation"),
  actorUserId: z.string().min(1).max(128),
  donationId: z.uuid(),
  requestId: z.uuid(),
});

export const stripeDonationOperationSchema = organizationContextSchema.extend({
  checkoutRequestId: z.uuid().optional(),
  providerPaymentId: z.string().trim().max(256),
  providerSessionId: z.string().trim().min(1).max(256),
  stripeEventId: z.string().trim().min(1).max(256),
});
export const stripeDonationCompletedOperationSchema = stripeDonationOperationSchema.extend({
  action: z.literal("stripe_donation_completed"),
  ...completedCheckoutSchema.shape,
  paidAt: z.iso.datetime().optional(),
});
export const stripeDonationExpiredOperationSchema = stripeDonationOperationSchema.extend({
  action: z.literal("stripe_donation_expired"),
});
export const stripeDonationRefundedOperationSchema = organizationContextSchema.extend({
  action: z.literal("stripe_donation_refunded"),
  providerPaymentId: z.string().trim().min(1).max(256),
  stripeEventId: z.string().trim().min(1).max(256),
});

export const attachDonationArtworkOperationSchema = organizationContextSchema.extend({
  action: z.literal("attach_donation_artwork"),
  actorType: z.enum(["organization_member", "public_sponsor"]),
  actorUserId: z.string().min(1).max(128),
  donationId: z.uuid(),
  fileId: z.uuid(),
  requestId: z.uuid(),
});

export const operationSchema = z.discriminatedUnion("action", [
  createFakeCheckoutOperationSchema,
  createPendingCheckoutOperationSchema,
  createManualDonationOperationSchema,
  updateDonationThankYouOperationSchema,
  attachStripeSessionOperationSchema,
  refundOperationSchema,
  stripeDonationCompletedOperationSchema,
  stripeDonationExpiredOperationSchema,
  stripeDonationRefundedOperationSchema,
  attachDonationArtworkOperationSchema,
]);

export interface IdentityRow {
  readonly [column: string]: SqlStorageValue;
  readonly organizationId: string;
}

export interface DonationRow {
  readonly publicationJson?: string | null;
  readonly publicationRevisionsJson?: string | null;
  readonly publicationCapturedRevision?: number;
  readonly publicationPaidAt?: string | null;
  readonly includedPublicationId?: string | null;
  readonly includedPublicationName?: string | null;
  readonly inclusionRevision?: number;
  readonly includedArtworkFileId?: string | null;
  readonly [column: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly anonymous: number;
  readonly artworkFileId: string | null;
  readonly artworkFileName: string | null;
  readonly artworkInstructions: string;
  readonly artworkStatus: "not_applicable" | "not_received" | "received";
  readonly artworkUploadedAt: string | null;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly contactId: string | null;
  readonly createdAt: string;
  readonly expiredAt: string | null;
  readonly expiresAt?: string | null;
  readonly feeCents: number;
  readonly id: string;
  readonly includesProgramAd: number;
  readonly marketingConsent: number;
  readonly patronId: string | null;
  readonly paymentMethod: string;
  readonly paymentReference: string;
  readonly processorFeeCents?: number | null;
  readonly processorFeeReconciledAt?: string | null;
  readonly providerBalanceTransactionId?: string | null;
  readonly providerPaymentId: string;
  readonly providerSessionId: string;
  readonly recognitionDisplayName?: string | null;
  readonly recognitionOptIn?: number | null;
  readonly refundRequested: number;
  readonly selectedLevelId: string | null;
  readonly selectedLevelName: string | null;
  readonly sponsorName: string;
  readonly status: "expired" | "paid" | "pending" | "refunded";
  readonly thankYouEmailFailureDetail?: string | null;
  readonly thankYouEmailProviderReason?: string | null;
  readonly thankYouEmailProviderStatus?: string | null;
  readonly thankYouEmailStatus?: string | null;
  readonly thankYouMethod?: string | null;
  readonly thankYouNotificationId?: string | null;
  readonly thankYouSentAt: string | null;
  readonly ticketPurchaseId?: string | null;
  readonly tributeName: string;
  readonly tributeNotifyEmail: string;
  readonly tributeType: string;
  readonly updatedAt: string;
}

export interface PatronRow {
  readonly [column: string]: SqlStorageValue;
  readonly donationCount: number;
  readonly email: string;
  readonly firstDonatedAt: string;
  readonly id: string;
  readonly lastDonatedAt: string;
  readonly name: string;
  readonly totalDonatedCents: number;
}

export const donationSelect = `SELECT d.id,
  (SELECT json_object('id',p.id,'name',p.name,'recognitionDate',p.recognition_date,'artworkDate',p.artwork_date,'timezone',p.timezone,'revision',p.revision,'closedAt',p.closed_at) FROM donation_publication_facts f JOIN donation_publications p ON p.id=f.publication_id WHERE f.donation_id=d.id) AS publicationJson,
  (SELECT json_group_array(json_object('effectiveAt',r.effective_at,'recognitionDate',r.recognition_date,'artworkDate',r.artwork_date,'timezone',r.timezone)) FROM (SELECT r.* FROM donation_publication_revisions r WHERE r.publication_id=(SELECT f.publication_id FROM donation_publication_facts f WHERE f.donation_id=d.id) ORDER BY r.revision LIMIT 500) r) AS publicationRevisionsJson,
  (SELECT paid_at FROM donation_publication_facts WHERE donation_id=d.id) AS publicationPaidAt,
  (SELECT captured_revision FROM donation_publication_facts WHERE donation_id=d.id) AS publicationCapturedRevision,
  (SELECT publication_id FROM donation_publication_inclusions WHERE donation_id=d.id) AS includedPublicationId,
  (SELECT p.name FROM donation_publication_inclusions i JOIN donation_publications p ON p.id=i.publication_id WHERE i.donation_id=d.id) AS includedPublicationName,
  (SELECT revision FROM donation_publication_inclusions WHERE donation_id=d.id) AS inclusionRevision,
  (SELECT artwork_file_id FROM donation_publication_inclusions WHERE donation_id=d.id) AS includedArtworkFileId,
  CASE WHEN de.donation_id IS NOT NULL AND d.status = 'pending' THEN 'expired' ELSE d.status END AS status,
  de.expired_at AS expiredAt, d.amount_cents AS amountCents,
  d.fee_cents AS feeCents,
  COALESCE(d.payment_method, 'stripe') AS paymentMethod,
  COALESCE(d.payment_reference, '') AS paymentReference,
  d.thank_you_sent_at AS thankYouSentAt,
  d.thank_you_method AS thankYouMethod,
  d.thank_you_notification_id AS thankYouNotificationId,
  ty.status AS thankYouEmailStatus,
  ty.provider_status AS thankYouEmailProviderStatus,
  ty.failure_detail AS thankYouEmailFailureDetail,
  ty.provider_reason AS thankYouEmailProviderReason,
  d.ticket_purchase_id AS ticketPurchaseId,
  d.tribute_type AS tributeType, d.tribute_name AS tributeName,
  d.tribute_notify_email AS tributeNotifyEmail, d.anonymous,
  d.recognition_opt_in AS recognitionOptIn,
  d.recognition_display_name AS recognitionDisplayName,
  d.marketing_consent AS marketingConsent,
  d.buyer_name AS buyerName, d.buyer_email AS buyerEmail,
  d.patron_id AS patronId, d.provider_session_id AS providerSessionId,
  d.provider_payment_id AS providerPaymentId,
  d.contact_id AS contactId,
  d.expires_at AS expiresAt,
  d.selected_level_id AS selectedLevelId,
  d.selected_level_name AS selectedLevelName,
  COALESCE(d.includes_program_ad, 0) AS includesProgramAd,
  COALESCE(d.sponsor_name, '') AS sponsorName,
  d.artwork_file_id AS artworkFileId,
  pf.file_name AS artworkFileName,
  COALESCE(d.artwork_status, 'not_applicable') AS artworkStatus,
  COALESCE(d.artwork_instructions, '') AS artworkInstructions,
  d.artwork_uploaded_at AS artworkUploadedAt,
  EXISTS (SELECT 1 FROM payment_attempts pa
    WHERE pa.payment_type = 'donation'
      AND pa.resource_id = d.id
      AND pa.refund_requested_at IS NOT NULL) AS refundRequested,
  (SELECT pa.processor_fee_cents FROM payment_attempts pa
    WHERE pa.payment_type = 'donation'
      AND pa.resource_id = d.id
    ORDER BY pa.created_at DESC LIMIT 1) AS processorFeeCents,
  (SELECT pa.provider_balance_transaction_id FROM payment_attempts pa
    WHERE pa.payment_type = 'donation'
      AND pa.resource_id = d.id
    ORDER BY pa.created_at DESC LIMIT 1) AS providerBalanceTransactionId,
  (SELECT pa.processor_fee_reconciled_at FROM payment_attempts pa
    WHERE pa.payment_type = 'donation'
      AND pa.resource_id = d.id
    ORDER BY pa.created_at DESC LIMIT 1) AS processorFeeReconciledAt,
  d.created_at AS createdAt, d.updated_at AS updatedAt
  FROM donations d
  LEFT JOIN donation_expirations de ON de.donation_id = d.id
  LEFT JOIN private_files pf ON pf.id = d.artwork_file_id
  LEFT JOIN payment_notifications ty ON ty.id = d.thank_you_notification_id`;
