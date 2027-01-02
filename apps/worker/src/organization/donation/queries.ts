import { publicationContext, createPublicationContextReader } from "../donationPublicationStore";
import {
  donationPaymentMethodSchema,
  donationThankYouEmailProviderStatusSchema,
  donationThankYouEmailStatusSchema,
  donationThankYouMethodSchema,
  donationTributeTypeSchema,
} from "@choir/contracts";
import { z } from "zod";

import type { createFakeCheckoutOperationSchema } from "./types";
import { type DonationRow, type IdentityRow, type PatronRow, donationSelect } from "./types";

export function identity(storage: DurableObjectStorage): IdentityRow | undefined {
  return storage.sql
    .exec<IdentityRow>(
      "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
}

export function donationByStripeOperation(
  storage: DurableObjectStorage,
  providerSessionId: string,
  checkoutRequestId?: string,
): DonationRow | undefined {
  return storage.sql
    .exec<DonationRow>(
      `${donationSelect}
       WHERE d.provider_session_id = ?
          OR (? IS NOT NULL AND d.checkout_request_id = ?)
       LIMIT 1`,
      providerSessionId,
      checkoutRequestId ?? null,
      checkoutRequestId ?? null,
    )
    .toArray()
    .at(0);
}

function resolveArtworkStatus(row: DonationRow): "not_applicable" | "not_received" | "received" {
  if (row.artworkStatus === "received" || row.artworkStatus === "not_received") {
    return row.artworkStatus;
  }
  if (row.includesProgramAd !== 1) return "not_applicable";
  return row.artworkFileId ? "received" : "not_received";
}

function resolveRecognitionOptIn(row: DonationRow): boolean | null {
  if (row.recognitionOptIn === null || row.recognitionOptIn === undefined) return null;
  return row.recognitionOptIn === 1;
}

function artworkFields(row: DonationRow) {
  return {
    artworkFileId: row.artworkFileId ?? null,
    artworkFileName: row.artworkFileName ?? null,
    artworkInstructions: row.artworkInstructions || null,
    artworkStatus: resolveArtworkStatus(row),
    artworkUploadedAt: row.artworkUploadedAt ?? null,
  };
}

function thankYouDeliveryFields(row: DonationRow) {
  const methodParsed = donationThankYouMethodSchema.safeParse(row.thankYouMethod);
  const thankYouMethod = methodParsed.success
    ? methodParsed.data
    : row.thankYouSentAt
      ? ("manual" as const)
      : null;
  const emailStatusParsed = donationThankYouEmailStatusSchema.safeParse(row.thankYouEmailStatus);
  const providerStatusParsed = donationThankYouEmailProviderStatusSchema.safeParse(
    row.thankYouEmailProviderStatus,
  );
  const trimmedFailure = row.thankYouEmailFailureDetail?.trim();
  const trimmedReason = row.thankYouEmailProviderReason?.trim();
  const failureDetail =
    trimmedFailure && trimmedFailure.length > 0
      ? trimmedFailure
      : trimmedReason && trimmedReason.length > 0
        ? trimmedReason
        : null;
  return {
    thankYouEmailFailureDetail: failureDetail,
    thankYouEmailProviderStatus: providerStatusParsed.success ? providerStatusParsed.data : null,
    thankYouEmailStatus: emailStatusParsed.success ? emailStatusParsed.data : null,
    thankYouMethod,
    thankYouNotificationId: row.thankYouNotificationId ?? null,
    thankYouSentAt: row.thankYouSentAt,
  };
}

export function donationResult(row: DonationRow, context = publicationContext(row)) {
  const tributeTypeParsed = donationTributeTypeSchema.safeParse(row.tributeType);
  const tributeType = tributeTypeParsed.success ? tributeTypeParsed.data : "none";
  const paymentMethodParsed = donationPaymentMethodSchema.safeParse(row.paymentMethod);
  const paymentMethod = paymentMethodParsed.success ? paymentMethodParsed.data : "stripe";
  return {
    ...publicationFields(row, context),
    ...artworkFields(row),
    ...thankYouDeliveryFields(row),
    amountCents: row.amountCents,
    anonymous: row.anonymous === 1,
    buyerEmail: row.buyerEmail,
    buyerName: row.buyerName,
    createdAt: row.createdAt,
    expiredAt: row.expiredAt,
    feeCents: row.feeCents,
    id: row.id,
    includesProgramAd: row.includesProgramAd === 1,
    marketingConsent: row.marketingConsent === 1,
    patronId: row.patronId,
    paymentMethod,
    paymentReference: row.paymentReference,
    processorFeeCents: row.processorFeeCents ?? null,
    processorFeeReconciledAt: row.processorFeeReconciledAt ?? null,
    providerBalanceTransactionId: row.providerBalanceTransactionId ?? null,
    providerPaymentId: row.providerPaymentId,
    providerSessionId: row.providerSessionId,
    recognitionDisplayName: row.recognitionDisplayName ?? null,
    recognitionOptIn: resolveRecognitionOptIn(row),
    refundRequested: row.refundRequested === 1,
    selectedLevelId: row.selectedLevelId ?? null,
    selectedLevelName: row.selectedLevelName ?? null,
    sponsorName: row.sponsorName || null,
    status: row.status,
    ticketPurchaseId: row.ticketPurchaseId ?? null,
    tributeName: row.tributeName,
    tributeNotifyEmail: row.tributeNotifyEmail,
    tributeType,
    updatedAt: row.updatedAt,
  };
}

export function donationById(
  storage: DurableObjectStorage,
  donationId: string,
): DonationRow | undefined {
  return storage.sql
    .exec<DonationRow>(`${donationSelect} WHERE d.id = ? LIMIT 1`, donationId)
    .toArray()
    .at(0);
}

export function donationByCheckoutRequest(
  storage: DurableObjectStorage,
  checkoutRequestId: string,
): DonationRow | undefined {
  return storage.sql
    .exec<DonationRow>(
      `${donationSelect} WHERE d.checkout_request_id = ? LIMIT 1`,
      checkoutRequestId,
    )
    .toArray()
    .at(0);
}

// eslint-disable-next-line complexity -- Validates idempotency across all donation checkout fields.
export function sameCheckoutRequest(
  existing: DonationRow,
  checkout: z.infer<typeof createFakeCheckoutOperationSchema>["checkout"],
): boolean {
  const trimmedSponsorName = checkout.sponsorName?.trim() ?? "";
  const expectedSponsorName =
    existing.includesProgramAd === 1
      ? trimmedSponsorName.length > 0
        ? trimmedSponsorName
        : checkout.buyerName
      : "";
  const expectedArtworkFileId =
    existing.includesProgramAd === 1 ? (checkout.artworkFileId ?? null) : null;
  return (
    existing.buyerName === checkout.buyerName &&
    existing.buyerEmail === checkout.buyerEmail.toLowerCase() &&
    existing.amountCents === checkout.amountCents &&
    existing.anonymous === (checkout.anonymous ? 1 : 0) &&
    (existing.recognitionOptIn ?? null) ===
      (checkout.recognitionOptIn === undefined
        ? null
        : checkout.recognitionOptIn && !checkout.anonymous
          ? 1
          : 0) &&
    existing.marketingConsent === (checkout.marketingConsent ? 1 : 0) &&
    existing.tributeType === checkout.tributeType &&
    existing.tributeName === checkout.tributeName &&
    existing.tributeNotifyEmail === checkout.tributeNotifyEmail &&
    (existing.selectedLevelId ?? null) ===
      (checkout.levelId === "custom" ? null : (checkout.levelId ?? null)) &&
    existing.sponsorName === expectedSponsorName &&
    (existing.artworkFileId ?? null) === expectedArtworkFileId
  );
}

export function listDonationsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const rows = storage.sql
    .exec<DonationRow>(`${donationSelect} ORDER BY d.created_at DESC, d.id DESC LIMIT 500`)
    .toArray();
  return Response.json({ donations: donationResults(rows) });
}

export function readDonationFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  donationId: string | null,
): Response {
  const parsedId = z.uuid().safeParse(donationId);
  if (identity(storage)?.organizationId !== organizationId || !parsedId.success) {
    return Response.json({ code: "donation_not_found" }, { status: 404 });
  }
  const donation = donationById(storage, parsedId.data);
  return donation
    ? Response.json(donationResult(donation))
    : Response.json({ code: "donation_not_found" }, { status: 404 });
}

export function listPatronsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json({
    patrons: storage.sql
      .exec<PatronRow>(
        `SELECT id, name, email, total_donated_cents AS totalDonatedCents,
          donation_count AS donationCount,
          first_donated_at AS firstDonatedAt,
          last_donated_at AS lastDonatedAt
         FROM patrons
         ORDER BY total_donated_cents DESC, name COLLATE NOCASE ASC, id ASC LIMIT 500`,
      )
      .toArray(),
  });
}

function publicationFields(row: DonationRow, context: ReturnType<typeof publicationContext>) {
  return {
    publicationContext: context,
    includedPublicationId: row.includedPublicationId ?? null,
    includedPublicationName: row.includedPublicationName ?? null,
    inclusionRevision: row.inclusionRevision ?? 0,
    includedArtworkFileId: row.includedArtworkFileId ?? null,
  };
}

export function donationResults(rows: readonly DonationRow[]) {
  const read = createPublicationContextReader();
  return rows.map((row) => donationResult(row, read(row)));
}
