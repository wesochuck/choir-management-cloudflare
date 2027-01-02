import { checkoutExpiresAt } from "../checkoutTerms";
import { cancelCheckoutReminderAfterPayment } from "../checkoutReminderStore";
import {
  currentDonationPublication,
  captureDonationPublication,
  recordPublicationArtwork,
} from "../donationPublicationStore";
import { enqueuePaidGiftForRecognition } from "../donationRecognitionStore";
import { recordDerivedDonationPaidInStore } from "../bookkeeping/derivedEntries";
import { isProgramAcceptingAds, transactionProcessingFeeCents } from "@choir/domain";
import type { z } from "zod";

import { storedDonationSettings } from "../donationSettingsStore";
import { claimSponsorArtworkForDonationInStore } from "../sponsorArtworkClaims";
import { transactionFeeSettingsFromStore } from "../transactionFeeSettingsStore";
import { resolveOrCreateContactForCommerce } from "../commerceContacts";
import { syncPaidDonationContactListsSql } from "../commerceContactLists";
import { findOrCreatePatron, upsertPatronAfterDonation } from "./patrons";
import {
  donationByCheckoutRequest,
  donationById,
  donationResult,
  sameCheckoutRequest,
} from "./queries";
import { insertDonationConfirmation } from "./stripeLifecycle";
import type {
  createFakeCheckoutOperationSchema,
  createPendingCheckoutOperationSchema,
} from "./types";

class InvalidArtworkClaimError extends Error {
  constructor() {
    super("invalid_artwork_claim");
    this.name = "InvalidArtworkClaimError";
  }
}

function resolveCheckoutArtwork(
  storage: DurableObjectStorage,
  includesProgramAd: boolean,
  artworkFileIdCandidate: string | null | undefined,
  checkoutRequestId: string,
  donationId: string,
  nowIso: string,
):
  | {
      readonly artworkFileId: string | null;
      readonly artworkStatus: "not_applicable" | "not_received" | "received";
      readonly artworkUploadedAt: string | null;
      readonly ok: true;
    }
  | { readonly ok: false } {
  if (!includesProgramAd) {
    return {
      artworkFileId: null,
      artworkStatus: "not_applicable",
      artworkUploadedAt: null,
      ok: true,
    };
  }
  if (!artworkFileIdCandidate) {
    return {
      artworkFileId: null,
      artworkStatus: "not_received",
      artworkUploadedAt: null,
      ok: true,
    };
  }
  const fileRow = storage.sql
    .exec<{ readonly id: string; readonly createdAt: string }>(
      `SELECT pf.id, pf.created_at AS createdAt
       FROM private_files pf
       JOIN sponsor_upload_claims c ON c.file_id = pf.id
       WHERE pf.id = ?
         AND pf.status = 'ready'
         AND c.checkout_request_id = ?
         AND c.expires_at > ?
         AND (c.donation_id IS NULL OR c.donation_id = ?)
       LIMIT 1`,
      artworkFileIdCandidate,
      checkoutRequestId,
      nowIso,
      donationId,
    )
    .toArray()
    .at(0);
  if (!fileRow) {
    return { ok: false };
  }
  return {
    artworkFileId: fileRow.id,
    artworkStatus: "received",
    artworkUploadedAt: fileRow.createdAt,
    ok: true,
  };
}

function resolveSponsorName(
  includesProgramAd: boolean,
  rawSponsor: string | undefined,
  buyerName: string,
): string {
  if (!includesProgramAd) return "";
  const trimmed = rawSponsor?.trim();
  if (trimmed && trimmed.length > 0) return trimmed;
  return buyerName;
}

// eslint-disable-next-line complexity -- Coordinates donation checkout creation, level snapshotting, and transaction fees.
export function createDonationCheckout(
  storage: DurableObjectStorage,
  operation:
    | z.infer<typeof createFakeCheckoutOperationSchema>
    | z.infer<typeof createPendingCheckoutOperationSchema>,
): Response {
  const existing = donationByCheckoutRequest(storage, operation.checkout.checkoutRequestId);
  if (existing) {
    return sameCheckoutRequest(existing, operation.checkout)
      ? Response.json(donationResult(existing))
      : Response.json({ code: "donation_checkout_conflict" }, { status: 409 });
  }
  const now = new Date().toISOString();
  const pending = operation.action === "create_stripe_pending_donation";
  const transactionFeeSettings = transactionFeeSettingsFromStore(storage);
  const feeCents = transactionFeeSettings.passFeeToDonor
    ? transactionProcessingFeeCents(operation.checkout.amountCents, transactionFeeSettings)
    : 0;

  const settings = storedDonationSettings(storage);
  const publication = currentDonationPublication(storage);
  if (
    publication &&
    (operation.checkout.publicationId !== publication.id ||
      operation.checkout.publicationRevision !== publication.revision)
  )
    return Response.json({ code: "publication_changed" }, { status: 409 });

  const selectedLevel =
    operation.checkout.levelId && operation.checkout.levelId !== "custom"
      ? settings.levels.find((level) => level.id === operation.checkout.levelId)
      : undefined;
  if (operation.checkout.levelId && operation.checkout.levelId !== "custom" && !selectedLevel) {
    return Response.json({ code: "invalid_donation_level" }, { status: 400 });
  }
  if (selectedLevel && operation.checkout.amountCents !== selectedLevel.amountCents) {
    return Response.json({ code: "invalid_donation_level_amount" }, { status: 400 });
  }
  const includesProgramAd = Boolean(selectedLevel?.includesProgramAd);
  if (includesProgramAd && !isProgramAcceptingAds(publication, Date.parse(now))) {
    return Response.json(
      {
        code: "program_ads_closed",
        message: "Program advertisements are only available while a program is accepting ads.",
      },
      { status: 409 },
    );
  }
  const recognitionOptIn =
    operation.checkout.recognitionOptIn === undefined
      ? null
      : operation.checkout.recognitionOptIn && !operation.checkout.anonymous
        ? 1
        : 0;
  const trimmedDisplayName = operation.checkout.recognitionDisplayName?.trim();
  const recognitionDisplayName =
    trimmedDisplayName && trimmedDisplayName.length > 0 ? trimmedDisplayName : null;
  const selectedLevelId = selectedLevel?.id ?? null;
  const selectedLevelName = selectedLevel?.label ?? null;
  const artworkInstructions = selectedLevel?.artworkInstructions ?? "";
  const sponsorName = resolveSponsorName(
    includesProgramAd,
    operation.checkout.sponsorName,
    operation.checkout.buyerName,
  );
  const resolvedArtwork = resolveCheckoutArtwork(
    storage,
    includesProgramAd,
    operation.checkout.artworkFileId,
    operation.checkout.checkoutRequestId,
    operation.donationId,
    now,
  );
  if (!resolvedArtwork.ok) {
    return Response.json({ code: "invalid_artwork_claim" }, { status: 400 });
  }
  const { artworkFileId, artworkStatus, artworkUploadedAt } = resolvedArtwork;

  const patronId = findOrCreatePatron(
    storage,
    operation.checkout.buyerName,
    operation.checkout.buyerEmail,
    now,
  );
  // Phase 8 commerce → Contact linkage: paid donations resolve a Contact
  // before the insert transaction so contact creation never nests inside it.
  // Pending rows link at Stripe completion; snapshots stay untouched.
  const donationContactId = pending
    ? null
    : resolveOrCreateContactForCommerce(storage, {
        buyerEmail: operation.checkout.buyerEmail,
        buyerName: operation.checkout.buyerName,
        existingContactId: null,
        marketingOptIn: operation.checkout.marketingConsent,
        occurredAt: now,
        source: "donation",
      });
  const publicationPaidAt = pending ? null : now;
  const expiresAt = pending ? new Date(checkoutExpiresAt(now) * 1000).toISOString() : null;
  const capturedPublicationId = publication?.id ?? null;
  const submittedArtworkAt = artworkUploadedAt ?? now;
  const status = pending ? "pending" : "paid";
  const providerPaymentId = pending ? "" : `fake_payment_${operation.donationId}`;
  const anonymousFlag = operation.checkout.anonymous ? 1 : 0;
  const marketingFlag = operation.checkout.marketingConsent ? 1 : 0;
  const programAdFlag = includesProgramAd ? 1 : 0;
  const normalizedBuyerEmail = operation.checkout.buyerEmail.toLowerCase();
  try {
    storage.transactionSync(() => {
      storage.sql.exec(
        `INSERT INTO donations
        (id, checkout_request_id, status, amount_cents,
         fee_cents,
         tribute_type, tribute_name, tribute_notify_email,
         anonymous, recognition_opt_in, recognition_display_name, marketing_consent,
         buyer_name, buyer_email, patron_id,
         provider_session_id, provider_payment_id,
         created_at, updated_at, contact_id, expires_at,
         selected_level_id, selected_level_name, includes_program_ad,
         sponsor_name, artwork_file_id, artwork_status,
         artwork_instructions, artwork_uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        operation.donationId,
        operation.checkout.checkoutRequestId,
        status,
        operation.checkout.amountCents,
        feeCents,
        operation.checkout.tributeType,
        operation.checkout.tributeName,
        operation.checkout.tributeNotifyEmail,
        anonymousFlag,
        recognitionOptIn,
        recognitionDisplayName,
        marketingFlag,
        operation.checkout.buyerName,
        normalizedBuyerEmail,
        patronId,
        operation.providerSessionId,
        providerPaymentId,
        now,
        now,
        donationContactId,
        expiresAt,
        selectedLevelId,
        selectedLevelName,
        programAdFlag,
        sponsorName,
        artworkFileId,
        artworkStatus,
        artworkInstructions,
        artworkUploadedAt,
      );
      if (artworkFileId) {
        const claimed = claimSponsorArtworkForDonationInStore(storage, {
          checkoutRequestId: operation.checkout.checkoutRequestId,
          donationId: operation.donationId,
          fileId: artworkFileId,
          nowIso: now,
        });
        if (!claimed) {
          throw new InvalidArtworkClaimError();
        }
      }
      captureDonationPublication(
        storage,
        operation.donationId,
        capturedPublicationId,
        publicationPaidAt,
      );
      recordPublicationArtwork(storage, operation.donationId, artworkFileId, submittedArtworkAt);
      if (!pending) {
        recordDerivedDonationPaidInStore(storage, {
          amountCents: operation.checkout.amountCents,
          buyerName: operation.checkout.buyerName,
          donationId: operation.donationId,
          feeCents,
          occurredAt: now,
          paymentMethod: "stripe",
        });
        enqueuePaidGiftForRecognition(storage, operation.donationId, now);
        syncPaidDonationContactListsSql(storage.sql, {
          contactId: donationContactId,
          donationId: operation.donationId,
          marketingConsent: operation.checkout.marketingConsent,
          occurredAt: now,
        });
      }
      storage.sql.exec(
        `INSERT INTO payment_attempts
        (id, payment_type, resource_id, checkout_request_id, provider_session_id,
         provider_payment_id, status, amount_cents, created_at, updated_at)
       VALUES (?, 'donation', ?, ?, ?, ?, ?, ?, ?, ?)`,
        `payment-attempt:${operation.donationId}`,
        operation.donationId,
        operation.checkout.checkoutRequestId,
        operation.providerSessionId,
        pending ? "" : `fake_payment_${operation.donationId}`,
        pending ? "pending" : "paid",
        operation.checkout.amountCents + feeCents,
        now,
        now,
      );
      if (!pending) {
        upsertPatronAfterDonation(storage, patronId, operation.checkout.amountCents, now);
        insertDonationConfirmation(
          storage,
          {
            amountCents: operation.checkout.amountCents,
            anonymous: operation.checkout.anonymous ? 1 : 0,
            artworkFileId,
            artworkFileName: null,
            artworkInstructions,
            artworkStatus,
            artworkUploadedAt,
            buyerEmail: operation.checkout.buyerEmail.toLowerCase(),
            buyerName: operation.checkout.buyerName,
            contactId: donationContactId,
            createdAt: now,
            expiredAt: null,
            feeCents,
            id: operation.donationId,
            includesProgramAd: includesProgramAd ? 1 : 0,
            marketingConsent: operation.checkout.marketingConsent ? 1 : 0,
            patronId,
            paymentMethod: "stripe",
            paymentReference: "",
            providerPaymentId: `fake_payment_${operation.donationId}`,
            providerSessionId: operation.providerSessionId,
            refundRequested: 0,
            selectedLevelId,
            selectedLevelName,
            sponsorName,
            status: "paid",
            thankYouSentAt: null,
            tributeName: operation.checkout.tributeName,
            tributeNotifyEmail: operation.checkout.tributeNotifyEmail,
            tributeType: operation.checkout.tributeType,
            updatedAt: now,
          },
          now,
        );
      }
      storage.sql.exec(
        `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'public_visitor', 'anonymous', ?,
        'donation', ?, ?, ?, ?)`,
        `donation:${operation.checkout.checkoutRequestId}`,
        pending ? "donation.pending" : "donation.created",
        operation.donationId,
        operation.checkout.checkoutRequestId,
        JSON.stringify({
          amountCents: operation.checkout.amountCents,
          feeCents,
          tributeType: operation.checkout.tributeType,
          anonymous: operation.checkout.anonymous,
        }),
        now,
      );
    });
  } catch (error: unknown) {
    if (error instanceof InvalidArtworkClaimError) {
      return Response.json({ code: "invalid_artwork_claim" }, { status: 400 });
    }
    throw error;
  }
  if (!pending)
    cancelCheckoutReminderAfterPayment(storage, {
      organizationId: operation.organizationId,
      kind: "donation",
      email: operation.checkout.buyerEmail,
      performanceIds: [],
      paidAt: now,
    });
  const created = donationById(storage, operation.donationId);
  return created
    ? Response.json(donationResult(created), { status: 201 })
    : Response.json({ code: "donation_not_created" }, { status: 503 });
}
