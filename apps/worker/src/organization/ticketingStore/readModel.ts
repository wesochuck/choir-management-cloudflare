import { readTicketSlug } from "../ticketSlugs";
import { publicationContext } from "../donationPublicationStore";
import { discountCodeSchema, ticketBundleSchema } from "@choir/contracts";
import { ticketBundleSaleEnd, ticketEventSaleEnd } from "@choir/domain";
import { z } from "zod";

import {
  type DiscountCodeRow,
  type IdentityRow,
  type TicketBundleRow,
  type TicketEventRow,
  type TicketPurchaseRow,
} from "./contracts";

export function identity(storage: DurableObjectStorage): IdentityRow | undefined {
  return storage.sql
    .exec<IdentityRow>(
      "SELECT organization_id AS organizationId, timezone FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
}

export function ticketPurchaseCheckoutMode(providerSessionId: string) {
  return providerSessionId.startsWith("free_session_")
    ? "free"
    : providerSessionId.startsWith("fake_session_")
      ? "fake"
      : "stripe";
}

// eslint-disable-next-line complexity -- maps the immutable checkout snapshot to public/admin DTOs.
export function purchaseResult(row: TicketPurchaseRow) {
  const parsedIncludedEvents = (() => {
    try {
      const value: unknown = JSON.parse(row.includedEventsJson);
      return z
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
        .parse(value);
    } catch {
      return [];
    }
  })();
  const includedEvents =
    parsedIncludedEvents.length > 0
      ? parsedIncludedEvents
      : [
          {
            doorsOpenTime: "",
            id: row.eventId,
            location: "",
            startsAt: row.eventStartsAt,
            title: row.eventTitle,
            venueAddress: "",
            venueName: "",
          },
        ];
  const hasDiscountSnapshot = row.discountCode.trim().length > 0;
  const originalUnitPriceCents =
    row.originalUnitPriceCents > 0 || row.unitPriceCents === 0
      ? row.originalUnitPriceCents || row.unitPriceCents
      : row.unitPriceCents;
  const originalSubtotalCents =
    row.originalSubtotalCents > 0 || originalUnitPriceCents === 0
      ? row.originalSubtotalCents || originalUnitPriceCents * row.quantity
      : originalUnitPriceCents * row.quantity;
  const donationAmountCents = row.donationAmountCents ?? 0;
  const donationFeeCents = row.donationFeeCents ?? 0;
  const netTicketFallback = Math.max(0, row.amountPaidCents - row.feeCents - donationAmountCents);
  const discountedSubtotalCents =
    row.discountedSubtotalCents > 0 || netTicketFallback === 0
      ? row.discountedSubtotalCents || netTicketFallback
      : netTicketFallback;
  const donationPubContext =
    row.donationId && row.donationPublicationJson
      ? publicationContext({
          publicationJson: row.donationPublicationJson,
          publicationPaidAt: row.donationPublicationPaidAt ?? null,
          publicationRevisionsJson: row.donationPublicationRevisionsJson ?? null,
        })
      : null;
  const donationRecognitionOptIn =
    row.donationRecognitionOptIn === null || row.donationRecognitionOptIn === undefined
      ? null
      : row.donationRecognitionOptIn === 1;
  return {
    ...(row.giftMode
      ? {
          giftMessage: row.giftMessage,
          giftMode: row.giftMode,
          recipientEmail: row.recipientEmail,
          recipientName: row.recipientName,
        }
      : {}),
    amountPaidCents: row.amountPaidCents,
    buyerEmail: row.buyerEmail,
    buyerName: row.buyerName,
    bundleId: row.bundleId,
    bundleTitle: row.bundleTitle,
    checkoutMode: ticketPurchaseCheckoutMode(row.providerSessionId),
    currency: row.currency,
    createdAt: row.createdAt,
    discountAmountCents: hasDiscountSnapshot
      ? row.discountAmountCents
      : Math.max(0, originalSubtotalCents - discountedSubtotalCents),
    discountCode: hasDiscountSnapshot ? row.discountCode : null,
    discountType: hasDiscountSnapshot ? row.discountType : null,
    discountValue: hasDiscountSnapshot ? row.discountValue : null,
    discountedSubtotalCents,
    donationAmountCents,
    donationFeeCents,
    donationId: row.donationId ?? null,
    donationPublicationName: donationPubContext?.publication.name ?? null,
    donationPublicationStatus: donationPubContext?.recognitionStatus ?? null,
    donationRecognitionOptIn,
    doorsOpenTime: "",
    eventId: row.eventId,
    eventStartsAt: row.eventStartsAt,
    eventTitle: row.eventTitle,
    feeCents: row.feeCents,
    id: row.id,
    includedEvents,
    location: "",
    marketingOptIn: row.marketingOptIn === 1,
    originalSubtotalCents,
    originalUnitPriceCents,
    processorFeeCents: row.processorFeeCents ?? null,
    processorFeeReconciledAt: row.processorFeeReconciledAt ?? null,
    providerBalanceTransactionId: row.providerBalanceTransactionId ?? null,
    providerPaymentId: row.providerPaymentId,
    providerSessionId: row.providerSessionId,
    quantity: row.quantity,
    refundRequested: row.refundRequested === 1,
    refundedAt: row.refundedAt,
    status: row.status,
    timezone: row.timezone,
    unitPriceCents: row.unitPriceCents,
    updatedAt: row.updatedAt,
    venueAddress: "",
    venueName: "",
  };
}

export function enrichPurchaseWithCurrentVenue<T extends ReturnType<typeof purchaseResult>>(
  storage: DurableObjectStorage,
  purchase: T,
): T {
  const eventIds = [
    ...new Set(
      [purchase.eventId, ...purchase.includedEvents.map((event) => event.id)].filter(Boolean),
    ),
  ];
  if (eventIds.length === 0) return purchase;

  const placeholders = eventIds.map(() => "?").join(", ");
  const rows = storage.sql
    .exec<{
      readonly id: string;
      readonly location: string;
      readonly doorsOpenTime: string;
      readonly venueAddress: string;
      readonly venueName: string;
    }>(
      `SELECT e.id, e.location,
              COALESCE(e.doors_open_time, '') AS doorsOpenTime,
              COALESCE(v.name, '') AS venueName,
              COALESCE(v.address, '') AS venueAddress
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.id IN (${placeholders})`,
      ...eventIds,
    )
    .toArray();

  const venuesById = new Map(rows.map((row) => [row.id, row]));
  const primaryVenue = venuesById.get(purchase.eventId);

  const includedEvents = purchase.includedEvents.map((event) => {
    const venue = venuesById.get(event.id);
    return {
      ...event,
      doorsOpenTime: venue?.doorsOpenTime ?? event.doorsOpenTime,
      location: venue?.location ?? event.location,
      venueAddress: venue?.venueAddress ?? event.venueAddress,
      venueName: venue?.venueName ?? event.venueName,
    };
  });

  return {
    ...purchase,
    doorsOpenTime: primaryVenue?.doorsOpenTime ?? purchase.doorsOpenTime,
    includedEvents,
    location: primaryVenue?.location ?? purchase.location,
    venueAddress: primaryVenue?.venueAddress ?? purchase.venueAddress,
    venueName: primaryVenue?.venueName ?? purchase.venueName,
  };
}

export function bundleEventIds(storage: DurableObjectStorage, bundleId: string): string[] {
  return storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly eventId: string }>(
      `SELECT event_id AS eventId FROM ticket_bundle_events
       WHERE bundle_id = ? ORDER BY sort_order, event_id`,
      bundleId,
    )
    .toArray()
    .map(({ eventId }) => eventId);
}

export function bundleResult(storage: DurableObjectStorage, row: TicketBundleRow) {
  const includedEvents = storage.sql
    .exec<{
      readonly [column: string]: SqlStorageValue;
      readonly eventId: string;
      readonly type: string | null;
      readonly startsAt: string | null;
      readonly isArchived: number | null;
      readonly isCanceled: number | null;
      readonly isTicketingEnabled: number | null;
    }>(
      `SELECT b.event_id AS eventId, e.type, e.starts_at AS startsAt, e.is_archived AS isArchived,
        e.is_canceled AS isCanceled, e.is_ticketing_enabled AS isTicketingEnabled
       FROM ticket_bundle_events b LEFT JOIN events e ON e.id = b.event_id
       WHERE b.bundle_id = ? ORDER BY b.sort_order, b.event_id`,
      row.id,
    )
    .toArray();
  const saleEnd = ticketBundleSaleEnd(row.saleEndAt, includedEvents.map(readTicketEventSaleEnd));
  return ticketBundleSchema.parse({
    ...row,
    effectiveSaleEndAt: saleEnd === null ? null : new Date(saleEnd).toISOString(),
    eventIds: includedEvents.map(({ eventId }) => eventId),
    ticketSlug: readTicketSlug(storage.sql, "bundle", row.id),
    isActive: row.isActive === 1,
    publicGraphicFileId: row.publicGraphicFileId ?? null,
  });
}

export function discountCodeRows(storage: DurableObjectStorage): DiscountCodeRow[] {
  return storage.sql
    .exec<DiscountCodeRow>(
      `SELECT c.id, c.display_code AS code, c.item_type AS itemType,
        c.event_id AS eventId, c.bundle_id AS bundleId,
        c.discount_type AS discountType, c.discount_value AS discountValue,
        c.redemption_limit AS redemptionLimit, c.active,
        c.first_redeemed_at AS firstRedeemedAt, c.deactivated_at AS deactivatedAt,
        c.created_at AS createdAt, c.updated_at AS updatedAt,
        COALESCE(e.title, b.title, 'Deleted item') AS itemTitle,
        COALESCE((SELECT COUNT(*) FROM discount_code_redemptions r
          WHERE r.discount_code_id = c.id AND r.status = 'confirmed'), 0) AS redemptionCount,
        COALESCE((SELECT COUNT(*) FROM discount_code_redemptions r
          WHERE r.discount_code_id = c.id AND r.status = 'pending'), 0) AS pendingReservationCount,
        COALESCE((SELECT SUM(p.original_subtotal_cents)
          FROM discount_code_redemptions r JOIN ticket_purchases p ON p.id = r.purchase_id
          WHERE r.discount_code_id = c.id AND r.status = 'confirmed' AND p.status = 'paid'), 0)
          AS originalRevenueCents,
        COALESCE((SELECT SUM(p.discount_amount_cents)
          FROM discount_code_redemptions r JOIN ticket_purchases p ON p.id = r.purchase_id
          WHERE r.discount_code_id = c.id AND r.status = 'confirmed' AND p.status = 'paid'), 0)
          AS discountAmountCents,
        COALESCE((SELECT SUM(MAX(0, p.amount_paid_cents - COALESCE(p.donation_amount_cents, 0) - COALESCE(p.donation_fee_cents, 0)))
          FROM discount_code_redemptions r JOIN ticket_purchases p ON p.id = r.purchase_id
          WHERE r.discount_code_id = c.id AND r.status = 'confirmed' AND p.status = 'paid'), 0)
          AS revenueCents
       FROM discount_codes c
       LEFT JOIN events e ON e.id = c.event_id
       LEFT JOIN ticket_bundles b ON b.id = c.bundle_id
       ORDER BY c.updated_at DESC, c.id DESC
       LIMIT 500`,
    )
    .toArray();
}

export function discountCodeResult(row: DiscountCodeRow) {
  return discountCodeSchema.parse({
    ...row,
    active: row.active === 1,
    editable: row.redemptionCount === 0,
    itemType: row.itemType,
  });
}

export function readTicketEvent(
  storage: DurableObjectStorage,
  eventId: string,
): TicketEventRow | undefined {
  return storage.sql
    .exec<TicketEventRow>(
      `SELECT title, type, starts_at AS startsAt, COALESCE(doors_open_time, '') AS doorsOpenTime,
        is_archived AS isArchived,
        is_canceled AS isCanceled,
        publish_on_website AS publishOnWebsite, is_ticketing_enabled AS isTicketingEnabled,
        advance_price_cents AS advancePriceCents, day_of_price_cents AS dayOfPriceCents,
        ticket_sales_open_at AS ticketSalesOpenAt, ticket_capacity AS ticketCapacity
       FROM events WHERE id = ? LIMIT 1`,
      eventId,
    )
    .toArray()
    .at(0);
}

export function ticketEventIsOpen(
  event: TicketEventRow | undefined,
  now: Date,
): event is TicketEventRow {
  const saleEnd = readTicketEventSaleEnd(event);
  return (
    saleEnd !== null &&
    saleEnd > now.getTime() &&
    (!event?.ticketSalesOpenAt || Date.parse(event.ticketSalesOpenAt) <= now.getTime())
  );
}

export function readTicketEventSaleEnd(
  event:
    | {
        readonly type: string | null;
        readonly startsAt: string | null;
        readonly isArchived: number | null;
        readonly isCanceled: number | null;
        readonly isTicketingEnabled: number | null;
      }
    | undefined,
): number | null {
  if (!event?.type || !event.startsAt) return null;
  return ticketEventSaleEnd({
    type: event.type,
    startsAt: event.startsAt,
    isArchived: event.isArchived !== 0,
    isCanceled: event.isCanceled !== 0,
    isTicketingEnabled: event.isTicketingEnabled === 1,
  });
}

export function redemptionReservationCount(storage: DurableObjectStorage, codeId: string): number {
  return storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly count: number }>(
      `SELECT COUNT(*) AS count FROM discount_code_redemptions
       WHERE discount_code_id = ? AND status IN ('pending', 'confirmed')`,
      codeId,
    )
    .one().count;
}
