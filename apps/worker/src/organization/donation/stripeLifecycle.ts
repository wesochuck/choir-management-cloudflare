import {
  recordDerivedDonationPaidInStore,
  recordDerivedDonationRefundInStore,
} from "../bookkeeping/derivedEntries";
import { checkoutMatches, checkoutMismatch } from "../checkoutTerms";
import { cancelCheckoutReminderAfterPayment } from "../checkoutReminderStore";
import { publicationContext } from "../donationPublicationStore";
import {
  enqueuePaidGiftForRecognition,
  unlinkRefundedGiftFromRecognition,
} from "../donationRecognitionStore";
import type { z } from "zod";

import { insertPaymentNotificationRecord } from "../paymentNotificationStore";
import { renderPaymentMessageTemplate } from "../paymentMessageTemplates";
import { linkPaidDonationContact, resolveOrCreateContactForCommerce } from "../commerceContacts";
import { syncPaidDonationContactListsSql } from "../commerceContactLists";
import { upsertPatronAfterDonation } from "./patrons";
import { donationById, donationByStripeOperation, donationResult } from "./queries";
import type {
  attachStripeSessionOperationSchema,
  stripeDonationCompletedOperationSchema,
  stripeDonationExpiredOperationSchema,
  stripeDonationRefundedOperationSchema,
} from "./types";
import { type DonationRow, donationSelect } from "./types";

export function insertDonationConfirmation(
  storage: DurableObjectStorage,
  donation: DonationRow,
  occurredAt = new Date().toISOString(),
): boolean {
  if (donation.status !== "paid") return false;
  const dedupeKey = `donation-confirmation:${donation.id}`;
  const existing = storage.sql
    .exec<{ readonly id: string }>(
      "SELECT id FROM payment_notifications WHERE dedupe_key = ? LIMIT 1",
      dedupeKey,
    )
    .toArray()
    .at(0);
  if (existing) return false;

  const organizationName =
    storage.sql
      .exec<{ readonly name: string }>("SELECT name FROM organization_metadata LIMIT 1")
      .toArray()
      .at(0)?.name ?? "the Organization";
  const paymentDate = new Date(donation.createdAt).toISOString();
  const message = renderPaymentMessageTemplate(
    storage,
    "donation_confirmation",
    donation.buyerName,
    {
      organizationName,
      // Keep paymentAmount as a scalar so customized templates that use it inline stay readable.
      paymentAmount: `$${(donation.amountCents / 100).toFixed(2)}`,
      paymentDate,
      processingFee: donation.feeCents > 0 ? `$${(donation.feeCents / 100).toFixed(2)}` : "None",
      paymentStatus: "Paid",
      totalCharged: `$${((donation.amountCents + donation.feeCents) / 100).toFixed(2)}`,
    },
  );
  const publicationSummary = donationPublicationSummary(storage, donation);
  const paymentSummary = message.hasCanonicalReceiptBody
    ? [
        "",
        "",
        "**Additional payment details**",
        "",
        `- **Processing fee:** ${donation.feeCents > 0 ? `$${(donation.feeCents / 100).toFixed(2)}` : "None"}`,
        `- **Total charged:** $${((donation.amountCents + donation.feeCents) / 100).toFixed(2)}`,
        `- **Date:** ${paymentDate}`,
      ].join("\n")
    : "";
  const adSummary =
    donation.includesProgramAd === 1
      ? [
          "",
          "",
          "**Program advertisement sponsorship**",
          "",
          `- **Sponsorship level:** ${donation.selectedLevelName ?? "Program Advertisement"}`,
          ...(donation.sponsorName ? [`- **Sponsor name:** ${donation.sponsorName}`] : []),
          `- **Artwork status:** ${donation.artworkFileId ? "Received" : "Pending artwork submission"}`,
          ...(donation.artworkInstructions
            ? [`- **Artwork instructions:** ${donation.artworkInstructions}`]
            : []),
          ...(donation.artworkFileId
            ? []
            : [
                "",
                "You can submit or update your program ad artwork at any time from your donation receipt.",
              ]),
        ].join("\n")
      : "";
  const result = insertPaymentNotificationRecord(
    storage,
    {
      contentMarkdown: message.contentMarkdown + paymentSummary + adSummary + publicationSummary,
      dedupeKey,
      destination: donation.buyerEmail,
      paymentType: "donation",
      recipientName: donation.buyerName,
      resourceId: donation.id,
      subject: message.subject,
    },
    occurredAt,
  );
  return result.queued;
}

export function queueDonationConfirmation(
  storage: DurableObjectStorage,
  donation: DonationRow,
): void {
  storage.transactionSync(() => {
    insertDonationConfirmation(storage, donation);
  });
}

export function stripeDonationEventWasProcessed(
  storage: DurableObjectStorage,
  eventId: string,
  prefix = "stripe-event:",
): boolean {
  const auditIds =
    prefix === "stripe-refund:"
      ? [`stripe-refund:donation:${eventId}`, `stripe-refund:${eventId}`]
      : [`${prefix}${eventId}`];
  return (
    storage.sql
      .exec(
        `SELECT id FROM audit_events WHERE id IN (${auditIds.map(() => "?").join(", ")}) LIMIT 1`,
        ...auditIds,
      )
      .toArray().length > 0
  );
}

export function attachStripeDonationSession(
  storage: DurableObjectStorage,
  operation: z.infer<typeof attachStripeSessionOperationSchema>,
): Response {
  const donation = donationById(storage, operation.donationId);
  if (!donation) return Response.json({ code: "donation_not_found" }, { status: 404 });
  if (donation.status !== "pending") return Response.json(donationResult(donation));
  try {
    storage.transactionSync(() => {
      const now = new Date().toISOString();
      storage.sql.exec(
        `UPDATE donations SET provider_session_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
        operation.providerSessionId,
        now,
        operation.donationId,
      );
      storage.sql.exec(
        `UPDATE payment_attempts SET provider_session_id = ?, updated_at = ? WHERE resource_id = ? AND status = 'pending'`,
        operation.providerSessionId,
        now,
        operation.donationId,
      );
    });
  } catch {
    return Response.json({ code: "donation_checkout_attach_failed" }, { status: 409 });
  }
  const updated = donationById(storage, operation.donationId);
  return updated
    ? Response.json(donationResult(updated))
    : Response.json({ code: "donation_not_found" }, { status: 404 });
}

function reconcileDuplicateDonation(
  storage: DurableObjectStorage,
  row: DonationRow,
  occurredAt: string,
): Response {
  // Idempotent duplicate reconciliation:
  // If the event was already processed, repair missing confirmation or contact linkage
  // without replaying financial fulfillment or double-counting patron aggregates.
  if (row.status === "paid") {
    const existingNotification = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM payment_notifications WHERE dedupe_key = ? LIMIT 1",
        `donation-confirmation:${row.id}`,
      )
      .toArray()
      .at(0);
    if (!existingNotification) {
      storage.transactionSync(() => {
        insertDonationConfirmation(storage, row, occurredAt);
      });
    }
    if (row.contactId === null) {
      linkPaidDonationContact(storage, row.id);
    } else if (row.marketingConsent === 1) {
      storage.transactionSync(() => {
        syncPaidDonationContactListsSql(storage.sql, {
          contactId: row.contactId,
          marketingConsent: true,
          occurredAt,
        });
      });
    }
  }
  const current = donationById(storage, row.id) ?? row;
  return Response.json({ ...donationResult(current), duplicate: true });
}

export function completeStripeDonation(
  storage: DurableObjectStorage,
  operation: z.infer<typeof stripeDonationCompletedOperationSchema>,
): Response {
  const row = donationByStripeOperation(
    storage,
    operation.providerSessionId,
    operation.checkoutRequestId,
  );
  if (!row) return Response.json({ code: "donation_not_found" }, { status: 404 });
  const occurredAt = new Date().toISOString();

  if (!checkoutMatches(operation, row.providerSessionId, row.amountCents + row.feeCents))
    return checkoutMismatch();
  if (stripeDonationEventWasProcessed(storage, operation.stripeEventId)) {
    return reconcileDuplicateDonation(storage, row, occurredAt);
  }

  const shouldFulfill = row.status === "pending" || row.status === "expired";
  // Resolve contact ID before transaction to avoid nested transactionSync calls
  const donationContactId = shouldFulfill
    ? (row.contactId ??
      resolveOrCreateContactForCommerce(storage, {
        buyerEmail: row.buyerEmail,
        buyerName: row.buyerName,
        existingContactId: row.contactId,
        marketingOptIn: row.marketingConsent === 1,
        occurredAt,
        source: "donation",
      }))
    : row.contactId;

  storage.transactionSync(() => {
    const effectivePaidAt = operation.paidAt ?? occurredAt;
    if (shouldFulfill || operation.paidAt)
      storage.sql.exec(
        "UPDATE donation_publication_facts SET paid_at=COALESCE(paid_at,?) WHERE donation_id=?",
        effectivePaidAt,
        row.id,
      );
    if (shouldFulfill) {
      storage.sql.exec(
        `UPDATE donations
         SET status = 'paid', provider_session_id = ?, provider_payment_id = ?, updated_at = ?, expires_at = NULL,
             contact_id = COALESCE(contact_id, ?)
         WHERE id = ? AND status IN ('pending', 'expired')`,
        operation.providerSessionId,
        operation.providerPaymentId,
        occurredAt,
        donationContactId,
        row.id,
      );
      storage.sql.exec("DELETE FROM donation_expirations WHERE donation_id = ?", row.id);
      storage.sql.exec(
        `UPDATE payment_attempts
         SET provider_session_id = ?, provider_payment_id = ?, status = 'paid', updated_at = ?
         WHERE resource_id = ? AND status IN ('pending', 'expired')`,
        operation.providerSessionId,
        operation.providerPaymentId,
        occurredAt,
        row.id,
      );
      if (row.patronId) {
        upsertPatronAfterDonation(storage, row.patronId, row.amountCents, occurredAt);
      }
      enqueuePaidGiftForRecognition(storage, row.id, operation.paidAt ?? occurredAt);
      recordDerivedDonationPaidInStore(storage, {
        amountCents: row.amountCents,
        buyerName: row.buyerName,
        donationId: row.id,
        feeCents: row.feeCents,
        occurredAt: operation.paidAt ?? occurredAt,
        paymentMethod: "stripe",
      });
      syncPaidDonationContactListsSql(storage.sql, {
        contactId: donationContactId,
        marketingConsent: row.marketingConsent === 1,
        occurredAt,
      });
      insertDonationConfirmation(
        storage,
        { ...row, contactId: donationContactId, status: "paid" },
        occurredAt,
      );
    }
    storage.sql.exec(
      `INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at) VALUES (?, 'provider', 'stripe', 'stripe.webhook.processed', 'stripe_event', ?, ?, ?, ?)`,
      `stripe-event:${operation.stripeEventId}`,
      operation.stripeEventId,
      operation.stripeEventId,
      JSON.stringify({
        paymentType: "donation",
        providerPaymentId: operation.providerPaymentId,
        providerSessionId: operation.providerSessionId,
        status: shouldFulfill ? "paid" : row.status,
      }),
      occurredAt,
    );
  });

  cancelDonationReminder(storage, operation, row, occurredAt, shouldFulfill);

  if (!shouldFulfill && row.status === "paid") {
    const existingNotification = storage.sql
      .exec<{ readonly id: string }>(
        "SELECT id FROM payment_notifications WHERE dedupe_key = ? LIMIT 1",
        `donation-confirmation:${row.id}`,
      )
      .toArray()
      .at(0);
    if (!existingNotification) {
      storage.transactionSync(() => {
        insertDonationConfirmation(storage, row, occurredAt);
      });
    }
    if (row.contactId === null) {
      linkPaidDonationContact(storage, row.id);
    } else if (row.marketingConsent === 1) {
      storage.transactionSync(() => {
        syncPaidDonationContactListsSql(storage.sql, {
          contactId: row.contactId,
          marketingConsent: true,
          occurredAt,
        });
      });
    }
  }

  const updated = donationById(storage, row.id);
  return updated
    ? Response.json(donationResult(updated))
    : Response.json({ code: "donation_not_found" }, { status: 404 });
}

export function expireStripeDonation(
  storage: DurableObjectStorage,
  operation: z.infer<typeof stripeDonationExpiredOperationSchema>,
): Response {
  const row = donationByStripeOperation(
    storage,
    operation.providerSessionId,
    operation.checkoutRequestId,
  );
  if (!row) return Response.json({ code: "donation_not_found" }, { status: 404 });
  if (stripeDonationEventWasProcessed(storage, operation.stripeEventId))
    return Response.json({ ...donationResult(row), duplicate: true });
  if (row.status === "expired") return Response.json({ ...donationResult(row), duplicate: true });
  const occurredAt = new Date().toISOString();
  const isUnattachedCleanupMismatch =
    operation.providerSessionId.startsWith("pending_") &&
    row.providerSessionId !== operation.providerSessionId;
  storage.transactionSync(() => {
    if (row.status === "pending" && !isUnattachedCleanupMismatch) {
      storage.sql.exec(
        `INSERT INTO donation_expirations (donation_id, stripe_event_id, expired_at) VALUES (?, ?, ?)`,
        row.id,
        operation.stripeEventId,
        occurredAt,
      );
      storage.sql.exec(
        `UPDATE donations SET provider_session_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
        operation.providerSessionId,
        occurredAt,
        row.id,
      );
      storage.sql.exec(
        `UPDATE payment_attempts SET provider_session_id = ?, status = 'expired', expired_at = ?, updated_at = ? WHERE resource_id = ? AND status = 'pending'`,
        operation.providerSessionId,
        occurredAt,
        occurredAt,
        row.id,
      );
    }
    storage.sql.exec(
      `INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at) VALUES (?, 'provider', 'stripe', 'stripe.webhook.processed', 'stripe_event', ?, ?, ?, ?)`,
      `stripe-event:${operation.stripeEventId}`,
      operation.stripeEventId,
      operation.stripeEventId,
      JSON.stringify({
        paymentType: "donation",
        providerSessionId: operation.providerSessionId,
        status: row.status === "pending" && !isUnattachedCleanupMismatch ? "expired" : row.status,
      }),
      occurredAt,
    );
  });
  const updated = donationById(storage, row.id);
  if (!updated) return Response.json({ code: "donation_not_found" }, { status: 404 });
  return Response.json(donationResult(updated));
}

export function refundStripeDonation(
  storage: DurableObjectStorage,
  operation: z.infer<typeof stripeDonationRefundedOperationSchema>,
): Response {
  if (stripeDonationEventWasProcessed(storage, operation.stripeEventId, "stripe-refund:"))
    return Response.json({ refunded: 0, duplicate: true });
  const rows = storage.sql
    .exec<DonationRow>(
      `${donationSelect} WHERE d.provider_payment_id = ? ORDER BY d.created_at, d.id`,
      operation.providerPaymentId,
    )
    .toArray();
  if (rows.length === 0) return Response.json({ code: "donation_not_found" }, { status: 404 });
  const refundableRows = rows.filter((row: DonationRow) => row.status === "paid");
  if (refundableRows.length === 0)
    return Response.json({ code: "donation_not_found" }, { status: 404 });
  const occurredAt = new Date().toISOString();
  let refunded = 0;
  storage.transactionSync(() => {
    for (const row of refundableRows) {
      storage.sql.exec(
        "UPDATE donations SET status = 'refunded', updated_at = ? WHERE id = ?",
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
        paymentMethod: row.paymentMethod,
      });
      if (row.patronId)
        storage.sql.exec(
          `UPDATE patrons SET total_donated_cents = MAX(0, total_donated_cents - ?), donation_count = MAX(0, donation_count - 1), updated_at = ? WHERE id = ?`,
          row.amountCents,
          occurredAt,
          row.patronId,
        );
      storage.sql.exec(
        `UPDATE payment_attempts SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE provider_payment_id = ?`,
        occurredAt,
        occurredAt,
        operation.providerPaymentId,
      );
      refunded += 1;
    }
    storage.sql.exec(
      `INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, request_id, change_summary, occurred_at) VALUES (?, 'provider', 'stripe', 'stripe.webhook.processed', 'stripe_event', ?, ?, ?, ?)`,
      `stripe-refund:donation:${operation.stripeEventId}`,
      operation.stripeEventId,
      operation.stripeEventId,
      JSON.stringify({
        paymentType: "donation",
        providerPaymentId: operation.providerPaymentId,
        refunded,
      }),
      occurredAt,
    );
  });
  return Response.json({ refunded });
}

function resolveListedAsName(
  publicationRow: DonationRow | undefined,
  donation: DonationRow,
): string {
  const fromRow = publicationRow?.recognitionDisplayName?.trim();
  if (fromRow) return fromRow;
  const fromDonation = donation.recognitionDisplayName?.trim();
  if (fromDonation) return fromDonation;
  return donation.buyerName;
}

function legacyContextLines(
  context: NonNullable<ReturnType<typeof publicationContext>>,
  donation: DonationRow,
  includeRecognition: boolean,
): string[] {
  const lines: string[] = [];
  if (includeRecognition) {
    lines.push(context.publication.name);
    if (context.publication.recognitionDate) {
      lines.push(
        `Name-recognition cutoff: ${context.publication.recognitionDate} (${context.publication.timezone}).`,
      );
    }
    if (context.recognitionStatus === "after_cutoff") {
      lines.push(
        `The name-recognition cutoff has passed. Inclusion in ${context.publication.name} is no longer guaranteed.`,
      );
    }
  }
  if (donation.includesProgramAd === 1 && context.publication.artworkDate) {
    lines.push(
      `Artwork deadline: ${context.publication.artworkDate} (${context.publication.timezone}).`,
    );
    lines.push(
      `You can still submit artwork. Inclusion in ${context.publication.name} is no longer guaranteed after this deadline.`,
    );
  }
  return lines;
}

function optInRecognitionLine(
  publicationRow: DonationRow | undefined,
  donation: DonationRow,
  context: ReturnType<typeof publicationContext>,
): string {
  const listedAs = resolveListedAsName(publicationRow, donation);
  const immediate =
    context !== null &&
    !context.publication.closedAt &&
    context.recognitionStatus !== "after_cutoff";
  return immediate
    ? `Program recognition: Listed as ${listedAs} in ${context.publication.name}.`
    : `Program recognition: Listed as ${listedAs} in the next available program.`;
}

function donationPublicationSummary(storage: DurableObjectStorage, donation: DonationRow) {
  const publicationRow = donationById(storage, donation.id);
  const context = publicationRow ? publicationContext(publicationRow) : null;
  const optIn = publicationRow?.recognitionOptIn ?? donation.recognitionOptIn ?? null;
  const isPrivate = donation.anonymous === 1 || optIn === 0;
  const lines: string[] = [];

  if (optIn === 1 && !isPrivate) {
    lines.push(optInRecognitionLine(publicationRow, donation, context));
  } else if (isPrivate) {
    lines.push("Program recognition: Your name will remain private.");
  }

  if (context) {
    lines.push(...legacyContextLines(context, donation, optIn === null && !isPrivate));
  }

  const heading = optIn === null ? "**Publication recognition**" : "**Program recognition**";
  return lines.length > 0 ? ["", "", heading, "", ...lines].join("\n") : "";
}

function cancelDonationReminder(
  storage: DurableObjectStorage,
  operation: z.infer<typeof stripeDonationCompletedOperationSchema>,
  row: DonationRow,
  occurredAt: string,
  fulfilled: boolean,
) {
  if (fulfilled || row.status === "paid") {
    cancelCheckoutReminderAfterPayment(storage, {
      organizationId: operation.organizationId,
      kind: "donation",
      email: row.buyerEmail,
      performanceIds: [],
      paidAt: operation.paidAt ?? occurredAt,
    });
  }
}
