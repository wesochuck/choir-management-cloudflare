import {
  recordDerivedDonationPaidInStore,
  recordDerivedDonationRefundInStore,
} from "../bookkeeping/derivedEntries";
import {
  captureDonationPublication,
  currentDonationPublication,
} from "../donationPublicationStore";
import {
  enqueuePaidGiftForRecognition,
  unlinkRefundedGiftFromRecognition,
} from "../donationRecognitionStore";
import { findOrCreatePatron, upsertPatronAfterDonation } from "./patrons";

export interface InsertLinkedTicketDonationInput {
  readonly amountCents: number;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly checkoutRequestId: string;
  readonly contactId: string | null;
  readonly donationId: string;
  readonly expiresAt: string | null;
  readonly feeCents: number;
  readonly marketingConsent: boolean;
  readonly occurredAt: string;
  readonly providerPaymentId: string;
  readonly providerSessionId: string;
  readonly purchaseId: string;
  readonly recognitionDisplayName: string | null;
  readonly recognitionOptIn: boolean;
  readonly status: "paid" | "pending";
}

/**
 * Inserts a donation row linked to a ticket purchase inside an active `storage.transactionSync`.
 * Expects `ticket_purchases` to already exist in the transaction so `ticket_purchase_id` FK holds.
 */
export function insertLinkedTicketDonation(
  storage: DurableObjectStorage,
  input: InsertLinkedTicketDonationInput,
): void {
  const patronId = findOrCreatePatron(storage, input.buyerName, input.buyerEmail, input.occurredAt);
  const publication = currentDonationPublication(storage);
  const recognitionOptInFlag = input.recognitionOptIn ? 1 : 0;
  const anonymousFlag = input.recognitionOptIn ? 0 : 1;
  const trimmedDisplayName = input.recognitionDisplayName?.trim();
  const displayName =
    trimmedDisplayName && trimmedDisplayName.length > 0 ? trimmedDisplayName : null;

  storage.sql.exec(
    `INSERT INTO donations
      (id, checkout_request_id, status, amount_cents, fee_cents,
       payment_method, payment_reference,
       tribute_type, tribute_name, tribute_notify_email,
       anonymous, recognition_opt_in, recognition_display_name, marketing_consent,
       buyer_name, buyer_email, patron_id,
       provider_session_id, provider_payment_id,
       created_at, updated_at, contact_id, expires_at,
       selected_level_id, selected_level_name, includes_program_ad,
       sponsor_name, artwork_file_id, artwork_status,
       artwork_instructions, artwork_uploaded_at, ticket_purchase_id)
     VALUES (?, ?, ?, ?, ?, 'stripe', 'Ticket checkout',
       'none', '', '',
       ?, ?, ?, ?,
       ?, ?, ?,
       ?, ?,
       ?, ?, ?, ?,
       NULL, NULL, 0,
       '', NULL, 'not_applicable',
       '', NULL, ?)`,
    input.donationId,
    `ticket-checkout:${input.checkoutRequestId}`,
    input.status,
    input.amountCents,
    input.feeCents,
    anonymousFlag,
    recognitionOptInFlag,
    displayName,
    input.marketingConsent ? 1 : 0,
    input.buyerName,
    input.buyerEmail.toLowerCase(),
    patronId,
    input.providerSessionId,
    input.providerPaymentId,
    input.occurredAt,
    input.occurredAt,
    input.contactId,
    input.expiresAt,
    input.purchaseId,
  );

  captureDonationPublication(
    storage,
    input.donationId,
    publication?.id ?? null,
    input.status === "paid" ? input.occurredAt : null,
  );

  if (input.status === "paid") {
    upsertPatronAfterDonation(storage, patronId, input.amountCents, input.occurredAt);
    enqueuePaidGiftForRecognition(storage, input.donationId, input.occurredAt);
    recordDerivedDonationPaidInStore(storage, {
      amountCents: input.amountCents,
      buyerName: input.buyerName,
      donationId: input.donationId,
      feeCents: input.feeCents,
      memo: "Ticket checkout donation",
      occurredAt: input.occurredAt,
      paymentMethod: "stripe",
    });
  }
}

export function attachLinkedDonationStripeSession(
  storage: DurableObjectStorage,
  purchaseId: string,
  providerSessionId: string,
  occurredAt: string,
): void {
  storage.sql.exec(
    `UPDATE donations
     SET provider_session_id = ?, updated_at = ?
     WHERE ticket_purchase_id = ? AND status = 'pending'`,
    providerSessionId,
    occurredAt,
    purchaseId,
  );
}

interface LinkedDonationRow {
  readonly [column: string]: SqlStorageValue;
  readonly amountCents: number;
  readonly buyerName: string;
  readonly feeCents: number;
  readonly id: string;
  readonly patronId: string | null;
  readonly status: string;
}

/**
 * Transitions a ticket-linked donation to `paid` inside an active `storage.transactionSync`.
 * Returns the donation ID when transitioned so the caller can link its Contact after commit.
 */
export function completeLinkedTicketDonation(
  storage: DurableObjectStorage,
  input: {
    readonly occurredAt: string;
    readonly paidAt?: string;
    readonly providerPaymentId: string;
    readonly providerSessionId: string;
    readonly purchaseId: string;
  },
): string | null {
  const row = storage.sql
    .exec<LinkedDonationRow>(
      `SELECT id, status, amount_cents AS amountCents, fee_cents AS feeCents,
              buyer_name AS buyerName, patron_id AS patronId
       FROM donations
       WHERE ticket_purchase_id = ?
       LIMIT 1`,
      input.purchaseId,
    )
    .toArray()
    .at(0);
  if (!row || (row.status !== "pending" && row.status !== "expired")) {
    return null;
  }
  const paidAt = input.paidAt ?? input.occurredAt;
  storage.sql.exec(
    `UPDATE donations
     SET status = 'paid', provider_session_id = ?, provider_payment_id = ?,
         expires_at = NULL, updated_at = ?
     WHERE id = ? AND status IN ('pending', 'expired')`,
    input.providerSessionId,
    input.providerPaymentId,
    input.occurredAt,
    row.id,
  );
  storage.sql.exec("DELETE FROM donation_expirations WHERE donation_id = ?", row.id);
  storage.sql.exec(
    `UPDATE donation_publication_facts
     SET paid_at = COALESCE(paid_at, ?)
     WHERE donation_id = ?`,
    paidAt,
    row.id,
  );
  if (row.patronId) {
    upsertPatronAfterDonation(storage, row.patronId, row.amountCents, input.occurredAt);
  }
  enqueuePaidGiftForRecognition(storage, row.id, paidAt);
  recordDerivedDonationPaidInStore(storage, {
    amountCents: row.amountCents,
    buyerName: row.buyerName,
    donationId: row.id,
    feeCents: row.feeCents,
    memo: "Ticket checkout donation",
    occurredAt: paidAt,
    paymentMethod: "stripe",
  });
  return row.id;
}

export function expireLinkedTicketDonation(
  storage: DurableObjectStorage,
  purchaseId: string,
  providerSessionId: string,
  stripeEventId: string,
  occurredAt: string,
): void {
  const row = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly id: string }>(
      `SELECT id FROM donations WHERE ticket_purchase_id = ? AND status = 'pending' LIMIT 1`,
      purchaseId,
    )
    .toArray()
    .at(0);
  if (!row) return;
  storage.sql.exec(
    `UPDATE donations SET provider_session_id = ?, updated_at = ? WHERE id = ?`,
    providerSessionId,
    occurredAt,
    row.id,
  );
  storage.sql.exec(
    `INSERT OR IGNORE INTO donation_expirations (donation_id, stripe_event_id, expired_at)
     VALUES (?, ?, ?)`,
    row.id,
    stripeEventId,
    occurredAt,
  );
}

export function refundLinkedTicketDonation(
  storage: DurableObjectStorage,
  purchaseId: string,
  occurredAt: string,
): void {
  const row = storage.sql
    .exec<LinkedDonationRow>(
      `SELECT id, status, amount_cents AS amountCents, fee_cents AS feeCents,
              buyer_name AS buyerName, patron_id AS patronId
       FROM donations
       WHERE ticket_purchase_id = ? AND status = 'paid'
       LIMIT 1`,
      purchaseId,
    )
    .toArray()
    .at(0);
  if (!row) return;
  storage.sql.exec(
    `UPDATE donations SET status = 'refunded', updated_at = ? WHERE id = ? AND status = 'paid'`,
    occurredAt,
    row.id,
  );
  unlinkRefundedGiftFromRecognition(storage, row.id);
  recordDerivedDonationRefundInStore(storage, {
    amountCents: row.amountCents,
    buyerName: row.buyerName,
    donationId: row.id,
    feeCents: row.feeCents,
    occurredAt,
    paymentMethod: "stripe",
  });
  if (row.patronId) {
    storage.sql.exec(
      `UPDATE patrons
       SET total_donated_cents = MAX(0, total_donated_cents - ?),
           donation_count = MAX(0, donation_count - 1),
           updated_at = ?
       WHERE id = ?`,
      row.amountCents,
      occurredAt,
      row.patronId,
    );
  }
}
