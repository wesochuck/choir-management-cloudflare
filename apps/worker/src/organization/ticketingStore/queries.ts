import { publicTicketDiscountAvailabilityRequestSchema } from "@choir/contracts";
import { isValidTicketDiscountValue } from "@choir/domain";
import { z } from "zod";

import {
  purchaseSelect,
  type TicketBundleRow,
  type TicketPurchaseRow,
} from "../ticketingStore/contracts";
import {
  bundleResult,
  bundleEventIds,
  discountCodeResult,
  discountCodeRows,
  identity,
  purchaseResult,
  readTicketEvent,
  redemptionReservationCount,
  ticketEventIsOpen,
  enrichPurchaseWithCurrentVenue,
} from "./readModel";

interface DiscountCodeDefinition {
  readonly [column: string]: SqlStorageValue;
  readonly active: number;
  readonly bundleId: string | null;
  readonly displayCode: string;
  readonly discountType: "fixed" | "percentage";
  readonly discountValue: number;
  readonly eventId: string | null;
  readonly id: string;
  readonly redemptionLimit: number | null;
}

export function listDiscountCodesFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json({
    codes: discountCodeRows(storage).map(discountCodeResult),
  });
}

// eslint-disable-next-line complexity -- evaluates item availability and redeemable-code limits.
export function readPublicDiscountAvailabilityFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  target: unknown,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const parsedTarget = publicTicketDiscountAvailabilityRequestSchema.safeParse(target);
  if (!parsedTarget.success) return Response.json({ code: "validation_failed" }, { status: 400 });
  const now = new Date();
  if (parsedTarget.data.eventId) {
    const event = readTicketEvent(storage, parsedTarget.data.eventId);
    if (!ticketEventIsOpen(event, now)) return Response.json({ hasRedeemableCode: false });
  } else if (parsedTarget.data.bundleId) {
    const bundle = storage.sql
      .exec<TicketBundleRow>(
        `SELECT id, title, price_cents AS priceCents, capacity,
          sale_end_at AS saleEndAt, is_active AS isActive,
          created_at AS createdAt, updated_at AS updatedAt
         FROM ticket_bundles WHERE id = ? LIMIT 1`,
        parsedTarget.data.bundleId,
      )
      .toArray()
      .at(0);
    const eventIds = bundle ? bundleEventIds(storage, bundle.id) : [];
    if (!bundle) return Response.json({ hasRedeemableCode: false });
    if (
      bundle.isActive !== 1 ||
      new Date(bundle.saleEndAt).getTime() <= now.getTime() ||
      eventIds.length === 0 ||
      eventIds.some((eventId) => !ticketEventIsOpen(readTicketEvent(storage, eventId), now))
    ) {
      return Response.json({ hasRedeemableCode: false });
    }
  }
  const itemType = parsedTarget.data.eventId ? "performance" : "bundle";
  const itemId = parsedTarget.data.eventId ?? parsedTarget.data.bundleId;
  const codes = storage.sql
    .exec<DiscountCodeDefinition>(
      `SELECT id, display_code AS displayCode, item_type AS itemType,
        event_id AS eventId, bundle_id AS bundleId,
        discount_type AS discountType, discount_value AS discountValue,
        redemption_limit AS redemptionLimit, active
       FROM discount_codes
       WHERE active = 1 AND item_type = ? AND ${itemType === "performance" ? "event_id" : "bundle_id"} = ?`,
      itemType,
      itemId,
    )
    .toArray();
  return Response.json({
    hasRedeemableCode: codes.some(
      (code) =>
        isValidTicketDiscountValue(code.discountType, code.discountValue) &&
        (code.redemptionLimit === null ||
          redemptionReservationCount(storage, code.id) < code.redemptionLimit),
    ),
  });
}

export function listTicketOrdersFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json({
    orders: storage.sql
      .exec<TicketPurchaseRow>(`${purchaseSelect} ORDER BY created_at DESC, id DESC LIMIT 500`)
      .toArray()
      .map(purchaseResult),
  });
}

export function listTicketBundlesFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  if (identity(storage)?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json({
    bundles: storage.sql
      .exec<TicketBundleRow>(
        `SELECT id, title, price_cents AS priceCents, capacity,
          public_graphic_file_id AS publicGraphicFileId,
          sale_end_at AS saleEndAt, is_active AS isActive,
          created_at AS createdAt, updated_at AS updatedAt
         FROM ticket_bundles ORDER BY created_at DESC, id DESC LIMIT 100`,
      )
      .toArray()
      .map((row) => bundleResult(storage, row)),
  });
}

export function readTicketPurchaseFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  purchaseId: string | null,
): Response {
  const parsedPurchaseId = z.uuid().safeParse(purchaseId);
  if (identity(storage)?.organizationId !== organizationId || !parsedPurchaseId.success) {
    return Response.json({ code: "ticket_purchase_not_found" }, { status: 404 });
  }
  const row = storage.sql
    .exec<TicketPurchaseRow>(`${purchaseSelect} WHERE id = ? LIMIT 1`, parsedPurchaseId.data)
    .toArray()
    .at(0);
  return row
    ? Response.json(enrichPurchaseWithCurrentVenue(storage, purchaseResult(row)))
    : Response.json({ code: "ticket_purchase_not_found" }, { status: 404 });
}

export function readTicketWillCallFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  eventId: string | null,
): Response {
  const parsedEventId = z.uuid().safeParse(eventId);
  if (identity(storage)?.organizationId !== organizationId || !parsedEventId.success) {
    return Response.json({ code: "ticket_event_not_found" }, { status: 404 });
  }
  const event = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly title: string }>(
      "SELECT title FROM events WHERE id = ? LIMIT 1",
      parsedEventId.data,
    )
    .toArray()
    .at(0);
  if (!event) return Response.json({ code: "ticket_event_not_found" }, { status: 404 });
  return Response.json({
    eventTitle: event.title,
    rows: storage.sql
      .exec<TicketPurchaseRow>(
        `${purchaseSelect} WHERE status = 'paid' AND
          ((bundle_id IS NULL AND event_id = ?) OR id IN
            (SELECT purchase_id FROM ticket_bundle_allocations WHERE event_id = ?))
         ORDER BY created_at, id`,
        parsedEventId.data,
        parsedEventId.data,
      )
      .toArray()
      .map(purchaseResult),
  });
}

function checkReminderSuppression(row: {
  readonly dedupeKey: string;
  readonly eventId: string | null;
  readonly eventStartsAt: string;
  readonly isArchived: number;
  readonly isCanceled: number;
  readonly kind: string;
  readonly purchaseId: string;
}): string | null {
  if (row.kind !== "reminder") return null;
  if (row.isCanceled === 1) return "Performance canceled";
  if (row.isArchived === 1) return "Performance archived";
  const prefix = `ticket-reminder:${row.purchaseId}:${row.eventId ?? ""}:`;
  const scheduledStartsAt = row.dedupeKey.startsWith(prefix)
    ? row.dedupeKey.slice(prefix.length)
    : null;
  if (!scheduledStartsAt) return null;
  const scheduledTime = new Date(scheduledStartsAt).getTime();
  if (isNaN(scheduledTime)) return null;
  return scheduledTime !== new Date(row.eventStartsAt).getTime() ? "Performance rescheduled" : null;
}

export function readTicketNotificationJobFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  jobId: string | null,
): Response {
  const parsedJobId = z.uuid().safeParse(jobId);
  if (identity(storage)?.organizationId !== organizationId || !parsedJobId.success) {
    return Response.json({ code: "ticket_notification_not_found" }, { status: 404 });
  }
  const job = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly idempotencyKey: string }>(
      `SELECT idempotency_key AS idempotencyKey FROM scheduled_job_outbox
       WHERE job_id = ? AND kind = 'ticket_notification' LIMIT 1`,
      parsedJobId.data,
    )
    .toArray()
    .at(0);
  const notificationId = job?.idempotencyKey.split(":")[1];
  if (!notificationId) {
    return Response.json({ code: "ticket_notification_not_found" }, { status: 404 });
  }
  const row = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly amountPaidCents: number;
      readonly buyerName: string;
      readonly bundleTitle: string | null;
      readonly contentMarkdown: string;
      readonly currency: string;
      readonly destination: string;
      readonly discountAmountCents: number;
      readonly discountCode: string | null;
      readonly discountedSubtotalCents: number;
      readonly donationAmountCents: number;
      readonly donationFeeCents: number;
      readonly donationRecognitionOptIn: number | null;
      readonly donationPublicationName: string | null;
      readonly donationPublicationClosedAt: string | null;
      readonly donationPublicationRecognitionDate: string | null;
      readonly donationPublicationTimezone: string | null;
      readonly donationDisplayName: string | null;
      readonly eventLocation: string;
      readonly doorsOpenTime: string;
      readonly eventStartsAt: string;
      readonly eventTitle: string;
      readonly feeCents: number;
      readonly giftMessage: string;
      readonly giftMode: "email" | "share" | null;
      readonly id: string;
      readonly kind: "confirmation" | "reminder" | "refund";
      readonly purchaseId: string;
      readonly quantity: number;
      readonly recipientEmail: string;
      readonly recipientName: string;
      readonly originalSubtotalCents: number;
      readonly refundDate: string | null;
      readonly purchaseStatus: string;
      readonly status: string;
      readonly subject: string;
      readonly timezone: string;
      readonly venueAddress: string;
      readonly venueName: string;
      readonly eventId: string | null;
      readonly dedupeKey: string;
      readonly isArchived: number;
      readonly isCanceled: number;
      readonly providerEventAt: string | null;
      readonly providerMessageId: string | null;
      readonly providerReason: string;
      readonly providerStatus: string | null;
    }>(
      `SELECT n.id, n.purchase_id AS purchaseId,
        n.kind,
        n.destination, n.subject,
        n.content_markdown AS contentMarkdown, n.status, p.buyer_name AS buyerName,
        n.provider_event_at AS providerEventAt, n.provider_message_id AS providerMessageId,
        n.provider_reason AS providerReason, n.provider_status AS providerStatus,
        p.refunded_at AS refundDate, p.status AS purchaseStatus,
        COALESCE(e.title, p.event_title) AS eventTitle,
        p.quantity, p.amount_paid_cents AS amountPaidCents,
        p.original_subtotal_cents AS originalSubtotalCents,
        p.discount_code AS discountCode,
        p.discount_amount_cents AS discountAmountCents,
        p.discounted_subtotal_cents AS discountedSubtotalCents,
        COALESCE(p.donation_amount_cents, 0) AS donationAmountCents,
        COALESCE(p.donation_fee_cents, 0) AS donationFeeCents,
        (SELECT d.recognition_opt_in FROM donations d WHERE d.id = p.donation_id LIMIT 1) AS donationRecognitionOptIn,
        (SELECT d.recognition_display_name FROM donations d WHERE d.id = p.donation_id LIMIT 1) AS donationDisplayName,
        (SELECT pub.name FROM donation_publication_facts f JOIN donation_publications pub ON pub.id = f.publication_id WHERE f.donation_id = p.donation_id LIMIT 1) AS donationPublicationName,
        (SELECT pub.closed_at FROM donation_publication_facts f JOIN donation_publications pub ON pub.id = f.publication_id WHERE f.donation_id = p.donation_id LIMIT 1) AS donationPublicationClosedAt,
        (SELECT pub.recognition_date FROM donation_publication_facts f JOIN donation_publications pub ON pub.id = f.publication_id WHERE f.donation_id = p.donation_id LIMIT 1) AS donationPublicationRecognitionDate,
        (SELECT pub.timezone FROM donation_publication_facts f JOIN donation_publications pub ON pub.id = f.publication_id WHERE f.donation_id = p.donation_id LIMIT 1) AS donationPublicationTimezone,
        p.fee_cents AS feeCents,
        p.gift_mode AS giftMode,
        p.recipient_name AS recipientName,
        p.recipient_email AS recipientEmail,
        p.gift_message AS giftMessage,
        p.currency, p.bundle_title AS bundleTitle, p.event_timezone AS timezone,
        COALESCE(
          CASE
            WHEN n.event_id IS NULL THEN (
              SELECT MAX(bundle_event.starts_at)
              FROM ticket_bundle_allocations allocation
              JOIN events bundle_event ON bundle_event.id = allocation.event_id
              WHERE allocation.purchase_id = p.id
            )
            ELSE NULL
          END,
          e.starts_at,
          (SELECT MAX(bundle_event.starts_at)
           FROM ticket_bundle_allocations allocation
           JOIN events bundle_event ON bundle_event.id = allocation.event_id
           WHERE allocation.purchase_id = p.id),
          p.event_starts_at) AS eventStartsAt,
        COALESCE(v.name, '') AS venueName,
        COALESCE(v.address, '') AS venueAddress,
        COALESCE(e.location, '') AS eventLocation,
        COALESCE(e.doors_open_time, '') AS doorsOpenTime,
        n.event_id AS eventId,
        n.dedupe_key AS dedupeKey,
        COALESCE(e.is_canceled, 0) AS isCanceled,
        COALESCE(e.is_archived, 0) AS isArchived
       FROM ticket_notifications n
       JOIN ticket_purchases p ON p.id = n.purchase_id
       LEFT JOIN events e ON e.id = COALESCE(n.event_id, p.event_id)
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE n.id = ? LIMIT 1`,
      notificationId,
    )
    .toArray()
    .at(0);
  if (!row) {
    return Response.json({ code: "ticket_notification_not_found" }, { status: 404 });
  }
  if (row.status === "suppressed") {
    return Response.json({ ...row, bundleEvents: [] });
  }
  if (!["queued", "processing", "failed"].includes(row.status)) {
    return Response.json({ code: "ticket_notification_not_found" }, { status: 404 });
  }

  const suppressionReason =
    row.purchaseStatus === "refunded" && row.kind !== "refund"
      ? "Order refunded before delivery"
      : checkReminderSuppression(row);
  if (suppressionReason) {
    storage.sql.exec(
      `UPDATE ticket_notifications
       SET status = 'suppressed', failure_detail = ?, updated_at = ?
       WHERE id = ?`,
      suppressionReason,
      new Date().toISOString(),
      row.id,
    );
    return Response.json({
      ...row,
      status: "suppressed",
      failureDetail: suppressionReason,
      bundleEvents: [],
    });
  }
  const bundleEvents = storage.sql
    .exec<{
      readonly id: string;
      readonly location: string;
      readonly doorsOpenTime: string;
      readonly startsAt: string;
      readonly title: string;
      readonly venueAddress: string;
      readonly venueName: string;
    }>(
      `SELECT e.id, e.title, e.starts_at AS startsAt, e.location, e.doors_open_time AS doorsOpenTime,
              COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress
       FROM ticket_bundle_allocations a
       JOIN events e ON e.id = a.event_id
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE a.purchase_id = ?
       ORDER BY e.starts_at, e.title`,
      row.purchaseId,
    )
    .toArray();
  storage.sql.exec(
    "UPDATE ticket_notifications SET status = 'processing', updated_at = ? WHERE id = ? AND status IN ('queued','failed')",
    new Date().toISOString(),
    row.id,
  );
  return Response.json({
    ...row,
    status: row.status === "failed" ? "queued" : row.status,
    bundleEvents,
  });
}
