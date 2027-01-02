import { z } from "zod";
import {
  organizationIdSchema,
  paymentActivationSettingsSchema,
  requestIdSchema,
} from "./primitives";
import { publicDomainResponseSchema } from "./exports";
export const calendarFeedUrlsResponseSchema = z.object({
  expiresAt: z.iso.datetime(),
  httpsUrl: z.url(),
  requestId: requestIdSchema,
  webcalUrl: z.string().startsWith("webcal://"),
});

export type CalendarFeedUrlsResponse = z.infer<typeof calendarFeedUrlsResponseSchema>;

export const organizationProvisionRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
});

export type OrganizationProvisionRequest = z.infer<typeof organizationProvisionRequestSchema>;

export const organizationProvisionResponseSchema = z.object({
  canonicalHostname: z.string().min(1).max(253),
  canonicalStatus: z.enum(["active", "pending"]),
  lifecycleState: z.literal("provisioning"),
  organizationId: z.uuid(),
  requestId: requestIdSchema,
  workflowId: z.string().min(1).max(128),
});

export type OrganizationProvisionResponse = z.infer<typeof organizationProvisionResponseSchema>;

export const platformOrganizationSummarySchema = z.object({
  canonicalHostname: z.string().min(1).max(253),
  canonicalStatus: z.enum(["active", "disabled", "pending"]),
  lifecycleState: z.enum(["active", "provisioning", "suspended"]),
  name: z.string().min(1).max(120),
  operationalSchemaVersion: z.number().int().nonnegative(),
  organizationId: organizationIdSchema,
  provisionedAt: z.iso.datetime().nullable(),
  slug: z.string().min(2).max(63),
});

export const platformOrganizationsResponseSchema = z.object({
  nextCursor: z.string().min(1).max(128).nullable(),
  organizations: z.array(platformOrganizationSummarySchema).max(25),
  requestId: requestIdSchema,
});

export type PlatformOrganizationSummary = z.infer<typeof platformOrganizationSummarySchema>;
export type PlatformOrganizationsResponse = z.infer<typeof platformOrganizationsResponseSchema>;

export const platformOrganizationPublicDomainsResponseSchema = z.object({
  domains: z.array(publicDomainResponseSchema),
  requestId: requestIdSchema,
});

export type PlatformOrganizationPublicDomainsResponse = z.infer<
  typeof platformOrganizationPublicDomainsResponseSchema
>;

export const platformJobDeadLetterViewSchema = z.enum(["open", "all"]);
export type PlatformJobDeadLetterView = z.infer<typeof platformJobDeadLetterViewSchema>;

export const platformJobDeadLetterActionStatusSchema = z.enum([
  "open",
  "retry_requested",
  "retry_queued",
  "retry_failed",
  "dismissed",
]);
export type PlatformJobDeadLetterActionStatus = z.infer<
  typeof platformJobDeadLetterActionStatusSchema
>;

export const platformJobDeadLetterSummarySchema = z.object({
  actionAt: z.iso.datetime().nullable(),
  actionError: z.string().max(500),
  actionReason: z.string().max(500).nullable(),
  actionStatus: platformJobDeadLetterActionStatusSchema,
  firstSeenAt: z.iso.datetime(),
  id: z.string().min(1).max(512),
  idempotencyKey: z.string().min(1).max(281).nullable(),
  jobId: z.uuid().nullable(),
  jobKind: z
    .enum([
      "attendance_report",
      "audition_notification",
      "bookkeeping_backfill",
      "communication_delivery",
      "compliance_reminder",
      "contact_import",
      "checkout_reminder",
      "event_reminder",
      "inbound_attachment_cleanup",
      "music_track_import_cleanup",
      "payment_fee_reconciliation",
      "rsvp_follow_up",
      "organization_export",
      "payment_notification",
      "stale_checkout_cleanup",
      "ticket_closeout",
      "ticket_will_call",
      "donor_list_reminder",
      "ticket_gift",
      "ticket_notification",
    ])
    .nullable(),
  lastSeenAt: z.iso.datetime(),
  messageId: z.string().min(1).max(256),
  messageValid: z.boolean(),
  observationCount: z.number().int().positive(),
  observedAttempt: z.number().int().nonnegative(),
  organizationId: organizationIdSchema.nullable(),
  queueName: z.string().min(1).max(128),
});

export const platformJobDeadLettersResponseSchema = z.object({
  deadLetters: z.array(platformJobDeadLetterSummarySchema).max(25),
  nextCursor: z.string().min(1).max(512).nullable(),
  requestId: requestIdSchema,
});

export type PlatformJobDeadLetterSummary = z.infer<typeof platformJobDeadLetterSummarySchema>;
export type PlatformJobDeadLettersResponse = z.infer<typeof platformJobDeadLettersResponseSchema>;

export const platformJobDeadLetterActionRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type PlatformJobDeadLetterActionRequest = z.infer<
  typeof platformJobDeadLetterActionRequestSchema
>;

export const platformJobDeadLetterActionResponseSchema = z.object({
  actionStatus: platformJobDeadLetterActionStatusSchema,
  deadLetterId: z.string().min(1).max(512),
  requestId: requestIdSchema,
  retryAttempt: z.number().int().min(1).max(10).nullable(),
});

export type PlatformJobDeadLetterActionResponse = z.infer<
  typeof platformJobDeadLetterActionResponseSchema
>;

export const platformEmailProviderStatusSchema = z.enum([
  "accepted",
  "delivered",
  "deferred",
  "bounced",
  "failed",
  "rejected",
  "complained",
]);

export type PlatformEmailProviderStatus = z.infer<typeof platformEmailProviderStatusSchema>;

export const platformEmailProviderEventStateSchema = z.enum([
  "pending",
  "processing",
  "processed",
  "dead_letter",
]);

export type PlatformEmailProviderEventState = z.infer<typeof platformEmailProviderEventStateSchema>;

export const platformEmailFeedbackViewSchema = z.enum(["open", "all"]);
export type PlatformEmailFeedbackView = z.infer<typeof platformEmailFeedbackViewSchema>;

export const platformEmailFeedbackActionRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type PlatformEmailFeedbackActionRequest = z.infer<
  typeof platformEmailFeedbackActionRequestSchema
>;

export const platformEmailFeedbackActionStatusSchema = z.enum([
  "retry_requested",
  "retry_unavailable",
  "acknowledged",
]);

export type PlatformEmailFeedbackActionStatus = z.infer<
  typeof platformEmailFeedbackActionStatusSchema
>;

export const platformEmailProviderEventSchema = z.object({
  attempts: z.number().int().nonnegative(),
  bounceType: z.enum(["hard", "soft"]).nullable(),
  createdAt: z.iso.datetime(),
  eventId: z.string().min(1).max(128),
  eventTimestamp: z.iso.datetime(),
  eventType: platformEmailProviderStatusSchema,
  lastError: z.string().max(500),
  messageId: z.string().min(1).max(512),
  operatorAt: z.iso.datetime().nullable(),
  operatorReason: z.string().max(500),
  operatorStatus: z.enum(["open", "acknowledged"]),
  organizationId: organizationIdSchema.nullable(),
  recipient: z.email(),
  rejectionParty: z.enum(["sender", "recipient", "other"]).nullable(),
  routeState: z.enum(["pending", "accepted", "unknown"]).nullable(),
  sourceDomain: z.string().min(1).max(253),
  sourceId: z.string().min(1).max(256).nullable(),
  sourceKind: z
    .enum([
      "communication_delivery",
      "ticket_notification",
      "audition_notification",
      "payment_notification",
      "compliance_reminder",
      "checkout_reminder",
      "inbound_relay_receipt",
      "ticket_gift",
      "ticket_lookup",
      "organization_invitation",
      "platform_auth",
      "test_email",
    ])
    .nullable(),
  state: platformEmailProviderEventStateSchema,
  terminal: z.boolean(),
  updatedAt: z.iso.datetime(),
});

export type PlatformEmailProviderEvent = z.infer<typeof platformEmailProviderEventSchema>;

export const platformEmailProviderEventsResponseSchema = z.object({
  events: z.array(platformEmailProviderEventSchema).max(25),
  nextCursor: z.string().min(1).max(512).nullable(),
  requestId: requestIdSchema,
});

export type PlatformEmailProviderEventsResponse = z.infer<
  typeof platformEmailProviderEventsResponseSchema
>;

export const platformEmailFeedbackDeadLetterSchema = z.object({
  actionAt: z.iso.datetime().nullable(),
  actionReason: z.string().max(500),
  actionStatus: z.enum(["open", "acknowledged"]),
  eventId: z.string().min(1).max(128).nullable(),
  firstSeenAt: z.iso.datetime(),
  id: z.string().min(1).max(128),
  lastSeenAt: z.iso.datetime(),
  messageId: z.string().min(1).max(256),
  observationCount: z.number().int().positive(),
  observedAttempt: z.number().int().nonnegative(),
  providerMessageId: z.string().min(1).max(512).nullable(),
  queueName: z.string().min(1).max(128),
  reason: z.string().min(1).max(500),
  retryable: z.boolean(),
});

export type PlatformEmailFeedbackDeadLetter = z.infer<typeof platformEmailFeedbackDeadLetterSchema>;

export const platformEmailFeedbackDeadLettersResponseSchema = z.object({
  deadLetters: z.array(platformEmailFeedbackDeadLetterSchema).max(25),
  nextCursor: z.string().min(1).max(512).nullable(),
  requestId: requestIdSchema,
});

export type PlatformEmailFeedbackDeadLettersResponse = z.infer<
  typeof platformEmailFeedbackDeadLettersResponseSchema
>;

export const platformEmailFeedbackActionResponseSchema = z.object({
  actionStatus: platformEmailFeedbackActionStatusSchema,
  eventId: z.string().min(1).max(128).nullable(),
  requestId: requestIdSchema,
});

export type PlatformEmailFeedbackActionResponse = z.infer<
  typeof platformEmailFeedbackActionResponseSchema
>;

export const platformEmailSuppressionReasonSchema = z.enum([
  "bounce",
  "complaint",
  "provider_rejected",
]);

export const platformEmailSuppressionSchema = z.object({
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  detail: z.string().max(500),
  email: z.email(),
  providerMessageId: z.string().min(1).max(512),
  reason: platformEmailSuppressionReasonSchema,
  sourceEventId: z.string().min(1).max(128),
  updatedAt: z.iso.datetime(),
  localSuppressions: z
    .array(
      z.object({
        active: z.boolean(),
        organizationId: organizationIdSchema,
        organizationName: z.string().min(1).max(120),
        profileId: z.uuid(),
        reason: z.literal("provider"),
        updatedAt: z.iso.datetime(),
      }),
    )
    .max(25)
    .default([]),
});

export const platformEmailSuppressionsResponseSchema = z.object({
  nextCursor: z.string().min(1).max(512).nullable(),
  requestId: requestIdSchema,
  suppressions: z.array(platformEmailSuppressionSchema).max(25),
});

export type PlatformEmailSuppression = z.infer<typeof platformEmailSuppressionSchema>;
export type PlatformEmailSuppressionsResponse = z.infer<
  typeof platformEmailSuppressionsResponseSchema
>;

export const platformEmailSuppressionReleaseRequestSchema = z.object({
  email: z.email().max(320),
  reason: z.string().trim().min(3).max(500),
});

export type PlatformEmailSuppressionReleaseRequest = z.infer<
  typeof platformEmailSuppressionReleaseRequestSchema
>;

export const platformEmailSuppressionReleaseResponseSchema = z.object({
  active: z.literal(false),
  email: z.email(),
  requestId: requestIdSchema,
  updatedAt: z.iso.datetime(),
});

export type PlatformEmailSuppressionReleaseResponse = z.infer<
  typeof platformEmailSuppressionReleaseResponseSchema
>;

export const platformLocalEmailSuppressionReleaseRequestSchema = z.object({
  email: z.email().max(320),
  organizationId: organizationIdSchema,
  profileId: z.uuid(),
  reason: z.string().trim().min(3).max(500),
});

export type PlatformLocalEmailSuppressionReleaseRequest = z.infer<
  typeof platformLocalEmailSuppressionReleaseRequestSchema
>;

export const platformLocalEmailSuppressionReleaseResponseSchema = z.object({
  active: z.literal(false),
  email: z.email(),
  organizationId: organizationIdSchema,
  profileId: z.uuid(),
  requestId: requestIdSchema,
  updatedAt: z.iso.datetime(),
});

export type PlatformLocalEmailSuppressionReleaseResponse = z.infer<
  typeof platformLocalEmailSuppressionReleaseResponseSchema
>;

export const platformFleetSchemaPreparationSchema = z.object({
  completedAt: z.iso.datetime().nullable(),
  processedCount: z.number().int().nonnegative(),
  runId: z.uuid(),
  startedAt: z.iso.datetime(),
  status: z.enum(["running", "completed", "failed"]),
  targetVersion: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
  workflowId: z.string().min(1).max(100).optional(),
});

export const platformFleetSchemaStatusResponseSchema = z.object({
  currentVersion: z.number().int().positive(),
  preparation: platformFleetSchemaPreparationSchema.nullable(),
  requestId: requestIdSchema,
});

export type PlatformFleetSchemaPreparation = z.infer<typeof platformFleetSchemaPreparationSchema>;
export type PlatformFleetSchemaStatusResponse = z.infer<
  typeof platformFleetSchemaStatusResponseSchema
>;

export const platformElevationRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type PlatformElevationRequest = z.infer<typeof platformElevationRequestSchema>;

export const platformOrganizationContextResponseSchema = z.object({
  canEdit: z.boolean(),
  elevationExpiresAt: z.iso.datetime().nullable(),
  elevationId: z.uuid().nullable(),
  organizationId: organizationIdSchema,
  requestId: requestIdSchema,
  userId: z.string().min(1),
});

export type PlatformOrganizationContextResponse = z.infer<
  typeof platformOrganizationContextResponseSchema
>;

export const platformElevationRevocationResponseSchema = z.object({
  elevationId: z.uuid(),
  status: z.literal("revoked"),
});

export type PlatformElevationRevocationResponse = z.infer<
  typeof platformElevationRevocationResponseSchema
>;

export const platformMfaStatusResponseSchema = z.object({
  activePlatformAdministrator: z.boolean(),
  enrollmentComplete: z.boolean(),
  hasPasskey: z.boolean().default(false),
  requestId: requestIdSchema,
  twoFactorEnabled: z.boolean(),
});

export const platformMfaEnrollmentResponseSchema = z.object({
  backupCodes: z.array(z.string().min(8)).min(1),
  totpURI: z.url(),
});

export const platformRecoveryCodesResponseSchema = z.object({
  backupCodes: z.array(z.string().min(8)).min(1),
  status: z.literal(true),
});

export const platformContextResponseSchema = z.object({
  mfaMethod: z.enum(["passkey", "recovery_code", "totp"]),
  mfaVerifiedUntil: z.iso.datetime(),
  requestId: requestIdSchema,
  scope: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("product_base") }),
    z.object({ kind: z.literal("organization"), organizationId: organizationIdSchema }),
  ]),
  userId: z.string().min(1),
});

export type PlatformMfaStatusResponse = z.infer<typeof platformMfaStatusResponseSchema>;
export type PlatformMfaEnrollmentResponse = z.infer<typeof platformMfaEnrollmentResponseSchema>;
export type PlatformRecoveryCodesResponse = z.infer<typeof platformRecoveryCodesResponseSchema>;
export type PlatformContextResponse = z.infer<typeof platformContextResponseSchema>;

export const platformStripeConnectStatusResponseSchema = z.object({
  accountId: z.string().nullable(),
  activations: paymentActivationSettingsSchema,
  eligibleForReset: z.boolean(),
  hasPaymentHistory: z.boolean(),
  hasPendingPayments: z.boolean(),
  ineligibilityReason: z.string().nullable(),
  organizationId: organizationIdSchema,
  requestId: requestIdSchema,
  status: z.enum(["not_started", "onboarding", "restricted", "ready"]),
});

export const platformStripeConnectResetRequestSchema = z.object({
  confirm: z.literal(true),
  expectedAccountId: z.string().regex(/^acct_[A-Za-z0-9]+$/),
  reason: z.string().trim().min(3).max(500),
});

export const platformStripeConnectResetResponseSchema = z.object({
  accountId: z.null(),
  activations: paymentActivationSettingsSchema,
  organizationId: organizationIdSchema,
  requestId: requestIdSchema,
  status: z.literal("not_started"),
});

export type PlatformStripeConnectStatusResponse = z.infer<
  typeof platformStripeConnectStatusResponseSchema
>;
export type PlatformStripeConnectResetRequest = z.infer<
  typeof platformStripeConnectResetRequestSchema
>;
export type PlatformStripeConnectResetResponse = z.infer<
  typeof platformStripeConnectResetResponseSchema
>;

export const platformStripeReconciliationClassificationSchema = z.enum([
  "matched",
  "refund_status_mismatch",
  "processor_fee_missing",
  "balance_transaction_missing",
  "refund_and_fee_mismatch",
  "partial_refund_manual_review",
  "amount_mismatch_manual_review",
  "provider_payment_missing",
  "provider_lookup_failed",
  "local_inconsistency",
  "ticket_payment_status_mismatch",
  "ticket_payment_not_captured_manual_review",
  "ticket_fulfillment_manual_review",
]);

export type PlatformStripeReconciliationClassification = z.infer<
  typeof platformStripeReconciliationClassificationSchema
>;

export const platformStripeReconciliationActionSchema = z.enum([
  "mark_paid",
  "mark_refunded",
  "backfill_fee",
]);

export type PlatformStripeReconciliationAction = z.infer<
  typeof platformStripeReconciliationActionSchema
>;

export const platformStripeReconciliationRowSchema = z.object({
  classification: platformStripeReconciliationClassificationSchema,
  createdAt: z.string(),
  currency: z.string().nullable(),
  localAmountCents: z.number().int().nonnegative(),
  localPaymentAttemptStatus: z.string(),
  localProcessorFeeCents: z.number().int().nonnegative().nullable(),
  localProviderBalanceTransactionId: z.string().nullable(),
  localResourceStatus: z.string(),
  manualReviewReason: z.string().nullable(),
  paymentAttemptId: z.string().min(1).max(128),
  paymentType: z.enum(["ticket", "bundle", "donation", "dues"]),
  proposedActions: z.array(platformStripeReconciliationActionSchema),
  providerPaymentId: z.string(),
  resourceId: z.string(),
  safeToApply: z.boolean(),
  stripeAmountChargedCents: z.number().int().nonnegative().nullable(),
  stripeAmountCapturedCents: z.number().int().nonnegative().nullable(),
  stripeAmountReceivedCents: z.number().int().nonnegative().nullable(),
  stripeAmountRefundedCents: z.number().int().nonnegative().nullable(),
  stripeChargeCaptured: z.boolean().nullable(),
  stripeChargeStatus: z.string().nullable(),
  stripeFullyRefunded: z.boolean().nullable(),
  stripeProcessorFeeCents: z.number().int().nonnegative().nullable(),
  stripeProviderBalanceTransactionId: z.string().nullable(),
  stripeRefundCompletedAt: z.string().nullable(),
  stripeStatus: z.string().nullable(),
  stripePaymentIntentStatus: z.string().nullable(),
});

export type PlatformStripeReconciliationRow = z.infer<typeof platformStripeReconciliationRowSchema>;

export const platformStripeReconciliationCursorSchema = z.object({
  createdAt: z.iso.datetime(),
  paymentAttemptId: z.string().min(1).max(128),
});

export type PlatformStripeReconciliationCursor = z.infer<
  typeof platformStripeReconciliationCursorSchema
>;

export const platformStripeReconciliationPreviewRequestSchema = z.object({
  cursor: platformStripeReconciliationCursorSchema.optional(),
  limit: z.number().int().min(1).max(200).optional(),
  snapshotAt: z.iso.datetime().optional(),
  since: z.iso.datetime().nullable().optional(),
});

export type PlatformStripeReconciliationPreviewRequest = z.infer<
  typeof platformStripeReconciliationPreviewRequestSchema
>;

export const platformStripeReconciliationPreviewResponseSchema = z.object({
  accountId: z.string(),
  hasMore: z.boolean(),
  manualReviewCount: z.number().int().nonnegative(),
  matchedCount: z.number().int().nonnegative(),
  organizationId: organizationIdSchema,
  repairableCount: z.number().int().nonnegative(),
  requestId: requestIdSchema,
  rows: z.array(platformStripeReconciliationRowSchema),
  scannedCount: z.number().int().nonnegative(),
  nextCursor: platformStripeReconciliationCursorSchema.nullable(),
  snapshotAt: z.iso.datetime(),
});

export type PlatformStripeReconciliationPreviewResponse = z.infer<
  typeof platformStripeReconciliationPreviewResponseSchema
>;

export const platformStripeReconciliationApplyRequestSchema = z
  .object({
    confirm: z.literal(true),
    paymentAttemptIds: z.array(z.string().min(1).max(128)).min(1).max(200).optional(),
    providerPaymentIds: z.array(z.string().min(1)).min(1).max(200).optional(),
    resourceIds: z.array(z.string().min(1)).min(1).max(200).optional(),
    reason: z.string().trim().min(3).max(500),
    snapshotAt: z.iso.datetime().optional(),
    since: z.iso.datetime().nullable().optional(),
  })
  .refine(
    (request) =>
      [request.resourceIds, request.providerPaymentIds, request.paymentAttemptIds].filter(
        (selection) => selection !== undefined,
      ).length <= 1,
    { message: "Choose one reconciliation selection key." },
  )
  .refine(
    (request) =>
      request.paymentAttemptIds === undefined ||
      new Set(request.paymentAttemptIds).size === request.paymentAttemptIds.length,
    { message: "A reconciliation payment attempt may only be selected once." },
  );

export type PlatformStripeReconciliationApplyRequest = z.infer<
  typeof platformStripeReconciliationApplyRequestSchema
>;

export const platformStripeReconciliationApplyResultSchema = z.object({
  actionsApplied: z.array(platformStripeReconciliationActionSchema),
  message: z.string().optional(),
  providerPaymentId: z.string(),
  status: z.enum(["applied", "skipped", "failed"]),
});

export type PlatformStripeReconciliationApplyResult = z.infer<
  typeof platformStripeReconciliationApplyResultSchema
>;

export const platformStripeReconciliationApplyResponseSchema = z.object({
  accountId: z.string(),
  appliedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  feeBackfilledCount: z.number().int().nonnegative(),
  organizationId: organizationIdSchema,
  paidCount: z.number().int().nonnegative(),
  refundedCount: z.number().int().nonnegative(),
  requestId: requestIdSchema,
  results: z.array(platformStripeReconciliationApplyResultSchema),
  skippedCount: z.number().int().nonnegative(),
});

export type PlatformStripeReconciliationApplyResponse = z.infer<
  typeof platformStripeReconciliationApplyResponseSchema
>;
